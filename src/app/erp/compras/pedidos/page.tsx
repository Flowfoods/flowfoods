import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { TelaPedidosDeCompra } from '@/components/erp/telas/compras/pedidos-telas';

export const dynamic = 'force-dynamic';

export default async function PaginaPedidos({ searchParams }: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'compras.ver');
  const [{ visao }, { pagina }] = await Promise.all([visaoDaRequisicao(ctx), searchParams]);
  return <TelaPedidosDeCompra ctx={ctx} base={'/erp/compras'} pagina={pagina} lojaId={visao.tipo === 'loja' ? visao.lojaId : undefined} />;
}
