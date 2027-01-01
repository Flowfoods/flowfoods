import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { rotuloDaVisao } from '@/lib/erp/visao';
import { PaginaEngenharia, type ConsultaEngenharia } from '@/components/erp/telas/fichas/engenharia-pagina';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { params: Promise<{ slug: string }>; searchParams: Promise<ConsultaEngenharia> }) {
  const ctx = await exigirParceiro((await props.params).slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  exigirPermissao(ctx, 'precos.ver');
  const { visao } = await visaoDaRequisicao(ctx);
  return <PaginaEngenharia cliente={ctx.cliente} empresa={ctx.parceiro.nome} recorte={rotuloDaVisao(visao)}
    base={`/rodolfo/erp/${ctx.parceiro.slug}/fichas`} consulta={await props.searchParams} />;
}
