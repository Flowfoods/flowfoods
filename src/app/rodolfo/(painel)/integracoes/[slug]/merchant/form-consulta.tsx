'use client';

import { useActionState, useState } from 'react';
import { MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { useInteracaoPronta } from '@/components/erp/ui/use-interacao-pronta';
import { pedirConsultaMerchantTest } from './actions';

export function FormConsultaMerchantTest({ slug, lojaId, merchantFinal, anterior }: {
  slug: string; lojaId: string; merchantFinal: string; anterior: string;
}) {
  const pronta = useInteracaoPronta();
  const [confirmado, confirmar] = useState(false);
  const [aviso, solicitar, enviando] = useActionState(pedirConsultaMerchantTest.bind(null, slug, lojaId, anterior), '');
  if (aviso) return <p role="status" className="text-sm">{aviso}</p>;
  return <form action={solicitar} aria-label="Autorizar consulta Merchant TEST" className="space-y-3">
    {!pronta && <p role="status" className="text-sm text-suave">Preparando a confirmação da consulta…</p>}
    <label className="flex min-h-11 items-start gap-2 text-sm">
      <input type="checkbox" name="confirmado" value="merchant-test" className={MARCAR}
        checked={confirmado} required disabled={!pronta || enviando} onChange={e => confirmar(e.target.checked)} />
      <span>Autorizo uma única consulta na loja TEST de ID final {merchantFinal}.
        O ERP vai conferir a lista de lojas, os dados da unidade, a disponibilidade, as pausas e os horários.</span>
    </label>
    <button type="submit" className={classeDeBotao('primario')} disabled={!pronta || !confirmado || enviando}>
      {enviando ? 'Solicitando…' : 'Consultar Merchant TEST'}
    </button>
  </form>;
}
