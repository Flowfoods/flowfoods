import type { ConsultaPeriodoReviewTest } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { diaDoPainelValido } from '../ifood/painel-campos';
import { resolverReviewPoliticaNaTransacao } from '../ifood/review-politica';
import { itensDaPaginaCaixaReviewTest, TAMANHO_PAGINA_CAIXA_REVIEW, type ItemDaCaixaReviewTest } from './caixa-review-campos';

type Origem = Pick<ConsultaPeriodoReviewTest, 'lojaId' | 'conexaoId' | 'appId' | 'moduloId' | 'merchantId' | 'marcaId'>;
export type ReciboPeriodoReviewTest = Pick<ConsultaPeriodoReviewTest, 'id' | 'estado' | 'solicitadoEm' | 'concluidoEm' | 'paginas' |
  'total' | 'semNota' | 'httpLista' | 'httpResumo' | 'totalResumo' | 'validasResumo' | 'notaResumo' | 'motivo' | 'fimApi' | 'retomarEm' | 'httpMerchant'> & {
    de: string; ate: string; distribuicao: number[] | null; cobertura: 'COMPLETA' | 'PARCIAL' | null;
  };
const idInterno = /^[A-Za-z0-9_-]{1,128}$/;
// Só para fechar o recibo. Sem posse, aguarda a transação de reserva. Com posse, inclui
// o transporte em curso (até 20 s). O prazo para iniciar chamadas continua em 90 s.
export const margemReview = { reserva: 5, comPosse: 25, aposEnvio: 90 + 25 } as const;
type NavegacaoCaixa = { pagina?: string; recibo?: string };
export type CaixaDoPeriodoReviewTest = {
  reciboId: string; de: string; ate: string; fimApi: string; concluidoEm: Date;
  itens: ItemDaCaixaReviewTest[]; pagina: number; paginas: number; total: number;
};
type PoliticaOficial = { estado: 'ORIGEM_INDISPONIVEL' } | { estado: 'AUSENTE' } | {
  estado: 'CONFIGURADA'; origem: 'LOJA' | 'PARCEIRO'; numero: number; limiteEditorial: number;
};

export function podeVerReviewTest(ctx: ContextoDoParceiro, lojaId: string) {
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

/** Consultas, casos e operações da mesma loja entram um por vez. */
export async function travarReviewDaLoja(tx: ClienteDoParceiro, lojaId: string) {
  const chave = JSON.stringify(['consulta-review-test', tx.parceiroId, lojaId]);
  await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave},0))::text`;
}

/** O prazo pedido pelo iFood vale para o aplicativo e a loja, venha ele de uma consulta ou de uma operação manual. */
export async function prazoAtivoDaOrigem(tx: ClienteDoParceiro, origem: Origem) {
  const [registro] = await tx.sql<{ prazo: Date | null }>`SELECT greatest(max(r."retomarEm"),max(o."retomarEm")) AS prazo
    FROM "ConsultaPeriodoReviewTest" r LEFT JOIN "OperacaoReviewTest" o
      ON o."parceiroId"=r."parceiroId" AND o."reciboId"=r.id AND o."retomarEm">clock_timestamp()
    WHERE r."parceiroId"=${tx.parceiroId} AND r."appId"=${origem.appId} AND r."merchantId"=${origem.merchantId}
      AND (r."retomarEm">clock_timestamp() OR o.id IS NOT NULL)`;
  return registro.prazo;
}

async function lerCaixaDoRecibo(tx: ClienteDoParceiro, recibo: ReciboPeriodoReviewTest | null, navegacao: NavegacaoCaixa):
  Promise<CaixaDoPeriodoReviewTest | null> {
  if (!recibo || recibo.cobertura !== 'COMPLETA' || !recibo.concluidoEm || recibo.total === null) return null;
  const paginas = Math.ceil(recibo.total / TAMANHO_PAGINA_CAIXA_REVIEW);
  const solicitada = navegacao.recibo === recibo.id && /^[1-9]\d?$/.test(navegacao.pagina ?? '') ? Number(navegacao.pagina) : 1;
  const pagina = Math.max(1, Math.min(paginas, solicitada));
  const primeira = (pagina - 1) * TAMANHO_PAGINA_CAIXA_REVIEW + 1;
  // Somente a página do recibo já autorizado; o identificador do provedor permanece no banco.
  const [registro] = await tx.sql<{ itens: unknown }>`SELECT (
    SELECT COALESCE(jsonb_agg(i.item - 'avaliacaoId' ORDER BY i.pos), '[]'::jsonb)
    FROM jsonb_array_elements(r."itensCaixa") WITH ORDINALITY AS i(item,pos)
    WHERE i.pos BETWEEN ${primeira} AND ${primeira + TAMANHO_PAGINA_CAIXA_REVIEW - 1}
  ) AS itens FROM "ConsultaPeriodoReviewTest" r WHERE r."parceiroId"=${tx.parceiroId} AND r.id=${recibo.id} AND r."itensCaixa" IS NOT NULL`;
  if (!registro) return null;
  return {
    reciboId: recibo.id, de: recibo.de, ate: recibo.ate, fimApi: recibo.fimApi, concluidoEm: recibo.concluidoEm,
    itens: itensDaPaginaCaixaReviewTest.parse(registro.itens), pagina, paginas, total: recibo.total,
  };
}

export async function lerConsultaPeriodoReviewTest(ctx: ContextoDoParceiro, lojaId: string, navegacao: NavegacaoCaixa = {}):
  Promise<{ origemDisponivel: boolean; politicaOficial: PoliticaOficial; recibo: ReciboPeriodoReviewTest | null;
    prazoAtivo: Date | null; caixa: CaixaDoPeriodoReviewTest | null } | null> {
  if (!podeVerReviewTest(ctx, lojaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const origem = await origemDoPeriodoReview(tx, lojaId);
    if (!origem) return { origemDisponivel: false, politicaOficial: { estado: 'ORIGEM_INDISPONIVEL' }, recibo: null, prazoAtivo: null, caixa: null };
    const politica = await resolverReviewPoliticaNaTransacao(tx, lojaId);
    const politicaOficial: PoliticaOficial = politica ? {
      estado: 'CONFIGURADA', origem: politica.origem, numero: politica.numero, limiteEditorial: politica.conteudo.limiteEditorial,
    } : { estado: 'AUSENTE' };
    const r = await tx.consultaPeriodoReviewTest.findFirst({
      where: origem, select: campos,
      orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }]
    });
    const recibo: ReciboPeriodoReviewTest | null = r && {
      ...r, de: r.de.toISOString().slice(0, 10), ate: r.ate.toISOString().slice(0, 10),
      distribuicao: r.distribuicao.length === 5 ? r.distribuicao : null, cobertura: r.cobertura as ReciboPeriodoReviewTest['cobertura'],
    };
    return { origemDisponivel: true, politicaOficial, recibo, prazoAtivo: await prazoAtivoDaOrigem(tx, origem), caixa: await lerCaixaDoRecibo(tx, recibo, navegacao) };
  }, { repetivel: true, relatorio: {} });
}

type Pedido = { ok: true } | { ok: false; mensagem: string };
const inacessivel: Pedido = { ok: false, mensagem: 'A loja precisa de uma origem de Avaliações TEST autorizada.' };
export async function solicitarConsultaPeriodoReviewTest(ctx: ContextoDoParceiro,
  entrada: { lojaId: string; de: string; ate: string; anterior: string | null }): Promise<Pedido> {
  const { lojaId, de, ate, anterior } = entrada;
  if (!podeVerReviewTest(ctx, lojaId) || !ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura ||
    !ctx.sessao.userId.trim() || ctx.sessao.userId.length > 128 || (anterior !== null && !idInterno.test(anterior))) return inacessivel;
  const dataInvalida: Pedido = { ok: false, mensagem: 'Informe um período válido até hoje no horário de Brasília.' };
  if (!diaDoPainelValido(de) || !diaDoPainelValido(ate) || de > ate) return dataInvalida;
  try {
    return await ctx.cliente.transacao(async tx => {
      await travarReviewDaLoja(tx, lojaId);
      const origem = await origemDoPeriodoReview(tx, lojaId, true);
      if (!origem) return inacessivel;
      if (await prazoAtivoDaOrigem(tx, origem)) return { ok: false, mensagem: 'Aguarde o prazo de retomada informado pelo iFood antes de consultar novamente.' };
      // Antes do POST uma nova consulta ainda pode invalidar a aprovação. Depois da reserva
      // preserve o recibo de origem até o worker fechar as releituras e registrar um eventual 429.
      const [envio] = await tx.sql`SELECT id FROM "OperacaoReviewTest"
        WHERE "parceiroId"=${tx.parceiroId} AND "lojaId"=${lojaId} AND situacao='ENVIANDO'
          AND "enviadoEm">clock_timestamp()-${margemReview.aposEnvio}*interval '1 second' LIMIT 1`;
      if (envio) return { ok: false, mensagem: 'Aguarde a conferência da resposta desta loja antes de consultar novamente.' };
      const ultimo = await tx.consultaPeriodoReviewTest.findFirst({ where: { lojaId }, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }],
        select: { lojaId: true, conexaoId: true, appId: true, moduloId: true, merchantId: true, marcaId: true, estado: true, de: true, ate: true },
      });
      if (ultimo && (ultimo.estado === 'PENDENTE' || ultimo.estado === 'EM_EXECUCAO')) {
        if (mesmaOrigemReview(origem, ultimo) && ultimo.de.toISOString().slice(0, 10) === de && ultimo.ate.toISOString().slice(0, 10) === ate) return { ok: true };
        return { ok: false, mensagem: 'Já há outra consulta em andamento para esta loja.' };
      }
      const recente = await tx.consultaPeriodoReviewTest.findFirst({ where: origem, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], select: { id: true } });
      if ((recente?.id ?? null) !== anterior) return { ok: false, mensagem: 'Atualize a página para conferir a última consulta da loja.' };
      // A API filtra createdAt em UTC. Datas civis anteriores respeitam inclusive o horário de verão histórico.
      const [limites] = await tx.sql<{ inicioApi: string; fimApi: string; solicitadoEm: Date }>`WITH horario AS (SELECT clock_timestamp() AS agora)
        SELECT agora AT TIME ZONE 'UTC' AS "solicitadoEm",
          to_char((${de}::date::timestamp AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "inicioApi",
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
