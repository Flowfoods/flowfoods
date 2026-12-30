import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { params: Promise<{ slug: string }>; searchParams: Promise<{ vitrine?: string | string[] }> }) {
  const ctx = await exigirParceiro((await props.params).slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const captura = await lerGradeCardapio(ctx, (await props.searchParams).vitrine, loja);
  const dados = { ...captura, linhas: captura.linhas.map(l => ({ ...l, financeiro: null, ficha: null, descricao: null })) };
  return <Disponibilidade key={dados.selecionada} dados={dados} base={`/rodolfo/erp/${ctx.parceiro.slug}`} parceiro={ctx.parceiro.nome} />;
}
