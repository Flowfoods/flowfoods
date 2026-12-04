import type { ConsultaPeriodoReviewTest } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { diaDoPainelValido } from '../ifood/painel-campos';

type Origem = Pick<ConsultaPeriodoReviewTest, 'lojaId' | 'conexaoId' | 'appId' | 'moduloId' | 'merchantId' | 'marcaId'>;
export type ReciboPeriodoReviewTest = Pick<ConsultaPeriodoReviewTest, 'id' | 'estado' | 'solicitadoEm' | 'concluidoEm' | 'paginas' |
  'total' | 'semNota' | 'httpLista' | 'httpResumo' | 'totalResumo' | 'validasResumo' | 'notaResumo' | 'motivo' | 'fimApi' | 'retomarEm' | 'httpMerchant'> & {
    de: string; ate: string; distribuicao: number[] | null; cobertura: 'COMPLETA' | 'PARCIAL' | null;
  };
const idInterno = /^[A-Za-z0-9_-]{1,128}$/;

function autorizado(ctx: ContextoDoParceiro, lojaId: string) {
  return typeof lojaId === 'string' && idInterno.test(lojaId) && ctx.alcance.nivel === 'FLOWFOODS' &&
    ctx.parceiro.id === ctx.cliente.parceiroId && ctx.parceiro.status === 'ATIVO' && ctx.parceiro.homologacaoDeIntegracao &&
    pode(ctx.alcance, 'integracao.ver', { lojaId });
}

export async function origemDoPeriodoReview(tx: ClienteDoParceiro, lojaId: string, bloquear = false) {
  const origens = await tx.sql<Origem>`SELECT * FROM erp_origens_review_test(${lojaId},${bloquear})`;
  return origens.length === 1 ? origens[0] : null;
}

export function mesmaOrigemReview(a: Origem | null, b: Origem) {
  return a !== null && a.lojaId === b.lojaId && a.conexaoId === b.conexaoId && a.appId === b.appId &&
    a.moduloId === b.moduloId && a.merchantId === b.merchantId && a.marcaId === b.marcaId;
}

const campos = {
  id: true, de: true, ate: true, fimApi: true, estado: true, solicitadoEm: true, concluidoEm: true,
  cobertura: true, paginas: true, total: true, distribuicao: true, semNota: true, httpLista: true, httpResumo: true,
  totalResumo: true, validasResumo: true, notaResumo: true, motivo: true, retomarEm: true, httpMerchant: true
} as const;

async function prazoAtivoDaOrigem(tx: ClienteDoParceiro, origem: Origem) {
  const [registro] = await tx.sql<{ prazo: Date | null }>`SELECT max("retomarEm") AS prazo FROM "ConsultaPeriodoReviewTest"
    WHERE "parceiroId"=${tx.parceiroId} AND "appId"=${origem.appId} AND "merchantId"=${origem.merchantId}
      AND "retomarEm">clock_timestamp()`;
  return registro.prazo;
}

export async function lerConsultaPeriodoReviewTest(ctx: ContextoDoParceiro, lojaId: string):
  Promise<{ origemDisponivel: boolean; recibo: ReciboPeriodoReviewTest | null; prazoAtivo: Date | null } | null> {
  if (!autorizado(ctx, lojaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const origem = await origemDoPeriodoReview(tx, lojaId);
    if (!origem) return { origemDisponivel: false, recibo: null, prazoAtivo: null };
    const r = await tx.consultaPeriodoReviewTest.findFirst({
      where: origem, select: campos,
      orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }]
    });
    return {
      origemDisponivel: true, prazoAtivo: await prazoAtivoDaOrigem(tx, origem), recibo: r ? {
        ...r, de: r.de.toISOString().slice(0, 10), ate: r.ate.toISOString().slice(0, 10),
        distribuicao: r.distribuicao.length === 5 ? r.distribuicao : null, cobertura: r.cobertura as ReciboPeriodoReviewTest['cobertura']
      } : null
    };
  }, { repetivel: true, relatorio: {} });
}

type Pedido = { ok: true } | { ok: false; mensagem: string };
const inacessivel: Pedido = { ok: false, mensagem: 'A loja precisa de uma origem de Avaliações TEST autorizada.' };
export async function solicitarConsultaPeriodoReviewTest(ctx: ContextoDoParceiro,
  entrada: { lojaId: string; de: string; ate: string; anterior: string | null }): Promise<Pedido> {
  const { lojaId, de, ate, anterior } = entrada;
  if (!autorizado(ctx, lojaId) || !ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura ||
    !ctx.sessao.userId.trim() || ctx.sessao.userId.length > 128 || (anterior !== null && !idInterno.test(anterior))) return inacessivel;
  const dataInvalida: Pedido = { ok: false, mensagem: 'Informe um período válido até hoje no horário de Brasília.' };
  if (!diaDoPainelValido(de) || !diaDoPainelValido(ate) || de > ate) return dataInvalida;
  try {
    return await ctx.cliente.transacao(async tx => {
      const chave = JSON.stringify(['consulta-review-test', tx.parceiroId, lojaId]);
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave},0))::text`;
      const origem = await origemDoPeriodoReview(tx, lojaId, true);
      if (!origem) return inacessivel;
      if (await prazoAtivoDaOrigem(tx, origem)) return { ok: false, mensagem: 'Aguarde o prazo de retomada informado pelo iFood antes de consultar novamente.' };
      const ultimo = await tx.consultaPeriodoReviewTest.findFirst({ where: { lojaId }, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }] });
      if (ultimo && (ultimo.estado === 'PENDENTE' || ultimo.estado === 'EM_EXECUCAO')) {
        if (mesmaOrigemReview(origem, ultimo) && ultimo.de.toISOString().slice(0, 10) === de && ultimo.ate.toISOString().slice(0, 10) === ate) return { ok: true };
        return { ok: false, mensagem: 'Já há outra consulta em andamento para esta loja.' };
      }
      const recente = await tx.consultaPeriodoReviewTest.findFirst({ where: origem, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], select: { id: true } });
      if ((recente?.id ?? null) !== anterior) return { ok: false, mensagem: 'Atualize a página para conferir a última consulta da loja.' };
      // A API filtra createdAt em UTC. Datas civis anteriores respeitam inclusive o horário de verão histórico.
      const [limites] = await tx.sql<{ inicioApi: string; fimApi: string }>`WITH horario AS (SELECT clock_timestamp() AS agora)
        SELECT to_char((${de}::date::timestamp AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "inicioApi",
          CASE WHEN ${ate}::date=(agora AT TIME ZONE 'America/Sao_Paulo')::date
            THEN to_char(agora AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
            ELSE to_char((((${ate}::date+1)::timestamp AT TIME ZONE 'America/Sao_Paulo') - interval '1 second') AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS".999999999Z"') END AS "fimApi"
        FROM horario WHERE ${ate}::date<=(agora AT TIME ZONE 'America/Sao_Paulo')::date`;
      if (!limites) return dataInvalida;
      await tx.consultaPeriodoReviewTest.create({
        data: {
          parceiroId: tx.parceiroId, ...origem, ...limites,
          de: new Date(de), ate: new Date(ate), usuarioId: ctx.sessao.userId
        }
      });
      return { ok: true };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || erro instanceof ErroDeTenant) return inacessivel;
    throw erro;
  }
}
