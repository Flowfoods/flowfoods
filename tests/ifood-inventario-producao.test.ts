import { describe, expect, it, vi } from 'vitest';
import { conferirGrupoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';
import { ErroInventario, esquemaInventario, lerInventario } from '@/lib/integracoes/ifood/inventario-producao';

const id = (n: number) => 'abca0000-0000-4000-8000-' + String(n).padStart(12, '0');
const loja = id(1);
const base = '/catalog/v2.0/merchants/' + loja;
const catalogo = { catalogId: 'menu', groupId: 'grupo', merchantId: loja, context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 1 };
const categoria = { id: 'cat', name: 'Pratos', index: 0, status: 'AVAILABLE' };
const contexto = { catalogContext: 'DEFAULT', itemContextId: id(3), status: 'AVAILABLE', externalCode: 'COD' };
const outroCanal = { catalogContext: 'WHITELABEL', itemContextId: id(90), status: 'UNAVAILABLE', externalCode: 'B' };
const item = { id: id(2), name: 'Prato da casa', status: 'AVAILABLE', categoryId: 'cat',
  productId: id(4), contextModifiers: [contexto], externalCode: 'OUTRO' };
const produto = { id: id(4), name: 'Principal', description: 'Dado fora do escopo' };
const adicional = { id: id(5), name: 'Adicional' };
const envelope = { categoryId: 'cat', items: [item], products: [adicional, produto], options: [], optionGroups: [] };
const projecao = { id: item.id, nome: item.name, status: item.status, produtoId: produto.id, nomeProduto: produto.name,
  codigoExterno: contexto.externalCode, itemContextoId: contexto.itemContextId };
const esperado = { catalogoId: 'menu', grupoId: 'grupo', categorias: [
  { id: 'cat', nome: 'Pratos', status: 'AVAILABLE', itens: [projecao] },
] };
function simular(...respostas: unknown[]) {
  const ler = vi.fn(async (caminho: string): Promise<unknown> => {
    if (!respostas.length) throw new Error('GET inesperado em ' + caminho);
    return respostas.shift();
  });
  return { ler, resultado: lerInventario(loja, ler) };
}

describe('Inventário de produção por loja, somente leitura', () => {
  it('lista pelo catálogo DEFAULT sem groupId e sem index, preservando a exigência em vendáveis', async () => {
    const menu = { catalogId: 'cat-main-001', context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 1640000000.12345 };
    const { ler, resultado } = simular([menu], [{ id: 'cat', name: 'Pratos', status: 'AVAILABLE' }], envelope);
    expect(await resultado).toStrictEqual({ ...esperado, catalogoId: menu.catalogId, grupoId: null });
    expect(ler.mock.calls.flat()).toEqual([base + '/catalogs', base + '/catalogs/cat-main-001/categories?includeItems=false',
      base + '/categories/cat/items']);
    expect(() => conferirGrupoCatalog({ merchantId: loja }, [menu])).toThrow();
    expect(esquemaInventario.safeParse({ ...esperado, grupoId: undefined }).success).toBe(false);
  });
  it('não atribui ao DEFAULT o grupo informado em outro catálogo', async () => {
    const outro = { ...catalogo, catalogId: 'secundario', context: ['INDOOR'] };
    const { resultado } = simular([outro, { ...catalogo, groupId: null }], [categoria], envelope);
    expect(await resultado).toStrictEqual({ ...esperado, grupoId: null });
  });
  it.each([
    { index: '0' }, { name: '' }, { status: 'OUTRO' }, { catalogId: 'outro' }, { merchantId: id(80) },
  ])('continua conferindo os campos declarados na categoria (%#)', async campo => {
    const { ler, resultado } = simular([catalogo], [{ ...categoria, ...campo }], envelope);
    await expect(resultado).rejects.toThrow();
    expect(ler).toHaveBeenCalledTimes(2);
  });
  it.each([
    { status: 'AVAILABLE', canais: [outroCanal], efetivo: 'AVAILABLE', codigo: item.externalCode, canal: null },
    { status: 'AVAILABLE', canais: [{ ...outroCanal, catalogContext: 'NOVO_CANAL' }],
      efetivo: 'AVAILABLE', codigo: item.externalCode, canal: null },
    { status: 'UNAVAILABLE', canais: [outroCanal, contexto], efetivo: 'AVAILABLE', codigo: 'COD', canal: id(3) },
    { status: undefined, canais: [contexto], efetivo: 'AVAILABLE', codigo: 'COD', canal: id(3) },
    { status: 'UNAVAILABLE', canais: [{ catalogContext: 'DEFAULT', externalCode: 'LOCAL' }],
      efetivo: 'UNAVAILABLE', codigo: 'LOCAL', canal: null },
    { status: 'AVAILABLE', canais: [{ catalogContext: 'DEFAULT', status: 'UNAVAILABLE' }, outroCanal],
      efetivo: 'UNAVAILABLE', codigo: item.externalCode, canal: null },
  ])('herda por campo e usa o status explícito de DEFAULT mesmo sem status na raiz (%#)', async caso => {
    const { ler, resultado } = simular([catalogo], [categoria], {
      ...envelope, items: [{ ...item, status: caso.status, contextModifiers: caso.canais }],
    });
    expect((await resultado).categorias[0].itens[0]).toEqual({
      ...projecao, status: caso.efetivo, codigoExterno: caso.codigo, itemContextoId: caso.canal,
    });
    expect(ler).toHaveBeenCalledTimes(3);
  });
  it('não herda de outro canal o único status informado', async () => {
    const semStatus = { ...item, status: undefined, contextModifiers: [outroCanal] };
    const { ler, resultado } = simular([catalogo], [categoria], { ...envelope, items: [semStatus] }, { item: semStatus });
    await expect(resultado).rejects.toThrow();
    expect(ler).toHaveBeenCalledTimes(4);
  });
  it.each([' DEFAULT', 'DEFAULT ', 'default', ''])('não confunde modificador inválido com DEFAULT (%#)', async catalogContext => {
    const { resultado } = simular([catalogo], [categoria],
      { ...envelope, items: [{ ...item, contextModifiers: [{ ...contexto, catalogContext }] }] });
    await expect(resultado).rejects.toThrow();
  });
  it('classifica ausência de itens como falha na cobertura', async () => {
    await expect(simular([catalogo], [categoria], []).resultado).rejects.toMatchObject({ regra: 'cobertura' });
  });
  it('completa produtos ausentes com o detalhe e aceita coleções auxiliares nulas', async () => {
    const { ler, resultado } = simular([catalogo], [categoria],
      { ...envelope, products: null, optionGroups: null, options: null, items: [{ ...item, products: null }] },
      { item, products: [produto], optionGroups: null, options: null });
    expect(await resultado).toEqual(esperado);
    expect(ler.mock.calls.at(-1)).toEqual([base + '/items/' + item.id + '/flat']);
  });
  it.each([{ products: {} }, { optionGroups: false }, { options: 2 }, { items: null }, { products: [{ id: 'x' }] }])(
    'não confunde coleções inválidas com ausentes (%#)', async campo => {
      const { ler, resultado } = simular([catalogo], [categoria], { ...envelope, ...campo });
      await expect(resultado).rejects.toThrow();
      expect(ler).toHaveBeenCalledTimes(3);
    });
  it.each(['a'.repeat(201), 'a\nb', '\ttexto', 'texto\u007f', '\t', '  ', ''])(
    'descarta textos opcionais impróprios sem truncar nem substituir o código de canal (%#)', async ruim => {
      const { resultado } = simular([catalogo], [categoria], {
        ...envelope, products: [{ ...produto, name: ruim }],
        items: [{ ...item, name: ruim, contextModifiers: [{ ...contexto, externalCode: ruim }] }],
      });
      expect((await resultado).categorias[0].itens[0]).toEqual({
        ...projecao, nome: null, nomeProduto: null, codigoExterno: null,
      });
    });
  it('não descarta divergência entre nome impróprio e nome distinto no detalhe', async () => {
    const { resultado } = simular([catalogo], [categoria], [{ ...item, name: 'nome\ninválido' }],
      { item, products: [produto] });
    await expect(resultado).rejects.toMatchObject({ regra: 'contradicao' });
  });
  it('usa somente o ID padrão na rota e confirma pelo detalhe a categoria ausente na linha', async () => {
    const outro = { ...catalogo, catalogId: 'opaco/002', context: ['OUTRO'] };
    const { ler, resultado } = simular([catalogo, outro], [categoria],
      { ...envelope, items: [{ ...item, categoryId: undefined }] }, { item, products: [produto] });
    expect(await resultado).toEqual(esperado);
    expect(ler.mock.calls.at(-1)).toEqual([base + '/items/' + item.id + '/flat']);
  });
  it('preserva o produto identificado mesmo que seu nome esteja ausente', async () => {
    const { ler, resultado } = simular([catalogo], [categoria], { ...envelope, products: [{ id: produto.id }] });
    expect((await resultado).categorias[0].itens[0]).toMatchObject({ produtoId: produto.id, nomeProduto: null });
    expect(ler).toHaveBeenCalledTimes(3);
  });
  it('resolve DEFAULT e o produto principal por ID, sem confundir adicionais nem guardar atributos brutos', async () => {
    const { ler, resultado } = simular([catalogo], [categoria], envelope);
    expect(await resultado).toEqual(esperado);
    expect(ler.mock.calls.flat()).toEqual([base + '/catalogs', base + '/catalogs/menu/categories?includeItems=false',
      base + '/categories/cat/items']);
  });
  it('completa array reduzido com flat, mantém pausados e categoria vazia, normaliza UUID', async () => {
    const { ler, resultado } = simular([catalogo], [categoria, { ...categoria, id: 'pausada', status: 'UNAVAILABLE' }],
      [{ item: { id: item.id.toUpperCase() } }],
      { item: { ...item, contextModifiers: [{ ...contexto, status: 'UNAVAILABLE' }] }, products: [produto] }, []);
    expect((await resultado).categorias).toEqual([
      { ...esperado.categorias[0], itens: [{ ...projecao, status: 'UNAVAILABLE' }] },
      { id: 'pausada', nome: 'Pratos', status: 'UNAVAILABLE', itens: [] },
    ]);
    expect(ler.mock.calls.slice(3).flat()).toEqual([base + '/items/' + item.id + '/flat', base + '/categories/pausada/items']);
  });
  it('não inventa produto ou contexto se o detalhe também não os comprova', async () => {
    const { resultado } = simular([catalogo], [categoria], [{ id: item.id }],
      { ...item, contextModifiers: [], products: [adicional] });
    expect((await resultado).categorias[0].itens[0]).toEqual({
      ...projecao, produtoId: null, nomeProduto: null, itemContextoId: null, codigoExterno: item.externalCode,
    });
  });
  it.each([
    { merchantId: id(7) }, { merchant: { id: id(7) } }, { catalogId: 'outro' }, { categoryId: 'outra' },
    { errors: ['falha'] }, { success: false }, { hasMore: true }, { nextPage: 'h' }, { incomplete: true },
  ])('recusa erro, paginação ou origem divergente antes de projetar (%#)', async campo => {
    const { resultado } = simular([catalogo], [categoria], { ...envelope, products: [{ ...produto, ...campo }] });
    await expect(resultado).rejects.toThrow();
  });
  it.each([
    [{ ...catalogo, catalogId: '../fora' }], [{ ...catalogo, context: ['OUTRO'] }],
    [catalogo, { ...catalogo, catalogId: 'segundo' }], [{ ...catalogo, merchantId: id(5) }],
    [{ ...catalogo, groupId: '../grupo' }], [{ ...catalogo, groupId: '' }],
    [{ ...catalogo, context: ['DEFAULT', 'DEFAULT'] }], [{ ...catalogo, groupId: null, status: 'OUTRO' }], [],
  ])('não consulta categorias se o catálogo for ambíguo ou inválido (%#)', async (...catalogos) => {
    const { ler, resultado } = simular(catalogos);
    await expect(resultado).rejects.toThrow();
    expect(ler).toHaveBeenCalledTimes(1);
  });
  it.each([
    { id: id(99) }, { productId: id(99) }, { categoryId: 'outra' }, { status: 'UNAVAILABLE' },
    { contextModifiers: [contexto, contexto] }, { contextModifiers: [{ ...contexto, itemContextId: id(99) }] },
    { externalCode: 'DIFERENTE' }, { contextModifiers: [{ ...contexto, externalCode: 'DIFERENTE' }] },
    { contextModifiers: [{ ...contexto, status: 'UNAVAILABLE' }] },
    { contextModifiers: [{ ...outroCanal, itemContextId: contexto.itemContextId }] },
  ])('não publica uma listagem que contradiz o detalhe (%#)', async campo => {
    const { resultado } = simular([catalogo], [categoria], [item], { item: { ...item, ...campo }, products: [produto] });
    await expect(resultado).rejects.toThrow();
  });
  it.each([
    { regra: 'contexto', campo: { contextModifiers: [outroCanal, { ...outroCanal, itemContextId: id(4) }] } },
    { regra: 'repeticao', campo: { contextModifiers: [contexto, { ...outroCanal, itemContextId: contexto.itemContextId }] } },
    { regra: 'origem', campo: { merchantId: id(50) } },
    { regra: 'estrutura', campo: { errorType: 'privado' } },
    { regra: 'contradicao', campo: { itemId: id(5) } },
  ])('classifica a recusa sem expor conteúdo da resposta ($regra)', async ({ regra, campo }) => {
    const { resultado } = simular([catalogo], [categoria], { ...envelope, items: [{ ...item, ...campo }] });
    await expect(resultado).rejects.toBeInstanceOf(ErroInventario);
    await expect(resultado).rejects.toMatchObject({ regra, codigo: 'ESQUEMA', message: 'Inventário de catálogo não confirmado.' });
  });
  it('não aceita a mesma oferta em duas categorias', async () => {
    const { resultado } = simular([catalogo], [categoria, { ...categoria, id: 'outra' }], envelope,
      { ...envelope, categoryId: 'outra', items: [{ ...item, categoryId: 'outra' }] });
    await expect(resultado).rejects.toThrow();
  });
  it.each([{ categoryId: 'outra' }, { itemsCount: 7 }, { items: [{ id: id(99) }] }])(
    'confere a identidade e a cobertura declaradas pela categoria (%#)', async campo => {
      await expect(simular([catalogo], [{ ...categoria, ...campo }], envelope).resultado).rejects.toThrow();
    });
  it('aceita o mesmo produto em ofertas distintas com identificadores de venda próprios', async () => {
    const outra = { ...item, id: id(20), contextModifiers: [{ ...contexto, itemContextId: id(21) }] };
    const { resultado } = simular([catalogo], [categoria], { ...envelope, items: [item, outra] });
    const { itens } = (await resultado).categorias[0];
    expect(itens.map(i => i.produtoId)).toEqual([produto.id, produto.id]);
    expect(itens.map(i => i.id)).toEqual([item.id, outra.id]);
  });
  it('não aceita resposta flat com uma segunda lista paralela', async () => {
    const { resultado } = simular([catalogo], [categoria], [item], { item, products: [produto], data: [] });
    await expect(resultado).rejects.toThrow();
  });
  it('recusa resposta vazia global, lista truncada e produtos duplicados', async () => {
    for (const entrada of [[], { ...envelope, next: 'continua' }, { ...envelope, products: [produto, produto] }]) {
      await expect(simular([catalogo], [categoria], entrada).resultado).rejects.toThrow();
    }
  });
  it('recusa o lote inteiro se a última categoria falhar', async () => {
    const { resultado } = simular([catalogo], [categoria, { ...categoria, id: 'outra' }], envelope, { error: 'falha' });
    await expect(resultado).rejects.toThrow();
  });
  it('não excede 400 GETs e reserva a leitura de todas as categorias', async () => {
    const categorias = Array.from({ length: 398 }, (_, i) => ({ ...categoria, id: 'cat' + i }));
    const { ler, resultado } = simular([catalogo], categorias, [{ id: item.id }]);
    await expect(resultado).rejects.toMatchObject({ regra: 'limite' });
    expect(ler).toHaveBeenCalledTimes(3);
  });
  it('valida novamente a projeção serializada, sem campos extras ou identidade ambígua', () => {
    expect(esquemaInventario.parse(esperado)).toEqual(esperado);
    for (const itens of [[{ ...projecao, raw: {} }], [{ ...projecao, produtoId: null }],
      [projecao, { ...projecao, id: id(9), nomeProduto: 'Outro', itemContextoId: id(10) }],
      [projecao, { ...projecao, id: id(9) }], [projecao, { ...projecao, itemContextoId: null }]]) {
      expect(esquemaInventario.safeParse({ ...esperado, categorias: [{ ...esperado.categorias[0], itens }] }).success).toBe(false);
    }
  });
});
