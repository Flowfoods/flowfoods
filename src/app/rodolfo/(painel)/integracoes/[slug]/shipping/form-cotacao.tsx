'use client';

import { useActionState, useState } from 'react';
import { MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { pedirCotacaoShippingTest } from './actions';

export function FormCotacaoShippingTest({ slug, lojaId, merchantFinal, anterior, ponto }: {
  slug: string; lojaId: string; merchantFinal: string; anterior: string | null; ponto: string;
}) {
  const [confirmado, confirmar] = useState(false);
  const [aviso, solicitar, enviando] = useActionState(pedirCotacaoShippingTest.bind(null, slug, lojaId, anterior, ponto), '');
  if (aviso) return <p role="status" className="text-sm">{aviso}</p>;
  return <form action={solicitar} aria-label="Autorizar cotação de entrega TEST" className="space-y-3">
    <label className="flex min-h-11 items-start gap-2 text-sm">
      <input type="checkbox" name="confirmado" value="sim" required checked={confirmado}
        onChange={e => confirmar(e.target.checked)} disabled={enviando} className={MARCAR} />
      <span>Autorizo uma única cotação nesta loja TEST (ID iFood final {merchantFinal}) para o destino indicado. A autorização vale por 90 segundos.</span>
    </label>
    <button type="submit" className={classeDeBotao('primario')} disabled={!confirmado || enviando}>
      {enviando ? 'Solicitando…' : 'Solicitar cotação TEST'}
    </button>
  </form>;
}
