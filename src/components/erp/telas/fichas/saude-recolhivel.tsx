'use client';

/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo): fechada, é uma
 * linha — o número principal (pratos prontos) e o resumo por canal — para a
 * primeira ficha aparecer sem rolar. As barras e o "o que falta" abrem ao tocar.
 *
 * É um <details>: sem JavaScript, abre e fecha do mesmo jeito. Com JavaScript, o
 * aparelho lembra a escolha POR PESSOA (aparelho compartilhado não abre a saúde
 * de B porque A deixou aberta), só no navegador: nada vai ao servidor. Sem
 * localStorage (aba privada, bloqueado), funciona igual, só sem a memória.
 */

import { useId, useState, useSyncExternalStore, type ReactNode } from 'react';

const PREFIXO = 'ff-saude-cardapio:';
/** Chave da memória no aparelho: uma por pessoa. */
export const chaveDaSaude = (pessoa: string) => `${PREFIXO}${pessoa}`;

function armazem(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Quem acompanha a memória nesta aba (e a de outras abas, pelo evento `storage`). */
const ouvintes = new Set<() => void>();
function assinar(avisar: () => void) {
  ouvintes.add(avisar);
  window.addEventListener('storage', avisar);
  return () => {
    ouvintes.delete(avisar);
    window.removeEventListener('storage', avisar);
  };
}

function lembrada(pessoa: string): boolean {
  try {
    return armazem()?.getItem(chaveDaSaude(pessoa)) === 'aberta';
  } catch {
    return false;
  }
}

function lembrar(pessoa: string, aberta: boolean) {
  try {
    const a = armazem();
    if (aberta) a?.setItem(chaveDaSaude(pessoa), 'aberta');
    else a?.removeItem(chaveDaSaude(pessoa));
  } catch {
    /* sem memória: só não lembra */
  }
  for (const avisar of ouvintes) avisar();
}

export function SaudeRecolhivel({ pessoa, resumo, children }: { pessoa: string; resumo: ReactNode; children: ReactNode }) {
  const id = useId();
  // No servidor e na hidratação, fechada; depois, o que o aparelho lembra desta pessoa.
  const daMemoria = useSyncExternalStore(assinar, () => lembrada(pessoa), () => false);
  // O que a pessoa acabou de tocar vale mesmo sem memória (aba privada): a saúde abre e fecha igual.
  const [tocada, setTocada] = useState<boolean | null>(null);
  const aberta = tocada ?? daMemoria;

  return (
    <section aria-labelledby={id} className="ff-painel min-w-0 rounded-cartao border border-linha bg-painel">
      <details
        open={aberta}
        onToggle={(e) => {
          const agora = e.currentTarget.open;
          if (agora === aberta) return; // o próprio React abriu (memória lida): nada a gravar
          setTocada(agora);
          lembrar(pessoa, agora);
        }}
        className="group"
      >
        <summary className="ff-transicao flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-0 rounded-cartao px-4 py-2.5 hover:bg-texto/[0.03] sm:px-5 [&::-webkit-details-marker]:hidden">
          <h2 id={id} className="text-[14px] font-semibold tracking-[-0.01em] text-texto">
            Saúde do cardápio
          </h2>
          {/* Celular: o resumo desce para a linha de baixo, inteiro; do sm em diante, fica entre o título e o botão. */}
          <div className="order-last min-w-0 basis-full pb-1 text-[13px] text-suave sm:order-none sm:flex-1 sm:basis-auto sm:pb-0">{resumo}</div>
          <span className="ml-auto inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-texto sm:min-h-0">
            <span className="group-open:hidden">Ver detalhes</span>
            <span className="hidden group-open:inline">Ocultar detalhes</span>
            <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </summary>
        <div className="border-t border-linha px-4 py-4 sm:px-5">{children}</div>
      </details>
    </section>
  );
}
