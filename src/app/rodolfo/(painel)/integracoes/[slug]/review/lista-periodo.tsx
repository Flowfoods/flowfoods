import Link from 'next/link';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { DadosDaAvaliacao } from '@/components/erp/telas/integracoes/dados-avaliacao';
import type { CaixaDoPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';
import { TAMANHO_PAGINA_CAIXA_REVIEW } from '@/lib/integracoes/core/caixa-review-campos';

const linkDePagina = `${LINK_DE_TEXTO} inline-flex min-h-11 items-center`;

export function ListaDoPeriodo({ caixa, base, lojaId, vozDoCliente }: { caixa: CaixaDoPeriodoReviewTest | null; base: string; lojaId: string; vozDoCliente: string }) {
  const titulo = 'Avaliações individuais';
  if (!caixa) return <section aria-label={titulo}>
    <h4 className="text-sm font-semibold">{titulo}</h4>
    <p className="mt-1 text-sm text-suave">Esta consulta guardou apenas os totais. Solicite uma nova consulta do período para ver as avaliações individuais.</p>
  </section>;
  if (caixa.total === 0) return null;

  const { reciboId } = caixa;
  const posicaoInicial = (caixa.pagina - 1) * TAMANHO_PAGINA_CAIXA_REVIEW + 1;
  function href(pagina: number) {
    const parametros = new URLSearchParams({ loja: lojaId, recibo: reciboId, pagina: String(pagina) });
    return `${base}?${parametros}#avaliacoes-individuais`;
  }
  return <section id="avaliacoes-individuais" aria-label={titulo} className="scroll-mt-24 border-t border-linha pt-3">
    <h4 className="text-sm font-semibold">{titulo}</h4>
    <ul className="mt-2 divide-y divide-linha">
      {caixa.itens.map((item, indice) => <li key={indice} className="py-2">
        <DadosDaAvaliacao item={item} />
        <Link href={`${vozDoCliente}?${new URLSearchParams({ loja: lojaId, recibo: reciboId, item: String(posicaoInicial + indice) })}`}
          className={linkDePagina} prefetch={false}>Acompanhar na Voz do Cliente</Link>
      </li>)}
    </ul>
    {caixa.paginas > 1 && <nav aria-label="Páginas das avaliações individuais" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      {caixa.pagina > 1 && <Link href={href(caixa.pagina - 1)} prefetch={false} className={linkDePagina}>Página anterior</Link>}
      <span>Página {caixa.pagina} de {caixa.paginas}</span>
      {caixa.pagina < caixa.paginas && <Link href={href(caixa.pagina + 1)} prefetch={false} className={linkDePagina}>Próxima página</Link>}
    </nav>}
  </section>;
}
