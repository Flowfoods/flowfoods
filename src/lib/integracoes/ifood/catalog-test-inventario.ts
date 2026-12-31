import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { statusCatalog } from './catalog-item';
import { ErroContratoCatalog } from './catalog-listagem';
import type { EntradaItemTeste } from './catalog-test-item';

const id = z.guid().toLowerCase();
const origemListada = z.object({ productId: id.optional(), item: z.object({ productId: id.optional() }).optional() });
const preco = z.looseObject({ value: z.number().nonnegative() });
const contexto = z.looseObject({
  catalogContext: z.literal('DEFAULT'), itemContextId: id.optional(),
  price: preco.nullish(), status: statusCatalog.optional(),
});
const vinculo = z.looseObject({ id });
const produto = vinculo.extend({ optionGroups: z.array(vinculo).nullish() });
const grupo = vinculo.extend({ optionIds: z.array(id) });
const opcao = vinculo.extend({
  productId: id, price: preco.nullish(), status: statusCatalog.optional(),
  contextModifiers: z.array(contexto).max(1).nullish(),
});
const respostaFlat = z.looseObject({
  item: opcao.extend({
    categoryId: z.string(), type: z.literal('DEFAULT'), status: statusCatalog,
    contextModifiers: z.tuple([contexto]),
  }),
  products: z.array(produto), optionGroups: z.array(grupo), options: z.array(opcao),
});

function exigir(ok: boolean) {
  if (!ok) throw new ErroContratoCatalog('ESQUEMA', 'Inventário do catálogo TEST não confirmado.');
}

// Uma coleção parcial não demonstra ausência de itens ou exclusividade de uma opção.
const continuacao = new Set([
  'hasnext', 'hasnextpage', 'hasmore', 'hasmorepages', 'partial', 'ispartial', 'incomplete', 'isincomplete',
  'truncated', 'istruncated', 'next', 'nextpage', 'nextcursor', 'nextpagetoken', 'cursor', 'continuationtoken',
  'pagination', 'paging', 'page', 'currentpage', 'pagenumber', 'pageindex', 'pagesize', 'totalpages', 'pagecount',
]);
const conclusao = new Set(['complete', 'iscomplete', 'last', 'islast', 'lastpage', 'islastpage']);
export function exigirCompleto(dados: unknown) {
  if (!dados || typeof dados !== 'object') return;
  if (Array.isArray(dados)) return dados.forEach(exigirCompleto);
  for (const [campo, valor] of Object.entries(dados)) {
    const chave = campo.toLowerCase().replace(/[_-]/g, '');
    if (continuacao.has(chave)) exigir(valor == null || valor === false);
    if (conclusao.has(chave)) exigir(valor === true);
    exigirCompleto(valor);
  }
}

const colecoes = ['products', 'optionGroups', 'options'] as const;
const relacionadas = z.object({
  products: z.array(vinculo), optionGroups: z.array(vinculo), options: z.array(vinculo),
});
const detalhe = relacionadas.extend({ item: vinculo });

/** Uma lista reduzida não comprova a pausa. Cada venda pausada precisa apresentar
 * os dois estados explícitos. compararColecoes exige as mesmas vendas no detalhe. */
export function conferirPausaListaTeste(dados: unknown, opcaoId: string, simplesId?: string) {
  const { options } = relacionadas.parse(dados);
  const pausado = z.literal('UNAVAILABLE');
  const venda = vinculo.extend({ status: pausado, contextModifiers: z.tuple([contexto.extend({ status: pausado })]) });
  venda.parse(indexar(options).get(opcaoId));
  if (simplesId) {
    const { items } = z.object({ items:z.array(vinculo) }).parse(dados);
    // No item simples, DEFAULT pode sobrescrever uma raiz que continua ativa.
    // A opção continua exigindo pausa nos dois níveis.
    venda.extend({ status: statusCatalog }).parse(indexar(items).get(simplesId));
  }
}

/** O GET por categoria pode reunir as relações de todos os itens. Validar a união dos
 * detalhes já conferidos, inclusive quando a categoria que acabou de ser criada está vazia. */
function compararColecoes(lista: z.infer<typeof relacionadas>, itens: Map<string, unknown>, respostas: unknown[]) {
  const detalhes = respostas.map(d => detalhe.parse(d));
  exigir(isDeepStrictEqual(itens, indexar(detalhes.map(d => d.item))));
  for (const campo of colecoes) {
    const uniao = new Map<string, unknown>();
    for (const d of detalhes) {
      for (const [chave, valor] of indexar(d[campo])) {
        exigir(!uniao.has(chave) || isDeepStrictEqual(uniao.get(chave), valor));
        uniao.set(chave, valor);
      }
    }
    exigir(isDeepStrictEqual(indexar(lista[campo]), uniao));
  }
}

/** Preserva também os campos próprios da listagem, como preço ou estoque, se fornecidos. */
export function itensCategoriaTeste(dados: unknown, categoria: string, loja: { merchantId: string; catalogId: string }) {
  const categoryId = z.literal(categoria);
  const origem = z.looseObject({ categoryId: categoryId.optional() });
  const linha = origem.extend({ id: id.optional(), item: origem.extend({ id }).optional() });
  // No envelope v2 a categoria deve ser explícita também em cada item.
  const lista = z.strictObject({
    categoryId, merchantId: z.literal(loja.merchantId).optional(), catalogId: z.literal(loja.catalogId).optional(),
    items: z.array(linha.extend({ id, categoryId })),
  });
  exigirCompleto(dados);
  const { items: linhas, relacoes } = Array.isArray(dados)
    ? { items: z.array(linha).parse(dados), relacoes: null }
    : z.union([
      lista.transform(r => ({ items: r.items, relacoes: null })),
      lista.extend(relacionadas.shape).transform(r => ({ items: r.items, relacoes: r })),
    ]).parse(dados);
  const itens = new Map<string, unknown>();
  for (const l of linhas) {
    exigir(!l.id || !l.item || l.id === l.item.id);
    const chave = id.parse(l.id ?? l.item?.id);
    exigir(!itens.has(chave));
    itens.set(chave, l);
  }
  return { itens, conferir(respostas: unknown[]) {
    if (relacoes) return compararColecoes(relacoes, itens, respostas);
    // A lista reduzida pode trazer só IDs ou incluir parte dos campos da venda.
    // Uma informação explícita não pode contradizer a venda detalhada.
    const vendas = indexar(respostas.map(d => detalhe.parse(d).item));
    exigir(vendas.size === itens.size);
    for (const linha of linhas) {
      const venda = vendas.get(id.parse(linha.id ?? linha.item?.id));
      if (!venda) throw new ErroContratoCatalog('ESQUEMA', 'Item ausente no detalhe do catálogo TEST.');
      const { item: aninhado, ...direto } = linha;
      for (const campos of [direto, aninhado ?? {}]) {
        for (const [chave, valor] of Object.entries(campos)) {
          exigir(Object.hasOwn(venda, chave) && isDeepStrictEqual(venda[chave], valor));
        }
      }
    }
  } };
}

// Comparar as coleções por identidade, sem depender da ordem do GET. Os índices
// explícitos, preços, estoque e demais campos recebidos continuam na comparação.
function indexar<T extends { id: string }>(lista: T[]) {
  const mapa = new Map(lista.map(o => [o.id, o]));
  exigir(mapa.size === lista.length);
  return mapa;
}

function conferirExclusividade(dados: unknown, composto: EntradaItemTeste, simples?: EntradaItemTeste) {
  const adicionais = composto.grupos[0];
  const queijo = adicionais.opcoes[0];
  // O PATCH vale para a loja inteira. Recusar também uma referência fora
  // dos campos conhecidos até que a relação seja esclarecida.
  const corpo = JSON.stringify(dados).toLowerCase();
  const reservados = [composto.produtoId, adicionais.id, queijo.produtoId, queijo.id];
  if (simples) reservados.push(simples.id, simples.produtoId);
  exigir(reservados.every(chave => !corpo.includes(chave)));
}

/** Validar antes de remover campos desconhecidos do GET flat, inclusive nas releituras. */
export function conferirEnvelopeTeste(dados: unknown, itemId: string, categoriaId: string, catalogId?: string) {
  exigirCompleto(dados);
  const raiz = z.record(z.string(), z.unknown()).parse(dados);
  exigir(raiz.categoryId === undefined || raiz.categoryId === categoriaId);
  exigir(raiz.itemId === undefined || raiz.itemId === itemId);
  exigir(!catalogId || raiz.catalogId === undefined || raiz.catalogId === catalogId);
  exigir(raiz.data === undefined && raiz.items === undefined && raiz.results === undefined);
}

export function conferirExternoTeste(dados: unknown, itemId: string, categoriaId: string, composto?: EntradaItemTeste,
  simples?: EntradaItemTeste) {
  conferirEnvelopeTeste(dados, itemId, categoriaId);
  const flat = respostaFlat.parse(dados);
  exigir(flat.item.id === itemId && flat.item.categoryId === categoriaId);

  const produtos = indexar(flat.products);
  const grupos = indexar(flat.optionGroups);
  const opcoes = indexar(flat.options);
  const idsProdutos = new Set([flat.item.productId]);
  const idsGrupos = new Set<string>();
  const idsOpcoes = new Set<string>();
  // Seguir o grafo a partir do produto principal. Vínculos sem definição ou
  // coleções avulsas tornam inconclusiva a prova de exclusividade.
  for (const produtoId of idsProdutos) {
    const p = produtos.get(produtoId);
    if (!p) throw new ErroContratoCatalog('ESQUEMA', 'Produto do inventário ausente.');
    for (const { id: grupoId } of indexar(p.optionGroups ?? []).values()) {
      const g = grupos.get(grupoId);
      if (!g) throw new ErroContratoCatalog('ESQUEMA', 'Grupo do inventário ausente.');
      idsGrupos.add(grupoId);
      exigir(new Set(g.optionIds).size === g.optionIds.length);
      for (const opcaoId of g.optionIds) {
        const o = opcoes.get(opcaoId);
        if (!o) throw new ErroContratoCatalog('ESQUEMA', 'Opção do inventário ausente.');
        idsOpcoes.add(opcaoId);
        idsProdutos.add(o.productId);
      }
    }
  }
  exigir(produtos.size === idsProdutos.size && grupos.size === idsGrupos.size && opcoes.size === idsOpcoes.size);
  if (composto) conferirExclusividade(dados, composto, simples);
  for (const p of produtos.values()) p.optionGroups?.sort((a,b) => a.id.localeCompare(b.id));
  for (const g of grupos.values()) g.optionIds.sort();
  return { ...flat, products: produtos, optionGroups: grupos, options: opcoes };
}

/** O resultado só vive durante a etapa. O recibo nunca guarda o inventário. */
export async function inventarioTeste(
  categorias: { id: string }[], referencia: string, limite: number,
  listar: (categoriaId: string) => Promise<ReturnType<typeof itensCategoriaTeste>>,
  lerFlat: (itemId: string) => Promise<unknown>,
  exclusividade?: { proprios: string[]; composto: EntradaItemTeste; simples?: EntradaItemTeste },
) {
  const itens = new Map<string, { linha: unknown; flat: ReturnType<typeof conferirExternoTeste> }>();
  exigir(categorias.length <= limite);
  for (const categoria of categorias) {
    const { itens: lista, conferir } = await listar(categoria.id);
    const detalhes: unknown[] = [];
    exigir(categorias.length + itens.size + lista.size <= limite);
    for (const [itemId, linha] of lista) {
      exigir(!itens.has(itemId) && !exclusividade?.proprios.includes(itemId));
      if (exclusividade) conferirExclusividade(linha, exclusividade.composto, exclusividade.simples);
      const listado = origemListada.parse(linha);
      const dados = await lerFlat(itemId);
      const flat = conferirExternoTeste(dados, itemId, categoria.id, exclusividade?.composto, exclusividade?.simples);
      detalhes.push(dados);
      exigir([listado.productId, listado.item?.productId].every(p => p === undefined || p === flat.item.productId));
      itens.set(itemId, { linha, flat });
    }
    conferir(detalhes);
  }
  exigir(itens.has(id.parse(referencia)));
  return itens;
}
