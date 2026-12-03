import type { VisaoGeralConsultoria } from '@/lib/integracoes/core/consultoria-delivery';
import { dinheiroAnalytics, quantidadeAnalytics, rotuloDaDimensaoAnalytics } from './integracoes/formato-analytics';

export function PedidosPorCanalESituacao({ recorte }: { recorte: VisaoGeralConsultoria['canalSituacao'] }) {
  const titulo = 'Pedidos por canal e situação';
  return <section aria-label={titulo} className="min-w-0 space-y-2 border-t border-linha pt-4">
    <h3 className="text-sm font-semibold text-texto">{titulo}</h3>
    {recorte?.estado === 'disponivel' ? (
      <div role="region" aria-label="Consultar valores por canal e situação" tabIndex={0} className="max-h-96 overflow-auto rounded">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <caption className="sr-only">{titulo}</caption>
          <thead className="border-b border-linha text-xs text-suave">
            <tr><th scope="col" className="py-2 pr-3">Canal</th><th scope="col" className="px-2 py-2">Situação</th>
              <th scope="col" className="p-2 text-right">Pedidos</th><th scope="col" className="p-2 text-right">GMV</th>
              <th scope="col" className="py-2 pl-2 text-right">GMV sem entrega</th></tr>
          </thead>
          <tbody className="divide-y divide-linha">{recorte.linhas.map(linha => (
            <tr key={JSON.stringify([linha.canal, linha.situacao])} className="align-top">
              <th scope="row" className="max-w-52 py-2 pr-3 font-medium [overflow-wrap:anywhere]">{rotuloDaDimensaoAnalytics('canal', linha.canal)}</th>
              <td className="max-w-52 p-2 [overflow-wrap:anywhere]">{rotuloDaDimensaoAnalytics('status', linha.situacao)}</td>
              <td className="p-2 text-right tabular-nums">{quantidadeAnalytics(linha.pedidos)}</td>
              <td className="whitespace-nowrap p-2 text-right tabular-nums">{linha.gmv === null ? 'Sem dado' : dinheiroAnalytics(linha.gmv)}</td>
              <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{linha.gmvSemEntrega === null ? 'Sem dado' : dinheiroAnalytics(linha.gmvSemEntrega)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    ) : <p className="text-sm text-suave">{
      recorte?.estado === 'vazio-oficial' ? 'O iFood confirmou zero pedidos para esta marca no dia.'
        : recorte?.estado === 'recorte-grande' ? 'O dia excede o limite de grupos para exibição por canal e situação.'
          : 'A distribuição desta marca por canal e situação está indisponível para o dia.'
    }</p>}
  </section>;
}
