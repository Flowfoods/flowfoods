'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { solicitarReleituraOfertaCatalogTest } from '@/lib/integracoes/core/releitura-oferta-catalog-test';
import { salvarEscolhaNoContexto, type RevisaoDaEscolha } from '@/components/erp/telas/fichas/ofertas-ifood/executar';

export async function salvarEscolha(slug: string, revisao: RevisaoDaEscolha, produtoId: string | null) {
  const ctx = await exigirParceiro(slug);
  return salvarEscolhaNoContexto(ctx, revisao, produtoId);
}

export async function solicitarReleitura(slug: string, ofertaId: string) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  let resultado;
  try {
    resultado = await solicitarReleituraOfertaCatalogTest(ctx, ofertaId);
  } catch {
    return { ok: false, mensagem: 'A solicitação ficou sem confirmação. Reabra a oferta para conferir o andamento.' };
  }
  if (!resultado.ok) return resultado;
  revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas/ofertas-ifood`);
  return { ok: true, mensagem: 'Confira o andamento da solicitação nesta oferta.' };
}
