/** Conta linhas do pedido, independentemente da quantidade vendida em cada linha. */
export function conferirItensDaOferta(
  itens: readonly { produtoExternoId: string }[],
  oferta: { itemId: string; itemContextoId: string; produtoPrincipalIfoodId: string | null },
) {
  const contar = (id: string | null) => itens.length && id
    ? itens.filter(item => item.produtoExternoId === id).length
    : null;
  return {
    linhasDoPedido: itens.length,
    linhasComItem: contar(oferta.itemId),
    linhasComContexto: contar(oferta.itemContextoId),
    linhasComProdutoPrincipal: contar(oferta.produtoPrincipalIfoodId),
  };
}
