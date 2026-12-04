import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import { origemDoPeriodoReview, podeVerReviewTest } from './consulta-periodo-review-test';
import { aprovarReviewFila, ConflitoReviewFila, gravarReviewFila } from '../ifood/review-fila';
import { resolverReviewPoliticaNaTransacao, versionarReviewPolitica } from '../ifood/review-politica';
import { guidReview } from '../ifood/review-leitura';
import { itemDaCaixaReviewTest, type ItemDaCaixaReviewTest } from './caixa-review-campos';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const alvoSchema = z.union([
  z.strictObject({ lojaId: id, recibo: id, item: z.int().min(1).max(1000) }),
  z.strictObject({ lojaId: id, exemplo: z.union([z.literal(1), z.literal(2)]) }),
]);
export type AlvoCasoReview = z.infer<typeof alvoSchema>;
export type OrigemCasoReview = 'IFOOD_TEST' | 'DEMONSTRACAO';
type Origem = OrigemCasoReview;
type Selecionada = { lojaNome: string; origem: Origem; merchantId: string; avaliacaoRef: string; avaliacao: ItemDaCaixaReviewTest };
const politicaDaRevisao = z.object({ numero: z.int().positive(), conteudo: z.object({
  tom: z.string(), assinatura: z.string(), limiteEditorial: z.int().positive(), restricoes: z.array(z.string()),
}) });
export function projetarPoliticaDoRascunho(versao: unknown) {
  const p = politicaDaRevisao.parse(versao);
  return { numero: p.numero, ...p.conteudo };
}
type Politica = ReturnType<typeof projetarPoliticaDoRascunho>;
export type PainelCasoReview = {
  origem: Origem; lojaNome: string; avaliacao: ItemDaCaixaReviewTest; politica: Politica | null;
  caso: { id: string; criadoEm: Date; responsavel: string; estado: 'NOVO';
    rascunho: { texto: string; revisao: number; estado: 'RASCUNHO' | 'APROVADA'; editadoPor: string; revisadoPor: string | null; politica: Politica; fatosAtuais: boolean } } | null;
};
type Resultado = { ok: true } | { ok: false; mensagem: string };
const indisponivel: Resultado = { ok: false, mensagem: 'A avaliação está indisponível para esta loja e origem.' };
const politicaDemo = {
  tom: 'Cordial e objetivo', assinatura: '', exemplos: [] as string[],
  restricoes: ['Não inventar fatos sobre a compra nem prometer benefícios.'], limiteEditorial: 500,
};
const exemplos: readonly ItemDaCaixaReviewTest[] = [
  { criadaEm: '2026-12-01T15:00:00.000000000Z', nota: 2, status: 'NOT_REPLIED', temRespostaDaLoja: false, visibilidade: 'PRIVATE', versao: 'V2' },
  { criadaEm: '2026-12-02T17:00:00.000000000Z', nota: 5, status: 'PUBLISHED', temRespostaDaLoja: false, visibilidade: 'PUBLIC', versao: 'V2' },
];

function permite(ctx: ContextoDoParceiro, alvo: AlvoCasoReview) {
  return alvoSchema.safeParse(alvo).success && podeVerReviewTest(ctx, alvo.lojaId);
}

export function avaliacaoDeExemplo(numero: 1 | 2) { return exemplos[numero - 1]; }

export async function lojaDoCasoReview(tx: ClienteDoParceiro, lojaId: string, bloquear = false) {
  const [loja] = await tx.sql<{ nome: string }>`SELECT nome FROM erp_loja_caso_review(${lojaId},${bloquear})`;
  return loja ?? null;
}

export async function itemDoReciboDoCaso(tx: ClienteDoParceiro, lojaId: string, recibo: string, posicao: number) {
  const [linha] = await tx.sql<{ ref: string; avaliacao: unknown }>`SELECT item->>'avaliacaoId' AS ref,item-'avaliacaoId' AS avaliacao
    FROM "ConsultaPeriodoReviewTest" r CROSS JOIN LATERAL (SELECT r."itensCaixa"->(${posicao}::integer-1) AS item) i
    WHERE r."parceiroId"=${tx.parceiroId} AND r."lojaId"=${lojaId} AND r.id=${recibo} AND r.cobertura='COMPLETA' AND r."concluidoEm" IS NOT NULL AND item IS NOT NULL`;
  if (!linha) return null;
  const referencia = guidReview.safeParse(linha.ref);
  if (!referencia.success) return null;
  const item = itemDaCaixaReviewTest.safeParse(linha.avaliacao);
  return item.success ? { avaliacaoRef: referencia.data, avaliacao: item.data } : null;
}

async function selecionar(tx: ClienteDoParceiro, alvo: AlvoCasoReview, bloquear: boolean): Promise<Selecionada | null> {
  const loja = await lojaDoCasoReview(tx, alvo.lojaId, bloquear);
  if (!loja) return null;
  if ('exemplo' in alvo) return { lojaNome: loja.nome, origem: 'DEMONSTRACAO', merchantId: '', avaliacaoRef: String(alvo.exemplo), avaliacao: avaliacaoDeExemplo(alvo.exemplo) };
  const origem = await origemDoPeriodoReview(tx, alvo.lojaId, bloquear);
  if (!origem) return null;
  const recente = await tx.consultaPeriodoReviewTest.findFirst({ where: origem, select: { id: true }, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }] });
  if (recente?.id !== alvo.recibo) return null;
  const item = await itemDoReciboDoCaso(tx, alvo.lojaId, alvo.recibo, alvo.item);
  return item && { ...item, lojaNome: loja.nome, origem: 'IFOOD_TEST', merchantId: origem.merchantId };
}

function identidade(lojaId: string, a: Selecionada) {
  return { lojaId, origem: a.origem, merchantId: a.merchantId, avaliacaoRef: a.avaliacaoRef };
}

function versaoDosFatos(a: ItemDaCaixaReviewTest) {
  const fatos = [a.criadaEm, a.nota, a.status, a.versao, a.visibilidade, a.temRespostaDaLoja];
  return 'review-v1:' + createHash('sha256').update(JSON.stringify(fatos)).digest('hex');
}

export async function lerRascunhoDoCaso(tx: ClienteDoParceiro, sugestaoId: string) {
  const fila = await tx.reviewSugestao.findFirst({ where: { id: sugestaoId }, select: {
    estado: true, revisaoAtual: true, revisoes: { orderBy: { numero: 'desc' }, take: 1, select: {
      numero: true, texto: true, editorNome: true, fatosVersao: true, politicaSnapshot: true,
      aprovacoes: { select: { aprovadorNome: true }, take: 1 },
    } },
  } });
  const revisao = fila?.revisoes[0];
  if (!fila || !revisao || revisao.numero !== fila.revisaoAtual) return null;
  const estado: 'APROVADA' | 'RASCUNHO' = fila.estado === 'APROVADA' ? 'APROVADA' : 'RASCUNHO';
  return { fatosVersao: revisao.fatosVersao, rascunho: { texto: revisao.texto, revisao: revisao.numero, estado,
    editadoPor: revisao.editorNome, revisadoPor: estado === 'APROVADA' ? revisao.aprovacoes[0]?.aprovadorNome ?? null : null,
    politica: projetarPoliticaDoRascunho(revisao.politicaSnapshot),
  } };
}

export async function lerCasoReviewTest(ctx: ContextoDoParceiro, alvo: AlvoCasoReview): Promise<PainelCasoReview | null> {
  if (!permite(ctx, alvo)) return null;
  return ctx.cliente.transacao(async tx => {
    const a = await selecionar(tx, alvo, false);
    if (!a) return null;
    const demo = a.origem === 'DEMONSTRACAO';
    const p = await resolverReviewPoliticaNaTransacao(tx, alvo.lojaId, demo);
    const vigente = p ?? (demo ? { numero: 1, conteudo: politicaDemo } : null);
    const politica = vigente && projetarPoliticaDoRascunho(vigente);
    const base = { origem: a.origem, lojaNome: a.lojaNome, avaliacao: a.avaliacao, politica };
    const c = await tx.casoReview.findFirst({ where: identidade(alvo.lojaId, a) });
    if (!c) return { ...base, caso: null };
    const editorial = await lerRascunhoDoCaso(tx, c.sugestaoId);
    if (!editorial) return null;
    return { ...base, caso: { id: c.id, criadoEm: c.criadoEm, responsavel: c.responsavelNome, estado: 'NOVO', rascunho: {
      ...editorial.rascunho, fatosAtuais: editorial.fatosVersao === versaoDosFatos(a.avaliacao),
    } } };
  }, { repetivel: true, relatorio: {} });
}

type Acao = { tipo: 'abrir' } | { tipo: 'salvar'; revisao: number; texto: string } | { tipo: 'aprovar'; revisao: number };
async function escrever(ctx: ContextoDoParceiro, alvo: AlvoCasoReview, acao: Acao): Promise<Resultado> {
  if (!permite(ctx, alvo) || !ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura ||
      !ctx.sessao.userId.trim() || !ctx.sessao.autorNome.trim()) return indisponivel;
  if (acao.tipo !== 'abrir' && (!Number.isSafeInteger(acao.revisao) || acao.revisao < 1)) return { ok: false, mensagem: 'Releia a revisão atual.' };
  if (acao.tipo === 'salvar' && (typeof acao.texto !== 'string' || !acao.texto.trim() || acao.texto.length > 10000)) {
    return { ok: false, mensagem: 'Preencha um rascunho de até 10.000 caracteres.' };
  }
  try {
    return await ctx.cliente.transacao(async tx => {
      // A mesma trava da troca de recibo também serializa as aberturas dos dois exemplos e sua política exclusiva.
      const chave = JSON.stringify(['consulta-review-test', tx.parceiroId, alvo.lojaId]);
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave},0))::text`;
      const a = await selecionar(tx, alvo, true);
      if (!a) return indisponivel;
      const where = identidade(alvo.lojaId, a);
      const caso = await tx.casoReview.findFirst({ where });
      if (acao.tipo === 'abrir' && caso) return { ok: true };
      if (acao.tipo !== 'abrir' && !caso) return indisponivel;
      const demo = a.origem === 'DEMONSTRACAO';
      let p = await resolverReviewPoliticaNaTransacao(tx, alvo.lojaId, demo);
      if (!p && demo && acao.tipo === 'abrir') {
        await versionarReviewPolitica(tx, ctx.sessao, { lojaId: alvo.lojaId, versaoEsperada: 0, conteudo: politicaDemo, motivo: 'Política exclusiva dos exemplos de Voz do Cliente.' }, true);
        p = await resolverReviewPoliticaNaTransacao(tx, alvo.lojaId, true);
      }
      if (!p) return { ok: false, mensagem: 'Cadastre a política editorial para a loja ou o parceiro antes de preparar o rascunho.' };
      const casoId = caso?.id ?? randomUUID();
      const editorial = { lojaId: alvo.lojaId, avaliacaoLocalId: casoId };
      const fatosVersao = versaoDosFatos(a.avaliacao);
      if (acao.tipo === 'aprovar') {
        const revisao = await tx.reviewSugestaoRevisao.findFirst({ where: { sugestaoId: caso!.sugestaoId, numero: acao.revisao }, select: { fatosVersao: true } });
        if (!revisao) throw new ConflitoReviewFila();
        if (revisao.fatosVersao !== fatosVersao) return { ok: false, mensagem: 'Os fatos da avaliação mudaram. Salve uma nova revisão antes de aprovar.' };
        await aprovarReviewFila(tx, ctx.sessao, { ...editorial, revisaoEsperada: acao.revisao, motivo: 'Revisão humana do rascunho de Voz do Cliente.' }, a.origem);
        return { ok: true };
      }
      const nota = a.avaliacao.nota;
      const agradecimento = nota === null ? 'Agradecemos a sua avaliação.' : `Agradecemos pela sua avaliação de ${nota} ${nota === 1 ? 'estrela' : 'estrelas'}.`;
      const texto = acao.tipo === 'salvar' ? acao.texto : [agradecimento, p.conteudo.assinatura].filter(Boolean).join('\n');
      const fila = await gravarReviewFila(tx, ctx.sessao, { ...editorial, texto,
        fatos: { versao: fatosVersao, comentario: '' },
        revisaoEsperada: acao.tipo === 'abrir' ? 0 : acao.revisao, visibilidade: a.avaliacao.visibilidade === 'PUBLIC' ? 'PUBLICA' : 'PRIVADA',
        motivo: acao.tipo === 'abrir' ? 'Abertura de caso e preparação de rascunho.' : 'Edição humana do rascunho de Voz do Cliente.',
      }, a.origem);
      if (acao.tipo === 'abrir') {
        if (!fila) throw new Error('A revisão editorial não foi gravada.');
        await tx.casoReview.create({ data: { id: casoId, parceiroId: tx.parceiroId, ...where, reciboId: 'recibo' in alvo ? alvo.recibo : null,
          item: 'item' in alvo ? alvo.item : alvo.exemplo, sugestaoId: fila.id, responsavelId: ctx.sessao.userId, responsavelNome: ctx.sessao.autorNome } });
      }
      return { ok: true };
    });
  } catch (erro) {
    if (erro instanceof ConflitoReviewFila) return { ok: false, mensagem: 'A revisão mudou. Atualize a página antes de continuar.' };
    if (erro instanceof Error && erro.message.startsWith('Texto excede o limite editorial')) return { ok: false, mensagem: erro.message };
    throw erro;
  }
}

export const abrirCasoReviewTest = (ctx: ContextoDoParceiro, alvo: AlvoCasoReview) => escrever(ctx, alvo, { tipo: 'abrir' });
export const salvarRascunhoCasoReviewTest = (ctx: ContextoDoParceiro, alvo: AlvoCasoReview, e: { revisao: number; texto: string }) =>
  escrever(ctx, alvo, { tipo: 'salvar', revisao: e.revisao, texto: e.texto });
export const aprovarRascunhoCasoReviewTest = (ctx: ContextoDoParceiro, alvo: AlvoCasoReview, e: { revisao: number }) =>
  escrever(ctx, alvo, { tipo: 'aprovar', revisao: e.revisao });
