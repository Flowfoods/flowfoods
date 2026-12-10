import type { VisaoGeralConsultoria } from '@/lib/integracoes/core/consultoria-delivery';
import { dinheiroAnalytics, instanteAnalytics, quantidadeAnalytics } from './integracoes/formato-analytics';

export function HistoricoDePublicacoes({ historico }: { historico: VisaoGeralConsultoria['historicoPublicacoes'] }) {
  return <details className="min-w-0 border-t border-linha">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-texto">Histórico de publicações</summary>
    {historico?.versoes.length ? <div className="space-y-2">
      <p className="text-sm text-suave">Pedidos concluídos, GMV com entrega e cancelados de todos os canais da marca no dia selecionado.</p>
      <div role="region" aria-label="Consultar versões publicadas" tabIndex={0} className="overflow-x-auto rounded">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <caption className="sr-only">Versões publicadas da marca no dia</caption>
          <thead className="border-b border-linha text-xs text-suave"><tr>
            <th scope="col" className="py-2 pr-3">Geração</th>
            <th scope="col" className="p-2">Publicada em (São Paulo)</th>
            <th scope="col" className="p-2 text-right">Pedidos concluídos</th>
            <th scope="col" className="p-2 text-right">GMV com entrega</th>
            <th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
          </tr></thead>
          <tbody className="divide-y divide-linha">{historico.versoes.map(versao => <tr key={versao.geracao}>
            <th scope="row" className="py-2 pr-3 font-medium tabular-nums">{versao.geracao}</th>
            <td className="p-2"><time dateTime={versao.publicadaEm}>{instanteAnalytics(versao.publicadaEm)}</time></td>
            <td className="p-2 text-right tabular-nums">{versao.concluidos === null ? 'Sem dado' : quantidadeAnalytics(versao.concluidos)}</td>
            <td className="whitespace-nowrap p-2 text-right tabular-nums">{versao.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(versao.gmvConcluido)}</td>
            <td className="py-2 pl-2 text-right tabular-nums">{versao.cancelados === null ? 'Sem dado' : quantidadeAnalytics(versao.cancelados)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {historico.temMais && <p className="text-sm text-suave">Há versões anteriores. A tabela mostra as {historico.versoes.length} publicações mais recentes com mudança de conteúdo.</p>}
    </div> : <p className="text-sm text-suave">{historico ? 'Nenhuma publicação registrada para esta marca no dia.' : 'Histórico indisponível para esta marca no dia.'}</p>}
  </details>;
}
