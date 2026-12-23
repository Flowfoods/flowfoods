'use client';

/**
 * No Barney, a janela de módulo e a tela inteira interceptam links para verificar rascunhos antes de navegar. Lá o filtro
 * segue esse mesmo caminho. No ERP, a navegação interna conserva o formulário Nova pessoa e o link recém-gerado.
 */

import { useContext, useEffect, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { telaDaJanela } from '@/lib/erp/janela';
import { destinoDoClique } from '../../shell/saida-da-tela';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';

// O Escape do diálogo de filtros não deve cancelar também a janela que o contém.
const parar = (e: SyntheticEvent) => e.stopPropagation();
const SO_O_POP_UP = { onCancel: parar, onClose: parar };

// Ao limpar o último setor, o botão desaparece. Só devolver o foco se ele estava
// no filtro e o painel ainda existir depois da atualização da página.
function aoRetirarFiltro(el: HTMLSpanElement | null) {
  if (!el) return;
  return () => {
    if (!el.contains(document.activeElement)) return;
    const titulo = el.closest('section')?.querySelector('header h2');
    queueMicrotask(() => {
      if (el.isConnected || !(titulo instanceof HTMLElement) || !titulo.isConnected || document.activeElement !== document.body) return;
      titulo.tabIndex = -1;
      titulo.focus();
    });
  };
}

export function destinoDoFiltro(acao: string, dados: FormData) {
  const q = new URLSearchParams();
  for (const [k, v] of dados) if (typeof v === 'string' && v) q.set(k, v);
  return q.size ? `${acao}?${q}` : acao;
}

/** Os campos já são os do endereço: aplicar só fecha o pop-up. A aba (`?ver=`) não é do filtro e não conta. */
export function mesmaSelecao(acao: string, dados: FormData, atual: { pathname: string; search: string }) {
  const q = new URLSearchParams(atual.search);
  return atual.pathname === acao && [...dados].every(([campo, valor]) => {
    const valores = q.getAll(campo);
    return valores.length <= 1 && valor === (valores[0] ?? '');
  });
}

export function FiltroDaRede({ id, acao, children, podeSumir = false }: { id: string; acao: string; children: ReactNode; podeSumir?: boolean }) {
  const busca = useSearchParams()?.toString() ?? '';
  return (
    <span ref={podeSumir ? aoRetirarFiltro : undefined} className="contents" {...SO_O_POP_UP}>
      <BotaoFiltro id={id} fecharAoMudar={busca}>
        <FormularioDoFiltro acao={acao}>{children}</FormularioDoFiltro>
      </BotaoFiltro>
    </span>
  );
}

function FormularioDoFiltro({ acao, children }: { acao: string; children: ReactNode }) {
  const fechar = useContext(FecharFiltro);
  const router = useRouter();
  const formulario = useRef<HTMLFormElement>(null);
  const link = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const form = formulario.current;
    // Quando o Barney intercepta Limpar, o clique já está cancelado e o Link não o recebe. Mesmo quando a URL não
    // muda, o aviso de alteração não salva tem de ficar acessível. Preserva abrir em outra aba.
    function aoClicar(e: MouseEvent) {
      if (e.defaultPrevented && e.target instanceof Element && form?.contains(e.target) && destinoDoClique(e)) fechar?.();
    }
    document.addEventListener('click', aoClicar, true);
    return () => document.removeEventListener('click', aoClicar, true);
  }, [fechar]);

  return (
    <form
      ref={formulario}
      action={acao}
      method="get"
      data-filtro=""
      onSubmit={(e) => {
        e.preventDefault();
        const dados = new FormData(e.currentTarget);
        const destino = destinoDoFiltro(acao, dados);
        fechar?.();
        if (mesmaSelecao(acao, dados, window.location)) return;
        if (telaDaJanela(acao)) {
          link.current?.setAttribute('href', destino);
          link.current?.click();
        } else {
          router.push(destino, { scroll: false });
        }
      }}
    >
      {children}
      <a ref={link} hidden aria-hidden tabIndex={-1} />
    </form>
  );
}
