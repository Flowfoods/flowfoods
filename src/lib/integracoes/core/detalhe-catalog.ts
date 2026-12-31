import { isDeepStrictEqual } from 'node:util';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ofertaDoInventario } from '@/lib/erp/oferta-inventario';
import { doParceiro } from '@/lib/erp/tenant';
import { identificarLeituraCatalog } from '../ifood/autorizacao-catalog-producao';
import type { capturarCatalogDetalhado } from '../ifood/captura-catalog-detalhada';
import { lerProjecaoCardapio } from '../ifood/catalog-projecao-cardapio';
import { esquemaInventario } from '../ifood/inventario-producao';
import { consumoCatalog, type ReciboCatalog } from '../ifood/leitura-catalog-producao';
import type { OrigemCatalog } from '../ifood/origem-catalog-producao';
import { travarOrigemCatalog } from './emissao-catalog-producao';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const provas = z.array(z.strictObject({
  recurso: hash, resposta: hash, inicio: z.iso.datetime(), http: z.literal(200),
})).min(4).max(400);

// A API permite extensões. Persistir só o vocabulário comercial e de identidade
// necessário para reprocessar a projeção, nunca campos arbitrários da resposta.
const permitidos = new Set([
  'versao','origem','parceiroId','lojaId','marcaId','moduloId','merchantId','catalogId','groupId',
  'categorias','categoria','detalhes','id','itemsCount','itemCount','item','items','itemId','categoryId',
  'status','name','type','description','imagePath','externalCode','productId','products','optionGroups',
  'options','optionIds','optionGroupType','min','max','price','value','originalValue','contextModifiers',
  'catalogContext','itemContextId','optionContextId','parentOptionId',
]);

export async function gravarDetalheCatalog(
  origem: OrigemCatalog, autorizacaoId: string, dados: Awaited<ReturnType<typeof capturarCatalogDetalhado>>,
  recibos: ReciboCatalog[], banco: PrismaClient,
) {
  const pedido = consumoCatalog.parse({ autorizacaoId, operacao: 'IMPORTAR_INVENTARIO', origem });
  const inventario = esquemaInventario.parse(dados.inventario);
  const { moduloId, alvo: { parceiroId, lojaId, marcaId, merchantId } } = origem;
  const escopo = { parceiroId, lojaId, marcaId, moduloId, merchantId,
    catalogId: inventario.catalogoId, groupId: inventario.grupoId };
  const envelope = JSON.stringify(dados.envelope, [...permitidos]);
  const leitura = lerProjecaoCardapio(escopo, JSON.parse(envelope));
  if (leitura.versao !== 2 || !isDeepStrictEqual(leitura.ofertas, dados.ofertas)) return false;
  const padrao = new Map(leitura.ofertas.filter(o => o.contexto === 'DEFAULT').map(o => [o.itemId.toLowerCase(), o]));
  const itens = inventario.categorias.flatMap(c => c.itens.map(i => ({ i, c })));
  if (!itens.length || itens.length !== padrao.size || !itens.every(({ i, c }) => {
    const o = padrao.get(i.id);
    return o && !i.pendencia && c.id === o.categoriaId && i.produtoId === o.produtoId.toLowerCase()
      && i.itemContextoId === o.itemContextId.toLowerCase() && i.status === o.status;
  })) return false;
  if (!provas.safeParse(recibos).success || new Set(recibos.map(r => r.recurso)).size !== recibos.length
    || recibos.length !== 2 + inventario.categorias.length + itens.length) return false;
  const canonico = JSON.stringify([pedido.operacao, pedido.origem]);
  const origemSha256 = identificarLeituraCatalog(pedido);
  return doParceiro(parceiroId, banco).transacao(async tx => {
    if (!await travarOrigemCatalog(tx, origem)) return false;
    // Se a nova identidade romper qualquer decisão ativa, manter a versão
    // servida. Não reatribuir ficha por nome, posição ou código.
    const anteriores = await tx.vinculoInventarioCatalog.findMany({
      where: { moduloId }, distinct: ['itemId'], orderBy: [{ itemId: 'asc' }, { versao: 'desc' }],
      select: { itemId: true, assinatura: true, fichaId: true },
    });
    const assinaturas = new Map(inventario.categorias.flatMap((c, ci) => c.itens.map((i, ii) =>
      [i.id, ofertaDoInventario({ dados: inventario, origemSha256 }, ci + '-' + ii)?.assinatura] as const)));
    if (anteriores.some(v => v.fichaId && assinaturas.get(v.itemId) !== v.assinatura)) return false;
    const [r] = await tx.sql<{ ok: boolean }>`SELECT erp_gravar_detalhe_catalog(
      ${parceiroId}, ${autorizacaoId}, ${canonico}, ${JSON.stringify(inventario)}::jsonb,
      ${envelope}::jsonb, ${JSON.stringify(recibos)}::jsonb) AS ok
      FROM "IntegracaoConexaoModulo" WHERE "parceiroId" = ${parceiroId} AND id = ${moduloId}`;
    if (!r?.ok) return false;
    const salvo = await tx.detalheCatalogProducao.findFirstOrThrow({
      where: { moduloId, autorizacaoId }, select: { envelope: true, recibos: true, inventario: { select: { dados: true } } },
    });
    if (!isDeepStrictEqual(salvo.inventario.dados, JSON.parse(JSON.stringify(inventario))) ||
        !isDeepStrictEqual(salvo.envelope, JSON.parse(envelope)) || !isDeepStrictEqual(salvo.recibos, recibos))
      throw new Error('A releitura do catálogo não confirmou a captura.');
    return true;
  });
}
