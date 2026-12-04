'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro } from '@/lib/erp/contexto';
import {
  abrirCasoReviewTest, aprovarRascunhoCasoReviewTest, salvarRascunhoCasoReviewTest, type AlvoCasoReview,
} from '@/lib/integracoes/core/caso-review-test';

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
