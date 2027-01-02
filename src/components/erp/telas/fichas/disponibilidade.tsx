'use client';

import { useContext, useRef, useState } from 'react';
import { CirclePause, Clock3, ShieldAlert } from 'lucide-react';
import { AVISO_CAPTURA_REJEITADA, recortarGrade, semFiltros, type Grade, type LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { COR } from '@/lib/erp/modulos';
import { useFotoDaOferta } from './foto-da-oferta';
import { ConferenciaDisponibilidade, semSelecao, type Selecao } from './conferencia-disponibilidade';
import { HistoricoCapturas } from './historico-capturas';
import { PageHeader } from '../../ui/cabecalho';
import { CAMPO, ROTULO } from '../../ui/campos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { classeDeBotao } from '../../ui/estilos';

const inicial = { ...semFiltros, grupo: '', contexto: '' };
type Filtros = typeof inicial;

function Opcoes({ dados, atual, aplicar }: { dados: Grade; atual: Filtros; aplicar: (f: Filtros) => void }) {
  const [vitrine, selecionar] = useState(dados.selecionada ?? '');
  const [f, definir] = useState(atual);
  const fechar = useContext(FecharFiltro);
  const trocar = vitrine !== (dados.selecionada ?? '');
  function campo(chave: keyof Filtros, nome: string, valores: [string, string][]) {
    return <label className="block"><span className={ROTULO}>{nome}</span>
      <select className={CAMPO} value={f[chave]} onChange={e => definir({ ...f, [chave]: e.target.value })}>
        <option value="">Todos</option>{valores.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></label>;
  }
  function valores(c: 'grupo' | 'contexto'): [string, string][] {
    return Array.from(new Set(dados.linhas.map(l => l[c]).filter((v): v is string => !!v)), v => [v, v]);
  }
  return <form method="get" className="space-y-3" onSubmit={e => {
    if (!trocar) { e.preventDefault(); aplicar(f); fechar?.(); }
  }}>
    <label className="block"><span className={ROTULO}>Loja e vitrine</span>
      <select className={CAMPO} name="vitrine" required value={vitrine} onChange={e => selecionar(e.target.value)}>
        <option disabled value="">Escolha a vitrine</option>
        {dados.vitrines.map(v => <option key={v.chave} value={v.chave}>{v.nome}</option>)}
      </select></label>
    {trocar ? <p>A outra vitrine abre sem os filtros atuais.</p> : !dados.capturaRejeitada && dados.linhas.length > 0 && <>
      {campo('estado', 'Estado observado', [['ativo', 'Ativos'], ['pausado', 'Pausados ou com restrição'], ['pendente', 'A confirmar']])}
      {campo('categoria', 'Categoria', Array.from(new Map(dados.linhas.map(l => [l.categoriaId, l.categoria]))))}
      {dados.cobertura === 'itensEComplementos' && <>
        {campo('tipo', 'Tipo', [['item', 'Itens'], ['opcao', 'Complementos']])}
        {campo('grupo', 'Grupo', valores('grupo'))}
      </>}
      {campo('contexto', 'Contexto', valores('contexto'))}
    </>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={classeDeBotao('secundario')} onClick={() => { aplicar(inicial); fechar?.(); }}>Limpar</button>
      <button type="submit" className={classeDeBotao('primario')}>Aplicar</button>
    </div>
  </form>;
}

function Identificacao({ linha: l, base }: { linha: LinhaGrade; base: string }) {
  const { imagem, aviso } = useFotoDaOferta(l, base, true);
  return <div className="flex min-w-0 items-center gap-3">
    <span className={'grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-forte text-suave ' +
      (l.pausas.length ? 'grayscale' : '')}>{imagem}</span>
    <div><strong className="text-base">{l.nome}</strong>
      <p className="text-suave">{[l.categoria, l.grupo, l.principal, l.contexto].filter(Boolean).join(' · ')}</p>
      {aviso && <p className="text-xs text-suave">{aviso}</p>}
      {l.pendente && <p>Identidade em conferência</p>}
    </div>
  </div>;
}

function Estado({ linha }: { linha: LinhaGrade }) {
  if (!linha.pausas.length) return linha.pendente ? <span className="text-suave">A confirmar</span>
    : <span>Ativo no cadastro</span>;
  const propria = linha.pausas.includes(linha.grupo ? 'opção' : 'item');
  return <div className="space-y-1">
    <div className="flex items-center gap-1.5 font-semibold text-erro">
      <CirclePause size={16} aria-hidden/>{propria ? 'Pausado' : 'Restrição observada'}
    </div>
    <div className="text-suave">{linha.pausas.join(' · ')}{linha.pendente && ' · Identificação pendente'}</div>
    {propria && linha.duracao && <div>Pausa observada há {linha.duracao}</div>}
    {propria && <div className={'flex items-center gap-1.5 ' + (linha.previsao === 'Sem previsão'
      ? 'text-atencao' : linha.previsao === 'Vencido' ? 'text-erro' : 'text-suave')}>
      <Clock3 size={15} aria-hidden/>{linha.previsao ?? 'Retorno a confirmar'}
    </div>}
  </div>;
}

export function Disponibilidade({ dados, base, parceiro, restritas = false, resumo }: {
  dados: Grade; base: string; parceiro: string; restritas?: boolean; resumo?: React.ReactNode;
}) {
  const [f, definirFiltros] = useState({ ...inicial, estado: restritas ? 'pausado' : '' });
  const [selecao, mudarSelecao] = useState<Selecao | null>(null);
  const campoBusca = useRef<HTMLInputElement>(null);
  function aplicar(novos: Filtros) {
    definirFiltros(novos);
    mudarSelecao(atual => atual && semSelecao());
  }
  const candidatas = dados.vitrines.filter(v => v.chave && v.chave === dados.selecionada);
  const vitrine = candidatas.length === 1 ? candidatas[0] : null;
  const data = dados.observadoEm && new Date(dados.observadoEm);
  const temLeitura = !dados.capturaRejeitada && !!(vitrine && dados.cobertura && data && Number.isFinite(data.getTime()));
  const busca = dados.cobertura === 'itensEComplementos' ? 'Buscar produto ou complemento' : 'Buscar produto';
  const linhas = recortarGrade(temLeitura ? dados.linhas : [], f).linhas.filter(l =>
    (!f.grupo || l.grupo === f.grupo) && (!f.contexto || l.contexto === f.contexto));
  const pausadas = linhas.filter(l => l.pausas.length);
  const incertas = linhas.filter(l => !l.pausas.length && l.pendente);
  const filtro = Object.values(f).filter(Boolean).length;
  const lista = (exibir: LinhaGrade[], marcar?: (l: LinhaGrade) => React.ReactNode) =>
    <ul className="divide-y divide-linha rounded-xl border border-linha bg-painel">
      {exibir.map((l, i) => <li key={i + ':' + l.chave} className="grid min-w-0 gap-2 p-4 text-sm sm:grid-cols-2 sm:items-center">
        <div className="min-w-0">
          <Identificacao linha={l} base={base}/>
          {marcar?.(l)}
        </div>
        <dl className="grid min-w-0 grid-cols-2 gap-3">
          <div>
            <dt className="mb-1 text-xs text-suave">Estado no cadastro</dt>
            <dd><Estado linha={l}/></dd>
          </div>
          <div>
            <dt className="mb-1 text-xs text-suave">Disponível para venda agora?</dt>
            <dd className="text-suave">Sem confirmação</dd>
          </div>
        </dl>
      </li>)}
    </ul>;
  return <section className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
    <PageHeader titulo="Disponibilidade" icone="fichas" cor={COR.fichas}
      subtitulo={['Empresa: ' + parceiro, vitrine?.nome, 'iFood', 'Somente leitura'].filter(Boolean).join(' · ')}
      acao={dados.capturaRejeitada ? null : base === '/erp' ? <a className={classeDeBotao('secundario')} href={'/erp/integracoes/itens-pausados' + (vitrine && temLeitura ? '?fonte=' + encodeURIComponent(vitrine.chave) : '')}>Consultar itens pausados</a>
        : <a className={classeDeBotao('secundario')} href={base + '/fichas'}>Ver fichas técnicas</a>}>
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        {temLeitura && <div className="min-w-0 max-w-xl flex-1 basis-48">
          <label className={ROTULO} htmlFor="disponibilidade-busca">{busca}</label>
          <input ref={campoBusca} id="disponibilidade-busca" className={CAMPO + ' sm:!min-h-11'} type="search" placeholder="Nome do produto"
            value={f.busca} onChange={e => aplicar({ ...f, busca: e.target.value })}/>
        </div>}
        {!!dados.vitrines.length && <BotaoFiltro id="disp-filtro" contornado>
          <Opcoes dados={dados} atual={f} aplicar={aplicar}/>
        </BotaoFiltro>}
      </div>
    </PageHeader>
    {!dados.capturaRejeitada && <p className="flex items-start gap-2 text-sm text-suave"><ShieldAlert size={18} className="shrink-0" aria-hidden/>
      A captura mostra o cadastro naquele momento. Estoque, horários e pausas em tempo real não foram consultados.
      Por enquanto, o desbloqueio ainda é feito no iFood.
    </p>}
    {!dados.capturaRejeitada && resumo}
    {dados.capturaRejeitada ? <p role="alert" className="rounded-xl border border-linha bg-painel p-4 text-sm">
      <strong className="block">Captura indisponível</strong> {AVISO_CAPTURA_REJEITADA}
    </p> : !temLeitura || !data ? <p role="status">{!dados.vitrines.length ? 'Nenhuma vitrine disponível para consulta.'
      : !vitrine ? 'Escolha uma loja e vitrine em Filtro.' : 'Aguardando leitura do catálogo.'}</p> : <>
      <p className="text-sm text-suave">Leitura de {data.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (Brasília).
        {!!dados.totalVitrinesLoja && ' Cobertura desta leitura · 1 de ' + dados.totalVitrinesLoja +
          (dados.totalVitrinesLoja === 1 ? ' vitrine.' : ' vitrines.')}
        {dados.cobertura === 'itens' && ' Complementos não consultados.'}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="text-sm">{linhas.length} de {dados.linhas.length} no recorte
          {filtro > 0 && ' · ' + filtro + (filtro === 1 ? ' filtro ativo' : ' filtros ativos')}</div>
        <div className="flex min-w-0 flex-wrap gap-2">
          {!!filtro && <button type="button" className={classeDeBotao('secundario')} onClick={() => aplicar(inicial)}>Limpar</button>}
          {(!!linhas.length || !!selecao) && <button type="button" aria-expanded={!!selecao && !!linhas.length}
            className={classeDeBotao('secundario', 'max-w-full !whitespace-normal sm:!min-h-11')}
            onClick={() => {
              if (!linhas.length) campoBusca.current?.focus();
              mudarSelecao(selecao ? null : semSelecao());
            }}>
            {selecao ? 'Sair da conferência' : 'Conferir em lote'}
          </button>}
        </div>
      </div>
      {!!linhas.length && <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        {([['Ativos no cadastro', linhas.length - pausadas.length - incertas.length], ['Em pausa ou com restrição', pausadas.length],
          ['A confirmar', incertas.length]] as const).map(([rotulo, total]) =>
          <div key={rotulo} className="flex items-center justify-between gap-2 rounded-xl border border-linha bg-painel px-4 py-3">
            <dt>{rotulo}</dt><dd className="text-xl font-semibold tabular-nums">{total}</dd>
          </div>)}
      </dl>}
      {!linhas.length ? <p>{dados.linhas.length ? 'Nenhum resultado para este recorte.' : 'Nenhum item nesta leitura.'}</p>
        : selecao ? <ConferenciaDisponibilidade todas={dados.linhas} linhas={linhas} selecao={selecao}
          mudar={mudarSelecao} renderizarLista={lista}/> : lista(linhas)}
      <HistoricoCapturas historico={dados.historico}/>
    </>}
  </section>;
}
