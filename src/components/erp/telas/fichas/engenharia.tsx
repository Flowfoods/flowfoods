'use client';

import { useContext, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Info, ChartPie, ChevronRight, ImageOff, Puzzle, Eye, Star, X, Zap } from 'lucide-react';
import './engenharia.css';
import { calcularMatriz, cortesClassicos, periodoAnterior, dimensoes, grupos, type CortesMatriz, type Dimensao, type LinhaEngenharia, type PontoEngenharia, type Recorte } from '@/lib/erp/cardapio-engenharia';
import { FAIXAS_DO_CMV } from '@/lib/erp/cmv-faixas-campos';
import { formatarDinheiro } from '@/lib/erp/unidades';
import { PageHeader } from '../../ui/cabecalho';
import { COR } from '@/lib/erp/modulos';
import { CAMPO, MARCAR, ROTULO } from '../../ui/campos';
import { ICONE_DE_ACAO } from './acao-quadrada';
import { Dialogo } from '../../ui/Dialogo';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { classeDeBotao } from '../../ui/estilos';
import { Aviso } from '../../ui/superficies';
import { AvisoDeVendas } from './engenharia-sem-dados';
import { APRESENTACAO_DA_FAIXA, SeloDaFaixa, corDoAnel, type CorDaFaixa } from './farol';

const anel = (cor: CorDaFaixa | null) => ({ '--ring': corDoAnel(cor) } as React.CSSProperties);

type Dados = {
  atual: readonly LinhaEngenharia[];
  anterior: readonly LinhaEngenharia[];
  coberturaAnterior?: 'COMPLETA' | 'PARCIAL';
  cortes?: CortesMatriz;
  destaqueInicial?: string;
  /** Miniaturas JPEG sintéticas incorporadas, sem URLs ou requisições externas. */
  fotosJpeg?: Readonly<Record<string, string>>;
};
type Selecao = { filtro: Recorte; cortes?: CortesMatriz };
const rotulos: Record<Dimensao, string> = {
  rede: 'Rede', loja: 'Loja', vitrine: 'Vitrine', setor: 'Setor', subsetor: 'Subsetor',
  canal: 'Canal', dia: 'Dia', turno: 'Turno', itemId: 'Destacar produto',
};
const canais = { IFOOD: 'iFood', DELIVERY_PROPRIO: 'Delivery próprio', LOJA: 'Salão' };
const percentual = (bp: number | null) => bp === null ? 'Pendente' :
  (bp / 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
const campo = CAMPO + ' sm:!min-h-11';
const normalizar = (s: string) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

const paraCampo = (n: number) => (n / 100).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false,
});

function Filtros({ linhas, referencia, selecao, aplicar }: {
  linhas: readonly LinhaEngenharia[]; referencia: CortesMatriz | null; selecao: Selecao; aplicar: (s: Selecao) => void;
}) {
  const fechar = useContext(FecharFiltro);
  const [erro, setErro] = useState('');
  const [personalizar, alterar] = useState(!!selecao.cortes);
  const valores = selecao.cortes ?? referencia;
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
      if (!personalizar) filtro.popularidadeBp = Math.round(Number(f.get('popularidade')) * 100);
      confirmar({ filtro, cortes: personalizar ? {
        mixBp: Math.round(Number(f.get('mix')) * 100),
        contribuicao: Math.round(Number(f.get('margem')) * 100),
      } : undefined });
    }}>
      <button type="button" className={classeDeBotao('secundario', 'justify-self-end')} onClick={() => confirmar({ filtro: {} })}>Limpar</button>
      <label className="inline-flex min-h-11 items-center gap-2">
        <input type="checkbox" className={MARCAR} checked={personalizar} onChange={e => alterar(e.target.checked)}/>
        Personalizar cortes
      </label>
      <p className="text-sm text-suave">O método clássico usa 70% da participação média como ponto de partida. A contribuição média é ponderada pelas unidades vendidas.</p>
      {!personalizar && <label>Popularidade mínima (% da média)<input className={campo} name="popularidade" type="number"
        min={0} max={100} step="0.01" required defaultValue={paraCampo(selecao.filtro.popularidadeBp ?? 7000)} /></label>}
      {personalizar && <p className="text-sm text-suave">Ao aplicar, valem os números digitados, com até duas casas decimais. Isso pode mudar o quadrante de produtos no limite.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Mix mínimo (%)<input className={campo} name="mix" type="number" required min={0} max={100} step="0.01" disabled={!personalizar} defaultValue={valores ? paraCampo(valores.mixBp) : ''} /></label>
        <label>Contribuição (R$)<input className={campo} name="margem" type="number" required min={-1000000} max={1000000} step="0.01" disabled={!personalizar} defaultValue={valores ? paraCampo(valores.contribuicao) : ''} /></label>
        <label>De<input className={campo} type="date" name="de" defaultValue={selecao.filtro.de} /></label>
        <label>Até<input className={campo} type="date" name="ate" defaultValue={selecao.filtro.ate} /></label>
      </div>
      {dimensoes.map(c => {
        const opcoes = new Map(linhas.map(l => [l[c], c === 'itemId' ? l.nome : c === 'canal' ? canais[l.canal] : l[c]]));
        return <fieldset key={c}>
          <legend className="font-semibold">{rotulos[c]}</legend>
          <div className="flex flex-wrap gap-x-4">{[...opcoes].map(([valor, nome]) =>
            <label key={valor} className="inline-flex min-h-11 items-center gap-2">
              <input className={MARCAR} name={c} value={valor} type="checkbox" defaultChecked={selecao.filtro[c]?.includes(valor)} />{nome}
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
const singular = ['Quebra-cabeças', 'Estrela', 'Abacaxi', 'Cavalo de batalha'];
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

function Orientacao({ ativo, cortes, largo, origem, painel, voltar }: {
  ativo: number; cortes: CortesMatriz | null; largo: boolean; origem: React.RefObject<HTMLButtonElement | null>;
  painel: string; voltar: () => void;
}) {
  const fechar = useRef<HTMLButtonElement>(null);
  const titulo = grupos[ativo], guia = orientacao[ativo];
  useEffect(() => {
    if (largo) fechar.current?.focus({ preventScroll: true });
  }, [ativo, largo]);
  const texto = <div className="eng-texto">
    <p><strong>{guia.leitura}</strong> {guia.dica}</p>
    <p>{cortes ? <>Os cortes deste recorte são {percentual(cortes.mixBp)} das unidades vendidas e {formatarDinheiro(cortes.contribuicao)} de contribuição por unidade.</> : 'Sem dados suficientes para calcular os cortes.'}
      O anel mostra o CMV separadamente. Nenhuma mudança é automática.</p>
  </div>;
  if (largo) return <section className="eng-guia" role="dialog" aria-label={titulo} id={painel}
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); voltar(); } }}>
    <div className="flex items-center justify-between gap-3"><h2>{titulo}</h2>
      <button ref={fechar} type="button" aria-label="Fechar orientação" onClick={voltar}><X size={18}/></button></div>
    {texto}
  </section>;
  return <Dialogo aberto aoFechar={voltar} titulo={titulo} voltarPara={origem}
    id={painel} sheet className="w-[min(30rem,calc(100vw-2rem))]">
    <div className="p-5">{texto}</div>
  </Dialogo>;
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
  const { limite, piso, topo, x, y } = escalaDosEixos(escala, cortes);
  const cx = x(cortes.mixBp), cy = y(cortes.contribuicao);
  const antes = new Map(anteriores.map(p => [p.itemId, p]));
  const seta = useId();
  const ultimoToque = useRef('');
  return <div className="eng-grafico" role="group" aria-label="Popularidade e contribuição por unidade">
    <span className="eng-eixo-y">Contribuição por unidade (R$)</span>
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
      {pontos.map((p, indice) => <button key={p.itemId} type="button" className="eng-bolha" data-quadrante={grupos.indexOf(p.grupo)}
        aria-pressed={escolhido === p}
        aria-label={p.nome + ' · ' + p.grupo + ' · ' + percentual(p.mixBp) + ' · ' + formatarDinheiro(p.contribuicao) + ' · ' + base(p) + ' · CMV ' + APRESENTACAO_DA_FAIXA[p.faixa].rotulo}
        onClick={e => {
          // Alvos de toque próximos podem se sobrepor. Mantenha as coordenadas
          // exatas e prefira o centro mais próximo, inclusive no zoom do celular.
          if (!e.detail) return abrir(p, e.currentTarget);
          let distancia = Infinity;
          const proximos: HTMLButtonElement[] = [];
          for (const botao of e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('.eng-bolha')) {
            const r = botao.getBoundingClientRect();
            const d = Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2);
            if (d < distancia) { proximos.length = 0; distancia = d; }
            if (d === distancia) proximos.push(botao);
          }
          // Com centros idênticos, toques sucessivos percorrem os produtos.
          const ultimo = proximos.findIndex(b => pontos[Number(b.dataset.indice)].itemId === ultimoToque.current);
          const alvo = proximos[(ultimo + 1) % proximos.length] ?? e.currentTarget;
          const ponto = pontos[Number(alvo.dataset.indice)];
          ultimoToque.current = ponto.itemId;
          abrir(ponto, alvo);
        }} data-indice={indice} style={{ ...anel(APRESENTACAO_DA_FAIXA[p.faixa].cor), left: x(p.mixBp) + '%', top: y(p.contribuicao) + '%' }}>
        <span className="eng-circulo" />
        <span className="eng-etiqueta" data-lado={x(p.mixBp) > 75 ? 'direita' : x(p.mixBp) < 25 ? 'esquerda' : undefined}>{p.nome}</span>
      </button>)}
    </div>
    <span className="eng-eixo-x">Popularidade</span>
  </div>;
}

function Detalhe({ ponto, anterior, comparar, fotos, fechar, ficha, cortes, metodo }: {
  cortes: CortesMatriz; metodo: string;
  ponto: Ponto; anterior?: Ponto; comparar: boolean; fotos?: Dados['fotosJpeg']; fechar?: () => void; ficha: () => void;
}) {
  const faixa = APRESENTACAO_DA_FAIXA[ponto.faixa], indice = grupos.indexOf(ponto.grupo);
  const noLimite = percentual(ponto.mixBp) === percentual(cortes.mixBp)
    || formatarDinheiro(ponto.contribuicao) === formatarDinheiro(cortes.contribuicao);
  const revisar = ponto.faixa === 'critico' || ponto.faixa === 'atencao';
  return <div className="eng-detalhe" data-quadrante={indice} style={anel(faixa.cor)}>
    <div className="eng-resumo">
      <Foto ponto={ponto} fotos={fotos} />
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-1">
          <h2>{ponto.nome}</h2>
          {fechar && <button className="eng-fechar" aria-label="Fechar detalhe" type="button" onClick={fechar}><X size={23} /></button>}
        </div>
        <div className="eng-selos"><span className="eng-grupo" title="Categoria">{singular[indice]}</span>
          <SeloDaFaixa faixa={ponto.faixa}/></div>
        <dl>{[['Vendas', ponto.unidades], ['CMV', percentual(ponto.cmvBp)], ['Contribuição', formatarDinheiro(ponto.contribuicao)]].map(([rotulo, valor]) =>
          <div key={rotulo}><dt>{rotulo}</dt><dd>{valor}</dd></div>)}</dl>
      </div>
    </div>
    <div className="eng-conta">
      <p>Contribuição {base(ponto).toLowerCase()} por unidade</p>
      <dl>{[['Preço efetivo', ponto.receita], ['Custo físico', ponto.custo], ['Taxas ilustrativas', ponto.taxa]].map(([nome, valor]) =>
        <div key={nome}><dt>{nome}</dt><dd>{formatarDinheiro(Number(valor) / ponto.unidades)}</dd></div>)}</dl>
      <p><strong>{metodo}</strong></p>
      <p>Popularidade de {percentual(ponto.mixBp)}, {ponto.popular ? 'no corte ou acima' : 'abaixo do corte'} de {percentual(cortes.mixBp)}.</p>
      <p>Contribuição de {formatarDinheiro(ponto.contribuicao)}, {ponto.rentavel ? 'no corte ou acima' : 'abaixo do corte'} de {formatarDinheiro(cortes.contribuicao)}.</p>
      {noLimite && <p>Valores iguais na tela podem diferir nas casas decimais ocultas. A classificação usa a precisão completa.</p>}
    </div>
    {comparar && <div className="eng-anterior">{anterior ? <>CMV anterior <b>{percentual(anterior.cmvBp)}</b>
      <ArrowRight size={16} aria-hidden /><strong>{percentual(ponto.cmvBp)}</strong></> : 'Sem base para comparar'}</div>}
    <div className="eng-recomendacao" data-revisar={revisar}><ChartPie size={21} aria-hidden />
      {revisar ? 'Revisar custo e preço' : faixa.cor ? 'Acompanhar evolução do CMV' : 'Conferir dados do CMV'}</div>
    <div className="flex items-center justify-between gap-3"><span className="text-sm text-suave">Ficha técnica · Consulta</span>
      <button type="button" aria-label="Abrir ficha" title="Abrir ficha" onClick={ficha} className={ICONE_DE_ACAO}>
        <Eye size={16} aria-hidden/>
      </button>
    </div>
  </div>;
}

function FichaIlustrativa({ ponto, antes }: { ponto: Ponto; antes?: Ponto }) {
  return <div className="space-y-4 p-5">
    <strong>{ponto.nome} · Dados ilustrativos</strong>
    <p>Valores médios das vendas do recorte selecionado.</p>
    <dl className="space-y-2">
      {[['Preço efetivo médio', ponto.receita], ['Custo histórico por unidade', ponto.custo], ['Taxas por unidade', ponto.taxa]]
        .map(([nome, valor]) => <div key={nome} className="flex flex-wrap justify-between gap-2"><dt>{nome}</dt><dd>{formatarDinheiro(Number(valor) / ponto.unidades)}</dd></div>)}
      <div className="flex flex-wrap justify-between gap-2"><dt>Contribuição {ponto.base === 'ESTIMADA' ? 'estimada' : 'realizada'}</dt><dd>{formatarDinheiro(ponto.contribuicao)}</dd></div>
    </dl>
    {antes && <p>Período anterior · {antes.unidades} unidades · mix {percentual(antes.mixBp)} · contribuição {base(antes).toLowerCase()} {formatarDinheiro(antes.contribuicao)} · CMV {percentual(antes.cmvBp)}</p>}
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
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const buscaId = useId(), guiaId = useId();
  const origemGuia = useRef<HTMLButtonElement>(null);
  const [guia, setGuia] = useState<number | null>(null);
  const [tocou, setTocou] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const alvo = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLElement>(null);
  const paraFicha = useRef<HTMLButtonElement>(null);
  const exibiaFicha = useRef(false);
  useEffect(() => {
    const voltar = exibiaFicha.current && !ficha;
    exibiaFicha.current = ficha;
    if (largo || !tocou || (!ficha && !voltar)) return;
    // No celular, a mesma folha troca de conteúdo sem abrir outro diálogo.
    const folha = raiz.current?.querySelector('dialog[open]');
    folha?.querySelector<HTMLElement>(voltar ? 'button[aria-label="Abrir ficha"]' : '[data-ff-titulo]')?.focus();
  }, [ficha, largo, tocou]);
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
    setGuia(null);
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
  if (!dados) return <div className="eng-matriz">
    <PageHeader titulo="Engenharia de cardápio" icone="fichas" cor={COR.fichas}/>
    <AvisoDeVendas/>
    <MatrizEmEspera/>
  </div>;
  const { filtro, cortes: alternativos } = recorte ?? { filtro: {} as Recorte, cortes: dados.cortes };
  const { pontos, pendentes, total } = calcularMatriz(dados.atual, filtro, alternativos);
  const cortes = alternativos ?? cortesClassicos(pontos, filtro.popularidadeBp);
  const metodo = alternativos ? 'Cortes personalizados' : 'Método clássico';
  const anterior = periodoAnterior(dados.atual, dados.anterior, filtro, alternativos);
  const visiveis = pontos.filter(p => (!filtro.itemId?.length || filtro.itemId.includes(p.itemId))
    && (!termo || normalizar(p.nome).includes(termo)));
  const aberto = guia === null && (largo || tocou) ? visiveis.find(p => p.itemId === id) : undefined;
  const previos = new Map(anterior.pontos.map(p => [p.itemId, p]));
  const excluidos = pendentes.filter(p => (!filtro.itemId?.length || filtro.itemId.includes(p.itemId))
    && (!termo || normalizar(p.nome).includes(termo)));
  const semVendas = excluidos.filter(p => p.motivo === 'Sem vendas no período').length;
  const faltantes = excluidos.length - semVendas;
  const parcial = dados.coberturaAnterior === 'PARCIAL';
  const motivo = parcial ? 'Cobertura incompleta no período anterior.' : anterior.aviso ?? (!anterior.total ? 'Faltam vendas elegíveis no período anterior.'
    : !visiveis.some(p => previos.has(p.itemId)) ? 'Não há produtos com dados válidos nos dois períodos.' : null);
  // Uma busca sem par desliga o rastro, mas não muda os eixos do universo comparado.
  const escala = comparar && !parcial && !anterior.aviso ? [...pontos, ...anterior.pontos] : pontos;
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
  const ajuda = guia !== null && <Orientacao ativo={guia} largo={largo} origem={origemGuia} painel={guiaId} cortes={cortes}
    voltar={() => { setGuia(null); origemGuia.current?.focus({ preventScroll: true }); }}/>;
  const detalhes = aberto && cortes && <Detalhe ponto={aberto} cortes={cortes} metodo={metodo} anterior={antes} comparar={mostrar} fotos={dados.fotosJpeg}
    fechar={largo ? fechar : undefined} ficha={() => {
      if (document.activeElement instanceof HTMLButtonElement) paraFicha.current = document.activeElement;
      setGuia(null);
      setFicha(true);
    }} />;
  return <div className="eng-matriz" ref={raiz} onKeyDown={e => {
    if (e.key === 'Escape' && largo && aberto && !ficha && !(e.target as Element).closest('dialog')) fechar();
  }}>
    <PageHeader titulo="Engenharia de cardápio" icone="fichas" cor={COR.fichas}
      subtitulo={<span className="eng-recorte">
        {['Dados ilustrativos', ...resumo, periodo].map((valor, i) => <span key={i}>{valor}</span>)}
      </span>}
    >
      <div className="flex min-w-0 flex-wrap items-end gap-2 [&>button]:!min-h-11">
        <form role="search" className="flex min-w-0 max-w-xl flex-1 basis-52 items-end gap-2" onSubmit={e => {
          e.preventDefault();
          setTermo(normalizar(busca)); setId(null); setTocou(false); setGuia(null);
        }}>
          <div className="min-w-0 flex-1">
            <label htmlFor={buscaId} className={ROTULO}>Buscar produto pelo nome</label>
            <input id={buscaId} type="search" value={busca} maxLength={80} className={campo} placeholder="Nome do produto"
              onChange={e => { setBusca(e.target.value); if (!e.target.value) setTermo(''); }}/>
          </div>
          <button type="submit" className={classeDeBotao('secundario', 'min-h-11 !whitespace-normal sm:!min-h-11')}>Buscar</button>
        </form>
        <BotaoFiltro id={dialogoId} contornado>
          <Filtros linhas={dados.atual} referencia={cortes} selecao={{ filtro, cortes: alternativos }} aplicar={s => {
            setRecorte(s); setId(null); setTocou(false); setFicha(false); setGuia(null);
            if (!Object.keys(s.filtro).length) { setBusca(''); setTermo(''); }
          }} />
        </BotaoFiltro>
        <div className="eng-comandos">
          <label><input type="checkbox" role="switch" disabled={!!motivo} aria-describedby={motivo ? motivoId : undefined}
            checked={mostrar} onChange={e => setComparar(e.target.checked)} />
            <span aria-hidden />Comparar períodos</label>
        </div>
      </div>
    </PageHeader>
    {motivo && <div id={motivoId} className="mb-3"><Aviso titulo="Comparação indisponível">{motivo}</Aviso></div>}
    <Cartoes pontos={pontos} total={total} guia={guia} guiaId={guiaId}
      abrir={(i, botao) => { origemGuia.current = botao; setTocou(false); setGuia(i); }}/>
    {(!largo || !visiveis.length) && ajuda}
    {!visiveis.length || !cortes ? <>
      <Aviso titulo={total === 0 ? 'Nenhuma venda no período' : pontos.length
        ? 'Nenhum produto encontrado.' : 'Sem produtos elegíveis neste recorte.'} />
      {!pontos.length && <GraficoSemPontos/>}
    </> :
      <div className="eng-painel">
        <p className="eng-cortes"><strong>{metodo}</strong> · Popularidade {percentual(cortes.mixBp)} · Contribuição {formatarDinheiro(cortes.contribuicao)} por unidade</p>
        <div className="eng-corpo">
          <Matriz pontos={visiveis} escala={escala} anteriores={mostrar ? anterior.pontos : []} cortes={cortes} abrir={abrir} escolhido={aberto} />
          {largo && ajuda && <aside>{ajuda}</aside>}
          {largo && aberto && <aside ref={painel} tabIndex={-1} aria-label={'Detalhe de ' + aberto.nome}>{detalhes}</aside>}
        </div>
        <Legenda pontos={pontos} />
      </div>}
    <div className="eng-base">
      <button type="button" aria-expanded={pendencias} aria-controls={pendentesId} onClick={() => setPendencias(!pendencias)}>
        <ChevronRight size={15} aria-hidden />{faltantes || !semVendas ? 'Itens sem dados · ' + faltantes : ''}
        {semVendas > 0 && (faltantes ? ' · ' : '') + 'Sem vendas · ' + semVendas}
      </button>
      <p role="status">{total === null ? 'Cobertura pendente' : total + ' unidades elegíveis'} · Lista · {visiveis.length} de {pontos.length} produtos</p>
    </div>
    <div id={pendentesId} hidden={!pendencias} className="eng-pendencias">
      {excluidos.length ? excluidos.map(p => <p key={p.itemId}>{p.nome} · {p.motivo}</p>) : total === null ? 'Cobertura pendente neste recorte.' : 'Nenhuma pendência na seleção.'}
    </div>
    {!!visiveis.length && <div className="eng-tabela">
      <table aria-label="Indicadores dos produtos">
        <thead><tr>{['Item', 'Categoria', 'Popularidade', 'Contribuição por unidade (R$)', 'CMV', 'Farol CMV'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
        <tbody>{visiveis.map(p => {
          const i = grupos.indexOf(p.grupo);
          return <tr key={p.itemId} data-quadrante={i} data-escolhido={aberto === p}>
            <th scope="row"><button type="button" onClick={e => abrir(p, e.currentTarget)}><Foto ponto={p} fotos={dados.fotosJpeg} />{p.nome}</button></th>
            <td><span className="eng-grupo">{singular[i]}</span></td>
            <td data-rotulo="Mix">{percentual(p.mixBp)}</td>
            <td data-rotulo="Contribuição">{formatarDinheiro(p.contribuicao)} <small>{base(p)}</small></td>
            <td data-rotulo="CMV">{percentual(p.cmvBp)}</td>
            <td><SeloDaFaixa faixa={p.faixa}/></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    <p className="eng-nota">O anel indica a faixa de CMV e a cor interna indica o quadrante. Toque novamente para alternar produtos que ocupam o mesmo ponto. Popularidade pelo mix de unidades. Contribuição por unidade corresponde ao preço efetivo menos custo físico e taxas variáveis. Os cortes usam os valores sem arredondamento. {mostrar && 'O contorno tracejado indica o período anterior.'}</p>
    <Dialogo focoNoTitulo aberto={!!aberto && (!largo || ficha)} aoFechar={() => {
      if (ficha) setFicha(false);
      else fechar();
    }} titulo={ficha ? 'Ficha técnica' : 'Detalhe do produto'} voltarPara={largo ? paraFicha : alvo} sheet={!largo}
      gaveta={largo} lado="direita" className="w-[min(30rem,calc(100vw-2rem))]">
      {aberto && (ficha ? <FichaIlustrativa ponto={aberto} antes={antes} /> : detalhes)}
    </Dialogo>
  </div>;
}

function Cartoes({ pontos, total, guia, guiaId, abrir }: {
  pontos: Ponto[]; total: number | null; guia: number | null; guiaId: string;
  abrir: (i: number, botao: HTMLButtonElement) => void;
}) {
  return <div className="eng-categorias" data-neutro={!pontos.length}>{grupos.map((grupo, i) => {
      const Icone = icones[i];
      const n = pontos.filter(p => p.grupo === grupo).length;
      const quantidade = total === null ? 'Sem classificação' : n + (n === 1 ? ' item' : ' itens');
      return <button type="button" key={grupo} data-quadrante={i} aria-haspopup="dialog"
        aria-label={'Entender ' + grupo + ' · ' + quantidade + ' · ' + orientacao[i].acao}
        aria-expanded={guia === i} aria-controls={guia === i ? guiaId : undefined}
        onClick={e => abrir(i, e.currentTarget)}>
        <Icone aria-hidden/><span><strong>{grupo}</strong><small>{orientacao[i].acao}</small></span>
        <b aria-hidden>{total === null ? '—' : n}</b><Info aria-hidden/>
      </button>;
    })}</div>;
}

function Legenda({ pontos }: { pontos: Ponto[] }) {
  const semDados = !pontos.length || pontos.some(p => !APRESENTACAO_DA_FAIXA[p.faixa].cor);
  return <div className="eng-legenda"><strong>Farol CMV</strong>
    {[...FAIXAS_DO_CMV, ...(semDados ? ['semDados' as const] : [])].map(f =>
      <span key={f} style={anel(APRESENTACAO_DA_FAIXA[f].cor)}><i />{APRESENTACAO_DA_FAIXA[f].rotulo}</span>)}
  </div>;
}

// Sem uma base de vendas não há escala, cortes numéricos nem pontos a posicionar.
function GraficoSemPontos() {
  return <div className="eng-grafico" role="img" data-neutro="true"
    aria-label="Matriz de popularidade e contribuição sem produtos classificados">
    <span className="eng-eixo-y">Contribuição por unidade (R$)</span>
    <div className="eng-campo">
      {grupos.map((g, i) => <div key={g} data-quadrante={i} className="eng-quadrante"><span>{g}</span></div>)}
    </div>
    <span className="eng-eixo-x">Popularidade</span>
  </div>;
}

export function MatrizEmEspera() {
  const [guia, setGuia] = useState<number | null>(null);
  const origem = useRef<HTMLButtonElement>(null);
  const painel = useId();
  return <>
    <Cartoes pontos={[]} total={null} guia={guia} guiaId={painel} abrir={(i, botao) => {
      origem.current = botao;
      setGuia(i);
    }}/>
    {guia !== null && <Orientacao ativo={guia} cortes={null} largo={false} origem={origem} painel={painel}
      voltar={() => setGuia(null)}/>}
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="eng-painel">
        <GraficoSemPontos/>
        <Legenda pontos={[]}/>
      </div>
      <aside className="eng-guia">
        <h2>Como funciona a análise</h2>
        <p className="text-sm">Os quadrantes comparam a participação nas unidades vendidas e a contribuição média por unidade, descontados o custo físico e as taxas.</p>
        <p className="mt-3 text-sm text-suave">Os cortes usam 70% da participação média e a contribuição ponderada pelas unidades. O farol de CMV da ficha é independente.</p>
      </aside>
    </div>
  </>;
}
