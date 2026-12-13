'use client';

/**
 * O botão Filtro (decisão 551) nas telas de Rede e Equipe que, no nível 1, abrem na janela de módulo (Equipe e Histórico,
 * `TELAS_DA_JANELA`). Ali o pop-up é um diálogo dentro de outro, e duas coisas mudam em relação às outras telas:
 *
 * - Escape: o `cancel` do pop-up sobe pela árvore do React até o `onCancel` da janela, que fecharia a janela inteira. O
 *   evento para aqui; o pop-up já tratou o dele.
 * - Aplicar: o GET nativo recarregaria a página e tiraria a pessoa da janela. Dentro dela, o envio vira o clique num link
 *   para o mesmo endereço, que a janela trata como trata os links (pergunta de rascunho, troca do endereço sem sair). Fora
 *   da janela, segue o GET de sempre.
 *
 * O formulário é marcado como filtro (`method="get"`, `data-filtro`): mudar a escolha no pop-up não é alteração não salva.
 * O pop-up fecha quando o endereço muda (Aplicar ou Limpar dentro da janela, onde a janela intercepta o clique antes dele).
 * Correção local até o padrão comum tratar diálogo dentro de diálogo; os componentes comuns não mudam.
 */

import { useContext, useEffect, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';

const parar = (e: SyntheticEvent) => e.stopPropagation();
// `onCancel`/`onClose` são do <dialog> nos tipos, mas o React os entrega a qualquer ancestral na árvore: é aqui que paramos.
const SO_O_POP_UP = { onCancel: parar, onClose: parar };

export function FiltroDaRede({ id, acao, children }: { id: string; acao: string; children: ReactNode }) {
  return (
    <span className="contents" {...SO_O_POP_UP}>
      <BotaoFiltro id={id}>
        <FormularioDoFiltro acao={acao}>{children}</FormularioDoFiltro>
      </BotaoFiltro>
    </span>
  );
}

function FormularioDoFiltro({ acao, children }: { acao: string; children: ReactNode }) {
  const fechar = useContext(FecharFiltro);
  const busca = useSearchParams()?.toString() ?? '';
  const aoAbrir = useRef(busca);
  const link = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (busca !== aoAbrir.current) fechar?.();
  }, [busca, fechar]);

  return (
    <form
      action={acao}
      method="get"
      data-filtro=""
      onSubmit={(e) => {
        const form = e.currentTarget;
        if (!form.closest('dialog.ff-janela') || !link.current) return;
        e.preventDefault();
        const q = new URLSearchParams();
        for (const [k, v] of new FormData(form)) if (typeof v === 'string' && v) q.set(k, v);
        const t = q.toString();
        link.current.setAttribute('href', t ? `${acao}?${t}` : acao);
        link.current.click();
      }}
    >
      {children}
      <a ref={link} hidden aria-hidden tabIndex={-1} />
    </form>
  );
}
