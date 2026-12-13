'use client';

import { useState } from 'react';
import { deslocarDiaDoPainel, type FiltrosDoPainelAnalytics, type FonteDoPainelAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { Campo, CAMPO, MARCAR } from '@/components/erp/ui/campos';
import { BotaoFiltro } from '@/components/erp/ui/filtro-popup';
import { RodapeDoFiltro } from '@/components/erp/ui/filtros';
import { rotulosDasFontes } from './formato-analytics';

/** As fontes do recorte atual só pertencem à loja consultada. */
export function hrefDoPainelAnalytics(base: string, filtros: FiltrosDoPainelAnalytics, mudar: Partial<FiltrosDoPainelAnalytics> = {}): string {
  const f = { ...filtros, ...mudar }, q = new URLSearchParams();
  if (f.lojaId) q.set('loja', f.lojaId);
  q.set('inicio', f.inicio); q.set('fim', f.fim);
  if (f.lojaId === filtros.lojaId) {
    for (const merchant of f.merchants) q.append('merchant', merchant);
  }
  return `${base}?${q.toString()}`;
}

export interface PropsFiltrosPainelAnalytics {
  base: string;
  filtros: FiltrosDoPainelAnalytics;
  lojas: { id: string; nome: string }[];
  fontes: FonteDoPainelAnalytics[];
  ontem: string;
}

const CAMPO_FILTRO = `${CAMPO} min-w-0 max-w-full sm:!min-h-11`;

/** Os campos só montam dentro do diálogo. Ao fechar ou navegar de volta, o rascunho é descartado. */
export function FiltrosPainelAnalytics(props: PropsFiltrosPainelAnalytics) {
  return <BotaoFiltro id="analytics-filtro">
    <Formulario key={hrefDoPainelAnalytics(props.base, props.filtros)} {...props} />
  </BotaoFiltro>;
}

function Formulario({ base, filtros, lojas, fontes, ontem }: PropsFiltrosPainelAnalytics) {
  const [loja, setLoja] = useState(filtros.lojaId);
  const [marcadas, setMarcadas] = useState(filtros.merchants);
  const mudouLoja = loja !== filtros.lojaId;
  const rotulos = rotulosDasFontes(fontes);
  const inicioPadrao = deslocarDiaDoPainel(ontem, -29);
  const temFiltro = filtros.merchants.length > 0 || filtros.inicio !== inicioPadrao || filtros.fim !== ontem;
  const limpar = temFiltro ? hrefDoPainelAnalytics(base, filtros, { inicio: inicioPadrao, fim: ontem, merchants: [] }) : undefined;
  const atalhos = [
    { nome: 'Últimos 7 dias', inicio: deslocarDiaDoPainel(ontem, -6), fim: ontem },
    { nome: 'Últimos 30 dias', inicio: inicioPadrao, fim: ontem },
    { nome: 'Mês até ontem', inicio: `${ontem.slice(0, 7)}-01`, fim: ontem },
  ];
  // Dois atalhos podem coincidir, por exemplo no dia 7. Só o que a pessoa escolheu fica marcado.
  const [periodo, setPeriodo] = useState<{ inicio: string; fim: string; nome?: string }>({ inicio: filtros.inicio, fim: filtros.fim });
  const atual = periodo.nome ?? atalhos.find(a => a.inicio === periodo.inicio && a.fim === periodo.fim)?.nome;
  return <form action={base} method="get" aria-label="Filtros do painel iFood" className="min-w-0">
    <div className="min-w-0 space-y-4 p-4">
      <Campo id="analytics-loja" rotulo="Loja">
        <select id="analytics-loja" name="loja" value={loja} required className={CAMPO_FILTRO} onChange={e => setLoja(e.target.value)}>
          <option value="" disabled>Escolha uma loja</option>
          {lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
      </Campo>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
        <Campo id="analytics-inicio" rotulo="De">
          <input id="analytics-inicio" name="inicio" type="date" required max={ontem} value={periodo.inicio}
            onChange={e => setPeriodo({ inicio: e.target.value, fim: periodo.fim })} className={CAMPO_FILTRO} />
        </Campo>
        <Campo id="analytics-fim" rotulo="Até">
          <input id="analytics-fim" name="fim" type="date" required min={periodo.inicio || undefined} max={ontem} value={periodo.fim}
            onChange={e => setPeriodo({ inicio: periodo.inicio, fim: e.target.value })} className={CAMPO_FILTRO} />
        </Campo>
      </div>
      <div role="group" aria-label="Atalhos de período do Analytics" className="flex min-w-0 flex-wrap gap-2">
        {atalhos.map(a => <button key={a.nome} type="button" onClick={() => setPeriodo(a)} aria-pressed={atual === a.nome}
          className="ff-transicao inline-flex min-h-11 max-w-full items-center rounded-full border border-linha-forte px-3 text-[13px] text-texto hover:border-texto/35 hover:bg-texto/5 aria-pressed:border-texto aria-pressed:bg-forte aria-pressed:font-semibold">
          {a.nome}
        </button>)}
      </div>
      {mudouLoja ? (
        <p role="status" className="text-[13px] text-suave">Aplique os filtros para ver todas as fontes da nova loja. Depois, abra Filtro para escolher as fontes dela.</p>
      ) : (
        <details className="min-w-0 rounded-[7px] border border-linha-forte">
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-[13px] font-medium text-texto">
            Fontes da loja · {marcadas.length ? `${marcadas.length} ${marcadas.length === 1 ? 'selecionada' : 'selecionadas'}` : 'todas'}
          </summary>
          <fieldset className="min-w-0 space-y-2 border-t border-linha px-3 py-3">
            <legend className="sr-only">Fontes da loja selecionada</legend>
            <p id="analytics-fontes-ajuda" className="text-[12px] text-suave">Sem marcação, entram todas as fontes desta loja, inclusive vínculos desligados com histórico.</p>
            {fontes.length > 0 ? <ul className="max-h-64 space-y-1 overflow-y-auto">
              {fontes.map(f => <li key={f.chave}>
                <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-[5px] py-2 text-sm hover:bg-texto/5">
                  <input type="checkbox" name="merchant" value={f.chave} checked={marcadas.includes(f.chave)} aria-describedby="analytics-fontes-ajuda"
                    className={`${MARCAR} mt-0.5`} onChange={e => setMarcadas(e.target.checked ? [...marcadas, f.chave] : marcadas.filter(id => id !== f.chave))} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{rotulos.get(f.chave)}{!f.ativa && <span className="text-suave"> · vínculo desligado</span>}{f.ambigua && <span className="text-suave"> · vínculo a conferir</span>}</span>
                </label>
              </li>)}
            </ul> : <p className="text-[13px] text-suave">Nenhuma fonte disponível nesta seleção.</p>}
          </fieldset>
        </details>
      )}
    </div>
    <RodapeDoFiltro limparHref={limpar} />
  </form>;
}
