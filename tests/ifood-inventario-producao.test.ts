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
const divergente = { produtoId: null, nomeProduto: null, pendencia: 'PRODUTO_DIVERGENTE' };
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
    expect((await resultado).categorias[0].itens[0]).toStrictEqual({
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
  it('recusa resposta vazia global e lista truncada mesmo com produto conflitante', async () => {
    const products = [produto, { ...produto, name: 'Outro' }];
    for (const entrada of [[], { ...envelope, next: 'continua', products }]) {
      await expect(simular([catalogo], [categoria], entrada).resultado).rejects.toThrow();
    }
  });
  it('consolida cópias equivalentes de produtos e adicionais sem misturar as vendas', async () => {
    const outra = { ...item, id: id(44), contextModifiers: [] };
    const lista = { ...envelope, items: [item, outra], products: [produto, adicional, { ...adicional }, { ...produto }] };
    const { resultado, ler } = simular([catalogo], [categoria], lista);
    const { itens } = (await resultado).categorias[0];
    expect(itens.map(i => i.id)).toEqual([item.id, outra.id]);
    expect(itens.map(i => i.produtoId)).toEqual([produto.id, produto.id]);
    expect(JSON.stringify(itens)).not.toContain(produto.description);
    expect(ler).toHaveBeenCalledTimes(3);
  });
  it('admite cópias do mesmo produto na linha e no detalhe', async () => {
    const products = [produto, { ...produto, id: produto.id.toUpperCase() }];
    expect(await simular([catalogo], [categoria], [{ ...item, products }]).resultado).toEqual(esperado);
    expect(await simular([catalogo], [categoria], [item], { item, products }).resultado).toEqual(esperado);
  });
  it.each([{ optionGroups: [{ id: id(8) }] }, { externalCode: 'outro' }, { name: 'Outro' }])(
    'separa cópias divergentes na mesma coleção sem escolher pela ordem nem consultar o detalhe (%#)', async campo => {
      const outro = { ...produto, id: produto.id.toUpperCase(), ...campo };
      for (const products of [[produto, outro], [outro, produto]]) {
        const { resultado, ler } = simular([catalogo], [categoria], { ...envelope, products });
        expect((await resultado).categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente }]);
        expect(ler).toHaveBeenCalledTimes(3);
      }
    });
  it('preserva vendas e produtos confirmados mesmo com adicionais contraditórios no mesmo lote', async () => {
    const products = [adicional, produto, { ...adicional, name: 'Outro adicional' }];
    const { resultado, ler } = simular([catalogo], [categoria], { ...envelope, products });
    expect(await resultado).toStrictEqual(esperado);
    expect(ler).toHaveBeenCalledTimes(3);
  });
  it('marca todas as vendas do produto em conflito descoberto em outra categoria, inclusive a anterior', async () => {
    const segunda = { ...categoria, id: 'segunda', name: 'Outros', itemsCount: 2 };
    const venda = { ...item, id: id(31), categoryId: segunda.id, contextModifiers: [{ ...contexto, itemContextId: id(32) }] };
    const integra = { ...venda, id: id(33), productId: id(34), contextModifiers: [] };
    const products = [{ ...produto, name: 'Divergente' }, { id: integra.productId, name: 'Confirmado' }];
    const lista = { categoryId: segunda.id, items: [venda, integra], products };
    for (const ordem of [[0, 1], [1, 0]]) {
      const { resultado, ler } = simular([catalogo], ordem.map(i => [categoria, segunda][i]), ...ordem.map(i => [envelope, lista][i]));
      const dados = await resultado;
      expect(dados.categorias.map(c => c.id)).toEqual(ordem.map(i => [categoria.id, segunda.id][i]));
      expect(dados.categorias[ordem.indexOf(0)].itens).toStrictEqual([{ ...projecao, ...divergente }]);
      expect(dados.categorias[ordem.indexOf(1)].itens).toStrictEqual([
        { ...projecao, ...divergente, id: venda.id, itemContextoId: id(32) },
        { ...projecao, id: integra.id, itemContextoId: null, codigoExterno: item.externalCode,
          produtoId: integra.productId, nomeProduto: 'Confirmado' },
      ]);
      expect(ler).toHaveBeenCalledTimes(4);
    }
  });
  it('um conflito só entre adicionais posteriores alcança uma venda anterior do mesmo produto', async () => {
    const segunda = { ...categoria, id: 'segunda' };
    const venda = { ...item, id: id(35), categoryId: segunda.id, productId: adicional.id, contextModifiers: [] };
    const lista = { categoryId: segunda.id, items: [venda], products: [adicional, produto, { ...produto, name: 'Outro' }] };
    const dados = await simular([catalogo], [categoria, segunda], envelope, lista).resultado;
    expect(dados.categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente }]);
    expect(dados.categorias[1].itens[0]).toMatchObject({ id: venda.id, produtoId: adicional.id, nomeProduto: adicional.name });
    expect(dados.categorias[1].itens[0]).not.toHaveProperty('pendencia');
  });
  it('reconhece referência em conflito no lote mesmo sem produto comprovado na própria categoria', async () => {
    const segunda = { ...categoria, id: 'segunda' };
    const venda = { ...item, id: id(35), categoryId: segunda.id, productId: adicional.id, contextModifiers: [] };
    const lista = { categoryId: segunda.id, items: [venda], products: [adicional, produto, { ...produto, name: 'Outro' }] };
    const dados = await simular([catalogo], [categoria, segunda], [item], { item, products: [] }, lista).resultado;
    expect(dados.categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente }]);
    expect(dados.categorias[1].itens[0]).not.toHaveProperty('pendencia');
  });
  it('omite a identidade de contexto repetida simultaneamente em dois canais do mesmo item', async () => {
    const canal = { ...outroCanal, itemContextId: contexto.itemContextId, externalCode: 'OUTRO', status: 'UNAVAILABLE' };
    for (const contextModifiers of [[contexto, canal], [canal, contexto]]) {
      const lista = { ...envelope, items: [{ ...item, contextModifiers }] };
      const dados = await simular([catalogo], [categoria], lista).resultado;
      expect(dados.categorias[0].itens).toStrictEqual([{ ...projecao, itemContextoId: null, pendencia: 'CONTEXTO_AMBIGUO' }]);
    }
  });
  it('prioriza divergência de produto sem expor o identificador de contexto compartilhado', async () => {
    const contextModifiers = [contexto, { ...outroCanal, itemContextId: contexto.itemContextId }];
    const lista = { ...envelope, items: [{ ...item, contextModifiers }], products: [produto, { ...produto, name: 'Outro' }] };
    const dados = await simular([catalogo], [categoria], lista).resultado;
    expect(dados.categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente, itemContextoId: null }]);
  });
  it('mantém a venda pendente se dois canais simultâneos fora do DEFAULT compartilham identidade', async () => {
    const compartilhados = [outroCanal, { ...outroCanal, catalogContext: 'INDOOR' }];
    for (const contextModifiers of [compartilhados, [contexto, ...compartilhados]]) {
      const lista = { ...envelope, items: [{ ...item, contextModifiers }] };
      const dados = await simular([catalogo], [categoria], lista).resultado;
      expect(dados.categorias[0].itens).toStrictEqual([{
        ...projecao, itemContextoId: null, pendencia: 'CONTEXTO_AMBIGUO',
        codigoExterno: contextModifiers.includes(contexto) ? contexto.externalCode : item.externalCode,
      }]);
    }
  });
  it('lê um só detalhe de duas linhas iguais e conta a venda única confirmada', async () => {
    const dupla = [{ id: item.id }, { id: item.id }];
    const { resultado, ler } = simular([catalogo], [{ ...categoria, itemsCount: 1 }], dupla, { item, products: [produto] });
    expect(await resultado).toEqual(esperado);
    expect(ler).toHaveBeenCalledTimes(4);
    const lista = { ...envelope, items: [item, { ...item }] };
    await expect(simular([catalogo], [{ ...categoria, itemsCount: 2 }], lista).resultado)
      .rejects.toMatchObject({ regra: 'cobertura' });
  });
  it.each([{ price: { value: 42 } }, { productId: id(45) }, { status: 'UNAVAILABLE' }, { externalCode: 'OUTRO-2' }])(
    'não descarta divergência na mesma venda antes da projeção (%#)', async campo => {
      const lista = { ...envelope, items: [item, { ...item, ...campo }] };
      await expect(simular([catalogo], [categoria], lista).resultado)
        .rejects.toMatchObject({ regra: 'contradicao', campo: 'items' });
    });
  it('continua verificando a origem de todas as cópias antes de descartar campos', async () => {
    const lista = { ...envelope, products: [produto, { ...produto, merchantId: id(80) }] };
    await expect(simular([catalogo], [categoria], lista).resultado).rejects.toMatchObject({ regra: 'origem' });
  });
  it('não atribui a outra venda um ID de contexto omitido, em qualquer ordem', async () => {
    const canal = { ...outroCanal, itemContextId: contexto.itemContextId };
    for (const modificadores of [[canal], [canal, contexto]]) {
      const outra = { ...item, id: id(45), contextModifiers: modificadores };
      for (const items of [[item, outra], [outra, item]]) {
        await expect(simular([catalogo], [categoria], { ...envelope, items }).resultado)
          .rejects.toMatchObject({ regra: 'repeticao', campo: 'itemContextId' });
      }
    }
  });
  it('isola SKU contraditório em coleções separadas mesmo quando o nome é igual', async () => {
    const a = [{ ...produto, externalCode: 'A' }], b = [{ ...produto, externalCode: 'B' }];
    const primeira = { ...item, products: a };
    const segunda = { ...item, products: b, id: id(88), contextModifiers: [] };
    for (const lista of [{ ...envelope, items: [primeira], products: b }, [primeira, segunda], [segunda, primeira]]) {
      const dados = await simular([catalogo], [categoria], lista).resultado;
      const vendas = Array.isArray(lista) ? lista : lista.items;
      expect(dados.categorias[0].itens.map(i => i.id)).toEqual(vendas.map(v => v.id));
      for (const venda of dados.categorias[0].itens) expect(venda).toMatchObject(divergente);
    }
    const reduzida = { ...primeira, categoryId: undefined };
    const leitura = await simular([catalogo], [categoria], [reduzida], { item, products: b }).resultado;
    expect(leitura.categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente }]);
    const semReferencia = { ...primeira, productId: null };
    const semProduto = await simular([catalogo], [categoria], [semReferencia],
      { item: { ...item, productId: null }, products: b }).resultado;
    expect(semProduto.categorias[0].itens).toStrictEqual([{ ...projecao, produtoId: null, nomeProduto: null }]);
  });
  it('não escolhe entre nomes incompatíveis no envelope, na venda ou no detalhe', async () => {
    const products = [{ ...produto, name: 'Outro' }];
    const naLinha = { ...item, products };
    const noEnvelope = await simular([catalogo], [categoria], { ...envelope, items: [naLinha] }).resultado;
    expect(noEnvelope.categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente }]);
    const reduzida = { ...naLinha, categoryId: undefined };
    const noDetalhe = await simular([catalogo], [categoria], [reduzida], { item, products: [produto] }).resultado;
    expect(noDetalhe.categorias[0].itens).toStrictEqual([{ ...projecao, ...divergente }]);
  });
  it('não preenche um produto ausente com o da venda anterior e confere os contextos do detalhe', async () => {
    const a = { ...item, products: [produto] };
    const b = { ...item, id: id(88), contextModifiers: [] };
    const dados = await simular([catalogo], [categoria], [a, b], { item: b, products: [] }).resultado;
    expect(dados.categorias[0].itens.map(i => i.produtoId)).toEqual([produto.id, null]);
    expect(dados.categorias[0].itens[1]).not.toHaveProperty('pendencia');
    await expect(simular([catalogo], [categoria], [a, b], { item: { ...b, contextModifiers: [contexto] }, products: [] }).resultado)
      .rejects.toMatchObject({ regra: 'repeticao', campo: 'itemContextId' });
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
      [{ ...projecao, pendencia: 'PRODUTO_DIVERGENTE' }], [{ ...projecao, pendencia: 'CONTEXTO_AMBIGUO' }],
      [{ ...projecao, pendencia: 'OUTRA' }], [{ ...projecao, ...divergente, nomeProduto: 'Resíduo' }],
      [projecao, { ...projecao, id: id(9), nomeProduto: 'Outro', itemContextoId: id(10) }],
      [projecao, { ...projecao, id: id(9) }], [projecao, { ...projecao, itemContextoId: null }]]) {
      expect(esquemaInventario.safeParse({ ...esperado, categorias: [{ ...esperado.categorias[0], itens }] }).success).toBe(false);
    }
  });
});
