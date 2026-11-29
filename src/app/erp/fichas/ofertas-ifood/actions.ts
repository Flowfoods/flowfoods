'use server';

import { exigirParceiroDaSessao } from '@/lib/erp/contexto';
import { salvarEscolhaNoContexto, type RevisaoDaEscolha } from '@/components/erp/telas/fichas/ofertas-ifood/executar';

export async function salvarEscolha(revisao: RevisaoDaEscolha, produtoId: string | null) {
  const ctx = await exigirParceiroDaSessao();
  return salvarEscolhaNoContexto(ctx, revisao, produtoId);
}
