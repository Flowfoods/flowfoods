'use client';

import { useRef, useState } from 'react';
import { CAMPO, ROTULO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';

const horaValida = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function ResumoDiario({ previa, nome }: {
  previa: { chave: string; nome: string; html: string }; nome: string;
}) {
  const chave = 'ff:previa-diaria:' + previa.chave;
  const [hora, definir] = useState('');
  const [aviso, informar] = useState('');
  const [ver, abrir] = useState(false);
  const iniciado = useRef(false);
  function restaurar() {
    if (iniciado.current) return;
    iniciado.current = true;
    try {
      const anterior = localStorage.getItem(chave);
      if (anterior && horaValida.test(anterior)) definir(anterior);
    } catch { informar('Este navegador não permite recuperar preferências locais.'); }
  }
  return <details onToggle={e => { if (e.currentTarget.open) restaurar(); }} className="rounded-xl border border-linha bg-painel text-sm">
    <summary className="cursor-pointer px-4 py-3 font-semibold">Resumo diário · Configuração e prévia</summary>
    <div className="space-y-3 p-4 pt-1">
      <p>Prévia para <strong>{nome}</strong> · {previa.nome}</p>
      <p className="text-suave">O horário fica neste navegador. Envios e agendamentos reais estão desativados.</p>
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
        <button type="button" aria-expanded={ver} className={classeDeBotao('primario')} onClick={() => abrir(!ver)}>
          {ver ? 'Fechar prévia' : 'Ver prévia'}
        </button>
      </form>
      <p role="status">{aviso}</p>
      {ver && <iframe title="Prévia do resumo diário" sandbox="allow-top-navigation-by-user-activation" srcDoc={previa.html}
        className="h-[65vh] min-h-80 w-full rounded-lg border border-linha"/>}
    </div>
  </details>;
}
