'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro } from '@/lib/erp/contexto';
import {
  abrirCasoReviewTest, aprovarRascunhoCasoReviewTest, salvarRascunhoCasoReviewTest, type AlvoCasoReview,
} from '@/lib/integracoes/core/caso-review-test';
import { solicitarOperacaoReviewTest } from '@/lib/integracoes/core/operacao-review-test';
import type { TipoOperacaoReview } from '@/lib/integracoes/ifood/review-resposta';

function resultadoDaAcao(slug: string, resultado: { ok: true } | { ok: false; mensagem: string }, mensagem: string) {
  if (!resultado.ok) return resultado.mensagem;
  revalidatePath(`/rodolfo/erp/${encodeURIComponent(slug)}/crm-clube/voz-do-cliente`);
  revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(slug)}/review`);
  return mensagem;
}

export async function abrirCaso(slug: string, alvo: AlvoCasoReview, _aviso: string) {
  const ctx = await exigirParceiro(slug);
  return resultadoDaAcao(ctx.parceiro.slug, await abrirCasoReviewTest(ctx, alvo), 'Caso aberto e rascunho registrado.');
}

export async function salvarRascunho(slug: string, alvo: AlvoCasoReview, revisao: number, _aviso: string, form: FormData) {
  const ctx = await exigirParceiro(slug);
  const textos = form.getAll('texto');
  if (textos.length !== 1 || typeof textos[0] !== 'string' || !textos[0].trim()) return 'Escreva o rascunho antes de salvar.';
  const resultado = await salvarRascunhoCasoReviewTest(ctx, alvo, { revisao, texto: textos[0] });
  return resultadoDaAcao(ctx.parceiro.slug, resultado, 'Rascunho salvo.');
}

export async function aprovarRascunho(slug: string, alvo: AlvoCasoReview, revisao: number, _aviso: string) {
  const ctx = await exigirParceiro(slug);
  return resultadoDaAcao(ctx.parceiro.slug, await aprovarRascunhoCasoReviewTest(ctx, alvo, { revisao }), 'Revisão interna aprovada.');
}

/** Registra uma operação confirmada na tela. Quem chama o iFood é o worker, com nova conferência. */
export async function solicitarOperacao(slug: string, alvo: AlvoCasoReview, operacao: TipoOperacaoReview, revisao: number,
  anterior: string | null, dados: FormData) {
  const ctx = await exigirParceiro(slug);
  const avulsa = dados instanceof FormData && (operacao === 'AUSENTE' || operacao === 'LIMITE') &&
    dados.get('confirmado') === `LEITURA_AVULSA/${operacao}`;
  if (!(dados instanceof FormData) || Array.from(dados.keys()).length !== 1 || (!avulsa && dados.get('confirmado') !== operacao)) {
    return { ok: false, mensagem: 'Confirme a operação na loja TEST antes de continuar.' };
  }
  try {
    const resposta = await solicitarOperacaoReviewTest(ctx, alvo, { operacao, revisao, anterior, ...(avulsa && { leituraAvulsa: true as const }) });
    if (resposta.ok) revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/crm-clube/voz-do-cliente`);
    return resposta;
  } catch {
    return { ok: false, mensagem: 'Solicitação sem confirmação. Atualize a página e confira o último recibo antes de continuar.' };
  }
}
