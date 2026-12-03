import { Prisma, type PrismaClient } from '@prisma/client';
import { criterioProdutoFichaIfood } from '@/lib/erp/ofertas-catalog-fichas';
import { consultarOfertaFichaTest, type DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { comOrigemMerchantTest } from './origem-merchant-test';

function confrontoDePreco(precoCatalog: number | null, manualCentavos: number | null) {
  if (precoCatalog === null) return 'sem-preco-no-catalogo';
  if (manualCentavos === null) return 'sem-preco-manual-ifood';
  const centavos = new Prisma.Decimal(precoCatalog.toString()).times(100);
  if (!centavos.isInteger()) return 'preco-sem-base-em-centavos';
  return centavos.equals(manualCentavos) ? 'igual' : 'divergente';
}

/** Uma oferta TEST íntegra e um retrato da base interna. O recibo só informa contagens e diagnóstico. */
export async function executarPreviaCatalogFichaTest(args: readonly string[], d: DependenciasLeituraOferta, banco?: PrismaClient) {
  const leitura = await consultarOfertaFichaTest(args, d, banco);
  if (leitura.codigo !== 0) return { codigo: leitura.codigo, motivo: leitura.motivo };
  if (!leitura.vendavelConfirmada) return { codigo: 1, motivo: 'vendabilidade-nao-confirmada' };
  const { parceiroId, origem: inicial, oferta } = leitura;

  const previa = await comOrigemMerchantTest(parceiroId, inicial.conexaoId, inicial.appId, async (tx, atual) => {
    if (!atual.marcaAtiva || atual.lojaId !== inicial.lojaId || atual.marcaId !== inicial.marcaId ||
        atual.merchantId !== oferta.merchantId || atual.appId !== oferta.appId || atual.ambiente !== oferta.ambiente) return null;
    // A ficha cria o produto da casa sem marca. A marca da conexão inclui suas variantes e os produtos da casa.
    const elegivel = criterioProdutoFichaIfood(atual.marcaId);
    const produtosElegiveis = await tx.produtoVenda.count({ where: elegivel });
    const porCodigo = oferta.codigoExterno?.trim() ? { ...elegivel, codigoExterno: oferta.codigoExterno } : null;
    const porMarca = porCodigo ? { daMarca: 0, semMarca: 0 } : null;
    if (porCodigo && porMarca) {
      const grupos = await tx.produtoVenda.groupBy({ by: ['marcaId'], where: porCodigo, _count: { _all: true } });
      for (const grupo of grupos) porMarca[grupo.marcaId === null ? 'semMarca' : 'daMarca'] = grupo._count._all;
    }
    const candidatos = porMarca ? porMarca.daMarca + porMarca.semMarca : null;
    const contagens = { produtosElegiveis, candidatos, porMarca };
    const registrada = await tx.ofertaCatalogFicha.findFirst({ where: {
      ambiente: atual.ambiente, lojaId: atual.lojaId, marcaId: atual.marcaId, merchantId: atual.merchantId,
      conexaoId: atual.conexaoId, appId: atual.appId, catalogoId: oferta.catalogoId, contexto: oferta.contexto,
      itemId: oferta.itemId, itemContextoId: oferta.itemContextoId, atual: true,
    }, select: { produtoId: true } });
    const canal = { canais: { where: { canal: 'IFOOD', ativo: true }, select: { precoManualCentavos: true } } } as const;
    if (registrada?.produtoId) {
      const escolhido = await tx.produtoVenda.findFirst({ where: { ...elegivel, id: registrada.produtoId }, select: canal });
      return escolhido ? { ...contagens, situacao: 'vinculo-registrado',
        preco: confrontoDePreco(oferta.preco, escolhido.canais[0]?.precoManualCentavos ?? null) } :
        { ...contagens, situacao: 'vinculo-a-revisar', preco: 'nao-comparado' };
    }
    if (!porCodigo) return { ...contagens, situacao: 'sem-codigo', preco: 'nao-comparado' };
    if (candidatos !== 1) return {
      ...contagens, situacao: candidatos ? 'ambigua' : 'sem-candidato', preco: 'nao-comparado',
    };
    const produto = await tx.produtoVenda.findFirstOrThrow({ where: porCodigo, select: canal });
    return { ...contagens, situacao: 'candidato-unico-sem-vinculo',
      preco: confrontoDePreco(oferta.preco, produto.canais[0]?.precoManualCentavos ?? null) };
  }, banco);
  return previa ? { codigo: 0, observadoEm: oferta.observadoEm, consultaSha256: oferta.consultaSha256, ...previa } :
    { codigo: 2, motivo: 'origem-indisponivel' };
}
