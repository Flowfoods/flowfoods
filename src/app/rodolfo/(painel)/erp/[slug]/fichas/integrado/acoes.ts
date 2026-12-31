'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { salvarNaGrade } from '@/lib/erp/oferta-ficha-integrada';

export async function salvarDecisao(slug: string, vitrine: string, pedido: unknown) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.editar');
  exigirPermissao(ctx, 'integracao.ver');
  exigirPermissao(ctx, 'precos.ver');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const resposta = await salvarNaGrade(ctx, loja, vitrine, pedido);
  if (resposta.ok) {
    const base = '/rodolfo/erp/' + ctx.parceiro.slug + '/fichas';
    revalidatePath(base + '/integrado');
    revalidatePath(base);
  }
  return resposta;
}
