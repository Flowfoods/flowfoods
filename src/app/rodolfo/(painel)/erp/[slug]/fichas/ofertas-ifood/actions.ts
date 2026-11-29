'use server';

import { exigirParceiro } from '@/lib/erp/contexto';
import { salvarEscolhaNoContexto, type RevisaoDaEscolha } from '@/components/erp/telas/fichas/ofertas-ifood/executar';

export async function salvarEscolha(slug: string, revisao: RevisaoDaEscolha, produtoId: string | null) {
  const ctx = await exigirParceiro(slug);
  return salvarEscolhaNoContexto(ctx, revisao, produtoId);
}
