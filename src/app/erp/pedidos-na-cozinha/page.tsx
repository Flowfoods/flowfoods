import { redirect } from 'next/navigation';
import { TelaPedidosNaCozinha } from '@/components/erp/telas/pedidos-na-cozinha';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { lerFilaDaCozinha } from '@/lib/erp/cozinha-pedidos';

export const dynamic = 'force-dynamic';

export default async function PedidosNaCozinha(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'kds.ver');
  const filtro = await props.searchParams;
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = filtro.loja ?? (visao.tipo === 'loja' ? visao.lojaId : undefined);
  const fila = await lerFilaDaCozinha(ctx.cliente, ctx.alcance, {
    parceiroId: ctx.parceiro.id, homologacaoDeIntegracao: ctx.parceiro.homologacaoDeIntegracao,
  }, { loja, pedido: filtro.pedido });
  if (!fila.ok && fila.motivo === 'bloqueada') redirect('/erp?sem-modulo=pedidos-na-cozinha');
  return <TelaPedidosNaCozinha fila={fila} base="/erp/pedidos-na-cozinha" inicio="/erp" />;
}
