import { describe, expect, it, vi } from 'vitest';
import { capturarCatalogDetalhado } from '@/lib/integracoes/ifood/captura-catalog-detalhada';
import { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';

const id = (n: number) => '00000000-0000-4000-8000-' + n.toString(16).padStart(12, '0');
const origem = { parceiroId: 'rede', lojaId: 'loja', marcaId: null, moduloId: 'modulo', merchantId: id(1) };
const base = '/catalog/v2.0/merchants/' + origem.merchantId;
const catalogos = base + '/catalogs';
const categorias = catalogos + '/cardapio-A/categories?includeItems=false';
const itens = base + '/categories/pratos/items';
const flat = (n: number) => base + '/items/' + id(n) + '/flat';
const disponivel = 'AVAILABLE';
const catalogo = { catalogId: 'cardapio-A', groupId: 'grupo', context: ['DEFAULT', 'INDOOR'], status: disponivel, modifiedAt: 123 };
const categoria = { id: 'pratos', name: 'Pratos de teste', status: disponivel, itemsCount: 2, items: [] };
const vazia = { id: 'vazia', name: 'Categoria sem itens', status: 'UNAVAILABLE' };
const itensVazios = base + '/categories/vazia/items';

function simular() {
  const item = {
    id: id(10), type: 'DEFAULT', categoryId: 'pratos', productId: id(30), externalCode: '',
    price: { value: 29.9, originalValue: 39.9 }, status: disponivel,
    contextModifiers: [
      { catalogContext: 'DEFAULT', itemContextId: id(11), status: disponivel },
      { catalogContext: 'INDOOR', itemContextId: id(12), status: 'UNAVAILABLE', price: { value: 20 } },
    ],
  };
  const produto = {
    id: id(30), name: 'Prato sintético', description: 'Informação comercial', imagePath: 'pasta/prato.jpg',
    optionGroups: [{ id: id(40), min: 0, max: 2 }],
  };
  const grupo = { id: id(40), name: 'Acompanhamentos', status: disponivel, optionGroupType: 'DEFAULT', optionIds: [id(50)] };
  const opcao = {
    id: id(50), status: disponivel, price: { value: 0 }, productId: id(60),
    contextModifiers: [{ catalogContext: 'INDOOR', parentOptionId: id(50), status: disponivel, price: { value: 3 } }],
  };
  const adicional = { id: id(60), name: 'Adicional', description: null };
  const simples = {
    item: { id: id(20), categoryId: 'pratos', type: 'DEFAULT', productId: id(21), status: disponivel,
      contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(22) }] },
    products: [{ id: id(21), name: 'Sem preço', imagePath: '' }], optionGroups: [], options: [],
  };
  const detalhe = { item, products: [adicional, produto], optionGroups: [grupo], options: [opcao] };
  const lista = structuredClone({
    categoryId: 'pratos', items: [item, simples.item], products: [produto, ...simples.products, adicional],
    optionGroups: [grupo], options: [opcao],
  });
  const respostas = new Map<string, unknown>([
    [catalogos, [{ ...catalogo, catalogId: 'outro', context: ['WHITELABEL'] }, catalogo]],
    [categorias, [categoria, vazia]], [itens, lista], [flat(10), detalhe], [flat(20), simples],
    [itensVazios, { categoryId: 'vazia', items: [] }],
  ]);
  const ler = vi.fn(async (caminho: string) => {
    if (!respostas.has(caminho)) throw new Error('Caminho inesperado');
    return respostas.get(caminho);
  });
  return { ler, lista, detalhe, simples, respostas, executar: () => capturarCatalogDetalhado(origem, ler) };
}

describe('Coleta detalhada isolada · um ciclo com transporte injetado', () => {
  it('monta os dois formatos no mesmo ciclo e relê os valores por contexto e complemento', async () => {
    const t = simular();
    const anterior = structuredClone(t.respostas);
    const { inventario, envelope, ofertas } = await t.executar();
    expect(t.ler.mock.calls.flat()).toEqual([catalogos, categorias, itens, flat(10), flat(20), itensVazios]);
    expect(t.respostas).toEqual(anterior);
    expect(inventario.categorias[0].itens[0]).toEqual({
      id: id(10), nome: null, nomeProduto: 'Prato sintético', produtoId: id(30), itemContextoId: id(11),
      status: disponivel, codigoExterno: null,
    });
    expect(inventario.categorias[1].itens).toEqual([]);
    expect(envelope.origem).toEqual({ ...origem, catalogId: catalogo.catalogId, groupId: catalogo.groupId });
    expect(envelope.categorias[0].detalhes).toEqual([t.detalhe, t.simples]);
    expect(ofertas).toHaveLength(3);
    expect(ofertas[0]).toMatchObject({
      itemId: id(10), produtoId: id(30), descricao: 'Informação comercial', imagem: 'pasta/prato.jpg',
      contexto: 'DEFAULT', preco: 29.9, original: 39.9, codigoExterno: null,
      opcoes: [{ grupoId: id(40), opcaoId: id(50), produtoId: id(60), opcaoContextoId: null, preco: 0, min: 0, max: 2 }],
    });
    expect(ofertas[1]).toMatchObject({ contexto: 'INDOOR', preco: 20, original: null, status: 'UNAVAILABLE', opcoes: [{ preco: 3 }] });
    expect(ofertas[2]).toMatchObject({ preco: null, original: null, imagem: null, descricao: null, opcoes: [] });
    const copia = lerProjecaoCardapio(envelope.origem, JSON.parse(JSON.stringify(envelope)));
    expect(copia).toEqual({ versao: 2, captura: envelope, ofertas });
  });

  it('identifica por UUID, confere linhas repetidas sem reler e preserva uma categoria vazia', async () => {
    const t = simular();
    const reduzido = { item: { id: id(10).toUpperCase() } };
    t.respostas.set(itens, [reduzido, reduzido, { id: id(20) }]);
    const observar = vi.fn();
    const r = await capturarCatalogDetalhado(origem, t.ler, observar);
    expect(observar).toHaveBeenCalledWith('items');
    expect(t.ler.mock.calls.flat()).toEqual([catalogos, categorias, itens, flat(10), flat(20), itensVazios]);
    expect(r.inventario.categorias[0].itens).toHaveLength(2);
    expect(r.envelope.categorias[1]).toEqual({ categoria: vazia, detalhes: [] });
  });

  it('distingue ausência, nulo e zero no snapshot, sem substituir o nulo pelo preço raiz', async () => {
    const t = simular();
    t.respostas.set(itens, [{ id: id(10) }, { id: id(20) }]);
    Object.assign(t.detalhe.item.contextModifiers[0], { price: null });
    Object.assign(t.detalhe.item.contextModifiers[1], { price: { value: 0 } });
    const r = await t.executar();
    expect(r.ofertas.map(o => o.preco)).toEqual([null, 0, null]);
    expect(r.ofertas.map(o => o.original)).toEqual([null, null, null]);
    const [a, b] = r.envelope.categorias[0].detalhes;
    expect(a.item.contextModifiers[0].price).toBeNull();
    expect(a.item.contextModifiers[1].price?.value).toBe(0);
    expect(b.item).not.toHaveProperty('price');
  });

  it('recusa origem malformada antes de qualquer requisição', async () => {
    const t = simular();
    await expect(capturarCatalogDetalhado({ ...origem, merchantId: '../outro' }, t.ler)).rejects.toThrow();
    expect(t.ler).not.toHaveBeenCalled();
  });

  it.each([
    [catalogos, [catalogo, { ...catalogo, catalogId: 'segundo' }]],
    [catalogos, [{ ...catalogo, context: ['WHITELABEL'] }]],
    [catalogos, [{ ...catalogo, merchantId: id(900) }]],
    [catalogos, [{ ...catalogo, context: ['DEFAULT', 'DEFAULT'] }]],
    [catalogos, [{ ...catalogo, hasMore: true }]],
    [categorias, [{ ...categoria, id: '../invalida' }]],
    [categorias, [{ ...categoria, nextPage: 2 }]],
    [categorias, [{ ...categoria, catalogId: 'cardapio-a' }]],
    [itens, { categoryId: 'pratos', items: [], nextCursor: 'outro' }],
    [itens, { categoryId: 'outra', items: [] }],
    [itens, { categoryId: 'pratos', items: [], errors: ['erro'] }],
  ] as const)('para no primeiro resultado inconclusivo %#', async (caminho, resposta) => {
    const t = simular();
    t.respostas.set(caminho, resposta);
    await expect(t.executar()).rejects.toThrow();
    expect(t.ler.mock.calls.at(-1)).toEqual([caminho]);
  });

  it.each([
    { productId: id(77) }, { categoryId: 'outra' }, { id: id(71) }, { price: { value: -5 } },
    { price: { value: 4.123 } }, { price: { value: 19, originalValue: 19 } },
    { price: { value: 19, originalValue: 3 } }, { price: { value: 31 } },
    { contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(99) }] },
    { contextModifiers: [{ catalogContext: 'WHITELABEL', itemContextId: id(11) }] },
    { contextModifiers: [] }, { merchantId: id(123) }, { moduloId: 'outro' }, { failed: true },
  ])('interrompe detalhe incoerente sem ler o próximo item %#', async campos => {
    const t = simular();
    Object.assign(t.detalhe.item, campos);
    await expect(t.executar()).rejects.toThrow();
    expect(t.ler.mock.calls.at(-1)).toEqual([flat(10)]);
  });

  it.each([
    { price: { value: 1 } }, { productId: id(123) }, { status: 'UNAVAILABLE' },
    { contextModifiers: [{ catalogContext: 'INDOOR', price: { value: 4 } }] },
  ])('rejeita divergência de complemento entre a categoria e o detalhe %#', async campos => {
    const t = simular();
    Object.assign(t.lista.options[0], campos);
    await expect(t.executar()).rejects.toThrow();
  });

  it('não dá cobertura integral se a categoria declara outro item', async () => {
    const t = simular();
    t.respostas.set(categorias, [{ ...categoria, items: [{ id: id(10) }, { id: id(900) }] }]);
    await expect(t.executar()).rejects.toThrow();
  });

  it('recusa cópias divergentes sem pedir detalhes adicionais ou escolher por posição', async () => {
    const t = simular();
    t.lista.products.push({ ...t.lista.products[0], name: 'Outro nome' });
    await expect(t.executar()).rejects.toThrow();
    expect(t.ler.mock.calls.at(-1)).toEqual([itens]);
  });

  it('não perde uma opção declarada na listagem e omitida do detalhe', async () => {
    const t = simular();
    t.lista.options.push({ ...t.lista.options[0], id: id(501) });
    await expect(t.executar()).rejects.toMatchObject({ regra: 'cobertura' });
    expect(t.ler.mock.calls.at(-1)).toEqual([flat(20)]);
  });

  it('não presume um canal que não pertence ao catálogo selecionado', async () => {
    const t = simular();
    t.respostas.set(catalogos, [{ ...catalogo, context: ['DEFAULT'] }]);
    await expect(t.executar()).rejects.toMatchObject({ regra: 'contexto' });
    expect(t.ler.mock.calls.at(-1)).toEqual([flat(10)]);
  });

  it('confere uma massa de 20 categorias com 131 itens, inclusive grupos e opções compartilhados', async () => {
    const t = simular();
    const grupos = Array.from({ length: 20 }, (_, i) => ({
      id: 'sintetica-' + i, name: 'Simulação ' + i, status: disponivel, itemsCount: i < 11 ? 7 : 6,
    }));
    t.respostas.set(categorias, grupos);
    let n = 1000;
    for (const c of grupos) {
      const items = Array.from({ length: c.itemsCount }, () => {
        n++;
        const item = {
          ...t.detalhe.item, id: id(n), categoryId: c.id,
          contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(10000 + n), status: disponivel }],
        };
        t.respostas.set(flat(n), { ...t.detalhe, item, options: [{ ...t.detalhe.options[0], contextModifiers: [] }] });
        return item;
      });
      t.respostas.set(base + '/categories/' + c.id + '/items', { categoryId: c.id, items });
    }
    const r = await t.executar();
    expect(t.ler).toHaveBeenCalledTimes(153);
    expect(new Set(t.ler.mock.calls.flat())).toHaveLength(153);
    expect(r.inventario.categorias).toHaveLength(20);
    expect(r.ofertas).toHaveLength(131);
    expect(r.ofertas.flatMap(o => o.opcoes)).toHaveLength(131);
  });

  it('não repete a rota após falha', async () => {
    const t = simular();
    const ler = vi.fn(async (url: string) => {
      if (url === flat(10)) throw new Error('Falha sintética');
      return t.ler(url);
    });
    await expect(capturarCatalogDetalhado(origem, ler)).rejects.toThrow('Falha sintética');
    expect(ler.mock.calls.flat()).toEqual([catalogos, categorias, itens, flat(10)]);
  });
});
