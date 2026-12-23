'use client';

import { useContext, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ehFiltroDeSituacao, lerMesDaLista, type FiltroDeSituacao } from '@/lib/erp/despesa-campos';
import { mesVizinho, rotuloDoMes } from '@/lib/erp/faturamento-campos';
import { CAMPO, ROTULO } from '../../ui/campos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { RodapeDoFiltro } from '../../ui/filtros';
import { LINK_DE_TEXTO } from '../../ui/estilos';

type Loja = { id: string; nome: string };
const CAMPO_DO_FILTRO = `${CAMPO} min-w-0 pr-8 sm:!min-h-11`;
const SETA = 'ff-transicao grid h-11 w-11 place-items-center rounded-[7px] text-suave hover:bg-texto/5 hover:text-texto disabled:cursor-not-allowed disabled:opacity-55';

function FormularioDoFiltro({ base, filtrado, children, lojaDasMetas }: {
  base: string; filtrado: boolean; children: ReactNode; lojaDasMetas?: string;
}) {
  const fechar = useContext(FecharFiltro);
  return (
    <form method="get" action={base} className="min-w-0" onSubmit={e => {
      // Reaplicar a mesma loja não deve recarregar e apagar metas que a pessoa ainda está digitando.
      if (lojaDasMetas !== undefined && new FormData(e.currentTarget).get('loja') === lojaDasMetas) {
        e.preventDefault();
        fechar?.();
      }
    }}>
      <div className="min-w-0 space-y-4 p-4">{children}</div>
      <RodapeDoFiltro limparHref={filtrado ? base : undefined} />
    </form>
  );
}

function SeletorDeLoja({ id, rotulo, padrao, lojaId, lojas }: {
  id: string; rotulo: string; padrao: string; lojaId: string; lojas: Loja[];
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={ROTULO}>{rotulo}</label>
      <select id={id} name="loja" defaultValue={lojaId} className={CAMPO_DO_FILTRO}>
        <option value="">{padrao}</option>
        {lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
      </select>
    </div>
  );
}

export function FiltroDasMetasPorCategoria({ base, lojas, lojaId }: { base: string; lojas: Loja[]; lojaId: string }) {
  return (
    <BotaoFiltro id="metas-categorias-filtro">
      <FormularioDoFiltro base={base} filtrado={!!lojaId} lojaDasMetas={lojaId}>
        <SeletorDeLoja id="metas-categorias-loja" rotulo="Metas da rede ou de uma loja" padrao="Rede" lojas={lojas} lojaId={lojaId} />
      </FormularioDoFiltro>
    </BotaoFiltro>
  );
}

type Recorte = { hoje: string; mes: string; situacao: FiltroDeSituacao; lojaId?: string; lojas: Loja[] };

export function FiltroDasDespesas({ base, ...recorte }: Recorte & { base: string }) {
  const { hoje, mes, situacao, lojaId } = recorte;
  return (
    <BotaoFiltro id="despesas-filtro">
      <FormularioDoFiltro base={base} filtrado={!!lojaId || situacao !== 'todas' || mes !== hoje.slice(0, 7)}>
        <CamposDasDespesas {...recorte} />
      </FormularioDoFiltro>
    </BotaoFiltro>
  );
}

/** Montado dentro do diálogo. Fechar sem aplicar descarta o mês e as demais escolhas. */
function CamposDasDespesas({ hoje, mes, situacao, lojaId, lojas }: Recorte) {
  const [escolha, setEscolha] = useState(situacao);
  const [competencia, setCompetencia] = useState(mes);
  const atual = hoje.slice(0, 7);
  const anterior = mesVizinho(competencia, -1);
  const seguinte = mesVizinho(competencia, 1);
  return (
    <>
      <div>
        <label htmlFor="despesas-situacao" className={ROTULO}>Situação</label>
        <select id="despesas-situacao" name="situacao" className={CAMPO_DO_FILTRO} value={escolha} onChange={e => {
          if (ehFiltroDeSituacao(e.target.value)) setEscolha(e.target.value);
        }}>
          <option value="todas">Do mês</option>
          <option value="a-pagar">A pagar</option>
          <option value="pagas">Pagas</option>
        </select>
      </div>
      {escolha === 'a-pagar' ? (
        <p role="status" className="text-[13px] text-suave">Inclui contas com vencimento ainda não pagas, de qualquer mês.</p>
      ) : (
        <div role="group" aria-label="Trocar de mês">
          <input type="hidden" name="mes" value={competencia} />
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 rounded-[10px] border border-linha p-1">
            <button type="button" className={SETA} aria-label={`Mês anterior: ${rotuloDoMes(anterior)}`}
              disabled={lerMesDaLista(anterior, hoje) !== anterior} onClick={() => setCompetencia(anterior)}>
              <ChevronLeft size={18} aria-hidden />
            </button>
            <span role="status" className="text-center text-sm font-semibold tabular-nums">{rotuloDoMes(competencia)}</span>
            <button type="button" className={SETA} aria-label={`Mês seguinte: ${rotuloDoMes(seguinte)}`}
              disabled={lerMesDaLista(seguinte, hoje) !== seguinte} onClick={() => setCompetencia(seguinte)}>
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>
          {competencia !== atual && (
            <button type="button" className={`${LINK_DE_TEXTO} min-h-11`} onClick={() => setCompetencia(atual)}>Voltar para este mês</button>
          )}
        </div>
      )}
      {lojas.length > 1 ? (
        <SeletorDeLoja id="despesas-loja" rotulo="Loja" padrao="Todas as lojas" lojas={lojas} lojaId={lojaId ?? ''} />
      ) : lojaId && <input type="hidden" name="loja" value={lojaId} />}
    </>
  );
}
