/**
 * Tentativas da coleta Financial mensal pelo worker (rotina de 10/12/2026). Até aqui, recusa e leitura inconclusiva
 * ficavam só no log do worker: a mesa de fechamento não distinguia "não rodou" de "rodou e o iFood não devolveu
 * eventos". Cada tentativa agora deixa uma linha só de inclusão, com o resultado em código e a contagem de eventos.
 *
 * - Nada de valores, token, resposta do iFood ou texto de erro: só estado, motivo, código HTTP e contagem.
 * - Gravar a tentativa é acessório: se falhar, a coleta segue e o motivo continua no log.
 * - A mesa mostra a última tentativa de cada conexão da loja na competência, com a mesma permissão das leituras
 *   (Integração e Faturamento da loja).
 */
import type { PrismaClient } from '@prisma/client';
import { pode, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { MAX_EVENTOS_PRODUCAO } from '../ifood/financial-v3-consultas';
import type { conferirFinancialProducao } from '../ifood/leitura-financial-producao';
import { diaDoPainelValido } from '../ifood/painel-campos';
import { ehDiagnosticoDoColetor } from './diagnostico-coletor';

export type EstadoTentativaFinancial = 'COLETADA' | 'RECUSADA' | 'INCONCLUSIVA';

export interface ResumoTentativaFinancial {
  estado: EstadoTentativaFinancial;
  motivo: string | null;
  http: number | null;
  eventos: number | null;
  pendencias: string[];
}

type Resultado = Awaited<ReturnType<typeof conferirFinancialProducao>>;

/** Quando a própria leitura estoura, sem resultado: fica registrada como inconclusiva. */
export const FALHA_INTERNA: ResumoTentativaFinancial = {
  estado: 'INCONCLUSIVA', motivo: 'falha-interna', http: null, eventos: null, pendencias: [],
};

const MOTIVO = /^[a-z][a-z0-9-]{0,59}$/;
const PENDENCIA = /^[A-Z][A-Z_]{0,59}$/;
const http = (valor: unknown) => (Number.isInteger(valor) && (valor as number) >= 100 && (valor as number) <= 599 ? valor as number : null);
const eventos = (valor: unknown) => (Number.isInteger(valor) && (valor as number) >= 0 && (valor as number) <= MAX_EVENTOS_PRODUCAO ? valor as number : null);

/** O que se guarda do resultado da leitura: estado, motivo em código, código HTTP e contagem. Nunca valores. */
export function resumirTentativaFinancial({ codigo, recibo }: Resultado): ResumoTentativaFinancial {
  if (codigo === 0) {
    const contagem = 'eventos' in recibo ? eventos(recibo.eventos) : null;
    // Recibo confirmado sempre traz eventos; sem contagem válida, a tentativa não é contada como coletada.
    if (contagem !== null && contagem >= 1) return { estado: 'COLETADA', motivo: null, http: null, eventos: contagem, pendencias: [] };
    return { ...FALHA_INTERNA, motivo: 'recibo-sem-contagem' };
  }
  if ('motivo' in recibo) {
    const motivo = typeof recibo.motivo === 'string' && MOTIVO.test(recibo.motivo) ? recibo.motivo : 'motivo-desconhecido';
    const estado = recibo.estado === 'RECUSADA' ? 'RECUSADA' : 'INCONCLUSIVA';
    return { estado, motivo, http: http(recibo.http), eventos: null, pendencias: [] };
  }
  const pendencias = [...new Set(recibo.pendencias)].filter(p => PENDENCIA.test(p)).slice(0, 8);
  return {
    estado: 'INCONCLUSIVA', motivo: pendencias.length ? null : 'leitura-inconclusiva', http: null,
    eventos: eventos(recibo.eventos), pendencias,
  };
}

/** Grava a tentativa no parceiro da conexão. `false` quando a conexão não é do parceiro. */
export async function registrarTentativaFinancial(
  entrada: { parceiroId: string; conexaoId: string; competencia: string }, resumo: ResumoTentativaFinancial, banco?: PrismaClient,
): Promise<boolean> {
  return doParceiro(entrada.parceiroId, banco).transacao(async tx => {
    const conexao = await tx.integracaoConexao.findFirst({
      where: { parceiroId: entrada.parceiroId, id: entrada.conexaoId }, select: { lojaId: true },
    });
    if (!conexao) return false;
    await tx.integracaoTentativaFinancial.create({ data: {
      parceiroId: entrada.parceiroId, lojaId: conexao.lojaId, conexaoId: entrada.conexaoId, competencia: entrada.competencia,
      estado: resumo.estado, motivo: resumo.motivo, http: resumo.http, eventos: resumo.eventos, pendencias: resumo.pendencias,
    } });
    return true;
  });
}

export interface TentativaFinancial extends ResumoTentativaFinancial {
  conexaoId: string; nomeConexao: string; nomeMarca: string | null; tentadaEm: Date;
}

/** A última tentativa de cada conexão iFood de produção da loja na competência (só as que têm tentativa). */
export async function listarUltimasTentativasFinancial(tx: ClienteDoParceiro, alcance: Alcance, filtro: {
  lojaId: string; ambiente: 'TEST' | 'PRODUCAO'; competencia: string; conexaoId?: string;
}): Promise<TentativaFinancial[]> {
  const { lojaId, ambiente, competencia, conexaoId } = filtro;
  if (ambiente !== 'PRODUCAO' || !lojaId || !diaDoPainelValido(competencia + '-01') ||
      !pode(alcance, 'integracao.ver', { lojaId }) || !pode(alcance, 'faturamento.ver', { lojaId })) return [];
  const tentativas = await tx.sql<TentativaFinancial>`SELECT c.id AS "conexaoId", c."nomeExterno" AS "nomeConexao", m.nome AS "nomeMarca",
    t.estado, t.motivo, t.http, t.eventos, t.pendencias, t."tentadaEm"
    FROM "IntegracaoConexao" c
    LEFT JOIN "Marca" m ON m."parceiroId"=c."parceiroId" AND m.id=c."marcaId"
    CROSS JOIN LATERAL (
      SELECT t.* FROM "IntegracaoTentativaFinancial" t
      WHERE t."parceiroId"=c."parceiroId" AND t."lojaId"=c."lojaId" AND t."conexaoId"=c.id AND t.competencia=${competencia}
      ORDER BY t."tentadaEm" DESC, t.id DESC LIMIT 1
    ) t
    WHERE c."parceiroId"=${tx.parceiroId} AND c."lojaId"=${lojaId} AND c.provedor='IFOOD' AND c.ambiente='PRODUCAO'
      AND (${conexaoId ?? null}::text IS NULL OR c.id=${conexaoId ?? null})
    ORDER BY c."nomeExterno", c.id`;
  // A configuração é da FlowFoods. O parceiro vê a tentativa, sem receber o diagnóstico técnico.
  if (alcance.nivel === 'FLOWFOODS') return tentativas;
  return tentativas.map(t => ehDiagnosticoDoColetor(t.motivo) ? { ...t, motivo: 'configuracao-do-coletor' } : t);
}
