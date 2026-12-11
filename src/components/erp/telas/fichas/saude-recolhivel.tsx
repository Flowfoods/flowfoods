'use client';

/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo; ver 548): fechada,
 * é uma linha — o número principal (pratos prontos) e o resumo por canal — para a
 * primeira ficha aparecer sem rolar. As barras e o "o que falta" abrem ao tocar.
 *
 * É um <details>: sem JavaScript, abre e fecha do mesmo jeito, e o próprio navegador
 * anuncia se está aberto (sem `aria-expanded`, que ficaria velho). A escolha fica no
 * aparelho, POR PESSOA, num cookie que só o servidor lê. Quem grava é a rota
 * `POST <lista de fichas>/saude`, que descobre a pessoa pela sessão e responde só
 * 204 com o cookie: uma ação do servidor faria o Next montar a página inteira de
 * novo a cada toque. A página já chega aberta ou fechada como a pessoa deixou, sem
 * pular depois de carregar, e outra pessoa no mesmo aparelho começa fechada. Cada
 * aba lê a escolha ao abrir a página; uma aba não abre nem fecha a outra.
 *
 * Sem estado do React: quem manda é o <details>. Um toque feito antes de a página
 * terminar de carregar também é guardado (ao montar, o componente confere como o
 * <details> está). Os pedidos saem em fila, na ordem dos toques, e um toque que
 * volta ao que já está guardado não pede nada.
 *
 * Dentro do <summary> só vão título e texto (HTML: conteúdo de frase e título).
 */

import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';

export function SaudeRecolhivel({
  rota,
  abertaInicial,
  resumo,
  children,
}: {
  /** Onde guardar a escolha: `/erp/fichas/saude` ou a mesma rota da lista do Barney. A pessoa vem da sessão, lá. */
  rota: string;
  /** Como a pessoa deixou neste aparelho (cookie lido no servidor). */
  abertaInicial: boolean;
  /** Só texto (spans): vai dentro do <summary>. */
  resumo: ReactNode;
  children: ReactNode;
}) {
  const titulo = useId();
  const corpo = useId();
  const detalhes = useRef<HTMLDetailsElement>(null);
  const guardada = useRef(abertaInicial);
  const fila = useRef<Promise<unknown>>(Promise.resolve());

  const guardar = useCallback(
    (aberta: boolean) => {
      if (aberta === guardada.current) return;
      guardada.current = aberta;
      // A tela já mudou; guardar a escolha não segura nada. Sem cookie, só não lembra.
      fila.current = fila.current.then(() =>
        fetch(rota, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ aberta }),
          credentials: 'same-origin',
          keepalive: true,
        }).catch(() => undefined),
      );
    },
    [rota],
  );

  // Toque antes de a página terminar de carregar: o <details> já mudou, mas o onToggle ainda não existia.
  useEffect(() => {
    if (detalhes.current) guardar(detalhes.current.open);
  }, [guardar]);

  return (
    <section aria-labelledby={titulo} className="ff-painel min-w-0 rounded-cartao border border-linha bg-painel">
      <details ref={detalhes} open={abertaInicial} onToggle={(e) => guardar(e.currentTarget.open)} className="group">
        {/* Celular e tablet: título e "Ver detalhes" em cima, o resumo inteiro embaixo. Do xl (1280 px) em diante, três
            colunas: o resumo fica entre os dois e, se as contas não couberem, quebra dentro da coluna do meio, sem
            esconder canais e sem levar "Ver detalhes" para uma linha sozinho. */}
        <summary
          aria-controls={corpo}
          className="ff-transicao flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-0 rounded-cartao px-4 py-2.5 hover:bg-texto/[0.03] sm:px-5 xl:grid xl:grid-cols-[auto_minmax(0,1fr)_auto] xl:items-baseline [&::-webkit-details-marker]:hidden"
        >
          <h2 id={titulo} className="text-[14px] font-semibold tracking-[-0.01em] text-texto">
            Saúde do cardápio
          </h2>
          <span className="order-last block min-w-0 basis-full pb-1 text-[13px] leading-snug text-suave xl:order-none xl:pb-0">
            {resumo}
          </span>
          <span className="ml-auto inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-texto sm:min-h-0">
            <span className="group-open:hidden">Ver detalhes</span>
            <span className="hidden group-open:inline">Ocultar detalhes</span>
            <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </summary>
        <div id={corpo} className="border-t border-linha px-4 py-4 sm:px-5">
          {children}
        </div>
      </details>
    </section>
  );
}
