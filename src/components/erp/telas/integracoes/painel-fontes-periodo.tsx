import Link from 'next/link';
import type { PainelAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { diasDoPainel } from '@/lib/integracoes/ifood/painel-campos';
import { resumirPeriodoDaLoja } from '@/lib/integracoes/core/consultoria-periodos-loja';
import { Painel } from '@/components/erp/ui/superficies';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { diaAnalytics, dinheiroAnalytics, quantidadeAnalytics } from './formato-analytics';
import { formatarCompetenciaFinancial } from './medidas-conferencia-financial';
import { VendasPorFonteDoDia } from './painel-fontes-dia';

type Dados = Pick<PainelAnalytics, 'loja' | 'ambiente' | 'periodo' | 'fontes' | 'cobertura' | 'serie' | 'vendasPorFonteEDia'>;

/** O calendário vem do filtro validado. Uma publicação ausente nunca encurta o período. */
export function VendasPorFonteDoPeriodo({ painel, rotulos }: { painel: Dados; rotulos: Map<string, string> }) {
  const { loja, periodo, fontes, cobertura, vendasPorFonteEDia } = painel;
  const dias = diasDoPainel(periodo.inicio, periodo.fim);
  const selecionadas = fontes.filter(f => f.selecionada);
  if (!dias?.length || !selecionadas.length || !vendasPorFonteEDia) return null;

  const competencias = [...new Set(dias.map(dia => dia.slice(0, 7)))];
  const diario = dias.length === 1 ? cobertura.dias.find(d => d.dia === periodo.inicio) : undefined;
  // Reaproveita a mesma soma por vitrine da conferência de períodos. Os indicadores
  // consolidados da loja continuam vindo do painel original com sua própria cobertura.
  const linhas = diario ? [] : resumirPeriodoDaLoja(periodo, dias,
    selecionadas.map(f => ({ chave: f.chave, merchant: f.ambigua ? null : f.chave })), painel).composicao;
  return <div className="min-w-0 space-y-3">
    <p className="text-sm text-suave">
      O limite da consulta é ontem (D-1), {diaAnalytics(periodo.ateOntem)}, no horário de São Paulo.
      A publicação de cada fonte pode chegar depois.
    </p>
    {diario
      ? <VendasPorFonteDoDia dia={diario} fontes={fontes} rotulos={rotulos} vendas={vendasPorFonteEDia[diario.dia] ?? {}} />
      : <Painel titulo="Vendas por vitrine no período"
          subtitulo="Cada vitrine precisa de leitura em todos os dias para mostrar o total. O consolidado exige cobertura de todas as vitrines selecionadas.">
          <div role="region" aria-label="Vendas e cobertura por vitrine" tabIndex={0} className="overflow-x-auto rounded">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <caption className="sr-only">Pedidos e GMV por vitrine da loja no período</caption>
              <thead className="border-b border-linha text-xs text-suave"><tr>
                <th scope="col" className="py-2 pr-3">Vitrine</th><th scope="col" className="p-2">Cobertura</th>
                <th scope="col" className="p-2 text-right">Concluídos</th><th scope="col" className="p-2 text-right">GMV dos concluídos</th>
                <th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
              </tr></thead>
              <tbody className="divide-y divide-linha">{linhas.map(({ chave, diasLidos, revisaoPendente, totais }, i) =>
                <tr key={chave}>
                  <th scope="row" className="break-words py-2 pr-3 font-medium">{rotulos.get(chave)}
                    {!selecionadas[i].ativa && <span className="block text-xs text-suave">Vínculo desligado</span>}
                    {selecionadas[i].ambigua && <span className="block text-xs text-suave">Vínculo a conferir</span>}
                  </th>
                  <td className="p-2">{diasLidos} de {dias.length} dias
                    {revisaoPendente && <span className="block text-xs text-suave">Revisão pendente</span>}
                  </td>
                  {totais ? <>
                    <td className="p-2 text-right tabular-nums">{quantidadeAnalytics(totais.concluidos)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{totais.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(totais.gmvConcluido)}</td>
                    <td className="py-2 pl-2 text-right tabular-nums">{quantidadeAnalytics(totais.cancelados)}</td>
                  </> : <td colSpan={3} className="p-2 text-center text-suave">Sem dado</td>}
                </tr>)}</tbody>
            </table>
          </div>
        </Painel>}
    {painel.ambiente === 'PRODUCAO' && <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">Conferir o financeiro da loja por mês</summary>
      <p className="text-suave">Cada link abre a competência mensal da loja inteira, sem o filtro de vitrines.
        As vendas não comprovam repasse nem crédito bancário.</p>
      <ul className="flex max-h-48 flex-wrap gap-x-5 overflow-auto">{competencias.map(mes =>
        <li key={mes}><Link prefetch={false} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}
          href={`/erp/integracoes/financial?loja=${encodeURIComponent(loja.id)}&competencia=${mes}`}>{formatarCompetenciaFinancial(mes)}</Link></li>)}</ul>
    </details>}
  </div>;
}
