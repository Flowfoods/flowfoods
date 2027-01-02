'use client';

import { useContext, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  CirclePause, Clock3, CookingPot, FileText, FileX2, GlassWater, Sandwich,
  Layers, LayoutGrid, List, Puzzle, Utensils,
} from 'lucide-react';
import { AVISO_CAPTURA_REJEITADA, recortarGrade, semFiltros, type Grade, type LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { COR } from '@/lib/erp/modulos';
import { PageHeader } from '../../ui/cabecalho';
import { CAMPO, ROTULO } from '../../ui/campos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { Dialogo } from '../../ui/Dialogo';
import { classeDeBotao } from '../../ui/estilos';
import { APRESENTACAO_DA_FAIXA as faixas, corDoAnel, type CorDaFaixa } from './farol';
import { useFotoDaOferta } from './foto-da-oferta';
import { VincularOferta, type ControlesDaGrade } from './vincular-oferta';
import './grade-integrada.css';

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const preco = (l: LinhaGrade) => l.financeiro?.preco == null ? 'Preço pendente' : moeda.format(l.financeiro.preco);
const cor = (l: LinhaGrade) => l.financeiro ? faixas[l.financeiro.faixa].cor : null;
const anel = (tom: CorDaFaixa | null) => corDoAnel(tom) ?? 'var(--gi-neutro)';
// O farol de Fichas é a fonte das cores. A grade controla só a ênfase de cada estado.
const tonsDaGrade = {
  '--gi-destaque': corDoAnel('amarelo'), '--gi-restricao': corDoAnel('vermelho'),
  '--gi-aviso': corDoAnel('laranja'), '--gi-positivo': corDoAnel('verde'),
} as CSSProperties;
const farol = (l: LinhaGrade) => l.financeiro ? [l.financeiro.cmv, faixas[l.financeiro.faixa].rotulo].filter(Boolean).join(' · ') : '';
type Filtros = typeof semFiltros;
type Oferta = { linha: LinhaGrade; base: string | null };
const avisoCobertura = 'Esta captura inclui apenas itens. Os complementos não foram consultados.';
const horario = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});

function Captura({ dados }: { dados: Grade }) {
  const { observadoEm, cobertura, totalVitrinesLoja: total } = dados;
  if (!cobertura) return null;
  const data = observadoEm ? new Date(observadoEm) : null;
  return <span className="gi-cobertura">
    {data && Number.isFinite(data.getTime())
      ? <>Captura de <time dateTime={data.toISOString()}>{horario.format(data)}</time> (Brasília)</>
      : 'Data da captura indisponível'}
    {total != null && Number.isInteger(total) && total > 0 && <>
      {' · Cobertura desta tela: '}<span className="gi-contagem">1 de {total}{total === 1 ? ' vitrine' : ' vitrines da loja'}</span>
    </>}
    {' · '}{cobertura === 'itens' ? avisoCobertura : 'Itens e complementos'}
  </span>;
}

function Foto({ linha: l, base, detalhe }: Oferta & { detalhe?: boolean }) {
  const { imagem, aviso, pendente, semFoto } = useFotoDaOferta(l, base);
  return <>
    <span className="gi-anel" data-sem-foto={semFoto} style={{ borderColor: anel(cor(l)) }} title={farol(l)}>
      <span className="gi-foto" data-pausada={!!l.pausas.length} data-chave={l.chave}>{imagem}</span>
      {l.financeiro && <span className="sr-only">CMV da ficha no iFood · {farol(l)}</span>}
    </span>
    {detalhe && aviso && <p className="text-sm text-suave">{aviso}{pendente &&
      '. Não há cópia validada para exibição. Criar ou vincular uma ficha não baixa a foto do iFood.'}</p>}
  </>;
}

const pausaPropria = (l: LinhaGrade) => l.pausas.includes(l.grupo ? 'opção' : 'item');
const rotuloPausas = 'Pausados ou com restrição';

function Estado({ linha: l }: { linha: LinhaGrade }) {
  if (!l.pausas.length) return l.pendente ? <span className="gi-selo">A confirmar</span>
    : <span className="gi-selo gi-ativo"><i/> Ativo</span>;
  if (!pausaPropria(l)) return <span className="gi-selo gi-pausa"><CirclePause/> Restrição observada</span>;
  return <span className="gi-estados">
    <span className="gi-selo gi-pausa"><CirclePause/> Pausado{l.duracao && ' há ' + l.duracao}</span>
    <span className={l.previsao === 'Sem previsão' ? 'gi-selo gi-indefinida' : 'gi-selo'}><Clock3/> {l.previsao ?? 'Retorno pendente'}</span>
  </span>;
}

function FiltrosGrade({ dados, atual, aplicar }: {
  dados: Grade; atual: Filtros; aplicar: (f: Filtros) => void;
}) {
  const fechar = useContext(FecharFiltro);
  const [f, mudar] = useState(atual);
  const [vitrine, selecionar] = useState(dados.selecionada ?? '');
  const trocar = vitrine !== (dados.selecionada ?? '');
  function campo(nome: keyof Filtros, rotulo: string, valores: Record<string, string>) {
    return <label>{rotulo}<select value={f[nome]} onChange={e => mudar({ ...f, [nome]: e.target.value })}>
      <option value="">Todos</option>
      {Object.entries(valores).map(([id, t]) => <option key={id} value={id}>{t}</option>)}
    </select></label>;
  }
  return <form className="gi-filtros" method="get" onSubmit={e => {
    if (!trocar) { e.preventDefault(); aplicar(f); fechar?.(); }
  }}>
    <label>Loja e vitrine<select name="vitrine" value={vitrine} required onChange={e => selecionar(e.target.value)}>
      <option value="" disabled>Escolha uma vitrine</option>
      {dados.vitrines.map((v, i) => <option key={v.chave} value={v.chave}>{i + 1} · {v.nome}</option>)}
    </select></label>
    {trocar ? <p>A troca de vitrine limpa os filtros.</p> : dados.linhas.length > 0 && <>
      {dados.cobertura === 'itensEComplementos'
        ? campo('tipo', 'Tipo', { item: 'Itens', opcao: 'Complementos' })
        : <p>{avisoCobertura}</p>}
      {campo('estado', 'Estado observado', { ativo: 'Ativos', pausado: rotuloPausas, pendente: 'A confirmar' })}
      {campo('vinculo', 'Ficha técnica', { com: 'Com ficha', sem: 'Sem ficha' })}
      {dados.linhas[0].financeiro && campo('faixa', 'CMV da ficha no iFood',
        Object.fromEntries(Object.entries(faixas).map(([k, v]) => [k, v.rotulo])))}
    </>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={classeDeBotao('secundario')} onClick={() => { aplicar(semFiltros); fechar?.(); }}>Limpar</button>
      <button type="submit" className={classeDeBotao('primario')}>Aplicar</button>
    </div>
  </form>;
}

type DadosDoDetalhe = Oferta & ControlesDaGrade & { cobertura: Grade['cobertura'] };

function avisoDoVinculo({ linha, base, cobertura, revisao, salvar }: DadosDoDetalhe) {
  if (!base) return null;
  if (cobertura !== 'itensEComplementos') {
    return 'Para criar ou vincular uma ficha pela oferta, é necessária uma captura detalhada do cardápio.';
  }
  if (linha.pendente) return 'A identificação do produto ou do contexto está pendente. O vínculo ainda não pode ser editado.';
  if (linha.contexto !== 'Padrão') return 'Só é possível criar ou vincular fichas no contexto Padrão.';
  if (!salvar || !revisao) {
    if (base === '/erp') return 'Nesta tela, os vínculos com fichas estão disponíveis apenas para consulta.';
    // A ausência da revisão, por si só, não distingue acesso de captura indisponível.
    return 'Edição indisponível. É preciso ter uma captura válida e permissão para editar fichas e consultar preços.';
  }
  return null;
}

function Detalhe(props: DadosDoDetalhe) {
  const { linha: l, base, revisao, salvar, cobertura } = props;
  const aviso = avisoDoVinculo(props);
  return <div className="gi-detalhe">
    <Foto linha={l} base={base} detalhe/>
    <h3>{l.nome}</h3>
    <p>{l.categoria} · {l.contexto}</p>
    {l.grupo && <p>{l.grupo} · Complemento de {l.principal}</p>}
    {l.descricao && <p>{l.descricao}</p>}
    <Estado linha={l}/>
    {!!l.pausas.length && <p>Pausa observada em {l.pausas.join(' e ')}. {pausaPropria(l) && !l.duracao && 'Duração não confirmada.'}</p>}
    {l.pendente && (!base || cobertura !== 'itensEComplementos') && <p>Há pendências na identificação do produto ou do contexto.</p>}
    {l.financeiro && <><strong>Preço iFood · {preco(l)}</strong>
      {l.financeiro.precoOriginal != null && <p>Preço cheio · {moeda.format(l.financeiro.precoOriginal)}</p>}
      <p>CMV ao preço observado no iFood · {l.financeiro.cmvOferta ?? '—'}</p>
      <p>Preço interno · {l.financeiro.interno != null ? moeda.format(l.financeiro.interno) : '—'}</p>
      <p>CMV teórico da ficha ao preço interno · {farol(l) || '—'}</p></>}
    <p>Promoção não verificada. O estado cadastral não confirma horários ou estoque.</p>
    {l.ficha ? <><strong>Ficha técnica · {l.ficha.nome}</strong>
      {base && <a className={classeDeBotao('primario')} target="_blank" rel="noopener noreferrer"
        href={base + '/fichas/' + encodeURIComponent(l.ficha.id)}>Abrir ficha em nova aba</a>}</> : <strong>Sem ficha</strong>}
    {aviso ? <p className="text-sm text-suave">{aviso}</p>
      : base && salvar && <VincularOferta key={l.chave} linha={l} revisao={revisao} salvar={salvar}/>}
  </div>;
}

function iconeCategoria(nome: string) {
  if (/hambúrguer/i.test(nome)) return Sandwich;
  if (/bebida/i.test(nome)) return GlassWater;
  if (/complemento/i.test(nome)) return Puzzle;
  return CookingPot;
}

export function GradeIntegrada({ dados: grade, base, parceiro, revisao, salvar, categoriaInicial = '' }: ControlesDaGrade & {
  dados: Grade; base: string | null; parceiro: string; categoriaInicial?: string;
}) {
  // A rejeição invalida também o detalhe aberto e os filtros da captura anterior.
  const dados = useMemo<Grade>(() => grade.capturaRejeitada
    ? { ...grade, cobertura: null, observadoEm: null, linhas: [] } : grade, [grade]);
  const [escolha, aplicar] = useState({ ...semFiltros, categoria: categoriaInicial });
  const comComplementos = dados.cobertura === 'itensEComplementos';
  const busca = comComplementos ? 'Buscar produto ou complemento' : 'Buscar produto';
  const f = useMemo(() => comComplementos || !escolha.tipo ? escolha : { ...escolha, tipo: '' }, [comComplementos, escolha]);
  const [modo, ver] = useState<'Grade' | 'Tabela'>('Grade');
  const [aberto, abrir] = useState<{ id: string; largo: boolean } | null>(null);
  const origem = useRef<HTMLButtonElement>(null);
  const { linhas: universo, categorias, total } = useMemo(() => recortarGrade(dados.linhas, { ...f, categoria: '' }), [dados.linhas, f]);
  const linhas = f.categoria ? universo.filter(l => l.categoriaId === f.categoria) : universo;
  const atual = linhas.find(l => l.chave === aberto?.id);
  const selecionada = dados.vitrines.find(v => v.chave === dados.selecionada);
  const financeiro = !!dados.linhas[0]?.financeiro;
  const filtros = [f.tipo, f.estado, f.vinculo, f.faixa].filter(Boolean).length;
  const recorte = [f.categoria, f.busca, filtros].some(Boolean);
  const repetidos = useMemo(() => {
    const nomes = new Set<string>();
    const iguais = new Set<string>();
    dados.linhas.forEach(l => {
      if (nomes.has(l.nome)) iguais.add(l.nome);
      nomes.add(l.nome);
    });
    const mapa = new Map<string, string>();
    dados.linhas.forEach((l, i) => {
      if (iguais.has(l.nome)) mapa.set(l.chave, l.categoria + ' · Oferta ' + (i + 1));
    });
    return mapa;
  }, [dados.linhas]);
  const titulo = (l: LinhaGrade) => [l.nome, repetidos.get(l.chave) ?? l.categoria, l.principal, l.grupo, l.contexto].filter(Boolean).join(' · ');
  const mostrar = (l: LinhaGrade) => (e: React.MouseEvent<HTMLButtonElement>) => {
    origem.current = e.currentTarget;
    abrir({ id: l.chave, largo: window.matchMedia('(min-width: 760px)').matches });
  };
  const nome = (l: LinhaGrade) => <><strong>{l.nome}</strong>
    {repetidos.has(l.chave) && <small>{repetidos.get(l.chave)}</small>}
    {l.principal && <small>{l.grupo} · {l.principal}</small>}{l.contexto !== 'Padrão' && <small>{l.contexto}</small>}</>;
  const ficha = (l: LinhaGrade) => l.ficha ? <><FileText/> Ficha</> : <><FileX2/> Sem ficha</>;
  return <section className="gi" style={tonsDaGrade}>
    <PageHeader titulo="Cardápio integrado" icone="fichas" cor={COR.fichas}
      subtitulo={<span className="break-words">
        Empresa: {parceiro}{selecionada && selecionada.nome !== parceiro && ' · ' + selecionada.nome} · iFood
        {' · '}{base ? 'Somente leitura no iFood' : 'Dados ilustrativos'}
        <Captura dados={dados}/>
      </span>}>
      <div className="flex min-w-0 flex-wrap items-end gap-2 [&>button]:!min-h-11">
        {!!dados.linhas.length && <div className="min-w-0 max-w-xl flex-1 basis-52">
          <label className={ROTULO} htmlFor="gi-busca">{busca}</label>
          <input id="gi-busca" type="search" className={CAMPO + ' sm:!min-h-11'} placeholder="Nome do produto"
            aria-label={busca} value={f.busca} onChange={e => aplicar({ ...f, busca: e.target.value })}/>
        </div>}
        {!!dados.vitrines.length && <BotaoFiltro id="gi-filtros" contornado>
          <FiltrosGrade dados={dados} atual={f} aplicar={aplicar}/>
        </BotaoFiltro>}
      </div>
    </PageHeader>
    {dados.capturaRejeitada ? <p role="alert" className="rounded-xl border border-linha bg-painel p-4 text-sm">
      <strong className="block">Captura indisponível</strong> {AVISO_CAPTURA_REJEITADA}
    </p> : !dados.linhas.length ? <div className="gi-vazio">
      <Utensils/>
      <strong>{!dados.vitrines.length ? 'Nenhuma vitrine disponível para consulta.' : !selecionada
        ? 'Escolha uma vitrine em Filtro.' : dados.cobertura
          ? 'Nenhum item nesta captura.' : 'Ainda não há uma captura válida para esta vitrine.'}</strong>
      {base && <a className={classeDeBotao('secundario')} href={base + '/fichas'}>Ver fichas técnicas</a>}
    </div> : <>
      <div className="gi-controles">
        <div className="gi-modos">{(['Grade', 'Tabela'] as const).map(m =>
          <button key={m} type="button" aria-pressed={modo === m} onClick={() => ver(m)}>
            {m === 'Grade' ? <LayoutGrid/> : <List/>}{m}</button>)}</div>
        <div className="gi-totais" role="group" aria-label="Totais de todas as categorias" aria-live="polite">
          <small>Todas as categorias</small>
          <span>Todos <b>{total}</b></span>
          <span className="gi-pausa">{rotuloPausas} <b>{universo.filter(l => l.pausas.length).length}</b></span>
          <span className="gi-sem-ficha">Sem ficha <b>{universo.filter(l => !l.ficha).length}</b></span>
        </div>
      </div>
      <div className="gi-corpo">
        <nav aria-label="Categorias do cardápio" className="gi-categorias">
          <h2>Categorias</h2>
          {[{ chave: '', nome: 'Todos', total }, ...categorias].map(c => {
            const Icone = c.chave ? iconeCategoria(c.nome) : Layers;
            return <button type="button" key={c.chave} aria-pressed={c.chave === f.categoria}
              onClick={() => aplicar({ ...f, categoria: c.chave })}><Icone/><span>{c.nome}</span><b>{c.total}</b></button>;
          })}
        </nav>
        <div className="gi-lista">
          <div className="gi-acoes">
            <div role="status"><span className="gi-contagem">{linhas.length} de {dados.linhas.length}</span>
              {filtros > 0 && (filtros === 1 ? ' · 1 filtro ativo' : ' · ' + filtros + ' filtros ativos')}</div>
            {recorte && <button type="button" onClick={() => aplicar(semFiltros)}>Limpar</button>}
          </div>
          {!linhas.length ? <p className="gi-vazio">Nenhum resultado para este recorte.</p>
            : modo === 'Grade' ? <div className="gi-cartoes">{linhas.map(l =>
              <article key={l.chave}>
                <button type="button" className="gi-card" onClick={mostrar(l)}>
                  <span className="sr-only">{'Detalhes de ' + titulo(l)}</span>
                  <Foto linha={l} base={base}/><span aria-hidden="true" className="gi-nome">{nome(l)}</span>
                  {l.financeiro && <span className={l.financeiro.preco == null ? 'gi-preco-pendente' : 'gi-preco'}>{preco(l)}</span>}
                  <Estado linha={l}/>
                  <span className="gi-ficha">{ficha(l)}</span>
                </button>
              </article>)}</div>
              : <div className="gi-tabela" tabIndex={0} role="region" aria-label="Ofertas do recorte"><table>
                <thead><tr><th>{comComplementos ? 'Item ou complemento' : 'Item'}</th><th>Categoria</th>
                  {financeiro && <><th>Preço</th><th>CMV da ficha</th></>}<th>Estado</th><th>Ficha</th></tr></thead>
                <tbody>{linhas.map(l => <tr key={l.chave}>
                  <th scope="row"><button type="button" onClick={mostrar(l)}>
                    <span className="sr-only">{'Detalhes de ' + titulo(l)}</span>
                    <Foto linha={l} base={base}/><span aria-hidden="true">{nome(l)}</span></button></th>
                  <td>{l.categoria}</td>{financeiro && <><td>{preco(l)}</td><td>{farol(l)}</td></>}
                  <td><Estado linha={l}/></td><td>{l.ficha?.nome ?? 'Sem ficha'}</td>
                </tr>)}</tbody>
              </table></div>}
        </div>
      </div>
      {financeiro && <footer className="gi-legenda"><strong>Anel da foto · CMV da ficha ao preço interno</strong>
        {Object.entries(faixas).filter(([, v]) => v.cor).map(([k, v]) =>
          <span key={k}><i style={{ borderColor: anel(v.cor) }}/>{v.rotulo}</span>)}
        <span><i/>Sem faixa</span>
      </footer>}
      <p className="gi-nota">Estado cadastral observado. Horários, estoque e promoções não verificados. Pausa e reativação desativadas.</p>
    </>}
    <Dialogo aberto={!!atual} titulo="Detalhes da oferta" aoFechar={() => abrir(null)} voltarPara={origem}
      gaveta={aberto?.largo} lado="direita" sheet={!aberto?.largo} className="w-[min(30rem,calc(100vw-2rem))]">
      {atual && <Detalhe key={atual.chave} base={base} linha={atual} cobertura={dados.cobertura} revisao={revisao} salvar={salvar}/>}
    </Dialogo>
  </section>;
}
