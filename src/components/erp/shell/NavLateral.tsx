'use client';

/**
 * Conteúdo do menu lateral (o mesmo na barra fixa do desktop e na gaveta do
 * celular): marca, contexto, SELETOR DE ÁREA no topo, os grupos da área
 * (abrem e fecham; cada item é uma aba) e a versão no rodapé.
 *
 * Visual da Apple (decisão 531, fatia A2): os itens formam uma LISTA, uma
 * linha por tela, com o ícone à esquerda e o nome alinhado, como a barra lateral
 * do iPad (a regra está em `tokens.css`, `.ff-nav-lista`). O nome nunca é
 * cortado: quebra em linhas e a linha cresce. Item ativo = a linha preenchida
 * na cor da área, com o nome e o ícone claros, em 600 e com `aria-current`. No
 * Início, cada área vem com o quadrado de cor cheia, como nos Ajustes do
 * iPhone. Recolhido (desktop): só ícones, com nome acessível e dica.
 *
 * O seletor abre a GRADE DE MÓDULOS (referência de 12/11/2026): um bloco por
 * área em uso, com ícone de cor cheia, nome e função, e, num grupo separado, o
 * catálogo "Em breve": texto e selo, sem link, botão ou consulta.
 */

import Link from 'next/link';
import { useCallback, useId, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ChevronDown, ChevronsUpDown, Home, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { COR, type ModuloNav, type Navegacao } from '@/lib/erp/modulos';
import { IconeDoModulo } from '../ui/cabecalho';
import { SeloEmBreve, SeloNaoLiberado } from '../ui/em-breve';
import { Icone } from './icones';
import { andarPelaGrade, vizinhoNaGrade } from './grade-teclado';
import { JanelaDeModulos } from './JanelaDeModulos';
import { Popover } from './Popover';

export interface EstadoDaNav {
  /** Área mostrada no menu (a do item ativo; no hub, nenhuma). */
  modulo: ModuloNav | null;
  hrefAtivo: string | null;
}

// Linha da lista: ícone à esquerda, nome alinhado à esquerda; 44 px de altura mínima (alvo de toque) e cresce com o nome.
const ITEM = 'ff-nav-item ff-identidade-modulo ff-transicao flex w-full text-texto';
const ITEM_ABERTO = 'min-h-11 items-center gap-3 px-3 py-2 text-left';
// Recolhido: 44 px na gaveta (toque); 40 px na barra fixa do desktop (≥ 900 px).
const ITEM_RECOLHIDO = 'min-h-11 min-[900px]:min-h-10 items-center justify-center';
const LISTA = 'ff-nav-lista';

export function NavLateral({
  nav,
  estado,
  contexto,
  voltar,
  versao,
  recolhido = false,
  aoRecolher,
  janelaCentral = false,
}: {
  nav: Navegacao;
  estado: EstadoDaNav;
  contexto: string;
  /** B0.1 · na operação aberta pelo Barney: a ficha do mesmo parceiro no Barney ("Voltar ao Barney"). */
  voltar?: string;
  versao: string;
  recolhido?: boolean;
  /** Só na barra do desktop (a gaveta não recolhe). */
  aoRecolher?: () => void;
  /**
   * Decisão 537 · só na lateral do computador: o seletor abre a janela de Módulos no centro da área de trabalho (o formato
   * desktop da prévia "Um modal, três formatos"). Na gaveta do celular, o painel de sempre, preso ao seletor.
   */
  janelaCentral?: boolean;
}) {
  const { modulo, hrefAtivo } = estado;
  const noHub = !modulo;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={`flex h-16 shrink-0 items-center border-b border-linha ${recolhido ? 'justify-center px-2' : 'px-4'}`}
      >
        <Link href={nav.inicio.href} aria-label="Início" className="flex min-h-11 items-center gap-3 rounded-[5px] text-[14px] font-semibold">
          <Home size={20} aria-hidden />{!recolhido && <span>Início</span>}
        </Link>
      </div>

      {/* O contexto (parceiro · situação) quebra em linhas: na lateral compacta, cortar o nome do parceiro esconderia onde a pessoa está. */}
      {!recolhido && <p className="break-words px-4 pt-3 text-[12px] leading-snug text-suave">{contexto}</p>}
      {/* B0.1: a volta à gestão fica junto do contexto, no menu lateral e na gaveta (no celular, também no menu da conta).
          Recolhido, só o ícone, com o nome para o leitor de tela e a dica. */}
      {voltar &&
        (recolhido ? (
          <div className="flex justify-center px-2 pt-3">
            <Link
              href={voltar}
              aria-label="Voltar ao Barney"
              title="Voltar ao Barney"
              className="ff-transicao grid h-10 w-10 place-items-center rounded-[8px] text-suave hover:bg-texto/5 hover:text-texto"
            >
              <ArrowLeft size={18} aria-hidden />
            </Link>
          </div>
        ) : (
          <div className="px-4">
            <Link
              href={voltar}
              className="ff-transicao inline-flex min-h-11 items-center gap-1.5 rounded-[5px] text-[13px] text-suave underline underline-offset-2 hover:text-texto"
            >
              <ArrowLeft size={14} aria-hidden />
              Voltar ao Barney
            </Link>
          </div>
        ))}

      {/* 8 px de lado, como a lista abaixo: o seletor e as linhas ficam alinhados. */}
      <div className={`shrink-0 px-2 ${recolhido ? 'pt-3' : 'pt-2'}`}>
        {janelaCentral ? (
          <SeletorComJanela nav={nav} atual={modulo} recolhido={recolhido} />
        ) : (
          <SeletorDeModulo nav={nav} atual={modulo} recolhido={recolhido} />
        )}
      </div>

      {/* Barra de rolagem fina: com a barra clássica (Windows), o nome ainda cabe na linha quando o menu rola. */}
      {/* 8 px de lado: o anel de foco (3 px + 4 px de folga) cabe inteiro sem ser cortado pela rolagem do menu. */}
      <nav aria-label="Menu" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 [scrollbar-width:thin]">
        {noHub ? (
          <ul className={`${LISTA} mt-3`} data-recolhido={recolhido}>
            {/* No Início, cada área com o quadrado de cor cheia, como nos Ajustes do iPhone. */}
            <li>
              <ItemDoMenu
                href={nav.inicio.href}
                rotulo="Início"
                icone="inicio"
                cor={COR.inicio}
                ativo={hrefAtivo === nav.inicio.href}
                recolhido={recolhido}
                quadrado
              />
            </li>
            {nav.modulos
              .filter((m) => m.href)
              .map((m) => (
                <li key={m.chave}>
                  <ItemDoMenu href={m.href!} rotulo={m.nome} icone={m.icone} cor={m.cor} ativo={false} recolhido={recolhido} quadrado naoLiberado={m.naoLiberado} />
                </li>
              ))}
          </ul>
        ) : (
          modulo.grupos.map((g) =>
            // Grupo de um item só que repete o nome ("INSUMOS › Insumos"): fica só o item, sem o rótulo que abre e fecha. Se o rótulo diz
            // outra coisa ("RELATÓRIOS › Consumo e conciliação"), ele fica: é ele que mostra onde a tela mora.
            g.itens.length === 1 && g.itens[0].rotulo.toLowerCase() === g.rotulo.toLowerCase() ? (
              <ul key={g.rotulo} className={`${LISTA} mt-3`} data-recolhido={recolhido}>
                <li>
                  <ItemDoMenu
                    href={g.itens[0].href}
                    rotulo={g.itens[0].rotulo}
                    icone={g.itens[0].icone}
                    cor={modulo.cor}
                    ativo={hrefAtivo === g.itens[0].href}
                    recolhido={recolhido}
                    naoLiberado={g.itens[0].naoLiberado}
                  />
                </li>
              </ul>
            ) : (
            <Grupo key={g.rotulo} rotulo={g.rotulo} icone={g.icone} cor={modulo.cor} recolhido={recolhido}>
              {g.itens.map((i) => (
                <li key={i.href}>
                  <ItemDoMenu
                    href={i.href}
                    rotulo={i.rotulo}
                    icone={i.icone}
                    cor={modulo.cor}
                    ativo={hrefAtivo === i.href}
                    recolhido={recolhido}
                    naoLiberado={i.naoLiberado}
                  />
                </li>
              ))}
            </Grupo>
            ),
          )
        )}
      </nav>

      <div
        className={`flex shrink-0 items-center border-t border-linha py-2 ${recolhido ? 'flex-col gap-1 px-2' : 'justify-between gap-2 px-4'}`}
      >
        <span className={`text-[12px] tabular-nums text-suave ${recolhido ? 'sr-only' : ''}`}>{versao}</span>
        {aoRecolher && (
          <button
            type="button"
            onClick={aoRecolher}
            aria-label={recolhido ? 'Abrir o menu' : 'Recolher o menu'}
            title={recolhido ? 'Abrir o menu' : 'Recolher o menu'}
            className="ff-transicao inline-grid h-10 w-10 place-items-center rounded-botao text-suave hover:bg-texto/5 hover:text-texto"
          >
            {recolhido ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
          </button>
        )}
      </div>
    </div>
  );
}

function ItemDoMenu({
  href,
  rotulo,
  icone,
  cor,
  ativo,
  recolhido,
  quadrado = false,
  naoLiberado = false,
}: {
  href: string;
  rotulo: string;
  icone: Parameters<typeof Icone>[0]['nome'];
  cor: string;
  ativo: boolean;
  recolhido: boolean;
  /** Área no Início: o ícone no quadrado de cor cheia (desenho claro), como nos Ajustes do iPhone. */
  quadrado?: boolean;
  /** B0.1 · só no nível 1: módulo que existe, mas não está liberado para este parceiro (texto abaixo do nome). */
  naoLiberado?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={ativo ? 'page' : undefined}
      title={recolhido ? (naoLiberado ? `${rotulo} · não liberado para este parceiro` : rotulo) : undefined}
      className={`${ITEM} ${recolhido ? ITEM_RECOLHIDO : ITEM_ABERTO}`}
      style={{ '--cor-modulo': cor } as CSSProperties}
    >
      {/* Recolhido, o Início segue com o ícone de 18 px na tinta da área: o quadrado é só da lista aberta. */}
      {quadrado && !recolhido ? (
        <IconeDoModulo icone={icone} cor={cor} tamanho={28} variante="cheio" />
      ) : (
        <Icone nome={icone} size={recolhido ? 18 : 20} className="ff-nav-icone shrink-0" />
      )}
      {/* O nome de uma área é longo ("Estoque e Movimentações"): quebra em quantas linhas precisar, nunca corta. */}
      <span className={recolhido ? 'sr-only' : 'ff-nav-rotulo block min-w-0 flex-1 leading-snug'}>
        {rotulo}
        {naoLiberado && (
          // Em linha própria, fora da tinta do item ativo: é estado do módulo, não parte do nome.
          <span className="block text-[12px] font-normal text-suave">
            Não liberado<span className="sr-only"> para este parceiro</span>
          </span>
        )}
      </span>
    </Link>
  );
}

function Grupo({
  rotulo,
  icone,
  cor,
  recolhido,
  children,
}: {
  rotulo: string;
  icone: Parameters<typeof Icone>[0]['nome'];
  cor: string;
  recolhido: boolean;
  children: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(true);
  if (recolhido) {
    // Recolhido: o ícone do grupo fica como âncora (com o nome para leitor de tela e na dica).
    return (
      <div className="ff-identidade-modulo mt-3 border-t border-linha pt-3 first:mt-2 first:border-t-0" style={{ '--cor-modulo': cor } as CSSProperties}>
        <div title={rotulo} className="flex h-6 items-center justify-center text-suave/80">
          <Icone nome={icone} size={13} aria-hidden className="ff-nav-icone" />
          <span className="sr-only">{rotulo}</span>
        </div>
        <ul className={`${LISTA} mt-1`} data-recolhido>{children}</ul>
      </div>
    );
  }
  return (
    <div className="ff-identidade-modulo mt-4" style={{ '--cor-modulo': cor } as CSSProperties}>
      {/* Cabeçalho de seção da barra lateral da Apple: o nome em letra normal (sem caixa alta) e a seta de abrir e fechar. */}
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
        className="ff-transicao flex min-h-11 w-full items-center gap-2 rounded-[7px] px-3 text-[13px] font-semibold text-suave hover:text-texto min-[900px]:min-h-8"
      >
        <span className="min-w-0 flex-1 py-1 text-left leading-snug">{rotulo}</span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 transition-transform ${aberto ? '' : '-rotate-90'}`} />
      </button>
      {aberto && <ul className={`${LISTA} mt-1`}>{children}</ul>}
    </div>
  );
}

/** O conteúdo do seletor (o ícone da área, o nome, o resumo e as setas): o mesmo nos dois acionadores. */
function CaraDoSeletor({ nav, atual, recolhido }: { nav: Navegacao; atual: ModuloNav | null; recolhido: boolean }) {
  const nome = atual?.nome ?? 'Início';
  const sub = atual?.resumo ?? atual?.subtitulo ?? nav.inicio.titulo;
  return (
    <>
      <IconeDoModulo icone={atual?.icone ?? 'inicio'} cor={atual?.cor ?? COR.inicio} tamanho={recolhido ? 36 : 32} variante="cheio" />
      {!recolhido && (
        <>
          {/* Nome e resumo quebram em linhas (nunca cortam): a lateral é estreita e o nome da área é o que diz onde se está. */}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span className="block text-[13px] font-semibold leading-tight text-texto">{nome}</span>
            <span className="mt-0.5 block text-[12px] leading-tight text-suave">{sub}</span>
          </span>
          <ChevronsUpDown size={14} aria-hidden className="shrink-0 text-suave" />
        </>
      )}
    </>
  );
}

/**
 * Decisão 537 · o seletor da lateral do computador: continua dizendo em que área a pessoa está, e abre a janela de Módulos
 * no centro da área de trabalho (quatro colunas, busca), pela Expansão a partir dele. Mesmo comportamento do painel: não
 * bloqueia, Escape devolve o foco ao seletor, clique fora e foco que sai fecham, trocar de tela fecha.
 */
function SeletorComJanela({ nav, atual, recolhido }: { nav: Navegacao; atual: ModuloNav | null; recolhido: boolean }) {
  const [aberta, setAberta] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const id = useId();
  const fechar = useCallback((devolverFoco: boolean) => {
    setAberta(false);
    if (devolverFoco) botao.current?.focus();
  }, []);
  const nome = atual?.nome ?? 'Início';
  return (
    <div className="ff-identidade-modulo" style={{ '--cor-modulo': atual?.cor ?? COR.inicio } as CSSProperties}>
      <button
        ref={botao}
        type="button"
        aria-label={`Área: ${nome}. Trocar de área`}
        aria-haspopup="dialog"
        aria-expanded={aberta}
        aria-controls={aberta ? id : undefined}
        onClick={() => setAberta((v) => !v)}
        className={`ff-seletor-modulo ff-transicao flex w-full items-center gap-2.5 rounded-nav border text-left ${recolhido ? 'justify-center p-1.5' : 'p-2'}`}
      >
        <CaraDoSeletor nav={nav} atual={atual} recolhido={recolhido} />
      </button>
      {aberta && <JanelaDeModulos id={id} nav={nav} atual={atual} botao={botao} aoFechar={fechar} formato="central" />}
    </div>
  );
}

function SeletorDeModulo({ nav, atual, recolhido }: { nav: Navegacao; atual: ModuloNav | null; recolhido: boolean }) {
  const nome = atual?.nome ?? 'Início';
  return (
    <div className="ff-identidade-modulo" style={{ '--cor-modulo': atual?.cor ?? COR.inicio } as CSSProperties}>
    <Popover
      rotulo={`Área: ${nome}. Trocar de área`}
      alinhar="esquerda"
      // Na barra do desktop o painel passa da lateral e cobre o conteúdo (620 px: quatro colunas); na gaveta do celular ele
      // fica na largura dela, sem vazar (duas colunas).
      largura="w-[620px] max-[899px]:w-full"
      // A grade nasce do seletor (Expansão, decisão 535), como a janela de Módulos da barra do celular.
      expansao
      classeDoBotao={`ff-seletor-modulo ff-transicao flex w-full items-center gap-2.5 rounded-nav border text-left ${
        recolhido ? 'justify-center p-1.5' : 'p-2'
      }`}
      conteudoDoBotao={<CaraDoSeletor nav={nav} atual={atual} recolhido={recolhido} />}
    >
      {(fechar) => <AreasDoSeletor nav={nav} atual={atual} aoEscolher={fechar} />}
    </Popover>
    </div>
  );
}

/**
 * O que o seletor de áreas abre: a grade de módulos. As áreas em uso são links (a atual marcada) e, num grupo separado e
 * com nome próprio, vem o catálogo "Em breve" (texto e selo). A mesma fonte do hub: `nav.modulos`.
 */
export function AreasDoSeletor({ nav, atual, aoEscolher }: { nav: Navegacao; atual: ModuloNav | null; aoEscolher: () => void }) {
  const emUso = nav.modulos.filter((m) => m.href);
  const emBreve = nav.modulos.filter((m) => !m.href);
  const idAreas = useId();
  const idEmBreve = useId();
  return (
    // A altura desconta o que fica acima do painel: marca, contexto e o próprio seletor (≈ 250 px na barra do desktop); na
    // gaveta do celular entram ainda o cabeçalho "Menu" e o contexto em até três linhas (≈ 310 px). A grade rola por dentro.
    // Piso de 200 px: em tela muito baixa (celular deitado) o painel pode passar do pé e quem rola é a gaveta.
    <div
      className="max-h-[max(200px,min(70vh,calc(100dvh-250px)))] overflow-y-auto overscroll-contain max-[899px]:max-h-[max(200px,min(70vh,calc(100dvh-310px)))]"
      onKeyDown={andarPelaGradeDoSeletor}
    >
      {/* avoid-ai-design-ignore: SD4 — rótulo de grupo em caixa alta no seletor de áreas (contrato do shell; os grupos do menu
          lateral são em letra normal desde a decisão 531). */}
      <p id={idAreas} className={`${ROTULO_DO_GRUPO} pt-2`}>
        Áreas
      </p>
      <ul aria-labelledby={idAreas} className={GRADE_DE_MODULOS}>
        <li>
          <BlocoDeModulo
            href={nav.inicio.href}
            nome={nav.inicio.titulo}
            sub="Todas as áreas"
            icone="inicio"
            cor={COR.inicio}
            atual={!atual}
            aoEscolher={aoEscolher}
          />
        </li>
        {emUso.map((m) => (
          <li key={m.chave}>
            <BlocoDeModulo
              href={m.href!}
              nome={m.nome}
              sub={m.resumo ?? m.subtitulo}
              icone={m.icone}
              cor={m.cor}
              atual={atual?.chave === m.chave}
              aoEscolher={aoEscolher}
              naoLiberado={m.naoLiberado}
            />
          </li>
        ))}
      </ul>
      {emBreve.length > 0 && (
        <>
          {/* avoid-ai-design-ignore: SD4 — rótulo de grupo em caixa alta no seletor de áreas, como "Áreas" acima. */}
          <p id={idEmBreve} className={`${ROTULO_DO_GRUPO} mt-1.5 border-t border-linha pt-3`}>
            Em breve
          </p>
          <ul aria-labelledby={idEmBreve} className={GRADE_DE_MODULOS}>
            {emBreve.map((m) => (
              <li key={m.chave}>
                <BlocoEmBreve nome={m.nome} sub={m.subtitulo} icone={m.icone} cadeado={m.cadeado} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const ROTULO_DO_GRUPO = 'px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.11em] text-suave';
const GRADE_DE_MODULOS = 'ff-grade-modulos';
const BLOCO = 'ff-bloco-modulo';
// Nome e função quebram em linhas (nunca cortam): o bloco cresce com o texto.
const NOME_DO_BLOCO = 'mt-2.5 block text-[14px] leading-tight text-texto [overflow-wrap:anywhere]';
const FUNCAO_DO_BLOCO = 'mt-1 block text-[12px] leading-snug text-suave [overflow-wrap:anywhere]';

// As setas da grade moram em `grade-teclado.ts` (a janela de Módulos usa as mesmas, decisão 537); o nome continua exportado
// daqui para quem já o importava.
export { vizinhoNaGrade };
const andarPelaGradeDoSeletor = andarPelaGrade('a.ff-bloco-modulo');

function BlocoDeModulo({
  href,
  nome,
  sub,
  icone,
  cor,
  atual,
  aoEscolher,
  naoLiberado = false,
}: {
  href: string;
  nome: string;
  sub: string;
  icone: Parameters<typeof Icone>[0]['nome'];
  cor: string;
  atual: boolean;
  aoEscolher: () => void;
  /** B0.1 · só no nível 1: o selo "Não liberado" (o módulo existe, mas não está liberado para este parceiro). */
  naoLiberado?: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={aoEscolher}
      aria-current={atual ? 'true' : undefined}
      className={`ff-identidade-modulo ${BLOCO} ff-transicao`}
      style={{ '--cor-modulo': cor } as CSSProperties}
    >
      <IconeDoModulo icone={icone} cor={cor} tamanho={44} variante="cheio" />
      <span className={`ff-bloco-nome ${NOME_DO_BLOCO} font-semibold`}>{nome}</span>
      <span className={FUNCAO_DO_BLOCO}>{sub}</span>
      {naoLiberado && <SeloNaoLiberado className="mt-1.5" />}
    </Link>
  );
}

/**
 * Módulo do catálogo ainda sem tela: nome, finalidade e o selo, como texto. Não é link nem botão, não recebe foco e não
 * dispara nada; quem diz o estado é o rótulo do grupo e a palavra do selo (não há controle para marcar como desabilitado).
 * Sem cor de área: o bloco não carrega a identidade de módulo e o ícone é só o contorno tracejado.
 */
function BlocoEmBreve({
  nome,
  sub,
  icone,
  cadeado,
}: {
  nome: string;
  sub: string;
  icone: Parameters<typeof Icone>[0]['nome'];
  cadeado?: boolean;
}) {
  return (
    <div className={BLOCO}>
      <IconeDoModulo icone={icone} cor={COR.futuro} tamanho={44} variante="futuro" />
      <span className={`${NOME_DO_BLOCO} font-medium`}>{nome}</span>
      <span className={FUNCAO_DO_BLOCO}>{sub}</span>
      <SeloEmBreve cadeado={cadeado} className="mt-1.5" />
    </div>
  );
}
