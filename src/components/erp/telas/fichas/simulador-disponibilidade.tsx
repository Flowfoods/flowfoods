'use client';

import { useState } from 'react';
import { recortarGrade, semFiltros, type LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import {
  iniciarAgenda, simular, ranking, avisoAntes, type Operador, type Acao,
} from '@/lib/erp/cardapio-disponibilidade';
import { CAMPO, MARCAR, ROTULO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';

const hora = (t: number) => new Date(t).toLocaleString('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});
const neutro = classeDeBotao('secundario', '!whitespace-normal');

/** Montar apenas em ensaios offline com entradas sintéticas. Não há rota nem ação de servidor. */
export function SimuladorDisponibilidade({ op, inicio, linhas }: { op: Operador; inicio: number; linhas: LinhaGrade[] }) {
  const sessao = JSON.stringify([op.usuario, op.parceiro, op.loja, op.vitrine, op.alcance.nivel,
    op.alcance.lojas, [...op.alcance.permissoes].sort(), inicio, linhas]);
  return <Laboratorio key={sessao} op={op} inicio={inicio} linhas={linhas}/>;
}

function Laboratorio({ op, inicio, linhas }: { op: Operador; inicio: number; linhas: LinhaGrade[] }) {
  const [agenda, definir] = useState(() => iniciarAgenda(op, linhas, inicio));
  const [busca, buscar] = useState('');
  const [chaves, marcar] = useState<string[]>([]);
  const [motivo, informar] = useState('');
  const [agendar, optar] = useState(false);
  const [minutos, trocar] = useState(60);
  const [erro, alertar] = useState('');
  const [prova, reconciliar] = useState(false);
  const agora = agenda.relogio;
  const optIn = (retorno: number) => ({ retorno, consentiu: true as const, fuso: 'America/Sao_Paulo' as const });
  const retorno = agora + minutos * 60_000;
  const visiveis = recortarGrade(linhas, { ...semFiltros, busca }).linhas;
  const ativos = agenda.itens.filter(i => i.pausado && i.retorno !== null && !i.revisar);
  const avisos = agenda.avisos.filter(v => ativos.some(i => i.chave === v.chave && i.ciclo === v.ciclo));
  const proximo = Math.min(...ativos.map(i => i.retorno! - (avisos.some(v => v.chave === i.chave) ? 0 : avisoAntes)));
  const historico = ranking(agenda, agora);
  function executar(acao: Acao, em = agora) {
    try {
      definir(simular(agenda, op, em, acao));
      marcar([]); alertar(''); reconciliar(false);
      if (acao.tipo === 'PAUSAR' || acao.tipo === 'REATIVAR') { optar(false); informar(''); }
    } catch { alertar('Confira seleção, prazo, acesso e estado de cada oferta antes de simular.'); }
  }
  function avancar() {
    const provas = prova ? avisos.map(v => ({
      chave: v.chave, avisoId: v.id, ciclo: v.ciclo, em: proximo, continuaPausado: true, livre: true,
    })) : [];
    executar({ tipo: 'RELOGIO', provas }, proximo);
  }
  const pedido = 'acao-' + agenda.pedidos.length;
  const bloqueado = !chaves.length || !motivo.trim();
  return <section className="space-y-4 text-sm [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Simulação de disponibilidade</h2>
      <span className="text-suave">{hora(agora)} · Brasília</span>
    </div>
    <p>Vitrine {op.vitrine} · Dados ilustrativos. As mudanças ficam nesta prévia. Nenhum aviso será enviado.</p>
    <label className="block"><span className={ROTULO}>Buscar oferta</span>
      <input type="search" className={CAMPO} value={busca} onChange={e => { buscar(e.target.value); marcar([]); }}/>
    </label>
    <div className="divide-y divide-linha rounded-xl border border-linha bg-painel">
      {visiveis.map(l => {
        const i = agenda.itens.find(x => x.chave === l.chave)!;
        return <label key={l.chave} className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
          <input type="checkbox" className={MARCAR} disabled={!!i.impedimentos.length} checked={chaves.includes(l.chave)}
            onChange={e => marcar(e.target.checked ? [...chaves, l.chave] : chaves.filter(c => c !== l.chave))}/>
          <span className="min-w-0 flex-1"><strong>{l.nome}</strong>
            <span className="block text-suave">{[l.categoria, l.grupo, l.principal, l.contexto].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="col-start-2 sm:col-start-3 sm:text-right">{i.impedimentos.length ? 'Restrição · ' + i.impedimentos.join(' · ') :
            !i.pausado ? 'Ativo' : i.revisar ? <b className="text-erro">Pausado · revisar</b> :
              i.retorno ? 'Pausado até ' + hora(i.retorno) : <b className="text-atencao">Pausado · Sem previsão</b>}</span>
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
        Programar retorno com aviso dez minutos antes
      </label>
    </div>
    {agendar && <label className="block"><span className={ROTULO}>Retorno · horário de Brasília</span>
      <select className={CAMPO} value={minutos} onChange={e => trocar(Number(e.target.value))}>
        {[30, 60, 120, 240].map(m => <option key={m} value={m}>{hora(agora + m * 60_000)} · {m} min</option>)}
      </select>
    </label>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={classeDeBotao('primario')} disabled={bloqueado}
        onClick={() => executar({ tipo: 'PAUSAR', pedido, motivo, chaves, agendar: agendar ? optIn(retorno) : null })}>Simular pausa</button>
      <button type="button" className={neutro} disabled={bloqueado || agendar}
        onClick={() => executar({ tipo: 'REATIVAR', pedido, motivo, chaves })}>Simular reativação</button>
      <span role="status">{chaves.length} {chaves.length === 1 ? 'selecionado' : 'selecionados'}</span>
    </div>
    {erro && <p role="alert" className="text-erro">{erro}</p>}
    {avisos.map(v => <div key={v.id} role="group" aria-label={v.notificacao.titulo} className="space-y-2 rounded-xl border border-linha bg-painel p-4">
      <strong>{v.notificacao.titulo}</strong><p>{v.notificacao.detalhe}</p>
      <p>{v.resposta ? 'Retorno confirmado pelo responsável.' : v.recibo === 'ENTREGUE' ? 'Entrega comprovada na simulação.' :
        v.recibo === 'ACEITO' ? 'Aceito pelo serviço, sem prova de entrega.' : 'Caixa de avisos · sem comprovação de entrega.'}</p>
      {!v.resposta && <div className="flex flex-wrap gap-2">
        {!v.recibo && <button type="button" className={neutro} onClick={() => executar({
          tipo: 'RECIBO', resultado: 'ACEITO', id: v.id })}>Simular aceite</button>}
        {v.recibo !== 'ENTREGUE' && <button type="button" className={neutro} onClick={() => executar({
          tipo: 'RECIBO', resultado: 'ENTREGUE', id: v.id })}>Simular entrega</button>}
        <button type="button" className={neutro} onClick={() => executar({ tipo: 'CONFIRMAR', id: v.id })}>Confirmar</button>
        <button type="button" className={neutro} onClick={() => executar({
          tipo: 'PRORROGAR', id: v.id, agendar: optIn(agora + avisoAntes + 30 * 60_000) })}>Prorrogar 30 min</button>
        <button type="button" className={neutro} onClick={() => executar({ tipo: 'MANTER', id: v.id })}>Manter pausado</button>
      </div>}
    </div>)}
    {!!avisos.length && <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className={MARCAR} checked={prova} onChange={e => reconciliar(e.target.checked)}/>
      Simular nova leitura dos itens avisados, ainda pausados e sem impedimentos
    </label>}
    {Number.isFinite(proximo) && <button type="button" className={neutro} onClick={avancar}>Avançar até {hora(proximo)}</button>}
    {!!historico.length && <div className="space-y-3">
      <h3 className="font-semibold">Pausas por oferta</h3>
      {historico.map(i => <div key={i.chave}>
        <div className="flex flex-wrap justify-between gap-1">
          <span>{i.destino}</span><span>{i.frequencia} {i.frequencia === 1 ? 'início' : 'inícios'} · {i.parcial && 'ao menos '}{i.minutos} min</span>
        </div>
        <meter aria-label={'Inícios observados de ' + i.destino} className="block w-full" min={0}
          max={Math.max(1, historico[0].frequencia)} value={i.frequencia}/>
      </div>)}
    </div>}
    {!!agenda.eventos.length && <details>
      <summary className="cursor-pointer py-3 font-semibold">Histórico da simulação</summary>
      {agenda.eventos.map(e => <p key={JSON.stringify([e.chave, e.ciclo])}>
        {hora(e.em)} · {e.destino} · {({ PAUSAR: 'Pausa', REATIVAR: 'Reativação', REPROGRAMAR: 'Reprogramação' })[e.tipo]} · {e.motivo}
      </p>)}
    </details>}
  </section>;
}
