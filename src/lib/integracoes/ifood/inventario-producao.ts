import { z } from 'zod';
import { statusCatalog } from './catalog-item';
import {
  chamadaDaListagemCategoriasCatalog, conferirCatalogos, ErroContratoCatalog, segmentoCatalog,
} from './catalog-listagem';
import { exigirCompleto } from './catalog-test-inventario';
import { conferirRespostaCatalogTeste } from './catalog-test-resposta';

const uuid = z.guid().toLowerCase();
const segmento = segmentoCatalog.pipe(z.string().max(128)).transform(v => uuid.safeParse(v).data ?? v);
const texto = z.string().max(200).regex(/^[^\p{Cc}]+$/u).trim().min(1);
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
  catalogoId: segmento, grupoId: segmento.nullable(), categorias: z.array(categoriaProjetada).min(1).max(398),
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

type Regra = 'origem' | 'contexto' | 'cobertura' | 'contradicao' | 'repeticao' | 'limite' | 'estrutura';

export class ErroInventario extends ErroContratoCatalog {
  constructor(public readonly regra: Regra) {
    super('ESQUEMA', 'Inventário de catálogo não confirmado.');
    this.name = 'ErroInventario';
  }
}

function exigir(ok: unknown, regra: Regra): asserts ok {
  if (!ok) throw new ErroInventario(regra);
}

// Conferir a resposta antes de remover os campos fora da projeção, inclusive em
// opções e produtos que não sejam o produto principal.
function conferir(dados: unknown, merchantId: string, catalogId?: string, categoryId?: string) {
  conferirRespostaCatalogTeste(dados);
  exigirCompleto(dados);
  function visitar(v: unknown) {
    if (!v || typeof v !== 'object') return;
    const r = v as Record<string, unknown>;
    if (r.merchantId !== undefined) exigir(uuid.parse(r.merchantId) === merchantId, 'origem');
    if (r.merchant !== undefined) exigir(z.object({ id: uuid }).parse(r.merchant).id === merchantId, 'origem');
    if (catalogId && r.catalogId !== undefined) exigir(segmento.parse(r.catalogId) === catalogId, 'origem');
    if (categoryId && r.categoryId !== undefined) exigir(segmento.parse(r.categoryId) === categoryId, 'origem');
    exigir(!r.errorType && !r.error_type && !r.failed, 'estrutura');
    for (const parte of Object.values(r)) visitar(parte);
  }
  visitar(dados);
}

// O grupo é usado em vendáveis. A listagem de categorias só depende do catálogo.
function selecionarCatalogo(merchantId: string, resposta: unknown) {
  conferir(resposta, merchantId);
  const { catalogos } = conferirCatalogos({ merchantId }, resposta);
  exigir(Array.isArray(resposta), 'estrutura');
  // IDs opacos de outros contextos nunca são usados em URLs.
  exigir(unicos(catalogos.map(c => uuid.safeParse(c.catalogId).data ?? c.catalogId)), 'repeticao');
  exigir(catalogos.every(c => unicos(c.context)), 'contexto');
  const padroes = catalogos.filter(c => c.context.includes('DEFAULT'));
  exigir(padroes.length === 1, 'contexto');
  const escolhido = z.object({ catalogId: segmento, groupId: segmento.nullish(), status: statusCatalog })
    .parse(resposta[catalogos.indexOf(padroes[0])]);
  return { catalogId: escolhido.catalogId, grupoId: escolhido.groupId ?? null };
}

const categoriaListada = z.object({
  id: segmento, categoryId: segmento.optional(), name: texto, status: statusCatalog,
  index: z.number().optional(), externalCode: z.string().nullish(), template: z.string().nullish(),
  items: z.array(z.object({ id: uuid })).nullish(),
  itemsCount: z.int().nonnegative().nullish(), itemCount: z.int().nonnegative().nullish(),
});
const contexto = z.object({
  catalogContext: z.string().max(200).regex(/^[A-Z][A-Z0-9_]*$/),
  itemContextId: uuid.nullish(), status: statusCatalog.nullish(), externalCode: z.string().nullish(),
});
const produto = z.object({ id: uuid, name: z.string().nullish() });
const campos = z.object({
  id: uuid.optional(), itemId: uuid.optional(), categoryId: segmento.optional(), productId: uuid.nullish(),
  name: z.string().nullish(), status: statusCatalog.optional(), externalCode: z.string().nullish(),
  contextModifiers: z.array(contexto).nullish(),
});
const linha = campos.extend({ item: campos.optional(), products: z.array(produto).nullish() });
const envelope = z.strictObject({
  merchantId: uuid.optional(), catalogId: segmento.optional(), categoryId: segmento,
  items: z.array(linha), products: z.array(produto).nullish(),
  optionGroups: z.array(z.unknown()).nullish(), options: z.array(z.unknown()).nullish(),
});
type Campos = z.infer<typeof campos>;
type Linha = z.infer<typeof linha>;
type Produto = z.infer<typeof produto>;

// Só combinar campos observados de uma mesma identidade. Nunca escolher o
// primeiro registro nem completar o produto com o nome de uma opção.
function unico<T>(valores: (T | null | undefined)[]) {
  const validos = new Set(valores.filter((v): v is T => v != null));
  exigir(validos.size <= 1, 'contradicao');
  return [...validos][0] ?? null;
}

// Conferir divergências antes de descartar um texto impróprio. Um código de
// canal inválido não autoriza atribuir ao canal um código diferente da raiz.
function unicoTexto(valores: (string | null | undefined)[]) {
  return unico(valores.map(v => v == null ? null : texto.safeParse(v).data ?? v));
}

const textoOpcional = (valor: string | null) => texto.safeParse(valor).data ?? null;

function indexar(produtos?: Produto[] | null) {
  const lista = produtos ?? [];
  const indice = new Map(lista.map(p => [p.id, p]));
  exigir(indice.size === lista.length, 'repeticao');
  return indice;
}

// Cada canal pode sobrescrever apenas parte dos campos da raiz. A listagem e
// o detalhe precisam concordar dentro de cada camada, mesmo nos campos herdados.
function canalPadrao(partes: Campos[]) {
  const modificadores = partes.flatMap(p => {
    const lista = p.contextModifiers ?? [];
    exigir(unicos(lista.map(c => c.catalogContext)), 'contexto');
    return lista;
  });
  const canais = [...new Set(modificadores.map(c => c.catalogContext))].map(canal => {
    const registros = modificadores.filter(c => c.catalogContext === canal);
    return {
      canal, id: unico(registros.map(c => c.itemContextId)),
      status: unico(registros.map(c => c.status)),
      codigo: unicoTexto(registros.map(c => c.externalCode)),
    };
  });
  exigir(unicos(canais.flatMap(c => c.id ? [c.id] : [])), 'repeticao');
  return canais.find(c => c.canal === 'DEFAULT');
}

function projetar(linhas: Linha[], produtos: Map<string, Produto>) {
  const partes: Campos[] = linhas.flatMap(l => l.item ? [l, l.item] : [l]);
  const id = unico(partes.map(p => p.id));
  exigir(id, 'estrutura');
  exigir(partes.every(p => !p.itemId || p.itemId === id), 'contradicao');
  const padrao = canalPadrao(partes);
  const referencia = unico(partes.map(p => p.productId));
  const principal = referencia ? [produtos, ...linhas.map(l => indexar(l.products))]
    .flatMap(m => m.get(referencia) ?? []) : [];
  const status = unico(partes.map(p => p.status));
  const codigoBase = unicoTexto(partes.map(p => p.externalCode));
  return {
    id, nome: textoOpcional(unicoTexto(partes.map(p => p.name))),
    produtoId: principal.length ? referencia : null,
    nomeProduto: textoOpcional(unicoTexto(principal.map(p => p.name))),
    codigoExterno: textoOpcional(padrao?.codigo ?? codigoBase),
    itemContextoId: padrao?.id ?? null,
    status: padrao?.status ?? status,
  };
}

/** A autorização, o prazo e o transporte pertencem ao chamador. Cada rota é lida uma única vez. */
export async function lerInventario(merchantId: string, ler: (caminho: string) => Promise<unknown>): Promise<Inventario> {
  merchantId = uuid.parse(merchantId);
  const base = '/catalog/v2.0/merchants/' + merchantId;
  const { catalogId, grupoId } = selecionarCatalogo(merchantId, await ler(base + '/catalogs'));
  const origem = { merchantId, catalogId };
  const dados = await ler(chamadaDaListagemCategoriasCatalog(origem).caminho + '?includeItems=false');
  conferir(dados, merchantId, catalogId);
  const categorias = z.array(categoriaListada).parse(dados);
  exigir(categorias.length > 0, 'cobertura');
  exigir(categorias.length <= 398, 'limite');
  exigir(unicos(categorias.map(c => c.id)), 'repeticao');
  exigir(categorias.every(c => !c.categoryId || c.categoryId === c.id), 'origem');
  const saida: Inventario['categorias'] = [];
  const vistos = new Set<string>();
  let detalhes = 400 - 2 - categorias.length;
  for (const c of categorias) {
    const { id } = c;
    const resposta = await ler(base + '/categories/' + id + '/items');
    conferir(resposta, merchantId, catalogId, id);
    const lista = Array.isArray(resposta) ? { items: z.array(linha).parse(resposta), products: [] }
      : envelope.parse(resposta);
    exigir([c.itemsCount, c.itemCount].every(q => q == null || q === lista.items.length), 'cobertura');
    const produtos = indexar(lista.products);
    const itens: Inventario['categorias'][number]['itens'] = [];
    for (const l of lista.items) {
      let item = projetar([l], produtos);
      exigir(!vistos.has(item.id), 'repeticao');
      vistos.add(item.id);
      if (!item.status || !item.produtoId || !(l.item ?? l).categoryId) {
        exigir(detalhes-- > 0, 'limite');
        const flat = await ler(base + '/items/' + item.id + '/flat');
        conferir(flat, merchantId, catalogId, id);
        const raiz = z.record(z.string(), z.unknown()).parse(flat);
        exigir(raiz.items === undefined && raiz.data === undefined && raiz.results === undefined, 'estrutura');
        const detalhe = linha.parse(flat);
        exigir((detalhe.item ?? detalhe).id === item.id && (detalhe.item ?? detalhe).categoryId === id, 'origem');
        item = projetar([l, detalhe], produtos);
      }
      itens.push(itemProjetado.parse(item));
    }
    // includeItems=false pode devolver uma coleção vazia por padrão. Se vierem IDs,
    // todos devem corresponder à listagem independente, sem confiar na ordem.
    if (c.items?.length) {
      const declarados = new Set(c.items.map(i => i.id));
      exigir(declarados.size === c.items.length && declarados.size === itens.length
        && itens.every(i => declarados.has(i.id)), 'cobertura');
    }
    saida.push({ id, nome: c.name, status: c.status, itens });
  }
  exigir(vistos.size > 0, 'cobertura');
  return esquemaInventario.parse({ catalogoId: catalogId, grupoId, categorias: saida });
}
