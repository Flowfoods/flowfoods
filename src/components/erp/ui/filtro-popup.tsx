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

export function BotaoFiltro({ id, titulo = 'Filtros', fecharAoMudar = '', children, contornado = false }: {
  id: string;
  /** O Cardápio reserva a cor de ação para a inclusão de uma ficha. */
  contornado?: boolean;
  titulo?: string;
  /** Se a navegação mudar a seleção enquanto o diálogo está aberto, descarta os campos antigos sem recriar o botão. */
  fecharAoMudar?: string;
  children: ReactNode;
}) {
  const [abertoEm, setAbertoEm] = useState<string | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const aberto = abertoEm === fecharAoMudar;
  // Voltar à seleção anterior pelo histórico não deve reabrir o diálogo.
  if (abertoEm !== null && !aberto) setAbertoEm(null);
  const fechar = () => setAbertoEm(null);
  return (
    <>
      <button
        ref={botao}
        type="button"
        onClick={() => setAbertoEm(fecharAoMudar)}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        aria-controls={id}
        className={contornado
          ? classeDeBotao('fantasma', 'shrink-0 border border-linha-forte bg-painel !text-texto sm:!min-h-11')
          : classeDeBotao('primario', 'shrink-0 sm:!min-h-11')}
      >
        Filtro
      </button>
      {/* Ao avançar com Tab, reserve a altura do rodapé de ações e uma folga para o anel de foco. */}
      <Dialogo id={id} aberto={aberto} aoFechar={fechar} titulo={titulo} voltarPara={botao} className="w-[min(36rem,calc(100vw-2rem))] scroll-pb-20">
        <FecharFiltro.Provider value={fechar}>{children}</FecharFiltro.Provider>
      </Dialogo>
    </>
  );
}
