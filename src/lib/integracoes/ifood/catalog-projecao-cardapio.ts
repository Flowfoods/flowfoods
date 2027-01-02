/**
 * Leitura isolada do envelope interno de detalhes flat do Catalog V2.
 * A origem esperada vem do recorte já autorizado pelo servidor. Não há HTTP,
 * autorização, persistência ou ativação de escrita neste contrato.
 */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { componenteComparavel, conflitoDeImagem, conflitoDeVenda, idComparavel, imagemComparavel, imagemDeProduto, mesmoSegmento, produtosPendentesDivergem } from './catalog-comparacao';
import { statusCatalog } from './catalog-item';
import { ErroContratoCatalog, segmentoCatalog } from './catalog-listagem';
import { exigirCompleto } from './catalog-test-inventario';
import { conferirRespostaCatalogTeste } from './catalog-test-resposta';
import { esquemaInventario } from './inventario-producao';

const uuid = z.guid();
const chave = (valor: string) => valor.toLowerCase(); // Somente UUIDs. Códigos opacos são sensíveis à caixa.
const segmento = segmentoCatalog.pipe(z.string().max(128));
const texto = z.string().min(1).max(255).regex(/^[^\p{Cc}]+$/u).refine(s => s.trim().length > 0);
const origem = z.strictObject({
  parceiroId: segmento, lojaId: segmento, marcaId: segmento.nullable(), moduloId: segmento,
  merchantId: uuid, catalogId: segmento, groupId: segmento.nullable(),
});
const dinheiro = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER / 100)
  .refine(v => Math.round(v * 100) / 100 === v);
const preco = z.looseObject({ value: dinheiro.nullish(), originalValue: dinheiro.nullish() })
  .refine(p => p.originalValue == null || (p.value != null && p.originalValue > p.value));
const codigo = z.union([texto, z.literal('')]).nullish();
const comercial = z.looseObject({
  price: preco.nullish(),
  externalCode: codigo, status: statusCatalog.optional(),
});
const modificador = comercial.extend({
  catalogContext: z.enum(['DEFAULT', 'WHITELABEL', 'INDOOR']), itemContextId: uuid.optional(), optionContextId: uuid.optional(),
  parentOptionId: uuid.nullish(),
});
const venda = comercial.extend({
  id: uuid, productId: uuid, name: texto.nullish(), status: statusCatalog,
  contextModifiers: z.array(modificador).max(32).nullish(),
});
const referencia = z.looseObject({ id: uuid, min: z.int().nonnegative().optional(), max: z.int().nonnegative().optional() });
const produto = z.looseObject({
  // Ausência de nome só é tolerada na evidência de uma pendência isolada.
  id: uuid, name: texto.nullish(), description: z.string().max(4000).nullish(),
  imagePath: imagemDeProduto, externalCode: codigo,
  optionGroups: z.array(referencia).max(500).nullish(),
});
const grupo = referencia.extend({
  name: texto, status: statusCatalog, optionGroupType: segmento,
  optionIds: z.array(uuid).max(1000),
});
// O mesmo item pode ser identificado na listagem, no envelope e no detalhe.
const identidadeItem = z.looseObject({
  id: uuid.optional(), itemId: uuid.optional(), productId: uuid.nullish(),
});
const detalhe = identidadeItem.extend({
  items: z.never().optional(), data: z.never().optional(), results: z.never().optional(),
  item: venda.extend({
    itemId: uuid.optional(), categoryId: segmento, type: segmento,
    contextModifiers: z.array(modificador.extend({ itemContextId: uuid })).min(1).max(32),
  }),
  products: z.array(produto).min(1).max(2000),
  optionGroups: z.array(grupo).max(500), options: z.array(venda).max(2000),
});
const captura = z.strictObject({
  versao: z.literal(2), origem,
  categorias: z.array(z.strictObject({
    categoria: z.looseObject({
      id: segmento, name: texto, status: statusCatalog,
      itemsCount: z.int().nonnegative().nullish(), itemCount: z.int().nonnegative().nullish(),
      items: z.array(identidadeItem.extend({ id: uuid, item: identidadeItem.optional() })).max(2000).nullish(),
    }),
    detalhes: z.array(detalhe).max(2000),
    divergencia: z.strictObject({
      itemId: uuid, productId: uuid, products: z.tuple([produto, produto]),
    }).optional(),
  })).max(398),
});

type Detalhe = z.infer<typeof detalhe>;
type Produto = z.infer<typeof produto>;
type Venda = z.infer<typeof venda>;
type Modificador = z.infer<typeof modificador>;

function exigir(ok: unknown): asserts ok {
  if (!ok) throw new ErroContratoCatalog('ESQUEMA', 'A captura não confirma a origem, os dados ou as relações do cardápio.');
}

function indexar<T extends { id: string }>(lista: T[]) {
  const mapa = new Map(lista.map(x => [chave(x.id), x]));
  exigir(mapa.size === lista.length);
  return (id: string) => {
    const valor = mapa.get(chave(id));
    exigir(valor);
    return valor;
  };
}

function dadosDaVenda(v: Venda, p: Produto, contexto?: Modificador) {
  // O preço de outro contexto não comprova o preço original desta ocorrência.
  exigir(p.name);
  const preco = contexto?.price === undefined ? v.price : contexto.price;
  return {
    produtoId: p.id, nome: v.name ?? p.name, nomeProduto: p.name,
    descricao: p.description?.trim() ? p.description : null, imagem: p.imagePath?.trim() ? p.imagePath : null,
    codigoExterno: (contexto?.externalCode ?? v.externalCode) || null,
    statusBase: v.status, status: contexto?.status ?? v.status,
    preco: preco?.value ?? null, original: preco?.originalValue ?? null,
  };
}

function limites(ref: z.infer<typeof referencia>, g: z.infer<typeof grupo>) {
  const min = ref.min ?? g.min ?? null;
  const max = ref.max ?? g.max ?? null;
  exigir(min === null || max === null || min <= max);
  exigir(ref.min === undefined || g.min === undefined || ref.min === g.min);
  exigir(ref.max === undefined || g.max === undefined || ref.max === g.max);
  return { min, max };
}

function relacionar(d: Detalhe) {
  const produtoPorId = indexar(d.products);
  const grupoPorId = indexar(d.optionGroups);
  const opcaoPorId = indexar(d.options);
  const principal = produtoPorId(d.item.productId);
  const referencias = principal.optionGroups ?? [];
  indexar(referencias);
  exigir(referencias.length === d.optionGroups.length);
  const produtos = new Set([principal.id]);
  const opcoes = new Set<string>();
  const canais = new Set(d.item.contextModifiers.map(c => c.catalogContext));
  exigir(canais.size === d.item.contextModifiers.length);
  const vinculadas = referencias.flatMap(ref => {
    const g = grupoPorId(ref.id);
    const porcao = limites(ref, g);
    exigir(new Set(g.optionIds.map(chave)).size === g.optionIds.length);
    return g.optionIds.map(id => {
      const o = opcaoPorId(id);
      const p = produtoPorId(o.productId);
      // Uma montagem aninhada precisa de contrato próprio. Não truncar o grafo.
      exigir(!p.optionGroups?.length);
      produtos.add(p.id);
      opcoes.add(chave(id));
      const ajustes = o.contextModifiers ?? [];
      const porCanal = new Map(ajustes.map(c => [c.catalogContext, c]));
      exigir(porCanal.size === ajustes.length && ajustes.every(c => canais.has(c.catalogContext)));
      return { g, o, p, porCanal, porcao };
    });
  });
  exigir(produtos.size === d.products.length && opcoes.size === d.options.length);
  return { principal, vinculadas };
}

function conferirEscopo(valor: unknown, alvo: z.infer<typeof origem>, categoriaId: string) {
  // A validação anterior já limitou a profundidade. O escopo segue estrito.
  if (!valor || typeof valor !== 'object') return;
  const r = valor as Record<string, unknown>;
  if (r.merchant !== undefined) exigir(mesmoSegmento(z.object({ id: uuid }).parse(r.merchant).id, alvo.merchantId));
  for (const campo of ['parceiroId', 'lojaId', 'marcaId', 'moduloId'] as const) {
    exigir(r[campo] === undefined || r[campo] === alvo[campo]);
  }
  exigir(r.categoryId === undefined || mesmoSegmento(r.categoryId, categoriaId));
  exigir(!r.failed && !r.errorType && !r.error_type);
  for (const filho of Object.values(r)) conferirEscopo(filho, alvo, categoriaId);
}

function conferirIdentidade(item: Detalhe['item'], ref: z.infer<typeof identidadeItem>) {
  exigir(ref.id === undefined || chave(ref.id) === chave(item.id));
  exigir(ref.itemId === undefined || chave(ref.itemId) === chave(item.id));
  exigir(ref.productId == null || chave(ref.productId) === chave(item.productId));
}

function projetar(dados: z.infer<typeof captura>) {
  const itens = new Set<string>();
  const vendas = new Set<string>();
  const categorias = new Set<string>();
  const produtos = new Map<string, Record<string, unknown>>();
  const produtoDaOpcao = new Map<string, string>();
  const donos = new Map<string, string>();
  // Orçamento do leitor em memória, antes de multiplicar referências por contexto.
  let restantes = 50_000;
  // A evidência não é uma oferta. Mesmo após a releitura, nenhuma identidade
  // de produto de outro item ou complemento pode aproveitar o ID em disputa.
  const isoladas = dados.categorias.flatMap(c => c.divergencia ? [c.divergencia] : []);
  exigir(isoladas.length <= 1);
  const disputado = isoladas.length ? chave(isoladas[0].productId) : null;
  return dados.categorias.flatMap(({ categoria, detalhes, divergencia }) => {
    const categoriaId = idComparavel(categoria.id);
    exigir(!categorias.has(categoriaId));
    categorias.add(categoriaId);
    conferirEscopo(categoria, dados.origem, categoria.id);
    exigir(categoria.groupId === undefined || mesmoSegmento(categoria.groupId, dados.origem.groupId));
    exigir([categoria.itemCount, categoria.itemsCount].every(n => n == null || n === detalhes.length));
    // includeItems=false pode trazer uma lista vazia. Se houver itens, conferir por UUID, sem depender da ordem.
    const listadoPorId = categoria.items?.length ? indexar(categoria.items) : null;
    if (listadoPorId) exigir(categoria.items?.length === detalhes.length);
    if (divergencia) {
      conferirEscopo(divergencia, dados.origem, categoria.id);
      const [a, b] = divergencia.products;
      exigir(chave(a.id) === disputado && chave(b.id) === disputado);
      exigir(produtosPendentesDivergem(a, b, dados.origem.merchantId));
      exigir(detalhes.some(d => chave(d.item.id) === chave(divergencia.itemId)));
    }
    return detalhes.flatMap(d => {
      const { item } = d;
      conferirEscopo(d, dados.origem, categoria.id);
      exigir(d.groupId === undefined || mesmoSegmento(d.groupId, dados.origem.groupId));
      conferirIdentidade(item, d);
      exigir(item.itemId === undefined || chave(item.itemId) === chave(item.id));
      if (listadoPorId) {
        const listado = listadoPorId(item.id);
        conferirIdentidade(item, listado);
        exigir(!conflitoDeVenda(listado, item, dados.origem.merchantId));
        if (listado.item) {
          conferirIdentidade(item, listado.item);
          exigir(!conflitoDeVenda(listado.item, item, dados.origem.merchantId));
        }
      }
      exigir(mesmoSegmento(item.categoryId, categoriaId) && !itens.has(chave(item.id)));
      itens.add(chave(item.id));
      if (divergencia && chave(item.id) === chave(divergencia.itemId)) {
        const [canal] = item.contextModifiers;
        exigir(chave(item.productId) === disputado && item.name == null && item.contextModifiers.length === 1
          && canal.catalogContext === 'DEFAULT' && !vendas.has(chave(canal.itemContextId)));
        vendas.add(chave(canal.itemContextId));
        // Não apagar relações comerciais válidas do grafo para resolver o conflito.
        exigir(d.products.length === 1 && chave(d.products[0].id) === disputado && !d.options.length && !d.optionGroups.length);
        exigir([...divergencia.products, ...d.products].every(p => !p.optionGroups?.length));
        const visto = d.products[0];
        const imagem = (p: Produto) => imagemComparavel(p.imagePath, dados.origem.merchantId);
        exigir(divergencia.products.some(p => (['name', 'description', 'externalCode'] as const)
          .every(k => visto[k] == null || p[k] == null || visto[k] === p[k])
          && (visto.imagePath == null || p.imagePath == null || imagem(visto) === imagem(p))));
        return [];
      }
      for (const p of d.products) {
        exigir(chave(p.id) !== disputado);
        const id = chave(p.id);
        const normalizado = componenteComparavel('products', p, dados.origem.merchantId);
        exigir(!produtos.has(id) || isDeepStrictEqual(produtos.get(id), normalizado));
        produtos.set(id, normalizado);
      }
      for (const opcao of d.options) {
        // Grupos e contextos podem repetir a opção, mas o produto pertence à opção.
        const id = chave(opcao.id);
        const produtoId = chave(opcao.productId);
        exigir(!produtoDaOpcao.has(id) || produtoDaOpcao.get(id) === produtoId);
        produtoDaOpcao.set(id, produtoId);
        for (const ajuste of opcao.contextModifiers ?? []) {
          if (!ajuste.optionContextId) continue;
          const ref = chave(ajuste.optionContextId);
          const dono = chave(opcao.id) + ':' + ajuste.catalogContext;
          exigir(!donos.has(ref) || donos.get(ref) === dono);
          donos.set(ref, dono);
        }
      }
      const porContexto = 1 + d.optionGroups.reduce((n, g) => n + g.optionIds.length, 0);
      restantes -= porContexto * item.contextModifiers.length;
      exigir(restantes >= 0);
      const { principal, vinculadas } = relacionar(d);
      return item.contextModifiers.map(c => {
        exigir(!vendas.has(chave(c.itemContextId)));
        vendas.add(chave(c.itemContextId));
        return {
          categoriaId, categoria: categoria.name, statusCategoria: categoria.status,
          itemId: item.id, itemContextId: c.itemContextId, contexto: c.catalogContext,
          ...dadosDaVenda(item, principal, c),
          opcoes: vinculadas.map(({ g, o, p, porCanal, porcao }) => {
            const ajuste = porCanal.get(c.catalogContext);
            return {
              grupoId: g.id, grupo: g.name, statusGrupo: g.status, tipoGrupo: g.optionGroupType, ...porcao,
              opcaoId: o.id, opcaoContextoId: ajuste?.optionContextId ?? null,
              ...dadosDaVenda(o, p, ajuste),
            };
          }),
        };
      });
    });
  });
}

/**
 * O formato anterior não carrega o tenant. Só deve chegar da consulta
 * escopada do ERP. Não o convertemos em evidência de preço ou complemento.
 * A captura V2 fica no servidor. Entregar à tela apenas a projeção permitida.
 */
export function lerProjecaoCardapio(esperada: unknown, entrada: unknown) {
  const alvo = origem.safeParse(esperada);
  exigir(alvo.success);
  conferirRespostaCatalogTeste(entrada, alvo.data, mesmoSegmento);
  exigirCompleto(entrada);
  const anterior = esquemaInventario.safeParse(entrada);
  if (anterior.success) {
    exigir(anterior.data.catalogoId === alvo.data.catalogId && anterior.data.grupoId === alvo.data.groupId);
    return { versao: 1 as const, inventario: anterior.data };
  }
  const atual = captura.safeParse(entrada);
  exigir(atual.success && isDeepStrictEqual(atual.data.origem, alvo.data));
  exigir(!conflitoDeImagem(entrada, alvo.data.merchantId));
  return { versao: 2 as const, captura: atual.data, ofertas: projetar(atual.data) };
}
