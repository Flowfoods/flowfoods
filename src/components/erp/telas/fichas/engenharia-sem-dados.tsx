export function AvisoDeVendas({ margem = false }: { margem?: boolean }) {
  return <div role="note" className="mb-3 text-sm text-suave">
    <strong>Vendas por item sem cobertura comprovada.</strong>{' '}
    Para {margem ? 'analisar promoções' : 'classificar os pratos'} e comparar períodos, faltam pedidos,
    eventos e dados financeiros do iFood conciliados por vitrine (C10).
  </div>;
}

export function SemDado({ motivo = 'Sem dados' }: { motivo?: string }) {
  return <><span aria-hidden="true">—</span><span className="sr-only">{motivo}</span></>;
}
