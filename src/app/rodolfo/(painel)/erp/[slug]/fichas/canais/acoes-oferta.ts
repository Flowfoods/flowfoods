'use server';

import { exigirParceiro, visaoDaRequisicao } from '@/lib/erp/contexto';
import { decidirRascunho } from '@/lib/erp/oferta-preco';

export async function salvarRascunhoOferta(slug: string, pedido: unknown) {
  const ctx = await exigirParceiro(slug);
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  return decidirRascunho(ctx, loja, pedido);
}
