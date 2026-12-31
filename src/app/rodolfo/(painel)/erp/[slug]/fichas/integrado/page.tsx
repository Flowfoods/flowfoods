import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { prepararVinculos } from '@/lib/erp/oferta-ficha-integrada';
import { salvarDecisao } from './acoes';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { params: Promise<{ slug: string }>; searchParams: Promise<{ vitrine?: string | string[] }> }) {
  const ctx = await exigirParceiro((await props.params).slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const dados = await lerGradeCardapio(ctx, (await props.searchParams).vitrine, loja);
  const revisao = await prepararVinculos(ctx, loja, dados);
  return <GradeIntegrada revisao={revisao} salvar={revisao ? salvarDecisao.bind(null, ctx.parceiro.slug) : undefined} key={dados.selecionada} dados={dados} base={`/rodolfo/erp/${ctx.parceiro.slug}`} parceiro={ctx.parceiro.nome} />;
}
