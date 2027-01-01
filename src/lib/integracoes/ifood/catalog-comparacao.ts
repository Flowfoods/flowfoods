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

// Um UUID de pasta divergente impede usar a imagem. Ele não identifica
// o titular do catálogo. Não consultar o endereço nem alterar a chave.
function conflitoDaReferencia(valor: unknown, merchantId: string) {
  const oficial = separarImagemOficial(valor);
  const caminho = oficial?.caminho ?? valor;
  if (typeof caminho !== 'string' || caminho.length > 2048
    || (caminho && !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(caminho))
    || /(^|\/)\.{1,2}(\/|$)|\/\//.test(caminho)) return 'formato-imagem';
  if (oficial && !uuid.safeParse(oficial.pasta).success) return 'formato-imagem';
  const partes = caminho.split('/');
  const pastas = partes.length === 1 ? partes : partes.slice(0, -1);
  if (pastas.some(p => uuid.safeParse(p).success && !mesmoSegmento(p, merchantId))) return 'pasta-imagem';
  return null;
}

// Nas duas entradas o limite de profundidade já foi conferido pelo leitor.
// Inspecionar também campos que serão descartados pela projeção.
export function conflitoDeImagem(dados: unknown, merchantId: string): 'pasta-imagem' | 'formato-imagem' | null {
  if (!dados || typeof dados !== 'object') return null;
  if (objeto(dados) && dados.imagePath != null) {
    const conflito = conflitoDaReferencia(dados.imagePath, merchantId);
    if (conflito) return conflito;
  }
  for (const valor of Object.values(dados)) {
    if (!valor || typeof valor !== 'object') continue;
    const conflito = conflitoDeImagem(valor, merchantId);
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
