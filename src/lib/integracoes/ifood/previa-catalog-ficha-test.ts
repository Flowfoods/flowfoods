import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { integracaoIfoodAtiva } from '../core/cofre';
import { segmentoCatalog } from './catalog-listagem';
import { executarConferenciaCatalogItemTest, type ObservacaoOfertaCatalogTest } from './conferencia-catalog-item-test';
import { comOrigemMerchantTest } from './origem-merchant-test';

const interno = z.string().regex(/^[A-Za-z0-9_-]{1,60}$/);
const argumentos = z.strictObject({
  '--parceiro': interno, '--conexao': interno, '--app': interno,
  '--item': z.guid().transform(id => id.toLowerCase()), '--catalogo': segmentoCatalog.optional(),
});
type Dependencias = Omit<Parameters<typeof executarConferenciaCatalogItemTest>[1], 'aoConferirOferta'>;

function confrontoDePreco(precoCatalog: number | null, manualCentavos: number | null) {
  if (precoCatalog === null) return 'sem-preco-no-catalogo';
  if (manualCentavos === null) return 'sem-preco-manual-ifood';
  const centavos = new Prisma.Decimal(precoCatalog.toString()).times(100);
  if (!centavos.isInteger()) return 'preco-sem-base-em-centavos';
  return centavos.equals(manualCentavos) ? 'igual' : 'divergente';
}

/** Uma oferta TEST íntegra e um retrato da base interna. O recibo só informa contagens e diagnóstico. */
export async function executarPreviaCatalogFichaTest(args: readonly string[], d: Dependencias, banco?: PrismaClient) {
  const pares: Array<[string, string]> = [];
  for (let i = 0; i + 1 < args.length; i += 2) pares.push([args[i], args[i + 1]]);
  const entrada = argumentos.safeParse(Object.fromEntries(pares));
  if (!entrada.success || pares.length * 2 !== args.length || new Set(pares.map(([chave]) => chave)).size !== pares.length) {
    return { codigo: 2, motivo: 'argumentos-invalidos' };
  }
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return { codigo: 2, motivo: 'worker-inativo' };
  const { '--parceiro': parceiro, '--conexao': conexao, '--app': app, '--item': item, '--catalogo': catalogo } = entrada.data;
  const inicial = await comOrigemMerchantTest(parceiro, conexao, app, (_tx, origem) => origem, banco);
  if (!inicial?.marcaAtiva) return { codigo: 2, motivo: 'origem-indisponivel' };
  const ofertaLida: { atual?: ObservacaoOfertaCatalogTest } = {};
  const consulta = ['--app-id', app, '--loja', inicial.merchantId, '--item', item];
  if (catalogo !== undefined) consulta.push('--catalogo', catalogo);
  const leitura = await executarConferenciaCatalogItemTest(consulta, {
    ...d, aoConferirOferta: async oferta => { ofertaLida.atual = oferta; },
  });
  if (leitura.codigo === 2) return { codigo: 2, motivo: leitura.motivo };
  const oferta = ofertaLida.atual;
  if (!oferta) return { codigo: 1, motivo: 'leitura-inconclusiva' };
  if (leitura.codigo !== 0) return { codigo: 1, motivo: 'vendabilidade-nao-confirmada' };

  const previa = await comOrigemMerchantTest(parceiro, conexao, app, async (tx, atual) => {
    if (!atual.marcaAtiva || atual.lojaId !== inicial.lojaId || atual.marcaId !== inicial.marcaId ||
        atual.merchantId !== oferta.merchantId || atual.appId !== oferta.appId || atual.ambiente !== oferta.ambiente ||
        oferta.itemId !== item || (catalogo !== undefined && oferta.catalogoId !== catalogo)) return null;
    // A ficha cria o produto da casa sem marca. A marca da conexão inclui suas variantes e os produtos da casa.
    const elegivel = {
      OR: atual.marcaId ? [{ marcaId: atual.marcaId }, { marcaId: null }] : [{ marcaId: null }],
      ativo: true, ficha: { ativa: true, tipo: 'PRATO' },
      canais: { none: { canal: 'IFOOD', ativo: false } },
    } satisfies Prisma.ProdutoVendaWhereInput;
    const produtosElegiveis = await tx.produtoVenda.count({ where: elegivel });
    if (!oferta.codigoExterno?.trim()) return { produtosElegiveis, candidatos: null, porMarca: null, situacao: 'sem-codigo', preco: 'nao-comparado' };
    const porCodigo = { ...elegivel, codigoExterno: oferta.codigoExterno };
    const grupos = await tx.produtoVenda.groupBy({ by: ['marcaId'], where: porCodigo, _count: { _all: true } });
    const porMarca = { daMarca: 0, semMarca: 0 };
    for (const grupo of grupos) porMarca[grupo.marcaId === null ? 'semMarca' : 'daMarca'] = grupo._count._all;
    const candidatos = porMarca.daMarca + porMarca.semMarca;
    if (candidatos !== 1) return {
      produtosElegiveis, candidatos, porMarca, situacao: candidatos ? 'ambigua' : 'sem-candidato', preco: 'nao-comparado',
    };
    const produto = await tx.produtoVenda.findFirstOrThrow({ where: porCodigo,
      select: { canais: { where: { canal: 'IFOOD', ativo: true }, select: { precoManualCentavos: true } } },
    });
    return { produtosElegiveis, candidatos, porMarca, situacao: 'candidato-unico-sem-vinculo',
      preco: confrontoDePreco(oferta.preco, produto.canais[0]?.precoManualCentavos ?? null) };
  }, banco);
  return previa ? { codigo: 0, observadoEm: oferta.observadoEm, consultaSha256: oferta.consultaSha256, ...previa } :
    { codigo: 2, motivo: 'origem-indisponivel' };
}
