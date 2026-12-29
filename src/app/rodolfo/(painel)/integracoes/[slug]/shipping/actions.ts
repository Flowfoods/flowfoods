'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { PONTO_SHIPPING_TEST, solicitarCotacaoShippingTest } from '@/lib/integracoes/core/cotacao-shipping-test';

export async function pedirCotacaoShippingTest(
  slug: string, lojaId: string, anterior: string | null, ponto: string, _aviso: string, dados: FormData,
) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver', { lojaId });
  const confirmacoes = dados.getAll('confirmado');
  if (confirmacoes.length !== 1 || confirmacoes[0] !== 'sim') return 'Confirme a consulta única na loja TEST.';
  if (!ctx.podeEscrever || ctx.bloqueio || ctx.alcance.nivel !== 'FLOWFOODS' || ctx.parceiro.status !== 'ATIVO' ||
      !ctx.parceiro.homologacaoDeIntegracao || ponto !== PONTO_SHIPPING_TEST.id || !anterior ||
      !await moduloLiberado(ctx.cliente, 'integracao')) return 'Cotação indisponível. Atualize a página e confira a loja.';
  const pedido = await solicitarCotacaoShippingTest(ctx, lojaId, anterior, ponto);
  if (pedido.ok) revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/shipping`);
  return pedido.mensagem;
}
