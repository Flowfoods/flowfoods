import type { HistoricoDisponibilidade } from '@/lib/erp/grade-cardapio-campos';

const brasilia = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo',
});

export function HistoricoCapturas({ historico }: { historico?: HistoricoDisponibilidade }) {
  if (!historico || historico.capturas.length < 2) {
    return <p className="text-sm text-suave">Uma captura isolada não determina o início das pausas nem a frequência histórica.</p>;
  }
  return <details className="rounded-xl border border-linha bg-painel px-4 text-sm">
    <summary className="cursor-pointer py-3 font-semibold">Histórico de capturas</summary>
    <p className="text-suave">Cadastro da vitrine no iFood, sem aplicar os filtros da tela.
      Os horários de Brasília indicam quando o ERP registrou cada captura.
      Não é possível concluir quando uma pausa começou ou terminou.</p>
    {historico.limitado && <p className="mt-2 text-suave">Exibindo as cinco últimas leituras autorizadas. Há outras capturas anteriores.</p>}
    <ol aria-label="Capturas da vitrine" className="divide-y divide-linha">
      {historico.capturas.map((c, i) => <li key={c.observadoEm + ':' + i} className="py-3">
        <time className="font-semibold tabular-nums" dateTime={c.observadoEm}>{brasilia.format(new Date(c.observadoEm))}</time>
        {'indisponivel' in c ? <p className="text-suave">Dados indisponíveis nesta captura.</p> : <>
          <span className="text-suave"> · {c.cobertura === 'itens' ? 'Somente itens' : 'Itens e complementos'}</span>
          <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([['Total no cadastro', c.total], ['Pausa própria', c.proprias],
              ['Só restrição herdada', c.herdadas], ['A confirmar', c.pendentes]] as const).map(([rotulo, n]) =>
              <div key={rotulo}><dt className="text-xs text-suave">{rotulo}</dt>
                <dd className="font-semibold tabular-nums">{n}</dd></div>)}
          </dl>
        </>}
      </li>)}
    </ol>
  </details>;
}
