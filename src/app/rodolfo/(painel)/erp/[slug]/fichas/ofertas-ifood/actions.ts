'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { solicitarReleituraOfertaCatalogTest } from '@/lib/integracoes/core/releitura-oferta-catalog-test';
import { solicitarReleituraStatusMerchantTest } from '@/lib/integracoes/core/releitura-status-merchant-test';
import { solicitarJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import { salvarEscolhaNoContexto, type RevisaoDaEscolha } from '@/components/erp/telas/fichas/ofertas-ifood/executar';

export async function salvarEscolha(slug: string, revisao: RevisaoDaEscolha, produtoId: string | null) {
  const ctx = await exigirParceiro(slug);
  return salvarEscolhaNoContexto(ctx, revisao, produtoId);
}

async function solicitarConsulta(slug: string, ofertaId: string,
  solicitar: typeof solicitarReleituraOfertaCatalogTest | typeof solicitarReleituraStatusMerchantTest) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  let resultado;
  try {
    resultado = await solicitar(ctx, ofertaId);
  } catch {
    return { ok: false, mensagem: 'A solicitação ficou sem confirmação. Reabra a oferta para conferir o andamento.' };
  }
  if (!resultado.ok) return resultado;
  revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas/ofertas-ifood`);
  return { ok: true, mensagem: 'Confira o andamento da solicitação nesta oferta.' };
}

export async function solicitarReleitura(slug: string, ofertaId: string) {
  return solicitarConsulta(slug, ofertaId, solicitarReleituraOfertaCatalogTest);
}

export async function consultarDisponibilidade(slug: string, ofertaId: string) {
  return solicitarConsulta(slug, ofertaId, solicitarReleituraStatusMerchantTest);
}

export async function abrirJanelaDeRecepcao(slug: string, ofertaId: string, ultimaJanelaId: string | null,
  receptorUnico: boolean) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  if (receptorUnico !== true) return { ok: false, mensagem: 'Confirme quem está recebendo os eventos desta loja TEST.' };
  try {
    const pedido = await solicitarJanelaEventsTest(ctx, ofertaId, ultimaJanelaId);
    if (!pedido.ok) return pedido;
  } catch {
    return { ok: false, mensagem: 'Reabra a oferta para conferir se a janela foi solicitada.' };
  }
  revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas/ofertas-ifood`);
  return { ok: true, mensagem: 'Janela solicitada. Acompanhe as consultas nesta oferta.' };
}
