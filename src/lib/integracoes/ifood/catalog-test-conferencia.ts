import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { conferirItemFlat, conferirPresencaVendavel } from './catalog-item';
import { segmentoCatalog, type conferirCategoriasCatalog } from './catalog-listagem';
import { inventarioTeste } from './catalog-test-inventario';
import type { EntradaItemTeste } from './catalog-test-item';
import { hashConteudoOferta } from './oferta-ficha';

const referencia = z.object({
  merchantId: z.guid(), itemId: z.guid(), itemContextoId: z.guid(), produtoPrincipalIfoodId: z.guid(),
  grupoId: segmentoCatalog, categoriaId: segmentoCatalog, codigoExterno: z.string().trim().min(1),
  conteudoSha256: z.hash('sha256'),
});
type Categorias = ReturnType<typeof conferirCategoriasCatalog>['categorias'];
type Leituras = {
  categorias: () => Promise<Categorias>;
  listarItens: Parameters<typeof inventarioTeste>[3];
  lerItem: Parameters<typeof inventarioTeste>[4];
  vendaveis: () => Promise<unknown>;
  autorizado: () => Promise<boolean>;
};

function exigir(ok: unknown): asserts ok {
  if (!ok) throw new Error('Categoria não confirmada por leitura.');
}

const identidadeDaOrigem = referencia.pick({ merchantId:true, categoriaId:true, itemId:true, itemContextoId:true,
  produtoPrincipalIfoodId:true });

/** O detalhe anterior já foi validado com os dois preços e os complementos. Na entrega,
 * DEFAULT prevalece sobre a raiz. Sem status próprio, o canal herda o da raiz. */
export function conferirPausaComposto(antes: unknown, depois: unknown): 'entrega' | 'raiz' {
  const canal = z.looseObject({ catalogContext:z.literal('DEFAULT'), status:z.literal('AVAILABLE').optional() });
  const detalhe = z.looseObject({ item:z.looseObject({
    status:z.literal('AVAILABLE'), contextModifiers:z.tuple([canal]),
  }) }).parse(antes);
  const { item } = detalhe;
  const entrega = { ...item,
    contextModifiers:[{ ...item.contextModifiers[0], status:'UNAVAILABLE' }],
  };
  if (isDeepStrictEqual(depois, { ...detalhe, item:entrega })) return 'entrega';
  // Só aceitar herança se o status do canal já era ausente. Não aceitar que desapareça.
  const herdada = item.contextModifiers[0].status === undefined &&
    isDeepStrictEqual(depois, { ...detalhe, item:{ ...item, status:'UNAVAILABLE' } });
  exigir(herdada || isDeepStrictEqual(depois, { ...detalhe, item:{ ...entrega, status:'UNAVAILABLE' } }));
  return 'raiz';
}

function conferirOfertaOriginal(origem: z.infer<typeof identidadeDaOrigem>, detalhe: unknown) {
  const item = conferirItemFlat(origem.merchantId, origem.itemId, detalhe);
  exigir(item.categoryId === origem.categoriaId && item.contexto.itemContextId === origem.itemContextoId &&
    item.produtoPrincipal?.id === origem.produtoPrincipalIfoodId &&
    item.status === 'AVAILABLE' && item.contexto.status === 'AVAILABLE');
  return item;
}

/** A categoria de origem tinha uma única oferta. Não seguir um ID estranho nem
 * aceitar a pausa se o complemento tiver passado a ser compartilhado. */
export async function conferirExclusividadePausa(
  alvo: unknown, composto: EntradaItemTeste, proprios: string[], ler: Pick<Leituras,'listarItens'|'lerItem'>,
  simples?: EntradaItemTeste,
) {
  const origem = identidadeDaOrigem.parse(alvo);
  return inventarioTeste([{ id:origem.categoriaId }], origem.itemId, 2, ler.listarItens, async id => {
    exigir(id === origem.itemId);
    const detalhe = await ler.lerItem(id);
    conferirOfertaOriginal(origem, detalhe);
    return detalhe;
  }, { proprios, composto, simples });
}

/** A tentativa com HTTP 201 só comprovou o envio. O histórico exige uma categoria
 * anterior com um item. Repetir o inventário e conferir a oferta persistida. */
export async function conferirCategoriaCriada(
  alvo: unknown, grupoId: string, nome: string, antes: Categorias, ler: Leituras,
) {
  const origem = referencia.parse(alvo);
  exigir(grupoId === origem.grupoId && antes.length === 2);
  const anterior = antes.find(c => c.id === origem.categoriaId);
  const candidatas = antes.filter(c => c.name.trim().toLowerCase() === nome.toLowerCase());
  exigir(anterior && candidatas.length === 1);
  const nova = candidatas[0];
  const categoriaId = z.uuid().parse(nova.id);
  exigir(categoriaId.toLowerCase() !== anterior.id.toLowerCase() && nova.name.toLowerCase() === nome.toLowerCase());
  exigir(antes.every(c => c.status === 'AVAILABLE' && (c.template == null || c.template === 'DEFAULT')));

  async function conferirInventario() {
    // Uma categoria + um item. Nunca seguir IDs que não pertençam à referência.
    let detalhe: unknown;
    const inventario = await inventarioTeste([{ id: origem.categoriaId }], origem.itemId, 2, ler.listarItens, async id => {
      exigir(id === origem.itemId);
      detalhe = await ler.lerItem(id);
      return detalhe;
    });
    const item = conferirOfertaOriginal(origem, detalhe);
    const vendaveis = await ler.vendaveis();
    const venda = conferirPresencaVendavel(origem.merchantId, item, vendaveis);
    const unico = z.array(z.unknown()).length(1);
    z.union([unico, z.object({ items: unico }), z.object({ data: unico })]).parse(vendaveis);
    exigir(venda.listagem === 'presente' && venda.preco != null && venda.codigoExterno === origem.codigoExterno);
    exigir(hashConteudoOferta({
      grupoId, categoriaId: item.categoryId, nome: item.nome, codigoExterno: venda.codigoExterno,
      statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE', statusItem: item.status,
      statusContexto: item.contexto.status, listagem: venda.listagem, preco: venda.preco,
      produtoPrincipal: item.produtoPrincipal,
    }) === origem.conteudoSha256);
    const vazia = await ler.listarItens(categoriaId);
    exigir(vazia.itens.size === 0);
    vazia.conferir([]);
    return inventario;
  }

  const primeira = await conferirInventario();
  exigir(await ler.autorizado());
  const depois = await ler.categorias();
  exigir(depois.length === antes.length && antes.every(c => depois.some(atual => isDeepStrictEqual(c, atual))));
  exigir(isDeepStrictEqual(primeira, await conferirInventario()));
  return categoriaId;
}
