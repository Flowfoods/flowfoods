import { z } from 'zod';

const uuid = z.guid();
const objeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Somente UUIDs admitem variação de caixa. Códigos, nomes e identificadores
// opacos continuam literais, assim como as chaves e os dados não mapeados.
export function idComparavel(id: string) {
  return uuid.safeParse(id).success ? id.toLowerCase() : id;
}

export function mesmoSegmento(a: unknown, b: string | null) {
  return a === b || (typeof a === 'string' && b !== null && idComparavel(a) === idComparavel(b));
}

// Só separa os componentes da URL canônica. A pasta ainda precisa ser
// conferida com o merchant, sem resolver URL nem fazer download.
export function separarImagemOficial(valor: unknown) {
  const prefixo = 'https://static-images.ifood.com.br/pratos/';
  if (typeof valor !== 'string' || !valor.startsWith(prefixo)) return null;
  const caminho = valor.slice(prefixo.length);
  const partes = caminho.split('/');
  if (partes.length !== 2 || !/^[a-z0-9][a-z0-9_-]*\.(?:jpe?g|png)$/i.test(partes[1])) return null;
  return { pasta: partes[0], caminho };
}

export function imagemComparavel(valor: unknown, merchantId: string) {
  const imagem = separarImagemOficial(valor);
  // A caixa de um UUID não muda o titular. Já a chave do arquivo é literal,
  // inclusive a pasta. Não reescrever a referência devolvida pelo provedor.
  return imagem && mesmoSegmento(imagem.pasta, merchantId) ? imagem.caminho : valor;
}

// O diagnóstico só descreve a posição estrutural e a primeira causa de
// recusa. Um UUID de pasta não comprova o titular da imagem nem do catálogo.
const posicaoImagem = z.enum(['produto', 'extensao', 'outro']);
// GetCategoryItemsDto e FullItemDto usam ProductDto. O limite é do
// campo recebido inteiro, antes de separar a URL para comparar a origem.
// Não se aplica a GetItemDto nem a campos de extensão.
export const imagemDeProduto = z.string().max(120).nullish();
export const diagnosticoDeImagem = z.union([
  z.strictObject({
    campo: z.literal('imagePath'), posicaoImagem, conflito: z.literal('pasta-imagem'),
    causaImagem: z.enum(['pasta-inicial', 'pasta-intermediaria']),
  }),
  z.strictObject({
    campo: z.literal('imagePath'), posicaoImagem, conflito: z.literal('formato-imagem'),
    causaImagem: z.enum(['uuid-isolado', 'formato', 'caminho']),
  }),
]);

function conflitoDaReferencia(valor: unknown, merchantId: string) {
  const oficial = separarImagemOficial(valor);
  const caminho = oficial?.caminho ?? valor;
  if (typeof caminho !== 'string' || caminho.length > 2048
    || (oficial && !uuid.safeParse(oficial.pasta).success)) return 'formato';
  if ((caminho && !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(caminho))
    || /(^|\/)\.{1,2}(\/|$)|\/\//.test(caminho)) return 'caminho';
  const partes = caminho.split('/');
  const divergente = (p: string) => uuid.safeParse(p).success && !mesmoSegmento(p, merchantId);
  if (partes.length === 1) return divergente(caminho) ? 'uuid-isolado' : null;
  const indice = partes.slice(0, -1).findIndex(divergente);
  if (indice >= 0) return indice === 0 ? 'pasta-inicial' : 'pasta-intermediaria';
  return null;
}

type NoImagem = 'lista' | 'flat' | 'linha' | 'produto-aninhado' | z.infer<typeof posicaoImagem>;

// Só a lista e as linhas já analisadas pelo esquema de inventário têm
// products[] validado. Um campo com esse nome numa extensão não o simula.
function filhoImagem(no: NoImagem, chave: string, valor: object): NoImagem {
  // ProductDto só declara imagePath no próprio produto. Nem peso nem
  // relações de grupos de opções possuem um campo de imagem no contrato.
  if (no === 'extensao' || no === 'produto' || no === 'produto-aninhado') return 'extensao';
  if (Array.isArray(valor)) {
    if ((no === 'lista' || no === 'flat') && chave === 'products') return 'produto';
    // Uma linha da lista também pode trazer cópia local de products[].
    // Mantém o diagnóstico e a guarda de origem, sem presumir ProductDto.
    if (no === 'linha' && chave === 'products') return 'produto-aninhado';
    if (no === 'lista' && chave === 'items') return 'linha';
    if (['items', 'options', 'optionGroups', 'contextModifiers'].includes(chave)) return 'outro';
  }
  return chave === 'item' ? 'outro' : 'extensao';
}

// O leitor já limitou a profundidade. A classificação nunca seleciona ou
// descarta ramos: inclusive na releitura, qualquer referência pode bloquear.
export function conflitoDeImagem(dados: unknown, merchantId: string, no: NoImagem = 'outro'): z.infer<typeof diagnosticoDeImagem> | null {
  if (!dados || typeof dados !== 'object') return null;
  if (objeto(dados) && dados.imagePath != null) {
    const causaImagem = conflitoDaReferencia(dados.imagePath, merchantId);
    const posicaoImagem = no === 'produto' || no === 'produto-aninhado' ? 'produto' : no === 'extensao' ? no : 'outro';
    if (causaImagem === 'pasta-inicial' || causaImagem === 'pasta-intermediaria') {
      return { campo: 'imagePath', conflito: 'pasta-imagem', posicaoImagem, causaImagem };
    }
    if (causaImagem) return { campo: 'imagePath', conflito: 'formato-imagem', posicaoImagem, causaImagem };
    if (no === 'produto' && !imagemDeProduto.safeParse(dados.imagePath).success) {
      return { campo: 'imagePath', conflito: 'formato-imagem', posicaoImagem, causaImagem: 'formato' };
    }
  }
  for (const [chave, valor] of Object.entries(dados)) {
    if (!valor || typeof valor !== 'object') continue;
    const conflito = conflitoDeImagem(valor, merchantId, Array.isArray(dados) ? no : filhoImagem(no, chave, valor));
    if (conflito) return conflito;
  }
  return null;
}

type Colecao = 'products' | 'optionGroups' | 'options';

// A pendência só pode envolver um produto sem relações. Estes são os
// atributos comerciais que sobrevivem à gravação e são conferidos no flat.
// Campos de extensão ou duas grafias da mesma foto não provam divergência.
export function produtosPendentesDivergem(a: Record<string, unknown>, b: Record<string, unknown>, merchantId: string) {
  return (['name', 'description', 'externalCode'] as const).some(k => (a[k] ?? null) !== (b[k] ?? null))
    || imagemComparavel(a.imagePath ?? null, merchantId) !== imagemComparavel(b.imagePath ?? null, merchantId);
}

function normalizarIds(obj: Record<string, unknown>, campos: string[]) {
  const copia = { ...obj };
  for (const k of campos) {
    const valor = obj[k];
    if (typeof valor === 'string') copia[k] = idComparavel(valor);
  }
  return copia;
}

function ordenarPor(lista: unknown[], campo: 'id' | 'catalogContext') {
  const chaves = new Set<string>();
  const entradas = [];
  for (const v of lista) {
    if (!objeto(v)) return lista;
    const o = campo === 'id' ? normalizarIds(v, ['id'])
      : normalizarIds(v, ['itemContextId', 'optionContextId', 'parentOptionId']);
    const chave = o[campo];
    if (typeof chave !== 'string' || !chave || chaves.has(chave)
        || (campo === 'id' && !uuid.safeParse(chave).success)) return lista;
    chaves.add(chave);
    entradas.push({ chave, o });
  }
  return entradas.sort((a, b) => a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0).map(e => e.o);
}

/** Cópia transitória para comparação de componentes do mesmo tipo. O flat
 * original é a evidência. Nunca mesclar declarações, remover uma repetição,
 * completar dados ou trocar nulo por ausente. Manter os índices de exibição. */
export function componenteComparavel<T extends { id: string }>(tipo: Colecao, v: T, merchantId: string) {
  const o = normalizarIds(v, tipo === 'options' ? ['id', 'productId'] : ['id']);
  if (tipo === 'products') {
    if (typeof o.imagePath === 'string') o.imagePath = imagemComparavel(o.imagePath, merchantId);
    if (Array.isArray(o.optionGroups)) o.optionGroups = ordenarPor(o.optionGroups, 'id');
  }
  if (tipo === 'optionGroups' && Array.isArray(o.optionIds) && o.optionIds.every(x => uuid.safeParse(x).success)) {
    const ids = o.optionIds.map(idComparavel);
    if (new Set(ids).size === ids.length) o.optionIds = ids.sort();
  }
  if (tipo === 'options' && Array.isArray(o.contextModifiers)) {
    o.contextModifiers = ordenarPor(o.contextModifiers, 'catalogContext');
  }
  return o;
}

// Campos da mesma venda, seja ela declarada pela categoria, pela listagem
// de itens ou no detalhe. O retorno identifica a regra, nunca o valor.
const registro = z.record(z.string(), z.unknown());
const modificadores = z.array(z.looseObject({ catalogContext: z.string() })).nullish();
const ids = z.array(uuid.toLowerCase());

function conflitoDeCampos(lista: Record<string, unknown>, detalhe: Record<string, unknown>, merchantId: string) {
  for (const k of ['status', 'externalCode', 'name', 'description', 'min', 'max', 'type', 'optionGroupType', 'index'] as const) {
    if (lista[k] != null && lista[k] !== detalhe[k]) return k;
  }
  for (const k of ['productId', 'itemContextId', 'optionContextId', 'parentOptionId'] as const) {
    if (lista[k] != null) {
      const outro = uuid.safeParse(detalhe[k]);
      if (!outro.success || uuid.parse(lista[k]).toLowerCase() !== outro.data.toLowerCase()) return k;
    }
  }
  if (lista.imagePath != null && imagemComparavel(lista.imagePath, merchantId) !== imagemComparavel(detalhe.imagePath, merchantId)) {
    return 'imagePath';
  }
  // O modificador com preço nulo não pode ser substituído por herança da raiz.
  if (lista.price === null && detalhe.price !== null) return 'price';
  if (lista.price != null) {
    const preco = registro.parse(lista.price);
    const outro = registro.safeParse(detalhe.price);
    if (!outro.success) return 'price';
    for (const k of ['value', 'originalValue'] as const) {
      if (preco[k] !== undefined && preco[k] !== outro.data[k]) return k;
    }
  }
  if (lista.optionIds != null) {
    const a = ids.parse(lista.optionIds).sort();
    const b = ids.parse(detalhe.optionIds).sort();
    if (a.length !== b.length || a.some((v, i) => v !== b[i])) return 'optionIds';
  }
  return null;
}

export function conflitoDeVenda(lista: Record<string, unknown>, detalhe: Record<string, unknown>, merchantId: string) {
  const campo = conflitoDeCampos(lista, detalhe, merchantId);
  if (campo) return campo;
  const canais = modificadores.parse(lista.contextModifiers) ?? [];
  if (!canais.length) return null;
  const porCanal = new Map(modificadores.parse(detalhe.contextModifiers)?.map(c => [c.catalogContext, c]));
  if (new Set(canais.map(c => c.catalogContext)).size !== canais.length) return 'contextModifiers';
  for (const canal of canais) {
    const outro = porCanal.get(canal.catalogContext);
    if (!outro) return 'contextModifiers';
    const conflito = conflitoDeCampos(canal, outro, merchantId);
    if (conflito) return conflito;
  }
  return null;
}
