'use client';

/**
 * FILTRO-POPUP (decisão 551, pedido de Rodolfo em 12/12/2026): os filtros da tela saem da página e ficam atrás de um único
 * botão vermelho escrito "Filtro", que abre um pop-up com eles. A busca por texto, a ação principal e a contagem continuam
 * à vista, fora do pop-up.
 *
 * O pop-up é o diálogo do kit (`Dialogo`): Escape e o toque fora fecham, o Tab não sai dele e o foco volta ao botão.
 * Fechar sem aplicar não muda nada, porque o que vale é o que está na URL. Os campos chegam prontos do servidor
 * (`children`: um formulário GET com o rodapé `RodapeDoFiltro`) e só existem enquanto o pop-up está aberto.
 *
 * Fora de propósito, até Rodolfo aprovar: contagem no botão ("Filtro · 2"), folha que sobe de baixo no celular e o
 * movimento Expansão. O pop-up usa a entrada padrão do diálogo.
 */

import { useRef, useState, type ReactNode } from 'react';
import { FecharFiltro } from './limpar-filtro';
import { Dialogo } from './Dialogo';
import { classeDeBotao } from './estilos';

export function BotaoFiltro({ id, titulo = 'Filtros', children }: { id: string; titulo?: string; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={botao}
        type="button"
        onClick={() => setAberto(true)}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        aria-controls={id}
        className={classeDeBotao('primario', 'shrink-0 sm:!min-h-11')}
      >
        Filtro
      </button>
      <Dialogo id={id} aberto={aberto} aoFechar={() => setAberto(false)} titulo={titulo} voltarPara={botao} className="w-[min(36rem,calc(100vw-2rem))]">
        <FecharFiltro.Provider value={() => setAberto(false)}>{children}</FecharFiltro.Provider>
      </Dialogo>
    </>
  );
}
