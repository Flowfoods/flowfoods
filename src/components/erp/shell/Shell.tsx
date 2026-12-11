'use client';

/**
 * Casca interativa do shell: menu lateral fixo (desktop ≥ 900 px, recolhível,
 * escolha guardada no cookie `ff_menu`), gaveta à esquerda no celular (botão
 * Menu), barra superior (trilha, visão, busca ⌘K, notificações, usuário) e o
 * conteúdo. Nenhum destino some no celular: a gaveta tem o mesmo menu.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Menu } from 'lucide-react';
import { entradaDoCaminho, caixaDaTela, itemFechado } from '@/lib/erp/ajuda-rota';
import { abasDaArea, itemAtivo, montarTrilha } from '@/lib/erp/modulos';
import { locaisDaNavegacao } from '@/lib/erp/busca-local';
import { comParceiroAtual, slugNoCaminho } from '@/lib/rodolfo/modulos';
import { raizDoRetorno } from '@/lib/erp/voltar-navegacao';
import { Dialogo } from '../ui/Dialogo';
import { ContextoDaAjuda } from '../ui/link-de-ajuda';
import { ContextoDaCaixa } from '../ui/caixa-da-tela';
import { assinaturaDaPreferencia, CaixaDeAula, GavetaDeAjuda, PerguntaDasDicas, preferenciaEfetiva, type Otimista } from './ajuda';
import { ProvedorDosPontos, type TelaNoCard } from './pontos';
import { IndicadorDeNavegacao } from './indicador-navegacao';
import { acaoGuardarMenu } from './acoes';
import { BarraDeAbas } from './BarraDeAbas';
import { BuscaGlobal } from './BuscaGlobal';
import { CabecalhoIdentidade } from './CabecalhoIdentidade';
import { ContaNaBarra } from './ContaNaBarra';
import { NavLateral, type EstadoDaNav } from './NavLateral';
import { Notificacoes } from './Notificacoes';
import { BOTAO_ICONE, Popover } from './Popover';
import { SeletorVisao } from './SeletorVisao';
import { VoltarDaNavegacao } from './VoltarDaNavegacao';
import { useCaminhoDaPagina } from './caminho-da-pagina';
import { ID_DA_JANELA_NA_BARRA, ID_DA_JANELA_NO_CONTEUDO } from '@/lib/erp/janela';
import type { PropsDoShell, ResultadoDaBusca } from './tipos';
import { ProvedorDaTrilha, useTrilhaExtra, type ItemDaTrilha } from './trilha';
import { ProvedorDaConsulta } from './contexto-da-consulta';

export function Shell(p: { props: PropsDoShell; children: ReactNode }) {
  const caminho = useCaminhoDaPagina();
  const contexto = [
    p.props.chaveDoContexto ?? '',
    raizDoRetorno(caminho) ?? '',
    p.props.visao.modo === 'parceiro' ? p.props.visao.valor ?? '' : '',
  ].join(':');
  return (
    <ProvedorDaConsulta contexto={contexto}>
    <ProvedorDaTrilha>
      <Casca {...p} />
    </ProvedorDaTrilha>
    </ProvedorDaConsulta>
  );
}

function Casca({ props, children }: { props: PropsDoShell; children: ReactNode }) {
  // A página que o shell descreve (com a janela de módulo aberta, a de trás) e o endereço de fato (que fecha a gaveta).
  const caminho = useCaminhoDaPagina();
  const endereco = usePathname();
  const [recolhido, setRecolhido] = useState(props.menuRecolhido);
  const [gaveta, setGaveta] = useState(false);
  const botaoMenu = useRef<HTMLButtonElement>(null);
  // Para onde vai o foco quando a gaveta fecha: vazio = quem a abriu (Escape, clique no fundo, X). Ao fechar porque a pessoa
  // escolheu um destino, o botão de menu do topo, que é por onde a gaveta abre (a barra de Módulos fica no fim do Tab).
  const retornoDaGaveta = useRef<HTMLElement | null>(null);
  const abrirGaveta = useCallback(() => {
    retornoDaGaveta.current = null;
    setGaveta(true);
  }, []);
  const [ajudaAberta, setAjudaAberta] = useState(false);
  const [secaoDaAjuda, setSecaoDaAjuda] = useState<string | null>(null);
  const [otimista, setOtimista] = useState<Otimista | null>(null);
  const botaoAjuda = useRef<HTMLButtonElement>(null);
  const retornoDaAjuda = useRef<HTMLElement | null>(null);

  const parceiros = props.visao.modo === 'nivel1' ? props.visao.parceiros : null;
  const nav = useMemo(
    () => (parceiros ? comParceiroAtual(props.navegacao, caminho, parceiros) : props.navegacao),
    [props.navegacao, caminho, parceiros],
  );

  // B0.1: na operação aberta pelo Barney, o menu é o do ERP; o contexto diz por onde se entrou (em texto, não só na cor) e a
  // conta ganha "Voltar ao Barney", que leva à ficha do mesmo parceiro.
  const viaBarney = nav.viaBarney;
  const contextoDoMenu = viaBarney ? `${viaBarney.parceiro} · Acesso via Barney` : props.contexto;
  const propsDaConta = useMemo(
    () => (viaBarney ? { ...props, links: [{ rotulo: 'Voltar ao Barney', href: viaBarney.voltar }, ...props.links] } : props),
    [props, viaBarney],
  );

  const ativo = itemAtivo(nav, caminho);
  const estado: EstadoDaNav = {
    modulo: ativo?.modulo ?? null,
    hrefAtivo: ativo?.item.href ?? (caminho === nav.inicio.href ? nav.inicio.href : null),
  };

  // Trocar de tela fecha a gaveta (inclusive ao abrir a janela de módulo, que muda o endereço e não a página de trás).
  useEffect(() => {
    retornoDaGaveta.current = botaoMenu.current;
    setGaveta(false);
    setAjudaAberta(false);
  }, [endereco]);

  // Ajuda (0.6): a entrada da tela vem da rota; a caixa, da preferência (a mesma conta no servidor e aqui).
  const ajuda = props.ajuda;
  const entradaDaTela = ajuda ? entradaDoCaminho(caminho, ajuda.entradas) : null;
  const preferencia = preferenciaEfetiva(ajuda?.preferencia ?? null, otimista);
  const estadoDaCaixa = entradaDaTela && ajuda?.acoes ? caixaDaTela(entradaDaTela, preferencia) : null;
  const assinatura = assinaturaDaPreferencia(ajuda?.preferencia ?? null);

  const abrirAjuda = useCallback(
    (secao?: string, origem?: HTMLElement | null) => {
      const ativoNoDocumento = document.activeElement as HTMLElement | null;
      retornoDaAjuda.current = origem ?? (ativoNoDocumento && ativoNoDocumento !== document.body ? ativoNoDocumento : botaoAjuda.current);
      setSecaoDaAjuda(secao ?? null);
      setAjudaAberta(true);
    },
    [],
  );

  // Atalho "?" (Shift+/): fora de campo, sem outra janela aberta.
  const temAjuda = entradaDaTela !== null;
  useEffect(() => {
    if (!temAjuda) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName) || alvo.isContentEditable)) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      abrirAjuda(undefined, botaoAjuda.current);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [temAjuda, abrirAjuda]);

  // Telas, ações e parceiros da busca ⌘K, do menu de quem busca (com os nomes curtos e sinônimos do plano só para achar).
  const locais = useMemo<ResultadoDaBusca[]>(() => locaisDaNavegacao(nav, parceiros), [nav, parceiros]);

  const slug = slugNoCaminho(caminho);
  const { buscarInsumos, buscarInsumosDoParceiro } = props;
  const buscarNoServidor = useMemo(() => {
    if (buscarInsumos) return buscarInsumos;
    if (buscarInsumosDoParceiro && slug) return (q: string) => buscarInsumosDoParceiro(slug, q);
    return undefined;
  }, [buscarInsumos, buscarInsumosDoParceiro, slug]);

  function alternarMenu() {
    const novo = !recolhido;
    setRecolhido(novo);
    void acaoGuardarMenu(novo);
  }

  // Área › aba (› o que a página acrescentar: o insumo aberto, "Novo insumo", "Editar"...). A área leva à entrada dela.
  const extra = useTrilhaExtra();
  const trilha: ItemDaTrilha[] = montarTrilha(ativo, extra);
  // Decisão 475: o que não cabe inteiro na trilha (o "…" atrás do corte, quando o topo aperta) sai do Tab — senão ele parava
  // num botão que ninguém vê. Só do Tab: o leitor de tela continua lendo a trilha inteira. A régua é a própria caixa da trilha.
  const trilhaRef = useRef<HTMLOListElement>(null);
  const chaveDaTrilha = trilha.map((t) => t.rotulo).join(' › ');
  useEffect(() => {
    const ol = trilhaRef.current;
    const nav = ol?.closest('nav');
    if (!ol || !nav || typeof ResizeObserver === 'undefined') return;
    const itens = Array.from(ol.children) as HTMLElement[];
    const recalcular = () => {
      const caixa = nav.getBoundingClientRect();
      for (const li of itens) {
        const alvo = li.querySelector<HTMLElement>('a, button');
        if (!alvo) continue;
        const r = li.getBoundingClientRect();
        const cabe = r.width > 0 && r.left >= caixa.left - 1 && r.right <= caixa.right + 1;
        if (cabe) alvo.removeAttribute('tabindex');
        else alvo.setAttribute('tabindex', '-1');
      }
    };
    const observador = new ResizeObserver(recalcular);
    observador.observe(nav);
    itens.forEach((i) => observador.observe(i));
    recalcular();
    return () => {
      observador.disconnect();
      itens.forEach((i) => i.querySelector('a, button')?.removeAttribute('tabindex'));
    };
  }, [chaveDaTrilha]);
  const abas = abasDaArea(nav, ativo);
  const outrasDaArea = abas ? { area: abas.area, telas: abas.abas.filter((a) => a.href !== ativo?.item.href).map((a) => ({ href: a.href, rotulo: a.rotulo })) } : null;

  // Ajuda da tela (24/10): a linha "Como funciona esta tela" fica abaixo do título (PageHeader, via ContextoDaCaixa)
  // e abre o card flutuante; o card abre sozinho na 1ª visita e de novo 7 dias depois, enquanto a caixa valer.
  const acoesDaAjuda = ajuda?.acoes ?? null;
  const aoFecharCaixa = useCallback(
    (fechada: string) =>
      setOtimista((o) => ({ assinatura, fechadas: [...(o?.assinatura === assinatura ? o.fechadas : []), fechada], dicasLigadas: o?.assinatura === assinatura ? o.dicasLigadas : undefined, escolhida: o?.assinatura === assinatura ? o.escolhida : undefined })),
    [assinatura],
  );
  const aoEscolherDicas = useCallback(
    (v: 'manter' | 'desligar') => setOtimista((o) => ({ assinatura, fechadas: o?.assinatura === assinatura ? o.fechadas : [], dicasLigadas: v === 'manter', escolhida: true })),
    [assinatura],
  );
  const caixa = entradaDaTela && ajuda && (
    <CaixaDeAula entrada={entradaDaTela} estado={estadoDaCaixa} acoes={acoesDaAjuda} aoFechar={aoFecharCaixa} aoEscolher={aoEscolherDicas} />
  );
  const telaNoCard = useMemo<TelaNoCard | null>(() => {
    if (!entradaDaTela) return null;
    const caixaFechada = itemFechado(entradaDaTela);
    return {
      titulo: entradaDaTela.titulo,
      blocos: entradaDaTela.aula,
      pendente: !!estadoDaCaixa,
      mudou: !!estadoDaCaixa?.mudou,
      extra: estadoDaCaixa?.perguntar && acoesDaAjuda ? <PerguntaDasDicas acoes={acoesDaAjuda} aoEscolher={aoEscolherDicas} /> : null,
      nunca:
        estadoDaCaixa && acoesDaAjuda
          ? { acao: acoesDaAjuda.fechar, campo: 'caixa', valor: caixaFechada, aoEnviar: () => aoFecharCaixa(caixaFechada) }
          : null,
    };
  }, [entradaDaTela, estadoDaCaixa, acoesDaAjuda, aoEscolherDicas, aoFecharCaixa]);

  const contextoDaAjuda = useMemo(() => ({ abrir: abrirAjuda, disponivel: temAjuda }), [abrirAjuda, temAjuda]);

  return (
    <ContextoDaAjuda.Provider value={contextoDaAjuda}>
      <Suspense fallback={null}>
        <IndicadorDeNavegacao />
      </Suspense>
      <ProvedorDosPontos
        chave={entradaDaTela?.chave ?? null}
        pontos={entradaDaTela?.pontos ?? []}
        caminho={caminho}
        preferencia={ajuda?.preferencia ? preferencia : null}
        ajuda={ajuda}
        tela={telaNoCard}
        podeAbrirSozinho={!ajudaAberta}
        aoVerPassoAPasso={(secao, origem) => abrirAjuda(secao ?? undefined, origem)}
      >
      <CabecalhoIdentidade props={propsDaConta} slug={slug} inicio={nav.inicio.href} menuRecolhido={recolhido} />
      <div
        className={`grid min-h-dvh grid-cols-[minmax(0,1fr)] ${
          recolhido ? 'min-[900px]:grid-cols-[68px_minmax(0,1fr)]' : 'min-[900px]:grid-cols-[232px_minmax(0,1fr)]'
        }`}
      >
        {/* z-30: `sticky` cria contexto de empilhamento. Sem camada própria, o painel do seletor (que passa da lateral e cobre
            o conteúdo) ficaria por baixo do que a página posiciona: cards do hub, barras fixas (z-20), links de tabela no
            toque. Fica acima de tudo o que as telas posicionam até z-20 (teste em `erp-padrao-visual`); a única exceção, a lista
            do seletor de item das fichas (z-30), está registrada lá. Abaixo do véu da ajuda (z-35) e das camadas de tela cheia
            (z-40), que continuam cobrindo a lateral. */}
        <aside
          aria-label="Navegação"
          className="sticky top-0 z-30 hidden h-dvh border-r border-linha bg-lateral min-[900px]:block ff-divisoria-coluna"
        >
          <NavLateral
            nav={nav}
            estado={estado}
            contexto={contextoDoMenu}
            voltar={viaBarney?.voltar}
            versao={props.versao}
            recolhido={recolhido}
            aoRecolher={alternarMenu}
            janelaCentral
          />
        </aside>

        <div className="min-w-0">
          {/* Material translúcido da Apple (decisão 530): o borrão fica no `::before` de `.ff-material` (tokens.css), para os
              popovers fixos da barra continuarem presos à tela. */}
          <header className="ff-material sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-linha px-2 sm:px-4 lg:px-6 ff-divisoria-barra">
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              <button
                ref={botaoMenu}
                type="button"
                onClick={abrirGaveta}
                aria-label="Abrir o menu"
                aria-expanded={gaveta}
                aria-controls="ff-gaveta"
                className={`${BOTAO_ICONE} min-[900px]:hidden`}
              >
                <Menu size={20} aria-hidden />
              </button>
              {/* Recorta na própria caixa: sem espaço (nível 1 a 1024, com dois seletores), a trilha some por trás do corte e nunca
                  passa por baixo dos botões da direita. */}
              <nav aria-label="Você está em" className="hidden min-w-0 overflow-x-clip sm:block">
                <ol ref={trilhaRef} className="flex min-w-0 items-center gap-1.5 text-[13px]">
                  <li className="shrink-0">
                    <Link href={nav.inicio.href} className="ff-transicao rounded-[5px] text-suave hover:text-texto">
                      Início
                    </Link>
                  </li>
                  {/* Abaixo de 1280 px (tablet em pé e deitado, notebook de 1024), os níveis acima da tela dão lugar a "…": fica a tela
                      atual, sem cortar o nome (antes o corte era em 1024 e, a 1024, a trilha de 6 níveis virava "Et… › Im… › Vil…"). */}
                  {/* O "…" é botão (decisão 475): no toque, o título não aparece; tocar abre os níveis escondidos, cada um com o
                      seu link. */}
                  {trilha.length > 1 && (
                    <li className="flex shrink-0 items-center gap-1.5 text-suave xl:hidden">
                      <ChevronRight size={14} aria-hidden className="shrink-0" />
                      <Popover
                        // Nasce do botão (Expansão, decisão 537), como os outros painéis da barra.
                        expansao
                        fixo
                        alinhar="esquerda"
                        largura="w-64"
                        rotulo={`Níveis acima: ${trilha.slice(0, -1).map((t) => t.rotulo).join(', ')}`}
                        conteudoDoBotao={<span aria-hidden>…</span>}
                        classeDoBotao="ff-transicao inline-grid h-8 min-w-8 place-items-center rounded-[5px] px-1 text-suave hover:bg-texto/5 hover:text-texto aria-expanded:bg-texto/5 aria-expanded:text-texto [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11"
                      >
                        {(fechar) => (
                          <ul>
                            {/* Todos os níveis acima da tela, inclusive o pai (abaixo de 1280 px ele também fica só aqui). */}
                            {trilha.slice(0, -1).map((t, n) => (
                              <li key={t.rotulo + n}>
                                {t.href ? (
                                  <Link href={t.href} onClick={fechar} className="ff-transicao flex min-h-11 items-center rounded-[7px] px-3 text-[13px] text-texto hover:bg-texto/5">
                                    {t.rotulo}
                                  </Link>
                                ) : (
                                  <span className="flex min-h-11 items-center px-3 text-[13px] text-suave">{t.rotulo}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </Popover>
                    </li>
                  )}
                  {trilha.map((t, n) => (
                    // Sem espaço, o nome da tela atual é o último a encolher: os níveis de cima cedem três vezes mais rápido.
                    // Abaixo de 1280 px fica só a tela atual; os níveis acima (o pai inclusive) estão no "…" (decisão 475: o pai
                    // espremido encavalava no título no toque, onde o link tem 44 px de largura mínima).
                    <li key={t.rotulo + n} className={`min-w-0 items-center gap-1.5 ${n < trilha.length - 1 ? 'hidden xl:flex' : 'flex'} ${n < trilha.length - 1 ? 'shrink-[3]' : ''}`}>
                      <ChevronRight size={14} aria-hidden className="shrink-0 text-suave" />
                      {t.href && n < trilha.length - 1 ? (
                        <Link href={t.href} className="ff-transicao truncate rounded-[5px] text-suave hover:text-texto">
                          {t.rotulo}
                        </Link>
                      ) : (
                        <span
                          className={`truncate ${n === trilha.length - 1 ? 'font-medium text-texto' : 'text-suave'}`}
                          aria-current={n === trilha.length - 1 ? 'page' : undefined}
                        >
                          {t.rotulo}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </nav>
              {/* Janela de módulo minimizada (UX-MOD-2): a partir de 1440 px, o botão de reabrir mora aqui, na barra, e não cobre
                  botões nem cards da página. Abaixo disso a barra nem sempre tem lugar: com o menu lateral aberto e os dois
                  seletores no tamanho máximo (nomes longos), o botão encostava no seletor de parceiro até 1400 px. O lugar não
                  encolhe abaixo do mínimo do botão (60 px; 76 px com o ponto de alteração): quem cede é a trilha. A mesma consulta
                  de largura da faixa (min-width 1440 px), para os dois nunca aparecerem juntos em largura fracionária. Vazio, não
                  ocupa lugar. */}
              <div id={ID_DA_JANELA_NA_BARRA} className="hidden min-w-[60px] items-center empty:hidden has-[[data-ponto]]:min-w-[76px] min-[1440px]:flex" />
            </div>

            {/* Desde que a trilha aparece (640 px), os botões não encolhem: quem cede é a trilha (já corta com "…"). Sem isso,
                com uma trilha longa os dois lados encolhiam juntos e o menu da pessoa passava da tela (E4, jornada 3, a 1024;
                E5.1, faturamento do dia, a 820). */}
            <div className="flex min-w-0 items-center gap-1 sm:shrink-0 sm:gap-2">
              <SeletorVisao visao={props.visao} />
              <BuscaGlobal locais={locais} buscarNoServidor={buscarNoServidor} />
              {entradaDaTela && (
                <button
                  ref={botaoAjuda}
                  type="button"
                  onClick={() => abrirAjuda(undefined, botaoAjuda.current)}
                  aria-label="Ajuda desta tela"
                  aria-haspopup="dialog"
                  aria-expanded={ajudaAberta}
                  aria-keyshortcuts="?"
                  title="Ajuda desta tela (?)"
                  className={BOTAO_ICONE}
                >
                  <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full border border-current text-[13px] font-semibold leading-none">
                    ?
                  </span>
                </button>
              )}
              <Notificacoes itens={props.notificacoes} area={props.visao.modo === 'nivel1' ? 'barney' : 'erp'} contexto={props.chaveDoContexto} />
              <ContaNaBarra props={propsDaConta} />
            </div>
          </header>

          <main id="conteudo" className="mx-auto w-full max-w-[1400px] px-4 pb-12 pt-6 sm:px-6 lg:px-8">
            {/* Janela minimizada abaixo de 1440 px (a barra do topo nem sempre tem lugar): uma faixa no alto do conteúdo, no fluxo da
                página. Não fica presa: presa, cobriria as barras que as telas prendem abaixo da barra do topo (a busca da
                contagem, por exemplo). Vazia, não ocupa lugar. */}
            <div id={ID_DA_JANELA_NO_CONTEUDO} className="-mx-4 -mt-6 mb-4 empty:hidden sm:-mx-6 lg:-mx-8 min-[1440px]:hidden" />
            <Suspense fallback={null}>
              <VoltarDaNavegacao nav={nav} chaveDoContexto={props.chaveDoContexto} visao={props.visao.modo === 'parceiro' ? props.visao.valor : undefined} />
            </Suspense>
            {/* A caixa "Como funciona" vai para baixo do título (PageHeader): o título vem primeiro. */}
            <ContextoDaCaixa.Provider value={caixa}>{children}</ContextoDaCaixa.Provider>
          </main>
        </div>

        {/* Barra de Módulos do celular e do tablet (decisão 535; antes, as abas da A3): depois do conteúdo na ordem do Tab; só
            abaixo de 900 px, onde não há menu lateral (regras em tokens.css). Só no menu do ERP: o do parceiro e, desde a B0.1,
            a operação aberta pelo Barney (com os atalhos padrão, sem "Editar barra"). No resto do /rodolfo o menu é o dos fluxos
            comerciais internos, fora deste plano. O menu inteiro segue na gaveta do botão de menu do topo. */}
        {nav.rotuloDaArea === 'ERP' && <BarraDeAbas nav={nav} caminho={caminho} barra={props.barra} />}

        {entradaDaTela && ajuda && (
          <GavetaDeAjuda
            aberta={ajudaAberta}
            aoFechar={() => setAjudaAberta(false)}
            entrada={entradaDaTela}
            secao={secaoDaAjuda}
            outras={outrasDaArea}
            preferencia={preferencia}
            acoes={ajuda.acoes}
            contato={ajuda.contato}
            voltarPara={retornoDaAjuda}
            aoReligar={() => setOtimista({ assinatura, fechadas: [], dicasLigadas: true, escolhida: true })}
          />
        )}

        <Dialogo id="ff-gaveta" aberto={gaveta} aoFechar={() => setGaveta(false)} titulo="Menu" gaveta voltarPara={retornoDaGaveta}>
          <div className="min-h-0 flex-1">
            <NavLateral nav={nav} estado={estado} contexto={contextoDoMenu} voltar={viaBarney?.voltar} versao={props.versao} />
          </div>
        </Dialogo>
      </div>
      </ProvedorDosPontos>
    </ContextoDaAjuda.Provider>
  );
}
