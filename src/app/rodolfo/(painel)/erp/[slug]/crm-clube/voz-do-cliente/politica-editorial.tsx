import type { PainelCasoReview } from '@/lib/integracoes/core/caso-review-test';

export function PoliticaEditorial({ titulo, politica }: { titulo: string; politica: NonNullable<PainelCasoReview['politica']> }) {
  return <details className="mt-2">
    <summary className="cursor-pointer py-2 font-medium">{titulo} · política {politica.numero}</summary>
    <dl className="space-y-1 text-suave">
      <div><dt className="inline font-medium">Tom · </dt><dd className="inline">{politica.tom}</dd></div>
      <div><dt className="inline font-medium">Assinatura · </dt><dd className="inline">{politica.assinatura || 'Sem assinatura'}</dd></div>
      <div><dt className="inline font-medium">Limite para aprovação · </dt><dd className="inline">{politica.limiteEditorial} caracteres</dd></div>
      {politica.restricoes.length > 0 && <div><dt className="font-medium">Restrições editoriais</dt>
        <dd><ul className="list-inside list-disc">{politica.restricoes.map((restricao, i) => <li key={i}>{restricao}</li>)}</ul></dd></div>}
    </dl>
  </details>;
}
