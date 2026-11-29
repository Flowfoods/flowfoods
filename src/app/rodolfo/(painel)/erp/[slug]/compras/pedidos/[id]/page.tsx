import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { TelaPedidoDeCompra } from '@/components/erp/telas/compras/pedidos-telas';
import { acaoPedidoDeCompra } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function PaginaPedido({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'compras.ver');
  return <TelaPedidoDeCompra
    ctx={ctx} base={`/rodolfo/erp/${ctx.parceiro.slug}/compras`} id={id}
    confirmar={acaoPedidoDeCompra.bind(null, ctx.parceiro.slug, 'confirmar', id)}
    receber={acaoPedidoDeCompra.bind(null, ctx.parceiro.slug, 'receber', id)}
    estornar={acaoPedidoDeCompra.bind(null, ctx.parceiro.slug, 'estornar', id)}
  />;
}
