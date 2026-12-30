'use client';

import { useContext, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Info, ChartPie, ChevronRight, ImageOff, Puzzle, SlidersHorizontal, Star, X, Zap } from 'lucide-react';
import './engenharia.css';
import { calcularMatriz, periodoAnterior, dimensoes, grupos, type CortesMatriz, type Dimensao, type LinhaEngenharia, type PontoEngenharia, type Recorte } from '@/lib/erp/cardapio-engenharia';
import { FAIXAS_DO_CMV } from '@/lib/erp/cmv-faixas-campos';
import { formatarDinheiro } from '@/lib/erp/unidades';
import { PageHeader } from '../../ui/cabecalho';
import { COR } from '@/lib/erp/modulos';
import { Dialogo } from '../../ui/Dialogo';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { classeDeBotao } from '../../ui/estilos';
import { Aviso } from '../../ui/superficies';
import { APRESENTACAO_DA_FAIXA, corDoAnel, type CorDaFaixa } from './farol';

const anel = (cor: CorDaFaixa | null) => ({ '--ring': corDoAnel(cor) } as React.CSSProperties);

type Dados = {
  atual: readonly LinhaEngenharia[];
  anterior: readonly LinhaEngenharia[];
  cortes: CortesMatriz;
  destaqueInicial?: string;
  /** Miniaturas JPEG sintéticas incorporadas, sem URLs ou requisições externas. */
  fotosJpeg?: Readonly<Record<string, string>>;
};
type Selecao = { filtro: Recorte; cortes: CortesMatriz };
const rotulos: Record<Dimensao, string> = {
  rede: 'Rede', loja: 'Loja', vitrine: 'Vitrine', setor: 'Setor', subsetor: 'Subsetor',
  canal: 'Canal', dia: 'Dia', turno: 'Turno', itemId: 'Destacar produto',
};
const canais = { IFOOD: 'iFood', DELIVERY_PROPRIO: 'Delivery próprio', LOJA: 'Salão' };
const percentual = (bp: number | null) => bp === null ? 'Pendente' :
  (bp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
const campo = 'min-h-11 w-full rounded-campo border border-linha bg-fundo px-3 text-texto';

function Filtros({ linhas, inicial, selecao, aplicar }: {
  linhas: readonly LinhaEngenharia[]; inicial: CortesMatriz; selecao: Selecao; aplicar: (s: Selecao) => void;
}) {
  const fechar = useContext(FecharFiltro);
  const [erro, setErro] = useState('');
  function confirmar(s: Selecao) {
    aplicar(s);
    fechar?.();
  }
  return (
    <form className="grid gap-4 p-4" onSubmit={e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const filtro: Recorte = { de: String(f.get('de')), ate: String(f.get('ate')) };
      if (filtro.de && filtro.ate && filtro.de > filtro.ate) return setErro('Confira as datas do período.');
      for (const c of dimensoes) filtro[c] = f.getAll(c).map(String);
      confirmar({ filtro, cortes: {
        mixBp: Math.round(Number(f.get('mix')) * 100),
        contribuicao: Math.round(Number(f.get('margem')) * 100),
      } });
    }}>
      <button type="button" className={classeDeBotao('secundario', 'justify-self-end')} onClick={() => confirmar({ filtro: {}, cortes: inicial })}>Limpar</button>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Mix mínimo (%)<input className={campo} name="mix" type="number" required min={0} max={100} step="0.01" defaultValue={selecao.cortes.mixBp / 100} /></label>
        <label>Contribuição (R$)<input className={campo} name="margem" type="number" required min={-1000000} max={1000000} step="0.01" defaultValue={selecao.cortes.contribuicao / 100} /></label>
        <label>De<input className={campo} type="date" name="de" defaultValue={selecao.filtro.de} /></label>
        <label>Até<input className={campo} type="date" name="ate" defaultValue={selecao.filtro.ate} /></label>
      </div>
      {dimensoes.map(c => {
        const opcoes = new Map(linhas.map(l => [l[c], c === 'itemId' ? l.nome : c === 'canal' ? canais[l.canal] : l[c]]));
        return <fieldset key={c}>
          <legend className="font-semibold">{rotulos[c]}</legend>
          <div className="flex flex-wrap gap-x-4">{[...opcoes].map(([valor, nome]) =>
            <label key={valor} className="inline-flex min-h-11 items-center gap-2">
              <input name={c} value={valor} type="checkbox" defaultChecked={selecao.filtro[c]?.includes(valor)} />{nome}
            </label>)}</div>
        </fieldset>;
      })}
      {erro && <p role="alert">{erro}</p>}
      <RodapeDoFiltro />
    </form>
  );
}

type Ponto = PontoEngenharia;
type Abrir = (p: Ponto, alvo: HTMLButtonElement) => void;
const singular = ['Quebra-cabeça', 'Estrela', 'Abacaxi', 'Cavalo de batalha'];
const base = (p: Ponto) => p.base === 'ESTIMADA' ? 'Estimada' : 'Realizada';
const numero = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function Abacaxi() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden>
    <path d="M9 8 6 3l4 2 2-4 2 4 4-2-3 5" /><rect x="5" y="8" width="14" height="15" rx="7" />
  </svg>;
}
const icones = [Puzzle, Star, Abacaxi, Zap];

const orientacao = [
  { acao: 'Testar destaque', leitura: 'Vende pouco e tem boa contribuição por unidade.', dica: 'Teste uma foto mais clara, uma descrição direta ou uma posição de maior destaque no cardápio. Depois confira se as vendas aumentaram.' },
  { acao: 'Manter e destacar', leitura: 'Vende muito e tem boa contribuição por unidade.', dica: 'Mantenha o produto visível. Acompanhe o custo dos ingredientes e evite que falte nos horários de maior procura.' },
  { acao: 'Rever ou tirar', leitura: 'Vende pouco e tem baixa contribuição por unidade.', dica: 'Avalie se vale reformular a receita ou a apresentação. Antes de retirar, confira se o item ajuda a vender combos ou atende a um público específico.' },
  { acao: 'Revisar custo e preço', leitura: 'Vende muito e tem baixa contribuição por unidade.', dica: 'Confira o custo dos ingredientes, as porções, a embalagem e as taxas. Simule o efeito de um ajuste de preço antes de decidir.' },
] as const;

function Quadrantes({ pontos, total, cortes, largo }: {
  pontos: Ponto[]; total: number | null; cortes: CortesMatriz; largo: boolean;
}) {
  const [ativo, escolher] = useState<number | null>(null);
  const origem = useRef<HTMLButtonElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  const painel = useId();
  const titulo = ativo === null ? '' : grupos[ativo];
  const guia = ativo === null ? null : orientacao[ativo];
  useEffect(() => {
    if (ativo !== null && largo) fechar.current?.focus({ preventScroll: true });
  }, [ativo, largo]);
  function voltar() {
    escolher(null);
    origem.current?.focus({ preventScroll: true });
  }
  const texto = guia && <div className="eng-texto">
    <p><strong>{guia.leitura}</strong> {guia.dica}</p>
    <p>Os cortes deste recorte são {percentual(cortes.mixBp)} das unidades vendidas e {formatarDinheiro(cortes.contribuicao)} de contribuição por unidade.
      O anel mostra o CMV separadamente. Nenhuma mudança é automática.</p>
  </div>;
  return <>
    <div className="eng-categorias">{grupos.map((grupo, i) => {
      const Icone = icones[i];
      const n = pontos.filter(p => p.grupo === grupo).length;
      const quantidade = total === null ? 'Pendente' : n + (n === 1 ? ' item' : ' itens');
      return <button type="button" key={grupo} data-quadrante={i} aria-haspopup="dialog"
        aria-label={'Entender ' + grupo + ' · ' + quantidade + ' · ' + orientacao[i].acao}
        aria-expanded={ativo === i} aria-controls={ativo === i ? painel : undefined}
        onClick={e => { origem.current = e.currentTarget; escolher(i); }}>
        <Icone aria-hidden/><span><strong>{grupo}</strong><small>{orientacao[i].acao}</small></span>
        <b>{total === null ? '—' : n}</b><Info aria-hidden/>
      </button>;
    })}</div>
    {largo && guia && <section className="eng-guia" role="dialog" aria-label={titulo} id={painel}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); voltar(); } }}>
      <div><h2>{titulo}</h2>{texto}</div>
      <button ref={fechar} type="button" aria-label="Fechar orientação" onClick={voltar}><X size={18}/></button>
    </section>}
    <Dialogo aberto={!largo && !!guia} aoFechar={voltar} titulo={titulo} voltarPara={origem}
      id={!largo ? painel : undefined} sheet className="w-[min(30rem,calc(100vw-2rem))]">
      <div className="p-5">{texto}</div>
    </Dialogo>
  </>;
}


function Foto({ ponto, fotos }: { ponto: Ponto; fotos?: Dados['fotosJpeg'] }) {
  const jpeg = fotos?.[ponto.itemId];
  return <span className="eng-foto" data-miniatura={ponto.itemId}>
    {jpeg && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(jpeg)
      ? <span role="img" aria-label={ponto.nome} style={{ backgroundImage: 'url(data:image/jpeg;base64,' + jpeg + ')' }} />
      : <><ImageOff aria-hidden size={18} /><span className="sr-only">Sem foto</span></>}
  </span>;
}

function escalaDosEixos(pontos: Ponto[], cortes: CortesMatriz) {
  const maxX = pontos.reduce((m, p) => Math.max(m, p.mixBp), cortes.mixBp);
  const minimo = pontos.reduce((m, p) => Math.min(m, p.contribuicao), cortes.contribuicao);
  const maximo = pontos.reduce((m, p) => Math.max(m, p.contribuicao), cortes.contribuicao);
  const limite = Math.min(10000, Math.max(800, 800 * Math.ceil(maxX * 1.08 / 800)));
  const passo = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.max(1, maximo - minimo)))) / 2);
  const piso = Math.floor((minimo - passo * .3) / passo) * passo;
  const topo = Math.ceil((maximo + passo * .3) / passo) * passo;
  return {
    limite, piso, topo,
    x: (bp: number) => bp * 100 / limite,
    y: (valor: number) => (topo - valor) * 100 / (topo - piso),
  };
}

function Matriz({ escala, pontos, anteriores, cortes, abrir, escolhido }: {
  escala: Ponto[]; pontos: Ponto[]; anteriores: Ponto[]; cortes: CortesMatriz; abrir: Abrir; escolhido?: Ponto;
}) {
  const { limite, piso, topo, x, y } = escalaDosEixos([...escala, ...anteriores], cortes);
  const cx = x(cortes.mixBp), cy = y(cortes.contribuicao);
  const antes = new Map(anteriores.map(p => [p.itemId, p]));
  const seta = useId();
  return <div className="eng-grafico" role="group" aria-label="Popularidade e margem por unidade">
    <span className="eng-eixo-y">Margem por unidade (R$)</span>
    <div className="eng-campo">
      {Array.from({ length: 11 }, (_, i) => <span key={i}>
        {i <= 8 && <span className="eng-tick-x" style={{ left: i * 12.5 + '%' }}>{percentual(i * limite / 8)}</span>}
        <span className="eng-tick-y" style={{ top: i * 10 + '%' }}>{numero((topo - i * (topo - piso) / 10) / 100)}</span>
      </span>)}
      {grupos.map((g, i) => <div key={g} data-quadrante={i} className="eng-quadrante" aria-hidden style={{
        left: (i % 2 ? cx : 0) + '%', top: (i < 2 ? 0 : cy) + '%',
        width: (i % 2 ? 100 - cx : cx) + '%', height: (i < 2 ? cy : 100 - cy) + '%',
      }}><span>{g}</span></div>)}
      <svg className="eng-rastros" aria-hidden>
        <defs><marker id={seta} markerWidth="8" markerHeight="8" refX="5" refY="3" orient="auto">
          <path d="M1,1 L5,3 L1,5" fill="none" stroke="currentColor" strokeWidth="1" />
        </marker></defs>
        {pontos.map(p => {
          const a = antes.get(p.itemId);
          if (!a || (escolhido && p !== escolhido) || (a.mixBp === p.mixBp && a.contribuicao === p.contribuicao)) return null;
          const ax = x(a.mixBp), ay = y(a.contribuicao), bx = x(p.mixBp), by = y(p.contribuicao);
          return <g key={p.itemId} stroke="currentColor" fill="none" strokeWidth="1.8" strokeDasharray="5 4">
            <circle cx={ax + '%'} cy={ay + '%'} r="14" />
            <line x1={ax + (bx - ax) * .2 + '%'} y1={ay + (by - ay) * .2 + '%'}
              x2={ax + (bx - ax) * .76 + '%'} y2={ay + (by - ay) * .76 + '%'} markerEnd={'url(#' + seta + ')'} />
          </g>;
        })}
      </svg>
      {pontos.map(p => <button key={p.itemId} type="button" className="eng-bolha" data-quadrante={grupos.indexOf(p.grupo)}
        aria-pressed={escolhido === p}
        aria-label={p.nome + ' · ' + p.grupo + ' · ' + percentual(p.mixBp) + ' · ' + formatarDinheiro(p.contribuicao) + ' · ' + base(p)}
        onClick={e => abrir(p, e.currentTarget)} style={{ ...anel(APRESENTACAO_DA_FAIXA[p.faixa].cor), left: x(p.mixBp) + '%', top: y(p.contribuicao) + '%' }}>
        <span className="eng-circulo" />
        <span className="eng-etiqueta" data-lado={x(p.mixBp) > 75 ? 'direita' : x(p.mixBp) < 25 ? 'esquerda' : undefined}>{p.nome}</span>
      </button>)}
    </div>
    <span className="eng-eixo-x">Popularidade</span>
  </div>;
}

function Detalhe({ ponto, anterior, comparar, fotos, fechar, ficha }: {
  ponto: Ponto; anterior?: Ponto; comparar: boolean; fotos?: Dados['fotosJpeg']; fechar?: () => void; ficha: () => void;
}) {
  const faixa = APRESENTACAO_DA_FAIXA[ponto.faixa], indice = grupos.indexOf(ponto.grupo);
  const revisar = ponto.faixa === 'critico' || ponto.faixa === 'atencao';
  return <div className="eng-detalhe" data-quadrante={indice} style={anel(faixa.cor)}>
    <div className="eng-resumo">
      <Foto ponto={ponto} fotos={fotos} />
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-1">
          <h2>{ponto.nome}</h2>
          {fechar && <button className="eng-fechar" aria-label="Fechar detalhe" type="button" onClick={fechar}><X size={23} /></button>}
        </div>
        <div className="eng-selos"><span className="eng-grupo">{singular[indice]}</span>
          <span className="eng-faixa">{faixa.cor ? 'CMV ' + faixa.rotulo.toLowerCase() : faixa.rotulo}</span></div>
        <dl>{[['Vendas', ponto.unidades], ['CMV', percentual(ponto.cmvBp)], ['Margem', formatarDinheiro(ponto.contribuicao)]].map(([rotulo, valor]) =>
          <div key={rotulo}><dt>{rotulo}</dt><dd>{valor}</dd></div>)}</dl>
      </div>
    </div>
    <p className="eng-bases">Margem {base(ponto).toLowerCase()}{comparar && anterior && ' · Anterior ' + base(anterior).toLowerCase()}</p>
    {comparar && <div className="eng-anterior">{anterior ? <>CMV anterior <b>{percentual(anterior.cmvBp)}</b>
      <ArrowRight size={16} aria-hidden /><strong>{percentual(ponto.cmvBp)}</strong></> : 'Sem base para comparar'}</div>}
    <div className="eng-recomendacao" data-revisar={revisar}><ChartPie size={21} aria-hidden />
      {revisar ? 'Revisar custo e preço' : faixa.cor ? 'Acompanhar evolução do CMV' : 'Conferir dados do CMV'}</div>
    <button className={classeDeBotao('primario', 'w-full')} type="button" onClick={ficha}>Abrir ficha técnica</button>
  </div>;
}

function FichaIlustrativa({ ponto, antes }: { ponto: Ponto; antes?: Ponto }) {
  return <div className="space-y-4 p-5">
    <strong>{ponto.nome} · Dados ilustrativos</strong>
    <p>Valores médios das vendas do recorte selecionado.</p>
    <dl className="space-y-2">
      {[['Preço efetivo médio', ponto.receita], ['Custo histórico por unidade', ponto.custo], ['Taxas por unidade', ponto.taxa]]
        .map(([nome, valor]) => <div key={nome} className="flex flex-wrap justify-between gap-2"><dt>{nome}</dt><dd>{formatarDinheiro(Number(valor) / ponto.unidades)}</dd></div>)}
      <div className="flex flex-wrap justify-between gap-2"><dt>Margem {ponto.base === 'ESTIMADA' ? 'estimada' : 'realizada'}</dt><dd>{formatarDinheiro(ponto.contribuicao)}</dd></div>
    </dl>
    {antes && <p>Período anterior · {antes.unidades} unidades · mix {percentual(antes.mixBp)} · margem {base(antes).toLowerCase()} {formatarDinheiro(antes.contribuicao)} · CMV {percentual(antes.cmvBp)}</p>}
    <p className="text-sm text-suave">Composição da receita indisponível nesta demonstração.</p>
  </div>;
}
/** Demonstração sem coleta, persistência ou ligação com vendas de produção. */
export function DemonstracaoEngenharia({ dados }: { dados: Dados | null }) {
  const [recorte, setRecorte] = useState<Selecao | null>(null);
  const [comparar, setComparar] = useState(!!dados?.anterior.length);
  const [id, setId] = useState<string | null>(dados?.destaqueInicial ?? null);
  const [ficha, setFicha] = useState(false);
  const [largo, setLargo] = useState(false);
  const [tocou, setTocou] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const alvo = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLElement>(null);
  const paraFicha = useRef<HTMLButtonElement>(null);
  const [pendencias, setPendencias] = useState(false);
  const dialogoId = useId();
  const pendentesId = useId();
  const motivoId = useId();
  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setLargo(e.contentRect.width >= 960));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dados]);
  function abrir(p: Ponto, botao: HTMLButtonElement) {
    alvo.current = botao;
    setId(p.itemId);
    setTocou(true);
    if (largo) requestAnimationFrame(() => {
      painel.current?.focus({ preventScroll: true });
      painel.current?.scrollIntoView({ block: 'nearest' });
    });
  }
  function fechar() {
    setId(null);
    setFicha(false);
    alvo.current?.focus({ preventScroll: true });
    alvo.current?.scrollIntoView({ block: 'nearest' });
  }
  if (!dados) return <Aviso titulo="Vendas por produto pendentes">É preciso conferir a venda e o custo histórico de cada item.</Aviso>;
  const { filtro, cortes } = recorte ?? { filtro: {} as Recorte, cortes: dados.cortes };
  const { pontos, pendentes, total } = calcularMatriz(dados.atual, filtro, cortes);
  const anterior = periodoAnterior(dados.atual, dados.anterior, filtro, cortes);
  const visiveis = pontos.filter(p => !filtro.itemId?.length || filtro.itemId.includes(p.itemId));
  const aberto = (largo || tocou) ? visiveis.find(p => p.itemId === id) : undefined;
  const previos = new Map(anterior.pontos.map(p => [p.itemId, p]));
  const motivo = anterior.aviso ?? (!anterior.total ? 'Faltam vendas elegíveis no período anterior.'
    : !visiveis.some(p => previos.has(p.itemId)) ? 'Não há produtos com dados válidos nos dois períodos.' : null);
  const mostrar = comparar && !motivo;
  const antes = mostrar && aberto ? previos.get(aberto.itemId) : undefined;
  const datas = [...new Set(dados.atual.map(l => l.dia))].sort();
  const data = (dia?: string) => dia?.split('-').reverse().join('/') ?? 'Sem dados';
  const inicio = filtro.de || datas[0], fim = filtro.ate || datas.at(-1);
  const periodo = inicio === fim ? data(inicio) : data(inicio) + ' – ' + data(fim);
  const resumo = dimensoes.flatMap(c => {
    if (filtro[c]?.length) return filtro[c].map(v => {
      if (c === 'itemId') return dados.atual.find(l => l.itemId === v)?.nome ?? v;
      return c === 'canal' ? canais[v as LinhaEngenharia['canal']] : v;
    });
    if (c === 'loja') return ['Todas as lojas'];
    if (c === 'setor' || c === 'canal') {
      const origens = new Set(dados.atual.map(l => c === 'canal' ? canais[l.canal] : l.setor));
      return [origens.size === 1 ? [...origens][0] : c === 'setor' ? 'Todos os setores' : 'Todos os canais'];
    }
    return [];
  });
  const filtros = dimensoes.filter(c => filtro[c]?.length).length + Number(!!(filtro.de || filtro.ate))
    + Number(cortes.mixBp !== dados.cortes.mixBp) + Number(cortes.contribuicao !== dados.cortes.contribuicao);
  const detalhes = aberto && <Detalhe ponto={aberto} anterior={antes} comparar={mostrar} fotos={dados.fotosJpeg}
    fechar={largo ? fechar : undefined} ficha={() => {
      if (document.activeElement instanceof HTMLButtonElement) paraFicha.current = document.activeElement;
      setFicha(true);
    }} />;
  return <div className="eng-matriz" ref={raiz} onKeyDown={e => {
    if (e.key === 'Escape' && largo && aberto && !ficha && !(e.target as Element).closest('dialog')) fechar();
  }}>
    <PageHeader titulo="Engenharia de cardápio" icone="fichas" cor={COR.fichas}
      subtitulo={<span className="eng-recorte">
        {['Dados ilustrativos', ...resumo, periodo].map((valor, i) => <span key={i}>{valor}</span>)}
      </span>}
      acao={<div className="eng-comandos">
        <label><input type="checkbox" role="switch" disabled={!!motivo} aria-describedby={motivo ? motivoId : undefined}
          checked={mostrar} onChange={e => setComparar(e.target.checked)} />
          <span aria-hidden />Comparar períodos</label>
        <BotaoFiltro id={dialogoId} rotulo={<><SlidersHorizontal size={18} aria-hidden />Filtros{filtros > 0 && ' · ' + filtros}</>}>
          <Filtros linhas={dados.atual} inicial={dados.cortes} selecao={{ filtro, cortes }} aplicar={s => {
            setRecorte(s); setId(null); setTocou(false); setFicha(false);
          }} />
        </BotaoFiltro>
      </div>} />
    {motivo && <div id={motivoId} className="mb-3"><Aviso titulo="Comparação indisponível">{motivo}</Aviso></div>}
    <Quadrantes pontos={pontos} total={total} cortes={cortes} largo={largo}/>
    {!visiveis.length ? <Aviso titulo="Sem produtos elegíveis neste recorte." /> :
      <div className="eng-painel">
        <div className="eng-corpo">
          <Matriz pontos={visiveis} escala={pontos} anteriores={mostrar ? anterior.pontos : []} cortes={cortes} abrir={abrir} escolhido={aberto} />
          {largo && aberto && <aside ref={painel} tabIndex={-1} aria-label={'Detalhe de ' + aberto.nome}>{detalhes}</aside>}
        </div>
        <div className="eng-legenda"><strong>Farol CMV</strong>
          {[...FAIXAS_DO_CMV, ...pontos.some(p => !APRESENTACAO_DA_FAIXA[p.faixa].cor) ? ['semDados' as const] : []].map(f =>
            <span key={f} style={anel(APRESENTACAO_DA_FAIXA[f].cor)}><i />{APRESENTACAO_DA_FAIXA[f].rotulo}</span>)}
        </div>
      </div>}
    <div className="eng-base">
      <button type="button" aria-expanded={pendencias} aria-controls={pendentesId} onClick={() => setPendencias(!pendencias)}>
        <ChevronRight size={15} aria-hidden />Itens sem dados · {pendentes.length}
      </button>
      <p role="status">{total === null ? 'Cobertura pendente' : total + ' unidades elegíveis'} · {visiveis.length} de {pontos.length} produtos · Cortes em {percentual(cortes.mixBp)} e {formatarDinheiro(cortes.contribuicao)}</p>
    </div>
    <div id={pendentesId} hidden={!pendencias} className="eng-pendencias">
      {pendentes.length ? pendentes.map(p => <p key={p.itemId}>{p.nome} · {p.motivo}</p>) : total === null ? 'Cobertura pendente neste recorte.' : 'Todos os produtos têm dados suficientes.'}
    </div>
    {!!visiveis.length && <div className="eng-tabela">
      <table aria-label="Indicadores dos produtos">
        <thead><tr>{['Item', 'Categoria', 'Popularidade', 'Margem por unidade (R$)', 'CMV', 'Farol CMV'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
        <tbody>{visiveis.map(p => {
          const faixa = APRESENTACAO_DA_FAIXA[p.faixa], i = grupos.indexOf(p.grupo);
          return <tr key={p.itemId} data-quadrante={i} style={anel(faixa.cor)} data-escolhido={aberto === p}>
            <th scope="row"><button type="button" onClick={e => abrir(p, e.currentTarget)}><Foto ponto={p} fotos={dados.fotosJpeg} />{p.nome}</button></th>
            <td><span className="eng-grupo">{singular[i]}</span></td>
            <td data-rotulo="Mix">{percentual(p.mixBp)}</td>
            <td data-rotulo="Margem">{formatarDinheiro(p.contribuicao)} <small>{base(p)}</small></td>
            <td data-rotulo="CMV">{percentual(p.cmvBp)}</td>
            <td><span className="eng-status"><i />{faixa.rotulo}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    <p className="eng-nota">Popularidade pelo mix de unidades. A margem considera preço efetivo, custo histórico e taxas de cada venda. {mostrar && 'O contorno tracejado indica o período anterior.'}</p>
    <Dialogo aberto={!!aberto && (!largo || ficha)} aoFechar={() => {
      if (ficha) setFicha(false);
      else fechar();
    }} titulo={ficha ? 'Ficha técnica' : 'Detalhe do produto'} voltarPara={largo ? paraFicha : alvo} sheet={!largo}
      gaveta={largo} lado="direita" className="w-[min(30rem,calc(100vw-2rem))]">
      {aberto && (ficha ? <FichaIlustrativa ponto={aberto} antes={antes} /> : detalhes)}
    </Dialogo>
  </div>;
}
