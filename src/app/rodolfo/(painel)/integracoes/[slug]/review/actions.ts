'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { solicitarConsultaPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';

export async function pedirPeriodoReviewTest(slug: string, lojaId: string, anterior: string | null, _aviso: string, dados: FormData) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver', { lojaId });
  const de = dados.getAll('de'), ate = dados.getAll('ate');
  if (de.length !== 1 || ate.length !== 1 || typeof de[0] !== 'string' || typeof ate[0] !== 'string') return 'Informe as duas datas do período.';
  const pedido = await solicitarConsultaPeriodoReviewTest(ctx, { lojaId, de: de[0], ate: ate[0], anterior });
  if (!pedido.ok) return pedido.mensagem;
  revalidatePath(`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/review`);
  return 'Consulta solicitada.';
}
