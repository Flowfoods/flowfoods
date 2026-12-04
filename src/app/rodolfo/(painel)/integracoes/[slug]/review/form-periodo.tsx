'use client';

import { useActionState } from 'react';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { pedirPeriodoReviewTest } from './actions';

export function FormPeriodoReviewTest({ slug, lojaId, anterior, de, ate }: {
  slug: string; lojaId: string; anterior: string | null; de?: string; ate?: string;
}) {
  const [aviso, solicitar, enviando] = useActionState(pedirPeriodoReviewTest.bind(null, slug, lojaId, anterior), '');
  return <form action={solicitar} aria-label="Solicitar avaliações à API do iFood TEST" className="space-y-2">
    <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
      <Campo id="review-periodo-de" rotulo="Data inicial"><input id="review-periodo-de" type="date" name="de" required defaultValue={de} className={CAMPO} /></Campo>
      <Campo id="review-periodo-ate" rotulo="Data final"><input id="review-periodo-ate" type="date" name="ate" required defaultValue={ate} className={CAMPO} /></Campo>
      <button type="submit" disabled={enviando} className={classeDeBotao('primario')}>{enviando ? 'Solicitando…' : 'Solicitar consulta no iFood TEST'}</button>
    </div>
    {aviso && <p role="status" className="text-sm">{aviso}</p>}
  </form>;
}
