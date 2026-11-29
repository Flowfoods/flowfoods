import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { TelaNovoPedido } from '@/components/erp/telas/compras/pedidos-telas';
import { acaoPedidoDeCompra } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function PaginaNovoPedido({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'compras.ver');
  exigirPermissao(ctx, 'compras.lancar');
  const { visao } = await visaoDaRequisicao(ctx);
  return <TelaNovoPedido ctx={ctx} base={`/rodolfo/erp/${ctx.parceiro.slug}/compras`} lojaId={visao.tipo === 'loja' ? visao.lojaId : undefined}
    acao={acaoPedidoDeCompra.bind(null, ctx.parceiro.slug, 'criar', '')} />;
}
