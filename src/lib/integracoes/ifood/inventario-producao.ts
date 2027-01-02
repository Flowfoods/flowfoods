import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { componenteComparavel, conflitoDeImagem, diagnosticoDeImagem, mesmoSegmento } from './catalog-comparacao';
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
  pendencia: z.enum(['PRODUTO_DIVERGENTE', 'CONTEXTO_AMBIGUO']).optional(),
}).refine(i => (i.produtoId !== null || i.nomeProduto === null)
  && (i.pendencia !== 'PRODUTO_DIVERGENTE' || i.produtoId === null)
  && (i.pendencia !== 'CONTEXTO_AMBIGUO' || i.itemContextoId === null));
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
type Campo = 'products' | 'items' | 'itemContextId';
type Observar = (campo: Campo | 'produtoDivergente') => void;

// Códigos internos fechados. Não incorporar o nome do canal, a chave recebida,
// IDs ou qualquer valor da loja no diagnóstico da listagem.
export const conflitoDaListagem = z.strictObject({
  campo: z.enum(['products', 'optionGroups', 'options', 'items', 'id', 'itemId', 'itemContextId',
    'productId', 'name', 'status', 'externalCode', 'price', 'value', 'originalValue', 'index', 'description',
    'min', 'max', 'type', 'optionGroupType', 'optionContextId', 'parentOptionId', 'imagePath', 'optionIds']),
  conflito: z.enum(['item', 'canal', 'produto', 'componente-repetido', 'sem-pendencia-compativel',
    'produto-em-uso', 'segunda-divergencia', 'numero-de-copias', 'numero-de-vendas', 'venda-pendente', 'produto-em-opcao',
    'divergencia-nao-persistivel', 'lista-detalhe']),
});
type Conflito = z.infer<typeof conflitoDaListagem>;

// Códigos fechados para o recibo privado V2. O caminho e os identificadores
// recebidos nunca fazem parte do diagnóstico.
export const conflitoDeOrigem = z.union([
  z.strictObject({
    campo: z.enum(['parceiroId', 'lojaId', 'marcaId', 'moduloId', 'merchantId', 'merchant', 'catalogId', 'groupId', 'categoryId', 'itemId']),
    conflito: z.literal('escopo'),
  }),
  // Recibos anteriores não informavam a posição nem a causa específica.
  z.strictObject({ campo: z.literal('imagePath'), conflito: z.enum(['formato-imagem', 'pasta-imagem']) }),
  diagnosticoDeImagem,
]);
type Origem = z.infer<typeof conflitoDeOrigem>;

export class ErroInventario extends ErroContratoCatalog {
  constructor(public readonly regra: Regra, public readonly campo?: Campo, public readonly diagnostico?: Conflito | Origem) {
    super('ESQUEMA', 'Inventário de catálogo não confirmado.');
    this.name = 'ErroInventario';
  }
}

function exigir(ok: unknown, regra: Regra, campo?: Campo): asserts ok {
  if (!ok) throw new ErroInventario(regra, campo);
}

export function exigirEscopo(ok: unknown, campo: Exclude<Origem['campo'], 'imagePath'>): asserts ok {
  if (!ok) throw new ErroInventario('origem', undefined, { campo, conflito: 'escopo' });
}

export function exigirConcordancia(ok: unknown, campo: Conflito['campo'], conflito: Conflito['conflito']): asserts ok {
  if (!ok) throw new ErroInventario('contradicao', undefined, { campo, conflito });
}

// Conferir a resposta antes de remover os campos fora da projeção, inclusive em
// opções e produtos que não sejam o produto principal.
function conferir(dados: unknown, merchantId: string, catalogId?: string, categoryId?: string) {
  conferirRespostaCatalogTeste(dados);
  exigirCompleto(dados);
  function visitar(v: unknown) {
    if (!v || typeof v !== 'object') return;
    const r = v as Record<string, unknown>;
    if (r.merchantId !== undefined) exigirEscopo(uuid.parse(r.merchantId) === merchantId, 'merchantId');
    if (r.merchant !== undefined) exigirEscopo(z.object({ id: uuid }).parse(r.merchant).id === merchantId, 'merchant');
    if (catalogId && r.catalogId !== undefined) exigirEscopo(segmento.parse(r.catalogId) === catalogId, 'catalogId');
    if (categoryId && r.categoryId !== undefined) exigirEscopo(segmento.parse(r.categoryId) === categoryId, 'categoryId');
    exigir(!r.errorType && !r.error_type && !r.failed, 'estrutura');
    for (const parte of Object.values(r)) visitar(parte);
  }
  visitar(dados);
}

// Avaliar a foto da resposta inteira só após confirmar o escopo da rota
// e antes de prosseguir para outro recurso. A leitura V1 não importa fotos.
function conferirImagens(dados: unknown, merchantId: string, estrutura: 'lista' | 'linha' | 'flat' | 'outro' = 'outro') {
  const diagnostico = conflitoDeImagem(dados, merchantId, estrutura);
  if (diagnostico) throw new ErroInventario('origem', undefined, diagnostico);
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
  return { catalogId: escolhido.catalogId, grupoId: escolhido.groupId ?? null, contextos: padroes[0].context };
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
// Manter os demais campos apenas em memória para detectar divergências de SKU
// e composição entre cópias. A projeção persistida continua fechada.
const produto = z.looseObject({ id: uuid, name: z.string().nullish() });
const campos = z.object({
  id: uuid.optional(), itemId: uuid.optional(), categoryId: segmento.optional(), productId: uuid.nullish(),
  name: z.string().nullish(), status: statusCatalog.optional(), externalCode: z.string().nullish(),
  contextModifiers: z.array(contexto).nullish(),
});
const linha = campos.extend({ item: campos.optional(), products: z.array(produto).nullish() });
const identidade = campos.pick({ id: true, itemId: true });
const itensDeclarados = z.array(identidade.extend({ item: identidade.optional() }));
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
function unico<T>(valores: (T | null | undefined)[], campo: Conflito['campo'], origem: 'item' | 'canal' | 'produto') {
  const validos = new Set(valores.filter((v): v is T => v != null));
  exigirConcordancia(validos.size <= 1, campo, origem);
  return [...validos][0] ?? null;
}

// Conferir divergências antes de descartar um texto impróprio. Um código de
// canal inválido não autoriza atribuir ao canal um código diferente da raiz.
function unicoTexto(valores: (string | null | undefined)[], campo: 'name' | 'externalCode', origem: 'item' | 'canal' | 'produto') {
  return unico(valores.map(v => v == null ? null : texto.safeParse(v).data ?? v), campo, origem);
}

const textoOpcional = (valor: string | null) => texto.safeParse(valor).data ?? null;

// Os registros do lote só detectam conflitos. Não são uma fonte auxiliar
// para atribuir um produto que faltou na categoria ou no detalhe de uma venda.
type Lote = {
  observar: Observar;
  lojaDetalhada?: string;
  donos: Map<string, string>;
  declaracoes: Map<string, Map<string, unknown>>;
  divergentes: Set<string>;
  referencias: Map<string, string>;
  contextosAmbiguos: Set<string>;
};

function indexar(produtos: Produto[] | null | undefined, lote: Lote) {
  const indice = new Map<string, Produto>();
  const comparar = (p: Produto) => lote.lojaDetalhada ? componenteComparavel('products', p, lote.lojaDetalhada) : p;
  for (const p of produtos ?? []) {
    const equivalente = comparar(p);
    const declarados = lote.declaracoes.get(p.id) ?? new Map<string, unknown>();
    for (const [campo, valor] of Object.entries(equivalente)) {
      if (valor == null) continue;
      if (!declarados.has(campo)) declarados.set(campo, valor);
      else if (!isDeepStrictEqual(declarados.get(campo), valor)) lote.divergentes.add(p.id);
    }
    lote.declaracoes.set(p.id, declarados);
    const anterior = indice.get(p.id);
    if (!anterior) indice.set(p.id, p);
    else {
      if (!isDeepStrictEqual(comparar(anterior), equivalente)) lote.divergentes.add(p.id);
      lote.observar('products');
    }
  }
  return indice;
}

// Cada canal pode sobrescrever apenas parte dos campos da raiz. A listagem e
// o detalhe precisam concordar dentro de cada camada, mesmo nos campos herdados.
function canalPadrao(partes: Campos[], itemId: string, lote: Lote) {
  const modificadores = partes.flatMap(p => {
    const lista = p.contextModifiers ?? [];
    exigir(unicos(lista.map(c => c.catalogContext)), 'contexto');
    return lista;
  });
  const canais = [...new Set(modificadores.map(c => c.catalogContext))].map(canal => {
    const registros = modificadores.filter(c => c.catalogContext === canal);
    return {
      canal, id: unico(registros.map(c => c.itemContextId), 'itemContextId', 'canal'),
      status: unico(registros.map(c => c.status), 'status', 'canal'),
      codigo: unicoTexto(registros.map(c => c.externalCode), 'externalCode', 'canal'),
    };
  });
  const padrao = canais.find(c => c.canal === 'DEFAULT');
  const porId = new Map<string, string[]>();
  for (const canal of canais) {
    if (!canal.id) continue;
    const nomes = porId.get(canal.id) ?? [];
    nomes.push(canal.canal);
    porId.set(canal.id, nomes);
  }
  for (const [id, nomes] of porId) {
    // Nem mesmo um contexto omitido da prévia pode reaparecer como
    // identidade de outra oferta, independentemente da ordem de leitura.
    const dono = lote.donos.get(id);
    exigir(!dono || dono === itemId, 'repeticao', 'itemContextId');
    lote.donos.set(id, itemId);
    if (nomes.length < 2) continue;
    // Só é compartilhado se observado simultaneamente no mesmo item. Se
    // listagem e detalhe atribuem o mesmo ID a canais diferentes, recusar.
    for (const parte of partes) {
      const presentes = parte.contextModifiers?.filter(c => c.itemContextId === id) ?? [];
      exigir(!presentes.length || presentes.length === nomes.length, 'contradicao', 'itemContextId');
    }
    lote.observar('itemContextId');
    // Suspender a comparação de toda a oferta, inclusive se a ambiguidade
    // ocorrer entre canais secundários. Os outros campos continuam do DEFAULT.
    if (padrao) padrao.id = null;
    lote.contextosAmbiguos.add(itemId);
  }
  return padrao;
}

function identificarVenda(partes: Campos[]) {
  const id = unico(partes.map(p => p.id), 'id', 'item');
  exigir(id, 'estrutura');
  exigirConcordancia(partes.every(p => !p.itemId || p.itemId === id), 'itemId', 'item');
  return id;
}

function projetar(linhas: Linha[], produtos: Map<string, Produto>, lote: Lote) {
  const partes: Campos[] = linhas.flatMap(l => l.item ? [l, l.item] : [l]);
  const id = identificarVenda(partes);
  const padrao = canalPadrao(partes, id, lote);
  const referencia = unico(partes.map(p => p.productId), 'productId', 'item');
  if (referencia) lote.referencias.set(id, referencia);
  const indices = [produtos, ...linhas.map(l => indexar(l.products, lote))];
  const principal = referencia ? indices.flatMap(m => m.get(referencia) ?? []) : [];
  const status = unico(partes.map(p => p.status), 'status', 'item');
  const codigoBase = unicoTexto(partes.map(p => p.externalCode), 'externalCode', 'item');
  return {
    id, nome: textoOpcional(unicoTexto(partes.map(p => p.name), 'name', 'item')),
    produtoId: principal.length ? referencia : null,
    nomeProduto: referencia && lote.divergentes.has(referencia)
      ? null : textoOpcional(unicoTexto(principal.map(p => p.name), 'name', 'produto')),
    codigoExterno: textoOpcional(padrao?.codigo ?? codigoBase),
    itemContextoId: padrao?.id ?? null,
    status: padrao?.status ?? status,
  };
}

// O coletor detalhado acompanha a MESMA varredura. A leitura legada continua
// pedindo o flat apenas para resolver lacunas de identidade da venda.
type Detalhar = (entrada: {
  catalogo: ReturnType<typeof selecionarCatalogo>;
  categoria: z.infer<typeof categoriaListada>;
  original: unknown;
  listagem: unknown;
}) => { iniciarItem?(): void; item(listado: unknown, detalhe: unknown): void; concluir(): void };

/** A autorização, o prazo e o transporte pertencem ao chamador. Cada rota é lida uma única vez. */
export async function lerInventario(
  merchantId: string, ler: (caminho: string) => Promise<unknown>, observar: Observar = () => {},
  detalhar?: Detalhar,
): Promise<Inventario> {
  merchantId = uuid.parse(merchantId);
  const base = '/catalog/v2.0/merchants/' + merchantId;
  const catalogos = await ler(base + '/catalogs');
  const catalogo = selecionarCatalogo(merchantId, catalogos);
  if (detalhar) conferirImagens(catalogos, merchantId);
  const { catalogId, grupoId } = catalogo;
  const origem = { merchantId, catalogId };
  const dados = await ler(chamadaDaListagemCategoriasCatalog(origem).caminho + '?includeItems=false');
  conferir(dados, merchantId, catalogId);
  exigir(Array.isArray(dados), 'estrutura');
  const categorias = z.array(categoriaListada).parse(dados);
  exigir(categorias.length > 0, 'cobertura');
  exigir(categorias.length <= 398, 'limite');
  exigir(unicos(categorias.map(c => c.id)), 'repeticao');
  exigirEscopo(categorias.every(c => !c.categoryId || c.categoryId === c.id), 'categoryId');
  // Aplicar na etapa de categorias o mesmo recorte exigido na releitura V2.
  // groupId de opção não representa o grupo do catálogo.
  if (detalhar) {
    for (const [posicao, categoria] of dados.entries()) {
      // O conjunto admite várias categorias, mas cada ramo e suas extensões
      // pertencem à categoria declarada. Recusar antes da primeira lista.
      conferir(categoria, merchantId, catalogId, categorias[posicao].id);
      const grupo: unknown = categoria.groupId;
      exigirEscopo(grupo === undefined || mesmoSegmento(grupo, grupoId), 'groupId');
      if (categoria.items != null) {
        for (const declarado of itensDeclarados.parse(categoria.items)) {
          identificarVenda(declarado.item ? [declarado, declarado.item] : [declarado]);
        }
      }
    }
    conferirImagens(dados, merchantId);
  }
  const saida: Inventario['categorias'] = [];
  const vistos = new Set<string>();
  const lote: Lote = {
    observar, lojaDetalhada: detalhar ? merchantId : undefined, donos: new Map(), declaracoes: new Map(),
    divergentes: new Set(), referencias: new Map(), contextosAmbiguos: new Set(),
  };
  let detalhes = 400 - 2 - categorias.length;
  for (const [posicao, c] of categorias.entries()) {
    const { id } = c;
    const resposta = await ler(base + '/categories/' + id + '/items');
    conferir(resposta, merchantId, catalogId, id);
    const lista = Array.isArray(resposta) ? { items: z.array(linha).parse(resposta), products: [] }
      : envelope.parse(resposta);
    if (detalhar) {
      // Considerar também as linhas posteriores, antes de solicitar o primeiro flat.
      for (const l of lista.items) identificarVenda(l.item ? [l, l.item] : [l]);
      conferirImagens(resposta, merchantId, Array.isArray(resposta) ? 'linha' : 'lista');
    }
    const registrar = detalhar?.({ catalogo, categoria: c, original: dados[posicao], listagem: resposta });
    const produtos = indexar(lista.products, lote);
    const originais = Array.isArray(resposta) ? resposta : (resposta as { items: unknown[] }).items;
    const originaisPorId = new Map<string, unknown>();
    const itens: Inventario['categorias'][number]['itens'] = [];
    for (const [n, l] of lista.items.entries()) {
      // A próxima linha pertence à listagem, mesmo quando o último GET
      // buscou o detalhe do item anterior.
      registrar?.iniciarItem?.();
      let item = projetar([l], produtos, lote);
      if (originaisPorId.has(item.id)) {
        // Comparar a linha inteira antes de descartar preço, composição e
        // outros campos. Nunca fazer uma segunda leitura do mesmo detalhe.
        exigir(isDeepStrictEqual(originaisPorId.get(item.id), originais[n]), 'contradicao', 'items');
        observar('items');
        continue;
      }
      exigir(!vistos.has(item.id), 'repeticao', 'items');
      originaisPorId.set(item.id, originais[n]);
      vistos.add(item.id);
      if (registrar || !item.status || !item.produtoId || !(l.item ?? l).categoryId) {
        exigir(detalhes-- > 0, 'limite');
        const flat = await ler(base + '/items/' + item.id + '/flat');
        conferir(flat, merchantId, catalogId, id);
        const raiz = z.record(z.string(), z.unknown()).parse(flat);
        if (detalhar) exigirEscopo(raiz.groupId === undefined || mesmoSegmento(raiz.groupId, grupoId), 'groupId');
        exigir(raiz.items === undefined && raiz.data === undefined && raiz.results === undefined, 'estrutura');
        const detalhe = linha.parse(flat);
        const venda = detalhe.item ?? detalhe;
        exigirEscopo(venda.id === item.id, 'itemId');
        exigirEscopo(venda.categoryId === id, 'categoryId');
        if (detalhar) {
          exigirEscopo([detalhe.id, detalhe.itemId, venda.itemId].every(v => v === undefined || v === item.id), 'itemId');
          conferirImagens(flat, merchantId, 'flat');
        }
        item = projetar([l, detalhe], produtos, lote);
        registrar?.item(originais[n], flat);
      }
      itens.push(itemProjetado.parse(item));
    }
    exigir([c.itemsCount, c.itemCount].every(q => q == null || q === itens.length), 'cobertura', 'items');
    // includeItems=false pode devolver uma coleção vazia por padrão. Se vierem IDs,
    // todos devem corresponder à listagem independente, sem confiar na ordem.
    if (c.items?.length) {
      const declarados = new Set(c.items.map(i => i.id));
      exigir(declarados.size === c.items.length && declarados.size === itens.length
        && itens.every(i => declarados.has(i.id)), 'cobertura');
    }
    registrar?.concluir();
    saida.push({ id, nome: c.name, status: c.status, itens });
  }
  exigir(vistos.size > 0, 'cobertura');
  // A última categoria pode invalidar um produto da primeira. Isolar todas
  // as vendas afetadas só depois de conferir cobertura e identidade do lote.
  // O ID em disputa permanece apenas em memória e não chega ao navegador.
  const isolados = new Set<string>();
  for (const categoria of saida) {
    for (const venda of categoria.itens) {
      const produtoId = lote.referencias.get(venda.id);
      if (produtoId && lote.divergentes.has(produtoId)) {
        venda.produtoId = null;
        venda.nomeProduto = null;
        venda.pendencia = 'PRODUTO_DIVERGENTE';
        if (!isolados.has(produtoId)) {
          isolados.add(produtoId);
          observar('produtoDivergente');
        }
      } else if (lote.contextosAmbiguos.has(venda.id)) {
        venda.pendencia = 'CONTEXTO_AMBIGUO';
      }
    }
  }
  return esquemaInventario.parse({ catalogoId: catalogId, grupoId, categorias: saida });
}
