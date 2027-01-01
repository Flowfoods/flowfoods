import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { componenteComparavel, conflitoDeVenda, imagemComparavel, mesmoSegmento, produtosPendentesDivergem, separarImagemOficial } from './catalog-comparacao';
import { segmentoCatalog } from './catalog-listagem';
import { lerProjecaoCardapio } from './catalog-projecao-cardapio';
import { ErroInventario, esquemaInventario, exigirConcordancia, exigirEscopo, lerInventario, type Inventario } from './inventario-producao';

const segmento = segmentoCatalog.pipe(z.string().max(128));
const destino = z.object({
  parceiroId: segmento, lojaId: segmento, marcaId: segmento.nullable(),
  moduloId: segmento, merchantId: z.guid().toLowerCase(),
});
const uuid = z.guid().toLowerCase();
const registro = z.record(z.string(), z.unknown());
const colecoes = ['products', 'optionGroups', 'options'] as const;
const entidades = z.array(z.looseObject({ id: uuid })).nullish();
const componentes = z.object({ products: entidades, optionGroups: entidades, options: entidades });

// A projeção por rota pode omitir extensões. Conferir toda a resposta antes
// de eliminar qualquer campo e antes de solicitar o próximo recurso.
function conferirRecorte(v: unknown, alvo: z.infer<typeof destino>, nivel = 0) {
  exigir(nivel < 16, 'limite');
  if (!v || typeof v !== 'object') return;
  const r = v as Record<string, unknown>;
  for (const k of ['parceiroId', 'lojaId', 'marcaId', 'moduloId'] as const) {
    exigirEscopo(r[k] === undefined || r[k] === alvo[k], k);
  }
  if (r.index != null) exigir(typeof r.index === 'number' && Number.isFinite(r.index), 'estrutura');
  if (r.imagePath != null) {
    const caminho = imagemComparavel(r.imagePath, alvo.merchantId);
    // Caminhos comerciais não devem transportar tokens, consultas ou fragmentos.
    if (typeof caminho !== 'string' || (caminho && !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(caminho))
        || /(^|\/)\.{1,2}(\/|$)|\/\//.test(caminho)) {
      // Uma URL canônica de outra loja não foi convertida em caminho relativo.
      // Identificar a pasta apenas na recusa, mantendo o confronto literal.
      const pasta = uuid.safeParse(separarImagemOficial(r.imagePath)?.pasta);
      const conflito = pasta.success && pasta.data !== alvo.merchantId ? 'pasta-imagem' : 'formato-imagem';
      throw new ErroInventario('origem', undefined, { campo: 'imagePath', conflito });
    }
    const partes = caminho.split('/');
    for (const segmento of partes.length === 1 ? partes : partes.slice(0, -1)) {
      const pasta = uuid.safeParse(segmento);
      if (pasta.success && pasta.data !== alvo.merchantId) {
        throw new ErroInventario('origem', undefined, { campo: 'imagePath', conflito: 'pasta-imagem' });
      }
    }
  }
  for (const filho of Object.values(r)) {
    if (filho && typeof filho === 'object') conferirRecorte(filho, alvo, nivel + 1);
  }
}

function exigir(ok: unknown, regra: ErroInventario['regra'] = 'contradicao'): asserts ok {
  if (!ok) throw new ErroInventario(regra);
}

function conferirVenda(lista: Record<string, unknown>, detalhe: Record<string, unknown>, merchantId: string) {
  const conflito = conflitoDeVenda(lista, detalhe, merchantId);
  if (conflito === 'contextModifiers') throw new ErroInventario('contexto');
  if (conflito) exigirConcordancia(false, conflito, 'lista-detalhe');
}

// Grupos, produtos e opções podem aparecer em mais de um flat. Compare por
// identidade, sem usar posição nem atribuir uma opção ao primeiro produto.
function compararComponentes(listagem: unknown, merchantId: string, aoDivergir?: (id: string) => void) {
  let isolado: string | undefined;
  const lote = componentes.parse(Array.isArray(listagem) ? {} : listagem);
  const indices = colecoes.flatMap(campo => {
    const informados = lote[campo];
    if (!informados?.length) return [];
    const porId = new Map<string, (typeof informados)[number]>();
    const comparar = (v: (typeof informados)[number]) => componenteComparavel(campo, v, merchantId);
    for (const entidade of informados) {
      const anterior = porId.get(entidade.id);
      if (anterior && !isDeepStrictEqual(comparar(anterior), comparar(entidade))) {
        exigirConcordancia(campo === 'products' && aoDivergir && !isolado, campo, 'componente-repetido');
        isolado = entidade.id;
        aoDivergir(isolado);
      }
      porId.set(entidade.id, entidade);
    }
    return [{ campo, porId, vistos: new Set<string>() }];
  });
  return {
    item(detalhe: unknown) {
      if (!indices.length) return;
      const linha = componentes.extend({ item: z.object({ productId: uuid }) }).parse(detalhe);
      // A projeção validou a unicidade e a concordância dos limites de cada vínculo
      // com o grupo. Considerar apenas o produto principal deste flat.
      const produto = linha.products?.find(p => p.id === linha.item.productId);
      const refs = entidades.parse(produto?.optionGroups);
      const relacoes = new Map(refs?.map(ref => [ref.id, ref]));
      for (const { campo, porId, vistos } of indices) {
        for (const entidade of linha[campo] ?? []) {
          const declarada = porId.get(entidade.id);
          exigir(declarada, 'cobertura');
          const ref = campo === 'optionGroups' ? relacoes.get(entidade.id) : undefined;
          const efetiva = ref ? { ...entidade, min: ref.min ?? entidade.min, max: ref.max ?? entidade.max } : entidade;
          if (campo !== 'products' || isolado !== entidade.id) {
            conferirVenda(declarada, efetiva, merchantId);
            if (campo === 'products' && declarada.optionGroups != null) {
              const lista = componenteComparavel('products', declarada, merchantId);
              const atual = componenteComparavel('products', entidade, merchantId);
              exigirConcordancia(isDeepStrictEqual(lista.optionGroups, atual.optionGroups), 'optionGroups', 'lista-detalhe');
            }
          }
          vistos.add(entidade.id);
        }
      }
    },
    concluir() {
      for (const { porId, vistos } of indices) exigir(vistos.size === porId.size, 'cobertura');
    },
  };
}

type Projecao = Extract<ReturnType<typeof lerProjecaoCardapio>, { versao: 2 }>;
type Divergencia = { itemId: string; productId: string; products: unknown[] };

function pendenciaAnterior(anterior: Inventario | null | undefined, catalogoId: string, grupoId: string | null, categoriaId: string) {
  if (!anterior || anterior.catalogoId !== catalogoId || anterior.grupoId !== grupoId) return null;
  const pendentes = anterior.categorias.flatMap(c => c.itens.filter(i => i.pendencia).map(i => ({ i, c })));
  if (pendentes.length !== 1 || pendentes[0].c.id !== categoriaId) return null;
  const { i } = pendentes[0];
  return i.pendencia === 'PRODUTO_DIVERGENTE' && !i.nome && !i.nomeProduto && !i.produtoId && i.itemContextoId ? i : null;
}

// Exigir prova cruzada de que a duplicidade da listagem afeta unicamente
// a venda já pendente. Não identificar a venda pelo nome ou pela posição.
function isolar(anterior: Inventario | null | undefined, escopo: Projecao['captura']['origem'],
  categoriaId: string, listagem: unknown, productId: string): Divergencia {
  const pendente = pendenciaAnterior(anterior, escopo.catalogId, escopo.groupId, categoriaId);
  exigirConcordancia(pendente && anterior, 'products', 'sem-pendencia-compativel');
  exigirConcordancia(!anterior.categorias.some(c => c.itens.some(i => i.produtoId === productId)), 'products', 'produto-em-uso');
  const lista = componentes.extend({ items: z.array(z.looseObject({ id: uuid, productId: uuid })) }).parse(listagem);
  const copias = lista.products?.filter(p => p.id === productId);
  const vendas = lista.items.filter(i => i.productId === productId);
  exigirConcordancia(copias?.length === 2, 'products', 'numero-de-copias');
  exigirConcordancia(vendas.length === 1, 'items', 'numero-de-vendas');
  exigirConcordancia(vendas[0].id === pendente.id, 'id', 'venda-pendente');
  exigirConcordancia(vendas[0].name == null, 'name', 'venda-pendente');
  exigirConcordancia(!lista.options?.some(o => uuid.safeParse(o.productId).data === productId), 'productId', 'produto-em-opcao');
  exigirConcordancia(produtosPendentesDivergem(copias[0], copias[1], escopo.merchantId),
    'products', 'divergencia-nao-persistivel');
  return { itemId: pendente.id, productId, products: copias };
}

/** Mesma regra na captura e na transação. Cada item deve reaparecer como
 * DEFAULT, exceto a pendência histórica comprovada por V1 e pelo flat. */
export function validarCoberturaDetalhada(inventario: Inventario, envelope: Projecao['captura'],
  ofertas: Projecao['ofertas'], anterior?: Inventario | null): boolean {
  if (inventario.catalogoId !== envelope.origem.catalogId || inventario.grupoId !== envelope.origem.groupId
    || inventario.categorias.length !== envelope.categorias.length) return false;
  const padroes = ofertas.filter(o => o.contexto === 'DEFAULT');
  const porId = new Map(padroes.map(o => [o.itemId.toLowerCase(), o]));
  if (!padroes.length || padroes.length !== porId.size) return false;
  let isoladas = 0;
  for (const c of inventario.categorias) {
    const categoria = envelope.categorias.find(e => mesmoSegmento(e.categoria.id, c.id));
    if (!categoria || categoria.detalhes.length !== c.itens.length) return false;
    const { divergencia } = categoria;
    if (divergencia && !c.itens.some(i => i.id === divergencia.itemId.toLowerCase())) return false;
    for (const i of c.itens) {
      const oferta = porId.get(i.id);
      if (divergencia && i.id === divergencia.itemId.toLowerCase()) {
        const previo = pendenciaAnterior(anterior, inventario.catalogoId, inventario.grupoId, c.id);
        const detalhe = categoria.detalhes.find(d => d.item.id.toLowerCase() === i.id);
        const canal = detalhe?.item.contextModifiers[0];
        if (++isoladas > 1 || !isDeepStrictEqual(i, previo) || !detalhe || !canal || canal.catalogContext !== 'DEFAULT'
          || canal.itemContextId.toLowerCase() !== i.itemContextoId || (canal.status ?? detalhe.item.status) !== i.status
          || detalhe.item.productId.toLowerCase() !== divergencia.productId.toLowerCase()
          || anterior?.categorias.some(a => a.itens.some(v => v.produtoId === divergencia.productId.toLowerCase()))
          || ofertas.some(o => o.itemId.toLowerCase() === i.id)) return false;
        continue;
      }
      if (!oferta || i.pendencia || oferta.categoriaId !== c.id || oferta.produtoId.toLowerCase() !== i.produtoId
        || oferta.itemContextId.toLowerCase() !== i.itemContextoId || oferta.status !== i.status) return false;
      porId.delete(i.id);
    }
  }
  return porId.size === 0;
}

/**
 * Uma leitura da origem já autorizada. O chamador controla OAuth, prazo,
 * transporte e custódia das respostas, inclusive em falha. As quatro rotas
 * consultadas não têm cursor no contrato. O leitor rejeita continuação não
 * documentada em vez de seguir uma URL fornecida pela resposta.
 */
export async function capturarCatalogDetalhado(
  origem: z.input<typeof destino>, ler: (caminho: string) => Promise<unknown>,
  observar?: Parameters<typeof lerInventario>[2], anterior?: Inventario | null, iniciarItem?: () => void,
) {
  const alvo = destino.parse(origem);
  const visitadas = new Set<string>();
  const categorias: { categoria: unknown; detalhes: unknown[]; divergencia?: Divergencia }[] = [];
  const baseline = anterior == null ? null : esquemaInventario.parse(anterior);
  const usados = new Set<string>();
  let disputado: string | undefined;
  const inventario = await lerInventario(alvo.merchantId, async caminho => {
    exigir(!visitadas.has(caminho), 'repeticao');
    visitadas.add(caminho);
    const resposta = await ler(caminho);
    conferirRecorte(resposta, alvo);
    return resposta;
  }, observar, ({ catalogo, categoria, original, listagem }) => {
    const escopo = { ...alvo, catalogId: catalogo.catalogId, groupId: catalogo.grupoId };
    const grupo: (typeof categorias)[number] = { categoria: original, detalhes: [] };
    const itensDaCategoria = z.object({ items: entidades }).parse(original).items;
    const porId = new Map(itensDaCategoria?.map(i => [i.id, i]));
    exigir(porId.size === (itensDaCategoria?.length ?? 0), 'repeticao');
    const lote = compararComponentes(listagem, escopo.merchantId, productId => {
      exigirConcordancia(!disputado, 'products', 'segunda-divergencia');
      exigirConcordancia(!usados.has(productId), 'products', 'produto-em-uso');
      grupo.divergencia = isolar(baseline, escopo, categoria.id, listagem, productId);
      disputado = productId;
    });
    categorias.push(grupo);
    function adicionar(listado: unknown, detalhe: unknown) {
      const raiz = z.object({ item: z.object({ id: uuid }) }).parse(detalhe);
      const isolada = !!grupo.divergencia && grupo.divergencia.itemId === raiz.item.id;
      for (const produto of componentes.parse(detalhe).products ?? []) {
        exigir(isolada || produto.id !== disputado);
        usados.add(produto.id);
      }
      // Pare antes do próximo GET se a resposta já contradiz o recorte.
      const declarado = porId.get(raiz.item.id);
      exigir(!porId.size || declarado, 'cobertura');
      const parcial = lerProjecaoCardapio(escopo, {
        versao: 2, origem: escopo, categorias: [{
          categoria: { id: categoria.id, name: categoria.name, status: categoria.status, items: declarado ? [declarado] : [] },
          detalhes: [detalhe], ...(isolada && { divergencia: grupo.divergencia }),
        }],
      });
      exigir(parcial.versao === 2, 'estrutura');
      exigir(parcial.ofertas.every(o => catalogo.contextos.includes(o.contexto)), 'contexto');
      exigir(isolada ? !parcial.ofertas.length : parcial.ofertas.some(o => o.contexto === 'DEFAULT'), 'contexto');
      const linha = registro.parse(listado);
      const item = parcial.captura.categorias[0].detalhes[0].item;
      if (isolada) {
        const previo = pendenciaAnterior(baseline, escopo.catalogId, escopo.groupId, categoria.id);
        const canal = item.contextModifiers[0];
        exigir(previo && canal.itemContextId.toLowerCase() === previo.itemContextoId
          && (canal.status ?? item.status) === previo.status);
      }
      conferirVenda(linha, item, escopo.merchantId);
      if (linha.item != null) conferirVenda(registro.parse(linha.item), item, escopo.merchantId);
      const componentesDaLinha = compararComponentes(linha, escopo.merchantId);
      componentesDaLinha.item(detalhe);
      componentesDaLinha.concluir();
      lote.item(detalhe);
      grupo.detalhes.push(detalhe);
    }
    return { iniciarItem, item: adicionar, concluir: lote.concluir };
  });
  const escopo = { ...alvo, catalogId: inventario.catalogoId, groupId: inventario.grupoId };
  const completa = lerProjecaoCardapio(escopo, { versao: 2, origem: escopo, categorias });
  exigir(completa.versao === 2, 'estrutura');
  exigir(validarCoberturaDetalhada(inventario, completa.captura, completa.ofertas, baseline), 'cobertura');
  return { inventario, envelope: completa.captura, ofertas: completa.ofertas };
}
