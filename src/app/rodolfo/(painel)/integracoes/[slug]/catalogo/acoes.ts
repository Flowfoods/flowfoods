'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { confirmarVinculo, type EscolhaDeVinculo } from '@/lib/erp/vinculos-inventario';

export async function salvarVinculo(slug: string, modulo: string, escolha: EscolhaDeVinculo) {
  if (typeof slug !== 'string' || typeof modulo !== 'string' || !/^(?!--)[A-Za-z0-9_-]{1,128}$/.test(modulo)) {
    return { ok: false, mensagem: 'Confira o parceiro e a vitrine do catálogo.' };
  }
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver');
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'fichas.editar');
  const resultado = await confirmarVinculo(ctx, modulo, escolha);
  if (resultado.ok) revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/catalogo`);
  return resultado;
}
