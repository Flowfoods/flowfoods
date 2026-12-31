'use client';

import { useRef, useState } from 'react';
import { lerConsultas, registrarConsulta, type ConsultaDaPrevia } from '@/lib/erp/historico-previa-diaria';
import { CAMPO, ROTULO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';

const horaValida = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export function ResumoDiario({ previa, nome }: {
  previa: { chave: string; nome: string; observadoEm: string; html: string }; nome: string;
}) {
  const chave = 'ff:previa-diaria:' + previa.chave;
  const [hora, definir] = useState('');
  const [aviso, informar] = useState('');
  const [ver, abrir] = useState(false);
  const [consultas, mostrarConsultas] = useState<ConsultaDaPrevia[]>([]);
  const [erroHistorico, avisarHistorico] = useState(false);
  const iniciado = useRef(false);
  function restaurar() {
    if (iniciado.current) return;
    iniciado.current = true;
    try {
      const anterior = localStorage.getItem(chave);
      if (anterior && horaValida.test(anterior)) definir(anterior);
    } catch { informar('Este navegador não permite recuperar preferências locais.'); }
    try { mostrarConsultas(lerConsultas(localStorage, previa.chave)); }
    catch { avisarHistorico(true); }
  }
  function alternarPrevia() {
    abrir(!ver);
    if (ver) return;
    try {
      mostrarConsultas(registrarConsulta(localStorage, previa.chave, previa.observadoEm));
      avisarHistorico(false);
    } catch { avisarHistorico(true); }
  }
  return <details onToggle={e => { if (e.currentTarget.open) restaurar(); }} className="rounded-xl border border-linha bg-painel text-sm">
    <summary className="cursor-pointer px-4 py-3 font-semibold">Resumo diário · Configuração e prévia</summary>
    <div className="space-y-3 p-4 pt-1">
      <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div><dt className={ROTULO}>Destinatário da prévia</dt><dd className="font-semibold">{nome}</dd></div>
        <div><dt className={ROTULO}>Loja e vitrine</dt><dd>{previa.nome}</dd></div>
      </dl>
      <p className="text-suave">Somente a conta atual e a vitrine selecionada. Cobertura parcial. Envios e agendamentos reais estão desativados.</p>
      <p className="text-suave">O horário e as últimas 20 aberturas da prévia ficam neste navegador.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => {
        e.preventDefault();
        if (!horaValida.test(hora)) { informar('Confira o horário.'); return; }
        try {
          localStorage.setItem(chave, hora);
          informar('Horário salvo neste navegador. Nenhum envio agendado.');
        } catch { informar('Não foi possível salvar neste navegador.'); }
      }}>
        <label><span className={ROTULO}>Horário de Brasília</span>
          <input className={CAMPO} type="time" required value={hora} onChange={e => { definir(e.target.value); informar(''); }}/>
        </label>
        <button type="submit" className={classeDeBotao('secundario')}>Salvar horário</button>
        <button type="button" aria-expanded={ver} className={classeDeBotao('primario')} onClick={alternarPrevia}>
          {ver ? 'Fechar prévia' : 'Ver prévia'}
        </button>
      </form>
      <p role="status">{aviso}</p>
      {erroHistorico ? <p role="alert">O histórico de prévias não está disponível neste navegador.</p> :
        <details>
          <summary className="cursor-pointer py-3 font-medium">Histórico de prévias</summary>
          {consultas.length ? <ol className="divide-y divide-linha">
            {consultas.map((c, i) => <li key={i} className="py-2">
              <time dateTime={c.aberta}>{data.format(new Date(c.aberta))}</time> · Prévia aberta, sem envio
              <span className="block text-[12px] text-suave">Captura de <time dateTime={c.captura}>{data.format(new Date(c.captura))}</time> · Brasília</span>
            </li>)}
          </ol> : <p>Nenhuma prévia aberta neste navegador.</p>}
        </details>}
      {ver && <iframe title="Prévia do resumo diário" sandbox="allow-top-navigation-by-user-activation" srcDoc={previa.html}
        className="h-[65vh] min-h-80 w-full rounded-lg border border-linha"/>}
    </div>
  </details>;
}
