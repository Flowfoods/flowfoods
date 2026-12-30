'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { PONTO_SHIPPING_TEST, solicitarCotacaoShippingTest } from '@/lib/integracoes/core/cotacao-shipping-test';
import { lerPedidosOutsideTest, solicitarPedidoOutsideTest } from '@/lib/integracoes/core/pedido-outside-test';
import { acaoVisivel } from './regras-outside';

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

export async function pedirEtapaOutsideTest(
  slug: string, lojaId: string, cenario: string, acao: string, anterior: string, _aviso: string, dados: FormData,
) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver', { lojaId });
  const recusa = 'Etapa indisponível. Atualize os recibos e confira a loja, o cenário e a recepção TEST.';
  if (!ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura || ctx.alcance.nivel !== 'FLOWFOODS' ||
      ctx.parceiro.status !== 'ATIVO' || !ctx.parceiro.homologacaoDeIntegracao ||
      !['A', 'B', 'C'].includes(cenario) || !['COTAR', 'CRIAR'].includes(acao) || !anterior ||
      !await moduloLiberado(ctx.cliente, 'integracao')) return recusa;
  const confirmacoes = dados.getAll('confirmado');
  if (confirmacoes.length !== 1 || confirmacoes[0] !== `${acao}-${cenario}`) return 'Confirme somente a etapa selecionada.';
  if (acao === 'CRIAR') {
    exigirPermissao(ctx, 'kds.ver', { lojaId });
    if (!await moduloLiberado(ctx.cliente, 'pedidos-na-cozinha')) return recusa;
  }
  const painel = await lerPedidosOutsideTest(ctx, lojaId);
  const atual = painel?.cenarios.find(c => c.cenario === cenario);
  if (!painel || !atual || atual.anterior !== anterior || acaoVisivel(painel, atual) !== acao) return recusa;
  const resultado = await solicitarPedidoOutsideTest(ctx, lojaId, cenario, acao, anterior);
  if (resultado.ok) revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/shipping`);
  return resultado.mensagem;
}
