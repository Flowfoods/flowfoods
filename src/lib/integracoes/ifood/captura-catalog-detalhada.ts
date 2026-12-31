import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { segmentoCatalog } from './catalog-listagem';
import { lerProjecaoCardapio } from './catalog-projecao-cardapio';
import { ErroInventario, lerInventario } from './inventario-producao';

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
const modificadores = z.array(z.looseObject({ catalogContext: z.string() })).nullish();

function exigir(ok: unknown, regra: ErroInventario['regra'] = 'contradicao'): asserts ok {
  if (!ok) throw new ErroInventario(regra);
}

// A listagem pode ser reduzida. Se ela informou um valor, o detalhe da mesma
// identidade precisa confirmá-lo. Um preço ausente nunca confirma zero.
function conferirCampos(lista: Record<string, unknown>, detalhe: Record<string, unknown>) {
  for (const campo of ['status', 'externalCode', 'name', 'description', 'imagePath', 'min', 'max', 'type', 'optionGroupType']) {
    exigir(lista[campo] == null || lista[campo] === detalhe[campo]);
  }
  for (const campo of ['productId', 'itemContextId', 'optionContextId', 'parentOptionId']) {
    exigir(lista[campo] == null || uuid.parse(lista[campo]) === uuid.parse(detalhe[campo]));
  }
  if (lista.price != null) {
    const preco = registro.parse(lista.price);
    const outro = registro.parse(detalhe.price);
    for (const campo of ['value', 'originalValue']) exigir(preco[campo] == null || preco[campo] === outro[campo]);
  }
  if (lista.optionIds != null) {
    const ids = z.array(uuid);
    exigir(isDeepStrictEqual(ids.parse(lista.optionIds).sort(), ids.parse(detalhe.optionIds).sort()));
  }
}

function conferirVenda(lista: Record<string, unknown>, detalhe: Record<string, unknown>) {
  conferirCampos(lista, detalhe);
  const canais = modificadores.parse(lista.contextModifiers) ?? [];
  if (!canais.length) return;
  const porCanal = new Map(modificadores.parse(detalhe.contextModifiers)?.map(c => [c.catalogContext, c]));
  exigir(new Set(canais.map(c => c.catalogContext)).size === canais.length, 'contexto');
  for (const c of canais) {
    const outro = porCanal.get(c.catalogContext);
    exigir(outro, 'contexto');
    conferirCampos(c, outro);
  }
}

// Grupos, produtos e opções podem aparecer em mais de um flat. Compare por
// identidade, sem usar posição nem atribuir uma opção ao primeiro produto.
function compararComponentes(listagem: unknown) {
  const lote = componentes.parse(Array.isArray(listagem) ? {} : listagem);
  const indices = colecoes.flatMap(campo => {
    const informados = lote[campo];
    if (!informados?.length) return [];
    const porId = new Map<string, (typeof informados)[number]>();
    for (const entidade of informados) {
      const anterior = porId.get(entidade.id);
      exigir(!anterior || isDeepStrictEqual(anterior, entidade));
      porId.set(entidade.id, entidade);
    }
    return [{ campo, porId, vistos: new Set<string>() }];
  });
  return {
    item(detalhe: unknown) {
      if (!indices.length) return;
      const linha = componentes.parse(detalhe);
      for (const { campo, porId, vistos } of indices) {
        for (const entidade of linha[campo] ?? []) {
          const declarada = porId.get(entidade.id);
          exigir(declarada, 'cobertura');
          conferirVenda(declarada, entidade);
          vistos.add(entidade.id);
        }
      }
    },
    concluir() {
      for (const { porId, vistos } of indices) exigir(vistos.size === porId.size, 'cobertura');
    },
  };
}

/**
 * Uma leitura da origem já autorizada. O chamador controla OAuth, prazo,
 * transporte e custódia das respostas, inclusive em falha. As quatro rotas
 * consultadas não têm cursor no contrato. O leitor rejeita continuação não
 * documentada em vez de seguir uma URL fornecida pela resposta.
 */
export async function capturarCatalogDetalhado(
  origem: z.input<typeof destino>, ler: (caminho: string) => Promise<unknown>,
  observar?: Parameters<typeof lerInventario>[2],
) {
  const alvo = destino.parse(origem);
  const visitadas = new Set<string>();
  const categorias: { categoria: unknown; detalhes: unknown[] }[] = [];
  const inventario = await lerInventario(alvo.merchantId, async caminho => {
    exigir(!visitadas.has(caminho), 'repeticao');
    visitadas.add(caminho);
    return ler(caminho);
  }, observar, ({ catalogo, categoria, original, listagem }) => {
    const escopo = { ...alvo, catalogId: catalogo.catalogId, groupId: catalogo.grupoId };
    const lote = compararComponentes(listagem);
    const detalhes: unknown[] = [];
    categorias.push({ categoria: original, detalhes });
    function adicionar(listado: unknown, detalhe: unknown) {
      // Pare antes do próximo GET se a resposta já contradiz o recorte.
      const parcial = lerProjecaoCardapio(escopo, {
        versao: 2, origem: escopo, categorias: [{
          categoria: { id: categoria.id, name: categoria.name, status: categoria.status },
          detalhes: [detalhe],
        }],
      });
      exigir(parcial.versao === 2, 'estrutura');
      exigir(parcial.ofertas.every(o => catalogo.contextos.includes(o.contexto)), 'contexto');
      exigir(parcial.ofertas.some(o => o.contexto === 'DEFAULT'), 'contexto');
      const linha = registro.parse(listado);
      const item = parcial.captura.categorias[0].detalhes[0].item;
      conferirVenda(linha, item);
      if (linha.item != null) conferirVenda(registro.parse(linha.item), item);
      const componentesDaLinha = compararComponentes(linha);
      componentesDaLinha.item(detalhe);
      componentesDaLinha.concluir();
      lote.item(detalhe);
      detalhes.push(detalhe);
    }
    return { item: adicionar, concluir: lote.concluir };
  });
  const escopo = { ...alvo, catalogId: inventario.catalogoId, groupId: inventario.grupoId };
  const completa = lerProjecaoCardapio(escopo, { versao: 2, origem: escopo, categorias });
  exigir(completa.versao === 2, 'estrutura');
  const padroes = new Map(completa.ofertas.filter(o => o.contexto === 'DEFAULT').map(o => [o.itemId.toLowerCase(), o]));
  for (const c of inventario.categorias) {
    for (const i of c.itens) {
      const oferta = padroes.get(i.id);
      exigir(oferta && !i.pendencia && oferta.categoriaId === c.id && oferta.produtoId.toLowerCase() === i.produtoId
        && oferta.itemContextId.toLowerCase() === i.itemContextoId && oferta.status === i.status);
    }
  }
  return { inventario, envelope: completa.captura, ofertas: completa.ofertas };
}
