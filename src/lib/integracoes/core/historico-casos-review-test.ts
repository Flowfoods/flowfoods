import type { Prisma } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import {
  avaliacaoDeExemplo, itemDoReciboDoCaso, lerRascunhoDoCaso, lojaDoCasoReview, projetarPoliticaDoRascunho,
  type AlvoCasoReview, type OrigemCasoReview,
} from './caso-review-test';
import { origemDoPeriodoReview, podeVerReviewTest } from './consulta-periodo-review-test';

const idLocal = /^[a-zA-Z0-9_-]{1,128}$/;
const porPagina = 20;
const versoesPorPagina = 10;
type OrigemOficial = Awaited<ReturnType<typeof origemDoPeriodoReview>>;

function filtroDosCasos(lojaId: string, origem: OrigemOficial): Prisma.CasoReviewWhereInput {
  const demonstracao = { origem: 'DEMONSTRACAO' };
  if (!origem) return { lojaId, ...demonstracao };
  return { lojaId, OR: [demonstracao, {
    origem: 'IFOOD_TEST', merchantId: origem.merchantId,
    recibo: { is: { ...origem, cobertura: 'COMPLETA', concluidoEm: { not: null } } },
  }] };
}

function numeroDoExemplo(origem: string, posicao: number): 1 | 2 | null {
  return origem === 'DEMONSTRACAO' && (posicao === 1 || posicao === 2) ? posicao : null;
}

export async function listarHistoricoCasosReviewTest(ctx: ContextoDoParceiro, lojaId: string, depois?: string) {
  if (!podeVerReviewTest(ctx, lojaId) || (depois !== undefined && (typeof depois !== 'string' || !idLocal.test(depois)))) return null;
  return ctx.cliente.transacao(async tx => {
    const loja = await lojaDoCasoReview(tx, lojaId);
    if (!loja) return null;
    const filtro = filtroDosCasos(lojaId, await origemDoPeriodoReview(tx, lojaId));
    const cursor = depois && await tx.casoReview.findFirst({ where: { ...filtro, id: depois }, select: { id: true, criadoEm: true } });
    if (depois && !cursor) return null;
    const where = cursor ? { AND: [filtro, { OR: [
      { criadoEm: { lt: cursor.criadoEm } }, { criadoEm: cursor.criadoEm, id: { lt: cursor.id } },
    ] }] } : filtro;
    const casos = await tx.casoReview.findMany({ where, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], take: porPagina + 1,
      select: { id: true, origem: true, item: true, criadoEm: true, responsavelNome: true, sugestao: { select: { revisaoAtual: true, estado: true } } },
    });
    const itens = casos.slice(0, porPagina).map(c => ({
      id: c.id, origem: c.origem as OrigemCasoReview, exemplo: numeroDoExemplo(c.origem, c.item), criadoEm: c.criadoEm,
      responsavel: c.responsavelNome, revisao: c.sugestao.revisaoAtual, estadoRascunho: c.sugestao.estado as 'RASCUNHO' | 'APROVADA',
    }));
    return { lojaNome: loja.nome, itens, proximo: casos.length > porPagina ? itens[porPagina - 1].id : null };
  }, { repetivel: true, relatorio: {} });
}

async function alvoNoUltimoRecibo(tx: ClienteDoParceiro, origem: NonNullable<OrigemOficial>, avaliacaoRef: string): Promise<AlvoCasoReview | null> {
  // Escolher o último antes de verificar cobertura impede reabrir o editor sobre um recibo superado.
  const ultimo = await tx.consultaPeriodoReviewTest.findFirst({ where: origem, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }],
    select: { id: true, cobertura: true, concluidoEm: true },
  });
  if (!ultimo?.concluidoEm || ultimo.cobertura !== 'COMPLETA') return null;
  const [registro] = await tx.sql<{ item: number }>`SELECT i.pos::int AS item FROM "ConsultaPeriodoReviewTest" r,
    LATERAL jsonb_array_elements(r."itensCaixa") WITH ORDINALITY AS i(dado,pos)
    WHERE r."parceiroId"=${tx.parceiroId} AND r."lojaId"=${origem.lojaId} AND r.id=${ultimo.id}
      AND i.dado->>'avaliacaoId'=${avaliacaoRef} LIMIT 1`;
  return registro ? { lojaId: origem.lojaId, recibo: ultimo.id, item: registro.item } : null;
}

async function lerVersoesDoRascunho(tx: ClienteDoParceiro, sugestaoId: string, antesDe?: number) {
  const revisoes = await tx.reviewSugestaoRevisao.findMany({
    where: { sugestaoId, numero: antesDe === undefined ? undefined : { lt: antesDe } },
    orderBy: { numero: 'desc' }, take: versoesPorPagina + 1,
    select: {
      numero: true, texto: true, editorNome: true, criadoEm: true, politicaSnapshot: true,
      aprovacoes: { take: 1, select: { aprovadorNome: true, criadoEm: true } },
    },
  });
  const itens = revisoes.slice(0, versoesPorPagina).map(revisao => {
    const [aprovacao] = revisao.aprovacoes;
    return {
      revisao: revisao.numero, texto: revisao.texto, editadoPor: revisao.editorNome, criadoEm: revisao.criadoEm,
      politica: projetarPoliticaDoRascunho(revisao.politicaSnapshot),
      aprovacao: aprovacao ? { revisadoPor: aprovacao.aprovadorNome, aprovadaEm: aprovacao.criadoEm } : null,
    };
  });
  return { itens, proximaAntesDe: revisoes.length > versoesPorPagina ? itens[versoesPorPagina - 1].revisao : null };
}

export async function lerHistoricoCasoReviewTest(ctx: ContextoDoParceiro, lojaId: string, casoId: string, versoes?: { antesDe?: number }) {
  if (!podeVerReviewTest(ctx, lojaId) || typeof casoId !== 'string' || !idLocal.test(casoId)) return null;
  const antesDe = versoes?.antesDe;
  if (antesDe !== undefined && (!Number.isSafeInteger(antesDe) || antesDe <= 1 || antesDe > 2147483647)) return null;
  return ctx.cliente.transacao(async tx => {
    const loja = await lojaDoCasoReview(tx, lojaId);
    if (!loja) return null;
    const origem = await origemDoPeriodoReview(tx, lojaId);
    const c = await tx.casoReview.findFirst({ where: { ...filtroDosCasos(lojaId, origem), id: casoId },
      select: { id: true, origem: true, item: true, sugestaoId: true, avaliacaoRef: true, criadoEm: true, responsavelNome: true,
        recibo: { select: { id: true, de: true, ate: true, concluidoEm: true } } },
    });
    if (!c) return null;
    const editorial = await lerRascunhoDoCaso(tx, c.sugestaoId);
    if (!editorial || (antesDe !== undefined && antesDe > editorial.rascunho.revisao)) return null;
    const exemplo = numeroDoExemplo(c.origem, c.item);
    const base = { id: c.id, origem: c.origem as OrigemCasoReview, exemplo, lojaNome: loja.nome, criadoEm: c.criadoEm,
      responsavel: c.responsavelNome, rascunho: editorial.rascunho,
      versoes: versoes ? await lerVersoesDoRascunho(tx, c.sugestaoId, antesDe) : null };
    if (exemplo) return { ...base, avaliacao: avaliacaoDeExemplo(exemplo), reciboDaAbertura: null, alvoAtual: { lojaId, exemplo } };
    if (!origem || c.origem !== 'IFOOD_TEST' || !c.recibo?.concluidoEm) return null;
    const item = await itemDoReciboDoCaso(tx, lojaId, c.recibo.id, c.item);
    if (!item || item.avaliacaoRef !== c.avaliacaoRef) return null;
    return { ...base, avaliacao: item.avaliacao, reciboDaAbertura: {
      de: c.recibo.de.toISOString().slice(0, 10), ate: c.recibo.ate.toISOString().slice(0, 10), concluidoEm: c.recibo.concluidoEm,
    }, alvoAtual: await alvoNoUltimoRecibo(tx, origem, c.avaliacaoRef) };
  }, { repetivel: true, relatorio: {} });
}
