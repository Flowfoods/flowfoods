import { z } from 'zod';
import { statusCatalog } from './catalog-item';
import {
  chamadaDaListagemCategoriasCatalog, conferirCategoriasCatalog, conferirGrupoCatalog, ErroContratoCatalog, segmentoCatalog,
} from './catalog-listagem';
import { exigirCompleto } from './catalog-test-inventario';
import { conferirRespostaCatalogTeste } from './catalog-test-resposta';

const uuid = z.guid().toLowerCase();
const segmento = segmentoCatalog.pipe(z.string().max(128)).transform(v => uuid.safeParse(v).data ?? v);
const texto = z.string().trim().min(1).max(200).regex(/^[^\p{Cc}]+$/u);
const itemProjetado = z.strictObject({
  id: uuid, nome: texto.nullable(), produtoId: uuid.nullable(), nomeProduto: texto.nullable(),
  codigoExterno: texto.nullable(), itemContextoId: uuid.nullable(), status: statusCatalog,
}).refine(i => i.produtoId !== null || i.nomeProduto === null);
const categoriaProjetada = z.strictObject({
  id: segmento, nome: texto, status: statusCatalog, itens: z.array(itemProjetado),
});
const unicos = (ids: string[]) => new Set(ids).size === ids.length;

/** Única forma persistível. A identidade de venda não é a identidade do produto principal. */
export const esquemaInventario = z.strictObject({
  catalogoId: segmento, grupoId: segmento, categorias: z.array(categoriaProjetada).min(1).max(398),
}).refine(({ categorias }) => {
  const itens = categorias.flatMap(c => c.itens);
  const nomes = new Map<string, string>();
  for (const { produtoId, nomeProduto } of itens) {
    if (!produtoId || !nomeProduto) continue;
    if (nomes.has(produtoId) && nomes.get(produtoId) !== nomeProduto) return false;
    nomes.set(produtoId, nomeProduto);
  }
  return itens.length > 0 && unicos(categorias.map(c => c.id)) && unicos(itens.map(i => i.id))
    && unicos(itens.flatMap(i => i.itemContextoId ? [i.itemContextoId] : []));
});
export type Inventario = z.infer<typeof esquemaInventario>;

function exigir(ok: unknown): asserts ok {
  if (!ok) throw new ErroContratoCatalog('ESQUEMA', 'Inventário de catálogo não confirmado.');
}

// Conferir a resposta antes de remover os campos fora da projeção, inclusive em
// opções e produtos que não sejam o produto principal.
function conferir(dados: unknown, merchantId: string, catalogId?: string, categoryId?: string) {
  conferirRespostaCatalogTeste(dados);
  exigirCompleto(dados);
  function visitar(v: unknown) {
    if (!v || typeof v !== 'object') return;
    const r = v as Record<string, unknown>;
    if (r.merchantId !== undefined) exigir(uuid.parse(r.merchantId) === merchantId);
    if (r.merchant !== undefined) exigir(z.object({ id: uuid }).parse(r.merchant).id === merchantId);
    if (catalogId && r.catalogId !== undefined) exigir(segmento.parse(r.catalogId) === catalogId);
    if (categoryId && r.categoryId !== undefined) exigir(segmento.parse(r.categoryId) === categoryId);
    exigir(!r.errorType && !r.error_type && !r.failed);
    for (const parte of Object.values(r)) visitar(parte);
  }
  visitar(dados);
}

const contexto = z.object({
  catalogContext: texto, itemContextId: uuid.nullish(), status: statusCatalog.nullish(), externalCode: z.string().nullish(),
});
const produto = z.object({ id: uuid, name: z.string().nullish() });
const campos = z.object({
  id: uuid.optional(), itemId: uuid.optional(), categoryId: segmento.optional(), productId: uuid.nullish(),
  name: z.string().nullish(), status: statusCatalog.optional(), externalCode: z.string().nullish(),
  contextModifiers: z.array(contexto).nullish(),
});
const linha = campos.extend({ item: campos.optional(), products: z.array(produto).optional() });
const envelope = z.strictObject({
  merchantId: uuid.optional(), catalogId: segmento.optional(), categoryId: segmento,
  items: z.array(linha), products: z.array(produto).optional(),
  optionGroups: z.array(z.unknown()).optional(), options: z.array(z.unknown()).optional(),
});
type Campos = z.infer<typeof campos>;
type Linha = z.infer<typeof linha>;
type Produto = z.infer<typeof produto>;

// Só combinar campos observados de uma mesma identidade. Nunca escolher o
// primeiro registro nem completar o produto com o nome de uma opção.
function unico<T>(valores: (T | null | undefined)[]) {
  const validos = new Set(valores.filter((v): v is T => v != null));
  exigir(validos.size <= 1);
  return [...validos][0] ?? null;
}

function indexar(produtos: Produto[] = []) {
  const indice = new Map(produtos.map(p => [p.id, p]));
  exigir(indice.size === produtos.length);
  return indice;
}

function projetar(linhas: Linha[], produtos: Map<string, Produto>) {
  const partes: Campos[] = linhas.flatMap(l => l.item ? [l, l.item] : [l]);
  const id = unico(partes.map(p => p.id));
  exigir(id && partes.every(p => !p.itemId || p.itemId === id));
  const padroes = partes.flatMap(p => {
    const lista = p.contextModifiers ?? [];
    const padrao = lista.filter(c => c.catalogContext === 'DEFAULT');
    exigir(!lista.length || padrao.length === 1);
    exigir(unicos(lista.flatMap(c => c.itemContextId ? [c.itemContextId] : [])));
    return padrao;
  });
  const referencia = unico(partes.map(p => p.productId));
  const principal = referencia ? [produtos, ...linhas.map(l => indexar(l.products))]
    .flatMap(m => m.get(referencia) ?? []) : [];
  const status = unico(partes.map(p => p.status));
  const statusContexto = unico(padroes.map(c => c.status));
  const codigoBase = unico(partes.map(p => p.externalCode?.trim() || null));
  return {
    id, nome: unico(partes.map(p => p.name?.trim() || null)),
    produtoId: principal.length ? referencia : null,
    nomeProduto: unico(principal.map(p => p.name?.trim() || null)),
    codigoExterno: unico(padroes.map(c => c.externalCode?.trim() || null)) ?? codigoBase,
    itemContextoId: unico(padroes.map(c => c.itemContextId)),
    status: status && statusContexto === 'UNAVAILABLE' ? 'UNAVAILABLE' : status,
  };
}

/** A autorização, o prazo e o transporte pertencem ao chamador. Cada rota é lida uma única vez. */
export async function lerInventario(merchantId: string, ler: (caminho: string) => Promise<unknown>): Promise<Inventario> {
  merchantId = uuid.parse(merchantId);
  const base = '/catalog/v2.0/merchants/' + merchantId;
  const catalogos = await ler(base + '/catalogs');
  conferir(catalogos, merchantId);
  const grupo = conferirGrupoCatalog({ merchantId }, catalogos);
  // IDs opacos de outros contextos nunca são usados em URLs.
  const todos = z.array(z.object({ catalogId: z.string() })).parse(catalogos);
  exigir(unicos(todos.map(c => uuid.safeParse(c.catalogId).data ?? c.catalogId)));
  const catalogId = segmento.parse(grupo.catalogId);
  const grupoId = segmento.parse(grupo.groupId);
  statusCatalog.parse(grupo.status);
  const origem = { merchantId, catalogId };
  const dados = await ler(chamadaDaListagemCategoriasCatalog(origem).caminho + '?includeItems=false');
  conferir(dados, merchantId, catalogId);
  const categorias = conferirCategoriasCatalog(origem, dados).categorias;
  const declaradas = z.array(z.object({
    categoryId: segmento.optional(), items: z.array(z.object({ id: uuid })).nullish(),
    itemsCount: z.int().nonnegative().nullish(), itemCount: z.int().nonnegative().nullish(),
  })).parse(dados);
  const ids = categorias.map(c => segmento.parse(c.id));
  exigir(ids.length > 0 && ids.length <= 398 && unicos(ids));
  const saida: Inventario['categorias'] = [];
  const vistos = new Set<string>();
  let detalhes = 400 - 2 - categorias.length;
  for (const [n, c] of categorias.entries()) {
    const id = ids[n];
    const declarada = declaradas[n];
    exigir(!declarada.categoryId || declarada.categoryId === id);
    const resposta = await ler(base + '/categories/' + id + '/items');
    conferir(resposta, merchantId, catalogId, id);
    const lista = Array.isArray(resposta) ? { items: z.array(linha).parse(resposta), products: [] }
      : envelope.parse(resposta);
    exigir([declarada.itemsCount, declarada.itemCount].every(q => q == null || q === lista.items.length));
    const produtos = indexar(lista.products);
    const itens: Inventario['categorias'][number]['itens'] = [];
    for (const l of lista.items) {
      let item = projetar([l], produtos);
      exigir(!vistos.has(item.id));
      vistos.add(item.id);
      if (!item.status || !item.produtoId || !(l.item ?? l).categoryId) {
        exigir(detalhes-- > 0);
        const flat = await ler(base + '/items/' + item.id + '/flat');
        conferir(flat, merchantId, catalogId, id);
        const raiz = z.record(z.string(), z.unknown()).parse(flat);
        exigir(raiz.items === undefined && raiz.data === undefined && raiz.results === undefined);
        const detalhe = linha.parse(flat);
        exigir((detalhe.item ?? detalhe).id === item.id && (detalhe.item ?? detalhe).categoryId === id);
        item = projetar([l, detalhe], produtos);
      }
      itens.push(itemProjetado.parse(item));
    }
    // includeItems=false pode devolver uma coleção vazia por padrão. Se vierem IDs,
    // todos devem corresponder à listagem independente, sem confiar na ordem.
    if (declarada.items?.length) {
      const declarados = new Set(declarada.items.map(i => i.id));
      exigir(declarados.size === declarada.items.length && declarados.size === itens.length
        && itens.every(i => declarados.has(i.id)));
    }
    saida.push({ id, nome: texto.parse(c.name), status: statusCatalog.parse(c.status), itens });
  }
  return esquemaInventario.parse({ catalogoId: catalogId, grupoId, categorias: saida });
}
