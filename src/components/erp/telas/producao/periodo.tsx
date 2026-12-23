/**
 * O período (e os filtros) do histórico da produção e dos indicadores (3.3), atrás do botão Filtro (FILTRO-POPUP, decisão
 * 551). Tudo na URL (GET): voltar funciona e dá para mandar o link filtrado. No pop-up: de/até (dd/mm/aaaa), os atalhos
 * Hoje · 7 dias · 30 dias, que só preenchem as datas (quem envia é "Aplicar filtros"), e, no histórico, pessoa e ficha. Fora
 * do pop-up ficam o resumo do que vale além do período (o período já está no subtítulo) e o aviso de ajuste. Links antigos
 * (`?periodo=30`, `?de=aaaa-mm-dd`) abrem o mesmo recorte.
 */

import { formatarData } from '@/lib/erp/compra-campos';
import { atalhosDoHistorico, type PeriodoDoHistorico } from '@/lib/erp/producao-equipe-campos';
import { AtalhosDoFiltro } from '../../ui/atalhos-do-filtro';
import { CampoData } from '../../ui/campo-data';
import { CAMPO, ROTULO } from '../../ui/campos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';

const SELECT = `${CAMPO} pr-8 sm:!min-h-11`;

/** "Quem fez: Todas · Pré-preparo: Todos". Um id que não está nas opções do período continua valendo, sem nome. */
export function resumoDosFiltrosDaProducao({
  pessoa,
  ficha,
  pessoas,
  fichas,
}: {
  pessoa?: string | null;
  ficha?: string | null;
  pessoas: readonly { id: string; nome: string }[];
  fichas: readonly { id: string; nome: string }[];
}): string {
  const quem = pessoa ? (pessoas.find((p) => p.id === pessoa)?.nome ?? 'a pessoa escolhida') : 'Todas';
  const qual = ficha ? (fichas.find((f) => f.id === ficha)?.nome ?? 'o pré-preparo escolhido') : 'Todos';
  return `Quem fez: ${quem} · Pré-preparo: ${qual}`;
}

export function FiltroDoPeriodo({
  aqui,
  periodo,
  hoje,
  pessoa,
  ficha,
  pessoas,
  fichas,
}: {
  aqui: string;
  periodo: PeriodoDoHistorico;
  /** O dia de hoje no Rio, de onde saem as datas dos atalhos. */
  hoje: string;
  /** Só no histórico: a pessoa e a ficha filtradas e as opções (as que aparecem no período). */
  pessoa?: string | null;
  ficha?: string | null;
  pessoas?: readonly { id: string; nome: string }[];
  fichas?: readonly { id: string; nome: string }[];
}) {
  const filtros = pessoas !== undefined && fichas !== undefined;
  const ativo = !!pessoa || !!ficha || periodo.atalho !== '7';
  const id = filtros ? 'producao-historico-filtro' : 'producao-indicadores-filtro';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <BotaoFiltro id={id}>
          <form action={aqui}>
            <div className="space-y-4 p-4">
              <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor={`${id}-de`} className={ROTULO}>
                    De
                  </label>
                  <CampoData id={`${id}-de`} name="de" defaultValue={formatarData(periodo.de)} aria-label="Data inicial (dd/mm/aaaa)" className="sm:!min-h-11" />
                </div>
                <div className="min-w-0">
                  <label htmlFor={`${id}-ate`} className={ROTULO}>
                    Até
                  </label>
                  <CampoData id={`${id}-ate`} name="ate" defaultValue={formatarData(periodo.ate)} aria-label="Data final (dd/mm/aaaa)" className="sm:!min-h-11" />
                </div>
              </div>
              <AtalhosDoFiltro opcoes={atalhosDoHistorico(hoje)} inicial={{ de: periodo.de, ate: periodo.ate }} />
              {filtros && (
                <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
                  <div className="min-w-0">
                    <label htmlFor={`${id}-pessoa`} className={ROTULO}>
                      Quem fez
                    </label>
                    <select id={`${id}-pessoa`} name="pessoa" defaultValue={pessoa ?? ''} className={SELECT}>
                      <option value="">Todas</option>
                      {/* A pessoa do link pode não ter lote neste período: o filtro continua valendo até alguém tirar. */}
                      {pessoa && !pessoas.some((p) => p.id === pessoa) && <option value={pessoa}>A pessoa escolhida</option>}
                      {pessoas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`${id}-ficha`} className={ROTULO}>
                      Pré-preparo
                    </label>
                    <select id={`${id}-ficha`} name="ficha" defaultValue={ficha ?? ''} className={SELECT}>
                      <option value="">Todos</option>
                      {ficha && !fichas.some((f) => f.id === ficha) && <option value={ficha}>O pré-preparo escolhido</option>}
                      {fichas.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
            <RodapeDoFiltro limparHref={ativo ? aqui : undefined} />
          </form>
        </BotaoFiltro>
        {filtros && <p className="min-w-0 text-[13px] text-suave [overflow-wrap:anywhere]">{resumoDosFiltrosDaProducao({ pessoa, ficha, pessoas, fichas })}</p>}
      </div>
      {periodo.aviso && <p className="text-[13px] text-atencao">{periodo.aviso}</p>}
    </div>
  );
}
