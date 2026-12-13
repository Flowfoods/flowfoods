'use client';

/**
 * A janela do Barney intercepta links para verificar rascunhos antes de navegar. Dentro dela o filtro segue
 * esse mesmo caminho. Na página, a navegação interna conserva o formulário Nova pessoa e o link recém-gerado.
 */

import { useContext, useEffect, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { destinoDoClique } from '../../shell/MolduraDaJanela';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';

// O Escape do diálogo de filtros não deve cancelar também a janela que o contém.
const parar = (e: SyntheticEvent) => e.stopPropagation();
const SO_O_POP_UP = { onCancel: parar, onClose: parar };

export function FiltroDaRede({ id, acao, children }: { id: string; acao: string; children: ReactNode }) {
  const busca = useSearchParams()?.toString() ?? '';
  return (
    <span className="contents" {...SO_O_POP_UP}>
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
    if (!form?.closest('dialog.ff-janela')) return;
    // Quando a janela intercepta Limpar, o clique já está cancelado e o Link não o recebe. Mesmo quando a URL não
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
        const form = e.currentTarget;
        const q = new URLSearchParams();
        for (const [k, v] of new FormData(form)) if (typeof v === 'string' && v) q.set(k, v);
        const destino = q.size ? `${acao}?${q}` : acao;
        fechar?.();
        if (destino === window.location.pathname + window.location.search) return;
        if (form.closest('dialog.ff-janela')) {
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
