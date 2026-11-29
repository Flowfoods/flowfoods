import { exigirParceiroDaSessao, exigirPermissaoNaPagina } from '@/lib/erp/contexto';
import { TelaPedidoDeCompra } from '@/components/erp/telas/compras/pedidos-telas';
import { acaoPedidoDeCompra } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function PaginaPedido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'compras.ver');
  return <TelaPedidoDeCompra
    ctx={ctx} base={'/erp/compras'} id={id}
    confirmar={acaoPedidoDeCompra.bind(null, 'confirmar', id)}
    receber={acaoPedidoDeCompra.bind(null, 'receber', id)}
    estornar={acaoPedidoDeCompra.bind(null, 'estornar', id)}
  />;
}
