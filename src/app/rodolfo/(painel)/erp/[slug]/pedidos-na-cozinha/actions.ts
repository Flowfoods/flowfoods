'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro } from '@/lib/erp/contexto';
import { mudarLiberacao } from '@/lib/erp/liberacao';

export async function mudarAcessoDaCozinha(slug: string, liberar: boolean) {
  const ctx = await exigirParceiro(slug);
  if (!ctx.podeEscrever) return { ok: false, mensagem: ctx.bloqueio ?? 'Parceiro em modo de leitura.' };
  const r = await mudarLiberacao(ctx.cliente, 'pedidos-na-cozinha', liberar, ctx.sessao.autorNome);
  if (!r.ok) return { ok: false, mensagem: r.erro };
  if (r.mudou) {
    revalidatePath('/erp', 'layout');
    // B0.1: o menu do Barney marca "Não liberado" pelo que o layout leu; ele precisa ler de novo.
    revalidatePath('/rodolfo', 'layout');
    revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/pedidos-na-cozinha`);
  }
  return { ok: true, mensagem: r.liberado ? 'Consulta da cozinha liberada.' : 'Consulta da cozinha bloqueada.' };
}
