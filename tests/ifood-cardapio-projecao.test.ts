import { describe, expect, it } from 'vitest';
import { ErroContratoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';
import { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';

// Dados sintéticos. Não representam loja, preços ou vendas observados.
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const origem = {
  parceiroId: 'rede-a', lojaId: 'loja-a', marcaId: 'marca-a', moduloId: 'modulo-a',
  merchantId: id(1), catalogId: 'catalogo-A', groupId: 'grupo-A',
};
const categoria = { id: 'lanches', name: 'Lanches', status: 'AVAILABLE' };
const grupo = (n: number, opcoes: number[]) => ({
  id: id(n), name: 'Extras', status: 'AVAILABLE', optionGroupType: 'OFFER_UNIT', optionIds: opcoes.map(id),
});
const produto = (n: number) => ({ id: id(n), name: 'Produto sintético ' + n });
const opcao = (n: number) => ({
  id: id(n), productId: id(n + 10), externalCode: 'igual', status: 'AVAILABLE',
});
const item = (n: number) => ({
  item: {
    ...opcao(n), type: 'DEFAULT', categoryId: categoria.id,
    contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(100 + n), status: 'AVAILABLE' }],
  },
  products: [produto(n + 10)], optionGroups: [], options: [],
});

function exemplo() {
  const simples = item(2);
  const completo = {
    item: {
      ...simples.item, price: { value: 19.9, originalValue: 24.9 },
      contextModifiers: [...simples.item.contextModifiers, {
        catalogContext: 'INDOOR', itemContextId: id(202), price: { value: 15 }, status: 'UNAVAILABLE',
      }],
    },
    products: [
      { ...produto(12), imagePath: 'pasta/foto.png', description: 'Exemplo',
        optionGroups: [{ id: id(20), min: 0, max: 2 }, { id: id(21), min: 1, max: 1 }] },
      produto(40), produto(41), produto(42),
    ],
    optionGroups: [grupo(20, [30, 31]), grupo(21, [32])],
    options: [
      { ...opcao(30), price: { value: 0 } }, opcao(31),
      { ...opcao(32), status: 'UNAVAILABLE', contextModifiers: [{ catalogContext: 'INDOOR', status: 'AVAILABLE' }] },
    ],
  };
  return { versao: 2, origem, categorias: [{ categoria, detalhes: [completo, item(3), item(4)] }] };
}

const antigo = {
  catalogoId: origem.catalogId, grupoId: origem.groupId,
  categorias: [{ id: 'lanches', nome: 'Lanches', status: 'AVAILABLE', itens: [{
    id: id(2), nome: null, produtoId: null, nomeProduto: null, codigoExterno: null,
    itemContextoId: null, status: 'UNAVAILABLE',
  }] }],
};

describe('Catalog V2 · projeção de leitura em memória', () => {
  it('mantém a captura anterior sem completar preço, produto ou opção', () => {
    expect(lerProjecaoCardapio(origem, antigo)).toEqual({ versao: 1, inventario: antigo });
    expect(() => lerProjecaoCardapio(origem, { ...antigo, grupoId: null })).toThrow(ErroContratoCatalog);
  });

  it('conserva o detalhe, as identidades de venda e os estados por contexto sem simular disponibilidade', () => {
    const entrada = exemplo();
    const original = structuredClone(entrada);
    const resultado = lerProjecaoCardapio(origem, entrada);
    if (resultado.versao !== 2) throw Error('Esperado V2');
    expect(resultado.captura).toEqual(original);
    expect(resultado.ofertas).toHaveLength(4);
    const [padrao, local, semFoto] = resultado.ofertas;
    expect(padrao).toMatchObject({
      itemId: id(2), itemContextId: id(102), produtoId: id(12), categoriaId: 'lanches', contexto: 'DEFAULT',
      preco: 19.9, original: 24.9, imagem: 'pasta/foto.png', descricao: 'Exemplo', status: 'AVAILABLE',
    });
    expect(local).toMatchObject({ itemContextId: id(202), contexto: 'INDOOR', status: 'UNAVAILABLE', preco: 15, original: null });
    expect(semFoto).toMatchObject({ imagem: null, preco: null, opcoes: [] });
    expect(padrao.opcoes.map(o => [o.grupoId, o.opcaoId, o.preco])).toEqual([
      [id(20), id(30), 0], [id(20), id(31), null], [id(21), id(32), null],
    ]);
    expect(padrao.opcoes[2].status).toBe('UNAVAILABLE');
    expect(local.opcoes[2].status).toBe('AVAILABLE');
    expect(entrada).toEqual(original);
  });

  it.each(Object.keys(origem))('rejeita captura de outro escopo em %s', campo => {
    const dados = exemplo();
    dados.origem = { ...origem, [campo]: campo === 'merchantId' ? id(99) : 'outro' };
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it.each([
    ['versão', { versao: 3 }], ['parcial', { hasMore: true }], ['falha', { errors: ['erro'] }],
    ['id indevido', { merchantId: id(44) }], ['catálogo', { catalogId: 'catalogo-a' }],
  ])('recusa %s antes de usar qualquer ocorrência', (_, mudanca) => {
    expect(() => lerProjecaoCardapio(origem, { ...exemplo(), ...mudanca })).toThrow(ErroContratoCatalog);
  });

  it.each([
    { merchantId: id(99) }, { catalogId: 'errado' }, { categoryId: 'outra' }, { productId: id(80) },
    { status: 'INDEFINIDO' }, { price: { value: -1 } }, { price: { value: '0' } },
    { contextModifiers: [] }, { contextModifiers: [{ catalogContext: 'DEFAULT' }] },
    { contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(103) }] },
  ])('recusa escopo, identidade ou preço inválido no detalhe %#', mudanca => {
    const dados = exemplo();
    Object.assign(dados.categorias[0].detalhes[0].item, mudanca);
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it.each([
    { optionIds: [id(30), id(30)] }, { optionIds: [id(99)] }, { optionIds: [id(30)] },
    { id: id(21) }, { min: 4, max: 2 }, { merchantId: id(88) },
  ])('recusa grupo quebrado ou opção órfã %#', mudanca => {
    const dados = exemplo();
    Object.assign(dados.categorias[0].detalhes[0].optionGroups[0], mudanca);
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });
});

describe('Catalog V2 · cobertura e titularidade da ocorrência', () => {
  it.each([
    { merchant: { id: id(999) } }, { categoryId: 'outra' }, { failed: true },
    { errorType: 'INVALID' }, { error_type: 'INVALID' }, { lojaId: 'outra' },
  ])('confere a origem também em campos aninhados %#', mudanca => {
    const dados = exemplo();
    Object.assign(dados.categorias[0].detalhes[0].products[0], mudanca);
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it.each([{ items: [] }, { data: [] }, { results: [] }, { categoryId: 'outra' }])('recusa envelope concorrente %#', mudanca => {
    const dados = exemplo();
    Object.assign(dados.categorias[0].detalhes[1], mudanca);
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it.each([{ itemCount: 4 }, { itemsCount: 2 }, { items: [{ id: id(4) }] }])('não aceita categoria parcial %#', mudanca => {
    const dados = exemplo();
    dados.categorias[0].categoria = { ...categoria, ...mudanca };
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it('um UUID com outra caixa continua a mesma identidade', () => {
    const dados = exemplo();
    const [, a, b] = dados.categorias[0].detalhes;
    a.item.id = id(3).replace(/3$/, 'a');
    b.item.id = a.item.id.toUpperCase();
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it('preserva UUID original e recusa versões incompatíveis de um produto', () => {
    const dados = exemplo();
    const [, a, b] = dados.categorias[0].detalhes;
    a.item.productId = a.products[0].id = id(3).replace(/3$/, 'A');
    b.item.productId = b.products[0].id = a.item.productId.toLowerCase();
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
    b.products[0].name = a.products[0].name;
    const resultado = lerProjecaoCardapio(origem, dados);
    if (resultado.versao !== 2) throw Error('Esperado V2');
    expect(resultado.captura.categorias[0].detalhes[1].item.productId).toBe(a.item.productId);
  });

  it('um identificador de contexto de opção não identifica opções distintas', () => {
    const dados = exemplo();
    const [a, b] = dados.categorias[0].detalhes[0].options;
    for (const o of [a, b]) Object.assign(o, { contextModifiers: [{ catalogContext: 'DEFAULT', optionContextId: id(501) }] });
    expect(() => lerProjecaoCardapio(origem, dados)).toThrow(ErroContratoCatalog);
  });

  it('mantém a mesma opção em dois grupos como ocorrências diferentes', () => {
    const dados = exemplo();
    const d = dados.categorias[0].detalhes[0];
    d.optionGroups[1].optionIds.push(id(30));
    const resultado = lerProjecaoCardapio(origem, dados);
    if (resultado.versao !== 2) throw Error('Esperado V2');
    expect(resultado.ofertas[0].opcoes.filter(o => o.opcaoId === id(30)).map(o => o.grupoId)).toEqual([id(20), id(21)]);
  });
});
