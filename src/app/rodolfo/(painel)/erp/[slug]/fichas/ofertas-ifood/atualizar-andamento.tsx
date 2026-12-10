'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { classeDeBotao } from '@/components/erp/ui/estilos';

export function AtualizarAndamento() {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  return <button type="button" className={classeDeBotao('secundario')} aria-busy={pendente} disabled={pendente}
    onClick={() => iniciar(() => router.refresh())}>
    {pendente ? 'Atualizando…' : 'Atualizar andamento'}
  </button>;
}
