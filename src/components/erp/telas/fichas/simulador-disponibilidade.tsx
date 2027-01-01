'use client';

import { useState } from 'react';
import { recortarGrade, semFiltros, type LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import {
  iniciarAgenda, simular, ranking, avisoAntes, instanteBrasilia, type Operador, type Acao,
} from '@/lib/erp/cardapio-disponibilidade';
import { CAMPO, MARCAR, ROTULO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';

const hora = (t: number) => new Date(t).toLocaleString('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});
const neutro = classeDeBotao('secundario', '!whitespace-normal');
type Ensaio = { op: Operador; inicio: number; linhas: LinhaGrade[]; persistirNaAba?: boolean };
type Passo = { em: number; acao: Exclude<Acao, { tipo: 'OBSERVAR' }> };
const limite = 250;
const recibos = { ACEITO: 'Aceito pelo serviço, sem prova de entrega', ENTREGUE: 'Entrega comprovada na simulação',
  FALHA: 'Falha de entrega', SEM_PERMISSAO: 'Sem permissão', EXPIRADO: 'Aviso expirado' };
const respostas = { CONFIRMAR: 'Retorno confirmado', MANTER: 'Manter pausado', PRORROGAR: 'Adiado' };
const resultados = { APLICADO: 'Aplicado', FALHA: 'Falha simulada', INALTERADO: 'Sem alteração' };
const duracao = (minutos: number, parcial: boolean) => minutos === 0
  ? parcial ? 'Duração a confirmar' : 'Menos de 1 min'
  : (parcial ? 'Ao menos ' : '') + minutos + ' min';

// Apenas a montagem sintética optante grava os passos na aba. Reaplica as
// validações e deriva os estados, em vez de aceitar um retrato do navegador.
function abrir({ op, linhas, inicio }: Ensaio, chave: string | null) {
  const inicial = iniciarAgenda(op, linhas, inicio);
  try {
    const salvo = chave && typeof window !== 'undefined' ? sessionStorage.getItem(chave) : null;
    const passos: Passo[] = salvo === null ? [] : JSON.parse(salvo);
    if (!Array.isArray(passos) || passos.length > limite) throw new Error();
    const agenda = passos.reduce((a, { em, acao }) => {
      if (!['LOTE', 'RECIBO', 'RELOGIO', 'MANTER', 'CONFIRMAR', 'PRORROGAR'].includes(acao.tipo)) throw new Error();
      return simular(a, op, em, acao);
    }, inicial);
    return { agenda, passos, invalido: false };
  } catch {
    return { agenda: inicial, passos: [], invalido: true };
  }
}

/** Montar apenas em ensaios offline com entradas sintéticas. Não há rota nem ação de servidor. */
export function SimuladorDisponibilidade({ op, inicio, linhas, persistirNaAba = false }: Ensaio) {
  const sessao = JSON.stringify([op.usuario, op.parceiro, op.loja, op.vitrine, op.alcance.nivel,
    op.alcance.lojas, [...op.alcance.permissoes].sort(), inicio, persistirNaAba,
    linhas.map(l => [l.chave, l.nome, l.principal, l.grupo, l.contexto, l.categoria, l.pausas, l.pendente])]);
  return <Laboratorio key={sessao} op={op} inicio={inicio} linhas={linhas}
    chave={persistirNaAba ? 'ff:ensaio-c6:v1:' + sessao : null}/>;
}

function Laboratorio({ op, inicio, linhas, chave }: Ensaio & { chave: string | null }) {
  const [{ agenda, passos, invalido }, definir] = useState(() => abrir({ op, inicio, linhas }, chave));
  const [busca, buscar] = useState('');
  const [chaves, marcar] = useState<string[]>([]);
  const [falha, falhar] = useState('');
  const [motivo, informar] = useState('');
  const [agendar, optar] = useState(false);
  const [minutos, trocar] = useState(60);
  const [data, datar] = useState('');
  const [erro, alertar] = useState('');
  const [prova, reconciliar] = useState(false);
  const agora = agenda.relogio;
  const optIn = (retorno: number) => ({ retorno, consentiu: true as const, fuso: 'America/Sao_Paulo' as const });
  const selecionados = agenda.itens.filter(i => chaves.includes(i.chave));
  const pausados = selecionados.filter(i => i.pausado).length;
  const ultimo = agenda.pedidos.at(-1);
  const visiveis = recortarGrade(linhas, { ...semFiltros, busca }).linhas;
  const ativos = agenda.itens.filter(i => i.pausado && i.retorno !== null && !i.revisar);
  const avisos = agenda.avisos.filter(v => ativos.some(i => i.chave === v.chave && i.ciclo === v.ciclo));
  const proximo = Math.min(...ativos.map(i => i.retorno! - (avisos.some(v => v.chave === i.chave) ? 0 : avisoAntes)));
  const historico = ranking(agenda, agora);
  function selecionar(novas: string[]) {
    marcar(novas);
    falhar('');
  }
  function reiniciar() {
    try {
      if (chave) sessionStorage.removeItem(chave);
      definir(abrir({ op, inicio, linhas }, null));
      selecionar([]); alertar(''); reconciliar(false); informar(''); buscar(''); optar(false); trocar(60); datar('');
    } catch { alertar('Não foi possível reiniciar o histórico desta aba.'); }
  }
  function executar(acao: Passo['acao'], em = agora) {
    try {
      const proxima = simular(agenda, op, em, acao);
      const novos = chave ? [...passos, { em, acao }] : [];
      if (chave) {
        if (novos.length > limite) return alertar('Limite do ensaio atingido. Reinicie a simulação.');
        try { sessionStorage.setItem(chave, JSON.stringify(novos)); }
        catch { return alertar('A aba não salvou a simulação. Nada foi aplicado.'); }
      }
      definir({ agenda: proxima, passos: novos, invalido: false });
      selecionar([]); alertar(''); reconciliar(false);
      if (acao.tipo === 'LOTE') { optar(false); informar(''); datar(''); }
    } catch { alertar('Confira seleção, prazo, acesso e estado de cada oferta antes de simular.'); }
  }
  function enviarLote(operacao: 'PAUSAR' | 'REATIVAR') {
    let retorno = agora + minutos * 60_000;
    if (agendar && !minutos) {
      try { retorno = instanteBrasilia(data); } catch { return alertar('Informe uma data e hora válidas em Brasília.'); }
      if (retorno < agora + avisoAntes) return alertar('Escolha um retorno com pelo menos dez minutos de antecedência.');
    }
    executar({ tipo: 'LOTE', pedido: 'acao-' + agenda.pedidos.length, operacao, motivo, chaves,
      agendar: agendar ? optIn(retorno) : null, falhas: falha ? [falha] : [] });
  }
  function avancar() {
    const provas = prova ? avisos.map(v => ({
      chave: v.chave, avisoId: v.id, ciclo: v.ciclo, em: proximo, continuaPausado: true, livre: true,
    })) : [];
    executar({ tipo: 'RELOGIO', provas }, proximo);
  }
  const bloqueado = !chaves.length || !motivo.trim();
  if (invalido) return <section className="space-y-3">
    <p role="alert">{erro || 'Não foi possível validar o histórico do ensaio nesta aba. Nenhum estado foi retomado.'}</p>
    <button type="button" className={neutro} onClick={reiniciar}>Reiniciar simulação</button>
  </section>;
  return <section className="space-y-4 text-sm [overflow-wrap:anywhere]" onChangeCapture={() => alertar('')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Simulação de disponibilidade</h2>
      <span className="text-suave">{hora(agora)} · Brasília</span>
    </div>
    <p>Vitrine {op.vitrine} · Dados ilustrativos. Nenhum aviso ou comando será enviado.
      {chave && ' O histórico sintético é mantido apenas nesta aba.'}</p>
    <label className="block"><span className={ROTULO}>Buscar oferta</span>
      <input type="search" className={CAMPO} value={busca} onChange={e => { buscar(e.target.value); selecionar([]); }}/>
    </label>
    <div className="divide-y divide-linha rounded-xl border border-linha bg-painel">
      {visiveis.map(l => {
        const i = agenda.itens.find(x => x.chave === l.chave)!;
        const evento = i.pausado ? agenda.eventos.find(e => e.chave === i.chave && e.ciclo === i.ciclo) : undefined;
        return <label key={l.chave} className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
          <input type="checkbox" className={MARCAR} disabled={!!i.impedimentos.length} checked={chaves.includes(l.chave)}
            onChange={e => selecionar(e.target.checked ? [...chaves, l.chave] : chaves.filter(c => c !== l.chave))}/>
          <span className="min-w-0 flex-1"><strong>{l.nome}</strong>
            <span className="block text-suave">{[l.categoria, l.grupo, l.principal, l.contexto].filter(Boolean).join(' · ')}</span>
            {i.pausado && <span className="block text-suave">{evento && evento.motivo + ' · '}
              {duracao(Math.floor((agora - i.desde!) / 60_000), i.frequencia === 0 || evento?.origem === 'OBSERVACAO')}</span>}
          </span>
          <span className="col-start-2 sm:col-start-3 sm:text-right">{i.impedimentos.length ? 'Restrição · ' + i.impedimentos.join(' · ') :
            !i.pausado ? 'Cadastro ativo' : i.revisar ? <b className="text-erro">Pausado · retorno vencido · revisar</b> :
              i.retorno ? 'Pausado até ' + hora(i.retorno) : !evento || evento.origem === 'OBSERVACAO'
                ? 'Pausado · Retorno a confirmar' : <b className="text-atencao">Pausado · Sem previsão</b>}</span>
        </label>;
      })}
      {!visiveis.length && <p className="p-3">Nenhuma oferta encontrada.</p>}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label><span className={ROTULO}>Motivo</span>
        <input maxLength={200} className={CAMPO} value={motivo} onChange={e => informar(e.target.value)}/>
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className={MARCAR} checked={agendar} onChange={e => optar(e.target.checked)}/>
        Programar retorno com aviso Web Push dez minutos antes
      </label>
    </div>
    {agendar && <div className="grid gap-3 sm:grid-cols-2">
      <label className="min-w-0"><span className={ROTULO}>Retorno · horário de Brasília</span>
        <select className={CAMPO} value={minutos} onChange={e => trocar(Number(e.target.value))}>
          {[30, 60, 120, 240].map(m => <option key={m} value={m}>{hora(agora + m * 60_000)} · {m} min</option>)}
          <option value={0}>Escolher data e hora</option>
        </select>
      </label>
      {!minutos && <label className="min-w-0"><span className={ROTULO}>Data e hora em Brasília</span>
        <input type="datetime-local" className={CAMPO} value={data} onChange={e => datar(e.target.value)}/>
      </label>}
      <p className="text-suave sm:col-span-2">O retorno depende de entrega pontual, confirmação e nova leitura. O silêncio mantém a pausa.</p>
    </div>}
    {chaves.length > 1 && <label className="block"><span className={ROTULO}>Simular falha individual no lote</span>
      <select className={CAMPO} value={falha} onChange={e => falhar(e.target.value)}>
        <option value="">Sem falhas</option>
        {selecionados.map(i => <option key={i.chave} value={i.chave}>{i.destino}</option>)}
      </select>
    </label>}
    {!!pausados && pausados < chaves.length && <p role="status">Seleção mista. Uma oferta que já estiver no estado pedido manterá seu prazo.</p>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={classeDeBotao('primario')} disabled={bloqueado || pausados === chaves.length}
        onClick={() => enviarLote('PAUSAR')}>Simular pausa</button>
      <button type="button" className={neutro} disabled={bloqueado || agendar || !pausados}
        onClick={() => enviarLote('REATIVAR')}>Simular reativação</button>
      <span role="status">{chaves.length} {chaves.length === 1 ? 'selecionado' : 'selecionados'}</span>
    </div>
    {erro && <p role="alert" className="text-erro">{erro}</p>}
    {ultimo && <div role="status" className="space-y-1 rounded-xl border border-linha bg-painel p-3">
      <strong>Último lote · {ultimo.operacao === 'PAUSAR' ? 'Pausa' : 'Reativação'} · {hora(ultimo.em)}</strong>
      {ultimo.resultados.map(r => <p key={r.chave}>{r.destino} · <span className={r.estado === 'FALHA' ? 'font-semibold text-erro' : ''}>
        {resultados[r.estado]}</span> · {r.pausado ? 'Pausado' : 'Cadastro ativo'}</p>)}
    </div>}
    {avisos.map(v => <div key={v.id} role="group" aria-label={v.notificacao.titulo} className="space-y-2 rounded-xl border border-linha bg-painel p-4">
      <strong>{v.notificacao.titulo}</strong><p>{v.notificacao.detalhe}</p>
      <p role="status">{v.resposta ? 'Retorno confirmado pelo responsável.' :
        v.recibo ? recibos[v.recibo] + '.' : 'Caixa de avisos · sem comprovação de entrega.'}</p>
      {!v.resposta && <div className="flex flex-wrap gap-2">
        {!v.recibo && <button type="button" className={neutro} onClick={() => executar({
          tipo: 'RECIBO', resultado: 'ACEITO', id: v.id })}>Simular aceite</button>}
        {(!v.recibo || v.recibo === 'ACEITO') && <>
          <button type="button" className={neutro} onClick={() => executar({
            tipo: 'RECIBO', resultado: 'ENTREGUE', id: v.id })}>Simular entrega</button>
          <button type="button" className={neutro} onClick={() => executar({
            tipo: 'RECIBO', resultado: 'FALHA', id: v.id })}>Simular falha de entrega</button>
        </>}
        <button type="button" className={neutro} disabled={v.recibo !== 'ENTREGUE'}
          onClick={() => executar({ tipo: 'CONFIRMAR', id: v.id })}>Confirmar</button>
        <button type="button" className={neutro} onClick={() => executar({
          tipo: 'PRORROGAR', id: v.id, agendar: optIn(v.criadoEm + avisoAntes + 30 * 60_000) })}>Adiar 30 min</button>
        <button type="button" className={neutro} onClick={() => executar({ tipo: 'MANTER', id: v.id })}>Manter pausado</button>
      </div>}
    </div>)}
    {!!avisos.length && <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className={MARCAR} checked={prova} onChange={e => reconciliar(e.target.checked)}/>
      Simular nova leitura dos itens avisados, ainda pausados e sem impedimentos
    </label>}
    {Number.isFinite(proximo) && <button type="button" className={neutro} onClick={avancar}>Avançar até {hora(proximo)}</button>}
    {!!historico.length && <div className="space-y-3">
      <h3 className="font-semibold">Ranking de pausas por oferta</h3>
      <p className="text-suave">Ordem por inícios observados e, em caso de empate, por duração acumulada nesta simulação.</p>
      {historico.map(i => <div key={i.chave}>
        <div className="flex flex-wrap justify-between gap-1">
          <span>{i.destino}</span><span>{!i.frequencia && i.parcial ? 'Início desconhecido' :
            i.frequencia + (i.frequencia === 1 ? ' início' : ' inícios')} · {duracao(i.minutos, i.parcial)}</span>
        </div>
        {!!i.frequencia && <meter aria-label={'Inícios observados de ' + i.destino} className="block w-full" min={0}
          max={Math.max(1, historico[0].frequencia)} value={i.frequencia}/>}
      </div>)}
    </div>}
    {(!!agenda.pedidos.length || !!agenda.eventos.length) && <details className="space-y-3">
      <summary className="cursor-pointer py-3 font-semibold">Histórico da simulação</summary>
      <h4 className="font-semibold">Lotes e resultados</h4>
      {agenda.pedidos.map(p => <div key={p.id}>
        <p>{hora(p.em)} · {p.usuario} · {p.operacao === 'PAUSAR' ? 'Pausa' : 'Reativação'} · {p.motivo}</p>
        {p.resultados.map(r => <p key={r.chave}>{r.destino} · {resultados[r.estado]}</p>)}
      </div>)}
      {!!agenda.avisos.length && <h4 className="font-semibold">Avisos Web Push simulados</h4>}
      {agenda.avisos.map(v => <p key={v.id}>{hora(v.criadoEm)} · {v.notificacao.titulo} · {v.recibo ? recibos[v.recibo] : 'Sem comprovante'} · {
        v.resposta ? respostas[v.resposta] + ' em ' + hora(v.respondidoEm!) : 'Sem resposta'}</p>)}
      {!!agenda.eventos.length && <h4 className="font-semibold">Alterações de estado</h4>}
      {agenda.eventos.map(e => <p key={JSON.stringify([e.chave, e.ciclo])}>
        {hora(e.em)} · {e.destino} · {({ PAUSAR: 'Pausa', REATIVAR: 'Reativação', REPROGRAMAR: 'Reprogramação' })[e.tipo]} · {e.motivo}
        {e.tipo !== 'REATIVAR' && (e.retorno ? ' · Retorno previsto em ' + hora(e.retorno) : ' · Sem previsão')}
      </p>)}
    </details>}
    {!!passos.length && <button type="button" className={neutro} onClick={reiniciar}>Reiniciar simulação</button>}
  </section>;
}
