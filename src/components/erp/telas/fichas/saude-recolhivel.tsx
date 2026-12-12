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
 * Quem manda é o <details>: o React só dá o aberto ou fechado da primeira montagem
 * e nunca o reaplica. Na mesma URL (o link da própria lista, recolher o menu, trocar
 * o tema), o Next monta a página de novo sem trocar o componente, com o cookie de
 * quando o servidor a montou; com um toque ainda a caminho, esse cookie é velho, e
 * reaplicá-lo desfaria o toque e gravaria o valor velho. Um toque feito antes de a
 * página terminar de carregar também é guardado (ao montar, o componente confere
 * como o <details> está). Os pedidos saem em fila, na ordem dos toques, e um toque
 * que volta ao que já está guardado não pede nada. Sem sessão, o middleware desvia
 * o pedido para a tela de entrar; o navegador não segue o desvio (nada a baixar).
 *
 * Voltar pelo histórico: o Next reaproveita a página que guardou, com o
 * `abertaInicial` de quando o servidor a montou. Por isso cada montagem traz uma
 * `geracao`, e esta aba lembra a ordem em que cada geração apareceu e a última
 * escolha de cada entrada (ERP ou Barney: uma pessoa em cada, como no cookie).
 * Página guardada mais velha que a escolha mostra a escolha, sem pedir nada; página
 * nova do servidor já chega com o cookie e vale como veio, a não ser que a tela já
 * mostre outra coisa (a mesma página montada de novo com um toque a caminho): aí
 * vale a tela, também ao voltar até essa página. A regra está em
 * `criarMemoriaDaAba`, testada sozinha.
 *
 * Outra pessoa entra por outra aba: a página que monta esta Saúde dá a ela uma chave
 * por pessoa (`chaveDaPessoaNaSaude`), e a próxima montagem desta aba já troca o
 * componente e mostra a Saúde de quem está agora, em vez do aberto da pessoa de antes.
 *
 * Dentro do <summary> só vão título e texto (HTML: conteúdo de frase e título).
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type Entrada = 'barney' | 'erp';

/** Qual pessoa do cookie a rota usa: a do Barney (`/rodolfo/...`) ou a do ERP. É o mesmo corte da rota no servidor. */
export function entradaDaRota(rota: string): Entrada {
  return rota.startsWith('/rodolfo/') ? 'barney' : 'erp';
}

/**
 * Memória de uma aba (some ao recarregar, quando o servidor já entrega a escolha): só ordem e aberto/fechado, sem
 * pessoa. Uma escolha só vale para a página que apareceu ANTES dela nesta aba (a guardada pelo histórico). Página que
 * apareceu depois veio do servidor com o cookie da pessoa daquele momento e vale como veio: é o que impede a escolha
 * de uma pessoa de passar para a próxima que entrar na mesma aba (sair e entrar não recarregam a aba).
 */
export function criarMemoriaDaAba(limiteDeGeracoes = 500) {
  let relogio = 0;
  const apareceuEm = new Map<string, number>();
  const ultimaEscolha = new Map<Entrada, { aberta: boolean; em: number }>();
  return {
    /** A pessoa abriu ou fechou nesta aba. */
    escolheu(entrada: Entrada, aberta: boolean): void {
      ultimaEscolha.set(entrada, { aberta, em: ++relogio });
    },
    /**
     * A página desta geração vai aparecer: o que a Saúde deve mostrar, ou `null` para ficar como está. `naTela` é como
     * o <details> está agora; `doServidor`, como esta geração veio. Numa geração nova, a tela pode diferir do servidor,
     * por exemplo: a mesma página montada de novo com um toque ainda a caminho (o servidor montou com o cookie de antes
     * do toque), um toque antes de a página carregar, outra aba da mesma pessoa ou um pedido que falhou. Vale a tela,
     * que entra como a última escolha, depois desta geração, para a volta até ela mostrar o mesmo.
     */
    aoMostrar(geracao: string, entrada: Entrada, naTela: boolean, doServidor: boolean): boolean | null {
      const vista = apareceuEm.get(geracao);
      if (vista === undefined) {
        apareceuEm.set(geracao, ++relogio);
        // Uma aba aberta o dia todo não acumula sem fim; voltar até uma página tão antiga só mostra como ela veio.
        if (apareceuEm.size > limiteDeGeracoes) apareceuEm.delete(apareceuEm.keys().next().value!);
        if (naTela !== doServidor) ultimaEscolha.set(entrada, { aberta: naTela, em: ++relogio });
        return null;
      }
      const escolha = ultimaEscolha.get(entrada);
      return escolha && escolha.em > vista ? escolha.aberta : null;
    },
  };
}

const memoriaDaAba = criarMemoriaDaAba();

export function SaudeRecolhivel({
  rota,
  geracao,
  abertaInicial,
  resumo,
  children,
}: {
  /** Onde guardar a escolha: `/erp/fichas/saude` ou a mesma rota da lista do Barney. A pessoa vem da sessão, lá. */
  rota: string;
  /** Identifica esta montagem da página no servidor: a mesma ao voltar pelo histórico, outra a cada montagem nova. */
  geracao: string;
  /** Como a pessoa deixou neste aparelho (cookie lido no servidor quando a página foi montada). */
  abertaInicial: boolean;
  /** Só texto (spans): vai dentro do <summary>. */
  resumo: ReactNode;
  children: ReactNode;
}) {
  const titulo = useId();
  const corpo = useId();
  const detalhes = useRef<HTMLDetailsElement>(null);
  // Só a primeira montagem: numa montagem nova na mesma instância, o `abertaInicial` pode ser de antes do último toque.
  const [abertaNaMontagem] = useState(abertaInicial);
  const guardada = useRef(abertaInicial);
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  const entrada = entradaDaRota(rota);

  const guardar = useCallback(
    (aberta: boolean) => {
      if (aberta === guardada.current) return;
      guardada.current = aberta;
      memoriaDaAba.escolheu(entrada, aberta);
      // A tela já mudou; guardar a escolha não segura nada. Sem cookie, só não lembra.
      fila.current = fila.current.then(() =>
        fetch(rota, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ aberta }),
          credentials: 'same-origin',
          keepalive: true,
          // Sem sessão, o middleware responde com desvio para /entrar: seguir seria baixar a tela de entrar a cada toque.
          redirect: 'manual',
        }).catch(() => undefined),
      );
    },
    [rota, entrada],
  );

  // Antes de pintar: página nova entra na ordem; página guardada mais velha que a última escolha mostra a escolha.
  useLayoutEffect(() => {
    const el = detalhes.current;
    if (!el) return;
    const escolha = memoriaDaAba.aoMostrar(geracao, entrada, el.open, abertaInicial);
    if (escolha === null) return;
    // O cookie já tem esta escolha (o pedido saiu quando ela foi feita): só a tela muda, sem pedir nada.
    guardada.current = escolha;
    if (el.open !== escolha) el.open = escolha;
  }, [geracao, entrada, abertaInicial]);

  // Toque antes de a página terminar de carregar: o <details> já mudou, mas o onToggle ainda não existia.
  useEffect(() => {
    if (detalhes.current) guardar(detalhes.current.open);
  }, [guardar]);

  return (
    <section aria-labelledby={titulo} className="ff-painel min-w-0 rounded-cartao border border-linha bg-painel">
      <details ref={detalhes} open={abertaNaMontagem} onToggle={(e) => guardar(e.currentTarget.open)} className="group">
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
