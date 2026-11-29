'use server';

import { exigirParceiroDaSessao, recusaDaAcao } from '@/lib/erp/contexto';
import { salvarEscolhaNoContexto, type RevisaoDaEscolha } from '@/components/erp/telas/fichas/ofertas-ifood/executar';

export async function salvarEscolha(revisao: RevisaoDaEscolha, produtoId: string | null) {
  const ctx = await exigirParceiroDaSessao();
  const negado = recusaDaAcao(ctx, 'fichas.editar', { lojaId: revisao?.lojaId });
  if (negado) return { ok: false, mensagem: negado };
  return salvarEscolhaNoContexto(ctx, revisao, produtoId);
}
