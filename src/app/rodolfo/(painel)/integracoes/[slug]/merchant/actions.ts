'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { solicitarConsultaMerchantTest } from '@/lib/integracoes/core/consulta-merchant-test';
import { lerCicloMerchantTest, solicitarCicloMerchantTest } from '@/lib/integracoes/core/ciclo-merchant-test';
import { lerPedido } from './opcoes-ensaio';

export async function pedirConsultaMerchantTest(
  slug: string, lojaId: string, anterior: string, _aviso: string, dados: FormData,
) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver', { lojaId });
  if (!ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura ||
      ctx.alcance.nivel !== 'FLOWFOODS' || ctx.parceiro.status !== 'ATIVO' ||
      !ctx.parceiro.homologacaoDeIntegracao || !anterior || !await moduloLiberado(ctx.cliente, 'integracao')) {
    return 'Consulta indisponível. Atualize a página e confira o acesso à loja.';
  }
  const confirmacoes = dados.getAll('confirmado');
  if (confirmacoes.length !== 1 || confirmacoes[0] !== 'merchant-test') {
    return 'Confirme a consulta na loja de teste selecionada.';
  }
  const resposta = await solicitarConsultaMerchantTest(ctx, lojaId, anterior);
  if (resposta.ok) revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/merchant`);
  return resposta.mensagem;
}

export async function pedirEnsaioMerchantTest(
  slug: string, lojaId: string, anterior: string, _aviso: string, dados: FormData,
) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver', { lojaId });
  const recusa = 'Ensaio indisponível. Confira a loja e atualize o recibo antes de prosseguir.';
  if (!ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura || ctx.alcance.nivel !== 'FLOWFOODS' ||
      ctx.parceiro.status !== 'ATIVO' || !ctx.parceiro.homologacaoDeIntegracao || !anterior ||
      !await moduloLiberado(ctx.cliente, 'integracao')) return recusa;
  const pedido = lerPedido(dados);
  if (!pedido) return 'Confira os dados e confirme apenas a ação escolhida.';
  const ciclo = await lerCicloMerchantTest(ctx, lojaId);
  if (!ciclo || anterior !== ciclo.anterior || ciclo.ultimo?.situacao === 'PENDENTE' ||
      (pedido.acao === 'RECUPERAR') !== (ciclo.ultimo?.situacao === 'RECUPERAR')) return recusa;
  const resposta = await solicitarCicloMerchantTest(ctx, lojaId, anterior, pedido);
  if (resposta.ok) revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/merchant`);
  return resposta.mensagem;
}
