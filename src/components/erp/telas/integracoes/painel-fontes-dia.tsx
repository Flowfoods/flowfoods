import type { DiaDeCoberturaAnalytics, FonteDoPainelAnalytics, VendasDaFonteAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { Painel } from '@/components/erp/ui/superficies';
import { APRESENTACAO_DA_COBERTURA, diaAnalytics, dinheiroAnalytics, quantidadeAnalytics } from './formato-analytics';

export function VendasPorFonteDoDia({ dia, fontes, rotulos, vendas }: {
  dia: DiaDeCoberturaAnalytics;
  fontes: FonteDoPainelAnalytics[];
  rotulos: Map<string, string>;
  vendas: Record<string, VendasDaFonteAnalytics>;
}) {
  const cobertura = new Map(dia.fontes.map(f => [f.chave, f]));
  return <Painel titulo="Vendas por fonte" subtitulo={`Pedidos de todos os canais em ${diaAnalytics(dia.dia)}`}>
    <div role="region" aria-label="Conferência diária por fonte" tabIndex={0} className="overflow-x-auto rounded">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <caption className="sr-only">Pedidos e GMV por fonte da loja no dia</caption>
        <thead className="border-b border-linha text-xs text-suave"><tr>
          <th scope="col" className="py-2 pr-3">Fonte da loja</th><th scope="col" className="p-2">Leitura</th>
          <th scope="col" className="p-2 text-right">Concluídos</th><th scope="col" className="p-2 text-right">GMV dos concluídos</th>
          <th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
        </tr></thead>
        <tbody className="divide-y divide-linha">{fontes.map(fonte => {
          const leitura = cobertura.get(fonte.chave), valor = vendas[fonte.chave];
          return <tr key={fonte.chave}>
            <th scope="row" className="break-words py-2 pr-3 font-medium">{rotulos.get(fonte.chave)}
              {!fonte.ativa && <span className="block text-xs text-suave">Vínculo desligado</span>}</th>
            <td className="p-2">{leitura ? APRESENTACAO_DA_COBERTURA[leitura.estado].texto : 'Fora da seleção'}
              {leitura?.revisaoPendente && (leitura.estado === 'publicado' || leitura.estado === 'vazio-oficial') && <span className="block text-xs text-suave">Revisão pendente</span>}</td>
            {valor ? <>
              <td className="p-2 text-right tabular-nums">{quantidadeAnalytics(valor.concluidos)}</td>
              <td className="whitespace-nowrap p-2 text-right tabular-nums">{valor.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(valor.gmvConcluido)}</td>
              <td className="py-2 pl-2 text-right tabular-nums">{quantidadeAnalytics(valor.cancelados)}</td>
            </> : <td colSpan={3} className="p-2 text-center text-suave">{leitura ? 'Sem dado' : '—'}</td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </Painel>;
}
