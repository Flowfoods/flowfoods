'use client';

/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo; ver 548): fechada,
 * é uma linha — o número principal (pratos prontos) e o resumo por canal — para a
 * primeira ficha aparecer sem rolar. As barras e o "o que falta" abrem ao tocar.
 *
 * É um <details>: sem JavaScript, abre e fecha do mesmo jeito. A escolha fica no
 * aparelho, POR PESSOA, num cookie que só o servidor lê (`acaoGuardarSaude`): a
 * página já chega aberta ou fechada como a pessoa deixou, sem pular depois de
 * carregar, e outra pessoa no mesmo aparelho começa fechada. Cada aba lê a escolha
 * ao abrir a página; uma aba não abre nem fecha a outra.
 *
 * Dentro do <summary> só vão título e texto (HTML: conteúdo de frase e título).
 */

import { useId, useState, type ReactNode } from 'react';
import { acaoGuardarSaude } from './acoes-saude';

export function SaudeRecolhivel({
  pessoa,
  abertaInicial,
  resumo,
  children,
}: {
  /** Quem está vendo: "erp:<id>" ou "barney:<id>" (a escolha é desta pessoa, neste aparelho). */
  pessoa: string;
  /** Como a pessoa deixou neste aparelho (cookie lido no servidor). */
  abertaInicial: boolean;
  /** Só texto (spans): vai dentro do <summary>. */
  resumo: ReactNode;
  children: ReactNode;
}) {
  const titulo = useId();
  const corpo = useId();
  const [aberta, setAberta] = useState(abertaInicial);

  return (
    <section aria-labelledby={titulo} className="ff-painel min-w-0 rounded-cartao border border-linha bg-painel">
      <details
        open={aberta}
        onToggle={(e) => {
          const agora = e.currentTarget.open;
          if (agora === aberta) return;
          setAberta(agora);
          // A tela já mudou; guardar a escolha não segura nada. Sem cookie, só não lembra.
          void acaoGuardarSaude(pessoa, agora).catch(() => undefined);
        }}
        className="group"
      >
        <summary
          aria-expanded={aberta}
          aria-controls={corpo}
          className="ff-transicao flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-0 rounded-cartao px-4 py-2.5 hover:bg-texto/[0.03] sm:px-5 [&::-webkit-details-marker]:hidden"
        >
          <h2 id={titulo} className="text-[14px] font-semibold tracking-[-0.01em] text-texto">
            Saúde do cardápio
          </h2>
          {/* Celular e tablet: título e "Ver detalhes" em cima, o resumo inteiro embaixo. Do xl (1280 px) em diante, o resumo
              fica entre os dois, numa linha; se as contas não couberem, a linha quebra em vez de esconder canais. */}
          <span className="order-last block min-w-0 basis-full pb-1 text-[13px] leading-snug text-suave xl:order-none xl:flex-1 xl:basis-auto xl:pb-0">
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
