'use client';

import { useContext, useRef, useState } from 'react';
import { calcularMatriz, periodoAnterior, dimensoes, grupos, type CortesMatriz, type Dimensao, type LinhaEngenharia, type PontoEngenharia, type Recorte } from '@/lib/erp/cardapio-engenharia';
import { FAIXAS_DO_CMV } from '@/lib/erp/cmv-faixas-campos';
import { formatarDinheiro } from '@/lib/erp/unidades';
import { Dialogo } from '../../ui/Dialogo';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { classeDeBotao } from '../../ui/estilos';
import { Aviso, Painel } from '../../ui/superficies';
import { APRESENTACAO_DA_FAIXA, AmostraDaFaixa, SeloDaFaixa } from './farol';

type Dados = {
  atual: readonly LinhaEngenharia[];
  anterior: readonly LinhaEngenharia[];
  cortes: CortesMatriz;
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

const cores = ['#8250bf', '#18824c', '#c13761', '#ad660b'];
function Matriz({ pontos, antes, cortes, abrir, escala }: {
  escala: PontoEngenharia[]; pontos: PontoEngenharia[]; antes: PontoEngenharia[]; cortes: CortesMatriz;
  abrir: (p: PontoEngenharia, alvo: HTMLButtonElement) => void;
}) {
  const valores = [...escala, ...antes].map(p => p.contribuicao);
  const min = Math.min(...valores, cortes.contribuicao, 0);
  const max = Math.max(...valores, cortes.contribuicao, 1);
  const topo = max + (max - min) * 0.16;
  const piso = min - (max - min) * 0.16;
  const limite = Math.max(cortes.mixBp, ...[...escala, ...antes].map(p => p.mixBp), 1) * 1.12;
  const x = (bp: number) => 100 * bp / limite;
  const y = (valor: number) => 100 * (topo - valor) / (topo - piso);
  const cx = x(cortes.mixBp), cy = y(cortes.contribuicao);
  return (
    <div>
      <p className="mb-3 text-sm text-suave">Contribuição por unidade ↑</p>
      <div className="relative mx-3 mb-8 h-80 sm:ml-20 rounded-cartao border border-linha">
        {[0, 1, 2, 3, 4].map(n => <div key={n}>
          <span className="absolute top-full mt-1 -translate-x-1/2 text-xs text-suave" style={{ left: 25 * n + '%' }}>{percentual(Math.round(n * limite / 4))}</span>
          <span className="absolute right-full mr-2 hidden -translate-y-1/2 whitespace-nowrap text-xs text-suave sm:block" style={{ top: 25 * n + '%' }}>{formatarDinheiro(topo - n * (topo - piso) / 4)}</span>
        </div>)}
        {grupos.map((nome, i) => <div key={nome} aria-hidden className="absolute overflow-hidden p-2 text-xs font-semibold" style={{
          backgroundColor: cores[i] + '16', left: (i % 2 ? cx : 0) + '%', top: (i < 2 ? 0 : cy) + '%',
          width: (i % 2 ? 100 - cx : cx) + '%', height: (i < 2 ? cy : 100 - cy) + '%',
        }}><span className="hidden sm:inline">{nome}</span></div>)}
        <div className="absolute inset-y-0 border-l border-dashed border-suave" style={{ left: cx + '%' }} />
        <div className="absolute inset-x-0 border-t border-dashed border-suave" style={{ top: cy + '%' }} />
        <svg className="absolute inset-0 h-full w-full" aria-hidden>
          {antes.map(p => {
            const atual = pontos.find(a => p.itemId === a.itemId);
            if (!atual) return null;
            return <g key={p.itemId} stroke="currentColor" strokeDasharray="4 4" opacity=".6" fill="none">
              <line x1={x(p.mixBp) + '%'} y1={y(p.contribuicao) + '%'} x2={x(atual.mixBp) + '%'} y2={y(atual.contribuicao) + '%'} />
              <circle cx={x(p.mixBp) + '%'} cy={y(p.contribuicao) + '%'} r="11" />
            </g>;
          })}
        </svg>
        {pontos.map((p, i) => {
          const cor = APRESENTACAO_DA_FAIXA[p.faixa].cor;
          return <button type="button" key={p.itemId} onClick={e => abrir(p, e.currentTarget)}
            aria-label={p.nome + ' · ' + p.grupo + ' · ' + percentual(p.mixBp) + ' · ' + p.base} title={p.nome + ' · ' + formatarDinheiro(p.contribuicao)}
            className="absolute inline-grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
            style={{ left: x(p.mixBp) + '%', top: y(p.contribuicao) + '%' }}>
            <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-painel text-sm font-bold text-white" style={{
              backgroundColor: cores[grupos.indexOf(p.grupo)],
              outline: '3px solid ' + (cor ? 'rgb(var(--ff-cmv-' + cor + '))' : 'rgb(var(--ff-suave))'),
            }}>{i + 1}</span>
          </button>;
        })}
      </div>
      <p className="mt-3 text-right text-sm text-suave">Popularidade · participação nas unidades →</p>
      <div className="mt-4 flex flex-wrap gap-3 text-xs"><strong>Anel de CMV</strong>
        {[...FAIXAS_DO_CMV, 'semDados' as const].map(faixa => <span className="flex items-center gap-1" key={faixa}>
          <AmostraDaFaixa faixa={faixa} /> {APRESENTACAO_DA_FAIXA[faixa].rotulo}
        </span>)}
      </div>
    </div>
  );
}

function Indicadores({ ponto }: { ponto: PontoEngenharia }) {
  return <div className="space-y-2">
    <strong>{ponto.grupo}</strong>
    <p>{ponto.unidades} unidades · mix {percentual(ponto.mixBp)}</p>
    <p>Contribuição {ponto.base === 'ESTIMADA' ? 'estimada' : 'realizada'} por unidade</p>
    <p className="font-display text-2xl">{formatarDinheiro(ponto.contribuicao)}</p>
    <p>Preço efetivo médio {formatarDinheiro(ponto.receita / ponto.unidades)}</p>
    <p>CMV {percentual(ponto.cmvBp)}</p><SeloDaFaixa faixa={ponto.faixa} />
  </div>;
}

/** A demonstração recebe somente uma massa sintética. Não consulta nem alimenta o ERP. */
export function DemonstracaoEngenharia({ dados }: { dados: Dados | null }) {
  const [recorte, setRecorte] = useState<Selecao | null>(null);
  const [comparar, setComparar] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const alvo = useRef<HTMLButtonElement>(null);
  const [gaveta, setGaveta] = useState(false);
  if (!dados) return <Aviso titulo="Vendas por produto pendentes">É preciso conferir a venda e o custo histórico de cada item.</Aviso>;
  const selecao = recorte ?? { filtro: {}, cortes: dados.cortes };
  const { filtro, cortes } = selecao;
  const { pontos, pendentes, total } = calcularMatriz(dados.atual, filtro, cortes);
  const anterior = periodoAnterior(dados.atual, comparar ? dados.anterior : [], filtro, cortes);
  const mostrarComparacao = comparar && !anterior.aviso;
  const resumo = dimensoes.flatMap(c => (filtro[c] ?? []).map(v => {
    if (c === 'itemId') return dados.atual.find(l => l.itemId === v)?.nome ?? v;
    return c === 'canal' ? canais[v as LinhaEngenharia['canal']] : v;
  }));
  const periodo = (linhas: readonly LinhaEngenharia[]) => {
    const datas = [...new Set(linhas.map(l => l.dia))].sort().map(d => d.split('-').reverse().join('/'));
    return datas.length > 1 ? datas[0] + ' a ' + datas.at(-1) : datas[0] ?? 'sem dados';
  };
  const destaque = filtro.itemId ?? [];
  const visiveis = pontos.filter(p => !destaque.length || destaque.includes(p.itemId));
  const aberto = pontos.find(p => p.itemId === id);
  const foto = aberto && dados.fotosJpeg?.[aberto.itemId];
  const antes = anterior.pontos.find(p => p.itemId === id);
  function abrir(p: PontoEngenharia, botao: HTMLButtonElement) { alvo.current = botao; setGaveta(window.matchMedia('(min-width: 600px)').matches); setId(p.itemId); }
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm text-suave">Demonstração · dados sintéticos</p>
          <h1 className="font-display text-3xl">Engenharia de cardápio</h1></div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={comparar} onChange={e => setComparar(e.target.checked)} />Comparar períodos</label>
          <BotaoFiltro id="filtros-engenharia"><Filtros linhas={dados.atual} inicial={dados.cortes} selecao={selecao} aplicar={setRecorte} /></BotaoFiltro>
        </div>
      </div>
      <p className="text-sm font-semibold">{periodo(dados.atual)}{mostrarComparacao && ' × ' + periodo(dados.anterior)}</p>
      {anterior.aviso && <Aviso titulo="Comparação indisponível">{anterior.aviso}</Aviso>}
      {(resumo.length > 0 || filtro.de || filtro.ate) && <p className="break-words text-sm">{[filtro.de, filtro.ate, ...resumo].filter(Boolean).join(' · ')}</p>}
      <p role="status" className="text-sm text-suave">{total === null ? 'Cobertura pendente' : total + ' unidades elegíveis'} · {visiveis.length} de {pontos.length} produtos · Cortes em {percentual(cortes.mixBp)} e {formatarDinheiro(cortes.contribuicao)}</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{grupos.map((g, i) =>
        <div key={g} className="rounded-cartao border border-linha p-3 text-sm" style={{ backgroundColor: cores[i] + '16' }}>
          <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: cores[i] }} /> {g}
          <div className="font-display text-2xl">{total === null ? '—' : pontos.filter(p => p.grupo === g).length}</div>
        </div>)}</div>
      {!visiveis.length ? <Aviso titulo="Sem produtos elegíveis neste recorte." /> : <>
        <Painel>
          <Matriz escala={pontos} pontos={visiveis} antes={anterior.pontos} cortes={cortes} abrir={abrir} />
          {mostrarComparacao && <p className="mt-3 text-sm text-suave">{anterior.total === null ? 'Período anterior sem cobertura.' : 'O contorno tracejado mostra o período anterior.'}</p>}
        </Painel>
        <Painel titulo="Produtos" semRespiro>
          {visiveis.map((p, i) => <button type="button" key={p.itemId} onClick={e => abrir(p, e.currentTarget)}
            className="grid min-h-11 w-full grid-cols-2 items-center gap-2 border-t border-linha px-4 py-3 text-left text-sm hover:bg-texto/5 md:grid-cols-5">
            <strong className="break-words">{i + 1}. {p.nome}</strong><span>{p.grupo}</span>
            <span>Mix {percentual(p.mixBp)}</span><span>{formatarDinheiro(p.contribuicao)} / un. <small>{p.base === 'ESTIMADA' ? 'Estimada' : 'Realizada'}</small></span><span>CMV {percentual(p.cmvBp)}</span>
          </button>)}
        </Painel>
      </>}
      {!!pendentes.length && <Painel titulo="Fora da matriz">{pendentes.map(p =>
        <p className="text-sm" key={p.itemId}>{p.nome} · {p.motivo}</p>)}</Painel>}
      <Dialogo aberto={!!aberto} aoFechar={() => setId(null)} titulo={aberto?.nome ?? 'Detalhes'} voltarPara={alvo} gaveta={gaveta} lado="direita" sheet={!gaveta} className="w-[min(28rem,calc(100vw-2rem))]">
        {aberto && <div className="space-y-4 p-5">
          {foto && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(foto)
            ? <div role="img" aria-label={aberto.nome} className="h-32 rounded-cartao bg-cover bg-center" style={{ backgroundImage: 'url(data:image/jpeg;base64,' + foto + ')' }} />
            : <p className="text-sm text-suave">Sem foto</p>}
          <Indicadores ponto={aberto} />
          {mostrarComparacao && <div className="border-t border-linha pt-4"><h3>Período anterior</h3>
            {antes ? <Indicadores ponto={antes} /> : <p>Sem base para comparar.</p>}</div>}
        </div>}
      </Dialogo>
    </div>
  );
}
