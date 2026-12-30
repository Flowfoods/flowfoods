import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { params: Promise<{ slug: string }>; searchParams: Promise<{ vitrine?: string | string[] }> }) {
  const ctx = await exigirParceiro((await props.params).slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const dados = await lerGradeCardapio(ctx, (await props.searchParams).vitrine, loja);
  return <GradeIntegrada key={dados.selecionada} dados={dados} base={`/rodolfo/erp/${ctx.parceiro.slug}`} parceiro={ctx.parceiro.nome} />;
}
