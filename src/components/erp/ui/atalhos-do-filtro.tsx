'use client';

import { useEffect, useRef, useState } from 'react';
import { formatarData, mascararData } from '@/lib/erp/compra-campos';

type Periodo = { de: string; ate: string; deB?: string; ateB?: string };
type Opcao = Periodo & { chave: string; rotulo: string };

function datas(p: Periodo) {
  const campos = [['de', formatarData(p.de)], ['ate', formatarData(p.ate)]];
  if (p.deB && p.ateB) campos.push(['de2', formatarData(p.deB)], ['ate2', formatarData(p.ateB)]);
  return campos;
}

/** Os atalhos editam o rascunho no próprio GET. Só Aplicar filtros envia as escolhas. */
export function AtalhosDoFiltro({ opcoes, inicial }: { opcoes: Opcao[]; inicial: Periodo }) {
  const grupo = useRef<HTMLDivElement>(null);
  const comparar = !!inicial.deB;
  const [atual, setAtual] = useState(() => opcoes.find(a => a.de === inicial.de && a.ate === inicial.ate
    && a.deB === inicial.deB && a.ateB === inicial.ateB)?.chave);

  useEffect(() => {
    const form = grupo.current?.closest('form');
    if (!form) return;
    function atualizar({ target }: Event) {
      if (!(target instanceof HTMLInputElement) || !['de', 'ate', 'de2', 'ate2'].includes(target.name)) return;
      const marcada = opcoes.find(a => datas(a).every(([nome, valor]) => {
        const campo = form?.elements.namedItem(nome);
        return campo instanceof HTMLInputElement && mascararData(campo.value) === valor;
      }));
      setAtual(marcada?.chave);
    }
    form.addEventListener('input', atualizar);
    return () => form.removeEventListener('input', atualizar);
  }, [opcoes]);

  function preencher(form: HTMLFormElement | null, opcao: Opcao) {
    for (const [nome, valor] of datas(opcao)) {
      const campo = form?.elements.namedItem(nome);
      if (campo instanceof HTMLInputElement) {
        campo.value = valor;
        // CampoData precisa validar também a substituição de uma data antes inválida.
        campo.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    // No primeiro dia do mês há dois atalhos com as mesmas datas. Mantenha o que a pessoa escolheu.
    setAtual(opcao.chave);
  }

  return (
    <div ref={grupo} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" role="group"
      aria-label={comparar ? 'Atalhos de comparação' : 'Atalhos de período'}>
      <span className="text-[13px] text-suave">{comparar ? 'Comparar' : 'Período'}</span>
      <ul className="flex min-w-0 flex-wrap gap-2">
        {opcoes.map(a => (
          <li key={a.chave} className="min-w-0 max-w-full">
            <button type="button" aria-pressed={atual === a.chave} onClick={e => preencher(e.currentTarget.form, a)}
              className="ff-transicao inline-flex min-h-11 max-w-full items-center rounded-full border border-linha-forte px-3 text-[13px] text-texto hover:border-texto/35 hover:bg-texto/5 aria-pressed:border-texto aria-pressed:bg-forte aria-pressed:font-semibold">
              {a.rotulo}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
