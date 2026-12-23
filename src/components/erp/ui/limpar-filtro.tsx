'use client';

import Link from 'next/link';
import { createContext, useContext } from 'react';
import { classeDeBotao } from './estilos';

export const FecharFiltro = createContext<(() => void) | undefined>(undefined);

/** Limpar pode voltar à mesma seleção efetiva quando a loja vem do topo ou o nome só encontra um insumo.
 * Nesse caso a tela não remonta. Só a navegação nesta aba deve fechar o diálogo. */
export function LimparFiltro({ href }: { href: string }) {
  const fechar = useContext(FecharFiltro);
  return (
    <Link href={href} onNavigate={fechar} className={classeDeBotao('secundario', 'sm:!min-h-11')}>
      Limpar<span className="sr-only"> os filtros</span>
    </Link>
  );
}
