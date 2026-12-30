'use client';

import { useActionState, useState } from 'react';
import { CAMPO, Campo, MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { pedirEnsaioMerchantTest } from './actions';
import { confirmacao, dias, type AcaoEnsaio } from './opcoes-ensaio';

export function FormEnsaio({ slug, lojaId, merchantFinal, anterior, recuperar }: {
  slug: string; lojaId: string; merchantFinal: string; anterior: string; recuperar: boolean;
}) {
  const [acao, escolher] = useState<AcaoEnsaio | null>(recuperar ? 'RECUPERAR' : null);
  const [dia, selecionarDia] = useState('');
  const [conflito, testarConflito] = useState(false);
  const [confirmado, confirmar] = useState(false);
  const [aviso, enviar, enviando] = useActionState(pedirEnsaioMerchantTest.bind(null, slug, lojaId, anterior), '');
  if (aviso) return <p role="status">{aviso} Atualize o recibo para acompanhar o resultado.</p>;
  function selecionar(nova: AcaoEnsaio) {
    escolher(nova);
    selecionarDia('');
    testarConflito(false);
    confirmar(false);
  }
  const pronto = acao && (acao !== 'GRADE' || dias.has(dia));
  const escopo = recuperar ? 'a conferência e a recuperação da alteração pendente'
    : acao === 'PAUSA' ? 'uma pausa de 5 minutos e sua remoção'
    : `a troca temporária dos turnos de ${dias.get(dia)?.toLowerCase()} e a restauração da grade original`;
  return <form aria-label="Ensaio de alteração no iFood TEST" action={enviar} className="space-y-4">
    {recuperar ? <input type="hidden" name="acao" value="RECUPERAR" /> :
      <fieldset disabled={enviando}>
        <legend className="mb-2 font-semibold">Qual ensaio fazer nesta loja TEST?</legend>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-3 rounded-campo border border-linha p-3">
            <input className={MARCAR} type="radio" name="acao" value="PAUSA" required
              checked={acao === 'PAUSA'} onChange={() => selecionar('PAUSA')} />
            <span className="min-w-0">
              <strong className="mb-1 block">M2 · Pausa de 5 minutos</strong>
              O ERP cria uma pausa, confere a disponibilidade, remove apenas a pausa criada e consulta a loja novamente.
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-campo border border-linha p-3">
            <input className={MARCAR} type="radio" name="acao" value="GRADE" required
              checked={acao === 'GRADE'} onChange={() => selecionar('GRADE')} />
            <span className="min-w-0">
              <strong className="mb-1 block">M3 · Dois turnos em um dia</strong>
              O ERP salva a grade original, troca os turnos do dia escolhido por 09h às 12h e 13h às 18h na hora local,
              preserva os demais dias e confere a restauração.
            </span>
          </label>
        </div>
      </fieldset>}
    {acao === 'GRADE' && <div className="max-w-sm">
      <Campo id="merchant-dia" rotulo="Dia a alterar temporariamente">
        <select id="merchant-dia" className={CAMPO} name="dia" value={dia} required disabled={enviando}
          onChange={e => { selecionarDia(e.target.value); confirmar(false); }}>
          <option value="" disabled>Selecione o dia</option>
          {[...dias].map(([codigo, nome]) => <option key={codigo} value={codigo}>{nome}</option>)}
        </select>
      </Campo>
    </div>}
    {pronto && <div className="space-y-3 border-t border-linha pt-4">
      {!recuperar && <label className="flex min-h-11 items-start gap-2">
        <input type="checkbox" className={MARCAR} name="conflito" value={acao} disabled={enviando}
          checked={conflito} onChange={e => { testarConflito(e.target.checked); confirmar(false); }} />
        <span>{acao === 'PAUSA'
          ? 'Também testar uma pausa sobreposta. A resposta esperada é HTTP 409.'
          : 'Também testar turnos sobrepostos. A resposta esperada é HTTP 400.'} Opcional.</span>
      </label>}
      <label className="flex min-h-11 items-start gap-2">
        <input type="checkbox" className={MARCAR} name="confirmado" required
          value={confirmacao(acao, dia || null, conflito)} checked={confirmado} disabled={enviando}
          onChange={e => confirmar(e.target.checked)} />
        <span>Na loja TEST de ID final {merchantFinal}, autorizo {escopo}{conflito ? ', incluindo o teste de conflito' : ''},
          uma única vez.</span>
      </label>
    </div>}
    <button type="submit" disabled={!pronto || !confirmado || enviando} className={classeDeBotao('primario')}>
      {enviando ? 'Solicitando…' : recuperar ? 'Recuperar alteração TEST' : 'Iniciar ensaio TEST'}
    </button>
  </form>;
}
