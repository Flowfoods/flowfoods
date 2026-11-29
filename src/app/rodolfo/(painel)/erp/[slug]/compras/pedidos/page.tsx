import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { TelaPedidosDeCompra } from '@/components/erp/telas/compras/pedidos-telas';

export const dynamic = 'force-dynamic';

export default async function PaginaPedidos({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ pagina?: string }>;
}) {
  const { slug } = await params;
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'compras.ver');
  const [{ visao }, { pagina }] = await Promise.all([visaoDaRequisicao(ctx), searchParams]);
  return <TelaPedidosDeCompra ctx={ctx} base={`/rodolfo/erp/${ctx.parceiro.slug}/compras`} pagina={pagina} lojaId={visao.tipo === 'loja' ? visao.lojaId : undefined} />;
}
