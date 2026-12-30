'use client';

import type { LinhaDePreco } from '@/lib/erp/cardapio-preco';
import { formatarDinheiro } from '@/lib/erp/unidades';
import { classeDeBotao } from '../../ui/estilos';
import { Painel, Selo, Vazio } from '../../ui/superficies';
import { SeloDaFaixa } from './farol';

type Props = {
  linhas: readonly LinhaDePreco[];
  selecionadas: readonly string[];
  aoSelecionar: (ids: string[]) => void;
  aoSimular: (ids: string[]) => void;
};

function Comparacao({ linha }: { linha: LinhaDePreco }) {
  const { atual, sugerido, diferenca, antes, depois } = linha;
  return <>
    <table className="w-full table-fixed text-right text-[13px] tabular-nums [&_td]:py-1.5 [&_th]:py-1.5">
      <caption className="sr-only">Valores por unidade de {linha.nome} em {linha.loja} · {linha.vitrine}</caption>
      <thead>
        <tr className="border-b border-linha text-suave">
          <th scope="col" className="text-left">Por unidade</th>
          <th scope="col">Atual</th>
          <th scope="col">Sugestão</th>
        </tr>
      </thead>
      <tbody className="[&_th]:text-left [&_th]:font-normal [&_th]:text-suave">
        <tr>
          <th scope="row">Preço</th>
          <td className="font-semibold">{atual === null ? 'Sem preço' : formatarDinheiro(atual)}</td>
          <td className="font-semibold">{sugerido === null ? 'Sem sugestão' : formatarDinheiro(sugerido)}</td>
        </tr>
        <tr>
          <th scope="row">CMV teórico</th>
          <td>{antes.cmv ?? 'Sem dados'}</td>
          <td>{depois?.cmv ?? 'Sem dados'}</td>
        </tr>
        <tr>
          <th scope="row">Farol</th>
          <td><SeloDaFaixa faixa={antes.faixa} /></td>
          <td><SeloDaFaixa faixa={depois?.faixa ?? 'semDados'} /></td>
        </tr>
        <tr>
          <th scope="row">Taxa do iFood</th>
          <td>{antes.taxa ?? 'Pendente'}</td>
          <td>{depois?.taxa ?? 'Pendente'}</td>
        </tr>
        <tr className="border-t border-linha">
          <th scope="row">Resultado estimado</th>
          <td>{antes.resultado ?? 'Pendente'}</td>
          <td>{depois?.resultado ?? 'Pendente'}</td>
        </tr>
      </tbody>
    </table>
    {diferenca !== null && <p className="text-right text-sm tabular-nums">
      {diferenca === 0 ? 'Mesmo preço' :
        (diferenca > 0 ? 'Aumento de ' : 'Redução de ') + formatarDinheiro(Math.abs(diferenca))}
    </p>}
  </>;
}

/** Só recebe a projeção autorizada. Uma seleção desatualizada nunca vira uma aprovação parcial. */
export function PreviaDePrecos({ linhas, selecionadas, aoSelecionar, aoSimular }: Props) {
  const ambiguas = new Set(linhas.map(l => l.id)).size !== linhas.length;
  const disponiveis = new Set(linhas.filter(l => l.podeSimular).map(l => l.id));
  const marcadas = new Set(selecionadas);
  const invalida = marcadas.size !== selecionadas.length || selecionadas.some(id => !disponiveis.has(id));
  const pronta = !ambiguas && !invalida && marcadas.size > 0;

  return <Painel titulo="Prévia de preços" acessorio={<Selo>Simulação</Selo>} semRespiro>
    <div className="space-y-2 p-4 text-[13px] text-suave sm:px-5">
      <p><strong className="text-texto">Promoção não verificada.</strong> A publicação no iFood está bloqueada.
        A simulação não salva preços.</p>
      <p>CMV teórico = custo físico ÷ preço × 100. O custo inclui a embalagem do canal.
        O resultado estimado também desconta a taxa do iFood.</p>
    </div>
    {ambiguas ? <Vazio titulo="Há ofertas repetidas.">Atualize a prévia antes de selecionar.</Vazio>
      : !linhas.length ? <Vazio titulo="Nenhuma oferta disponível para este acesso." />
      : <>
        <ul className="grid gap-px border-y border-linha bg-linha lg:grid-cols-2">
          {linhas.map(linha => <li key={linha.id} className="min-w-0 space-y-2 bg-painel p-4 text-texto [overflow-wrap:anywhere] sm:p-5">
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 shrink-0 accent-acao"
                disabled={!linha.podeSimular || invalida}
                checked={linha.podeSimular && marcadas.has(linha.id)}
                onChange={e => aoSelecionar(e.target.checked
                  ? [...selecionadas, linha.id] : selecionadas.filter(id => id !== linha.id))} />
              <span className="min-w-0">
                <span className="block text-[13px] text-suave">{linha.loja} · {linha.vitrine}</span>
                <strong>{linha.nome}</strong>{linha.complemento && <span className="text-sm"> · Complemento</span>}
              </span>
            </label>
            <p className="text-[13px] text-suave">Custo físico {linha.custo ?? 'pendente'} · Meta de CMV {linha.meta ?? 'pendente'}</p>
            <Comparacao linha={linha} />
            {linha.pendencia && <p className="text-sm text-suave">{linha.pendencia}</p>}
          </li>)}
        </ul>
        <div className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
          <p role="status" className="mr-auto text-sm text-suave">
            {invalida ? 'A seleção mudou. Limpe e selecione novamente.' :
              marcadas.size === 1 ? '1 oferta selecionada' : marcadas.size + ' ofertas selecionadas'}
          </p>
          {marcadas.size > 0 && <button type="button" className={classeDeBotao('secundario')}
            onClick={() => aoSelecionar([])}>Limpar seleção</button>}
          <button type="button" className={classeDeBotao('primario', '!whitespace-normal py-2')}
            disabled={!pronta} onClick={() => { if (pronta) aoSimular([...marcadas]); }}>
            Simular aprovação do rascunho
          </button>
        </div>
      </>}
  </Painel>;
}
