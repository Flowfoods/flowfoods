import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { pode, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { MAX_PAGINAS_FINANCIAL, TAMANHO_PAGINA_EVENTOS_FINANCIAL } from '../ifood/financial-v3-consultas';
import { janelaDaCompetencia } from '../ifood/financial-v3-eventos-mensais';
import type { buscarOrigemFinancialProducao } from '../ifood/origem-financial-producao';
import { diaDoPainelValido } from '../ifood/painel-campos';

type Origem = NonNullable<Awaited<ReturnType<typeof buscarOrigemFinancialProducao>>>;
const pendencia = z.enum(['MOEDA_NAO_COMPROVADA', 'PRODUTO_INCOMPATIVEL', 'IMPACTO_EVENTO_DESCONHECIDO', 'VALOR_EVENTO_DESCONHECIDO']);
const reciboDeEventos = z.strictObject({
  fonte: z.literal('FINANCIAL_EVENTS_V3'), coberturaMensal: z.literal('NAO_COMPROVADA'),
  estado: z.literal('EVENTOS_OBSERVADOS'), paginacao: z.literal('CONCLUIDA'),
  origemSha256: z.string().regex(/^[0-9a-f]{64}$/), competencia: z.string(), inicio: z.string(), fim: z.string(),
  observadoEm: z.iso.datetime({ precision: 3 }), paginas: z.int().positive().max(MAX_PAGINAS_FINANCIAL), eventos: z.int().positive(),
  impactoCentavos: z.string().regex(/^(0|-?[1-9][0-9]{0,99})$/).nullable(), pendencias: z.array(pendencia).max(4),
});

export async function registrarEvidenciaEventosFinancial(
  entrada: { parceiroId: string; conexaoId: string; competencia: string }, origem: Origem, recibo: unknown, banco?: PrismaClient,
): Promise<'gravada' | 'repetida' | 'recusada'> {
  const lido = reciboDeEventos.safeParse(recibo);
  if (!lido.success) return 'recusada';
  const r = lido.data;
  const origemSha256 = createHash('sha256').update(JSON.stringify([
    entrada.parceiroId, entrada.conexaoId, origem.app.id, origem.merchantId,
  ])).digest('hex');
  if (r.origemSha256 !== origemSha256 || r.competencia !== entrada.competencia ||
      !janelaDaCompetencia({ merchantId: origem.merchantId, inicio: r.inicio, fim: r.fim }, entrada.competencia) ||
      r.eventos > r.paginas * TAMANHO_PAGINA_EVENTOS_FINANCIAL ||
      (r.impactoCentavos === null) !== (r.pendencias.length > 0) || new Set(r.pendencias).size !== r.pendencias.length) return 'recusada';
  const pendencias = [...r.pendencias].sort();
  const reciboSha256 = createHash('sha256').update(JSON.stringify([
    origemSha256, r.competencia, r.observadoEm, r.paginas, r.eventos, r.impactoCentavos, pendencias,
  ])).digest('hex');
  try {
    const salvo = await doParceiro(entrada.parceiroId, banco).integracaoEvidenciaEventosFinancial.createMany({
      data: {
        parceiroId: entrada.parceiroId, conexaoId: entrada.conexaoId, competencia: r.competencia,
        lojaId: origem.lojaId, marcaId: origem.marcaId, moduloId: origem.moduloId, appId: origem.app.id,
        revisaoModulo: new Date(origem.revisaoModulo), revisaoApp: new Date(origem.revisaoApp), origemSha256, reciboSha256,
        observadoEm: new Date(r.observadoEm), paginas: r.paginas, eventos: r.eventos, impactoCentavos: r.impactoCentavos, pendencias,
      },
      skipDuplicates: true,
    });
    return salvo.count ? 'gravada' : 'repetida';
  } catch (erro) {
    if ((erro instanceof ErroDeTenant && erro.message.includes('parceiro não está ATIVO')) ||
        (erro instanceof Error && erro.message.includes('erp_financial_origem_alterada'))) return 'recusada';
    throw erro;
  }
}

export interface EvidenciaEventosFinancial {
  id: string; conexaoId: string; marcaId: string | null; nomeConexao: string; nomeMarca: string | null;
  observadoEm: Date; paginas: number; eventos: number; impactoCentavos: string | null; pendencias: string[];
}

/** Uma observação por origem autorizada, na transação de leitura da conferência. */
export async function listarEvidenciasEventosFinancial(tx: ClienteDoParceiro, alcance: Alcance, filtro: {
  lojaId: string; ambiente: 'TEST' | 'PRODUCAO'; competencia: string;
}): Promise<EvidenciaEventosFinancial[]> {
  const { lojaId, ambiente, competencia } = filtro;
  if (ambiente !== 'PRODUCAO' || !lojaId || !diaDoPainelValido(competencia + '-01') ||
      !pode(alcance, 'integracao.ver', { lojaId }) || !pode(alcance, 'faturamento.ver', { lojaId })) return [];
  return tx.sql<EvidenciaEventosFinancial>`SELECT e.id, e."conexaoId", e."marcaId", o."nomeConexao", o."nomeMarca",
    e."observadoEm", e.paginas, e.eventos, e."impactoCentavos", e.pendencias
    FROM erp_origens_evidencia_financial(${lojaId}) o
    CROSS JOIN LATERAL (
      SELECT r.* FROM "IntegracaoEvidenciaEventosFinancial" r
      WHERE r."parceiroId"=${tx.parceiroId} AND r."lojaId"=${lojaId} AND r.competencia=${competencia}
        AND r."conexaoId"=o."conexaoId" AND r."marcaId" IS NOT DISTINCT FROM o."marcaId"
        AND r."moduloId"=o."moduloId" AND r."appId"=o."appId" AND r."origemSha256"=o."origemSha256"
      ORDER BY r."observadoEm" DESC, r.id DESC LIMIT 1
    ) e ORDER BY o."nomeConexao", e."conexaoId"`;
}
