'use client';

import { useContext, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { FecharFiltro } from '@/components/erp/ui/limpar-filtro';

/** A navegação interna conserva a edição das respostas que continuam na lista. */
export function FiltroDaInbox({ atual, children }: { atual: string; children: ReactNode }) {
  const fechar = useContext(FecharFiltro);
  const router = useRouter();
  return (
    <form action="/rodolfo/inbox" method="get" onSubmit={evento => {
      evento.preventDefault();
      const intencao = String(new FormData(evento.currentTarget).get('intencao') ?? '');
      fechar?.();
      if (intencao !== atual) {
        router.push(intencao ? '/rodolfo/inbox?' + new URLSearchParams({ intencao }) : '/rodolfo/inbox');
      }
    }}>
      {children}
    </form>
  );
}
