import { describe, expect, it } from 'vitest';
import { montarEscritaOficial } from '@/lib/integracoes/ifood/catalog-oficial-escrita';
import { ErroContratoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';
import { conferirItemOficial, conferirItemTeste, montarItemTeste, type EntradaItemTeste } from '@/lib/integracoes/ifood/catalog-test-item';

const id = (n: number) => 'abcd0000-0000-4000-8000-' + String(n).padStart(12, '0');
const loja = id(1), catalogo = id(2), categoria = id(3);
const base = '/catalog/v2.0/merchants/' + loja;
const simples: EntradaItemTeste = {
  id: id(4), produtoId: id(5), nome: 'Produto Teste', descricao: 'Lanche de teste',
  precoCentavos: 1999, imagem: loja + '/principal.jpg', grupos: [],
};
const composto: EntradaItemTeste = {
  ...simples,
  grupos: [{
    id: id(6), nome: 'Adicionais', min: 0, max: 2,
    opcoes: [
      { id: id(7), produtoId: id(8), nome: 'Molho', precoCentavos: 119, imagem: loja + '/molho.png' },
      { id: id(9), produtoId: id(10), nome: 'Queijo', precoCentavos: 279, imagem: loja + '/queijo.jpg' },
    ],
  }],
};
const requisicao = (etapa: number, item = composto) =>
  montarEscritaOficial(loja, etapa, categoria, item, catalogo);

// Fixture do GET independente do PUT, com opções e produtos em outra ordem.
function leituraOficial(etapa: number, porCanal = true) {
  const esperado = structuredClone(etapa === 10 ? simples : composto);
  esperado.nome = etapa >= 12 ? 'Produto Teste Especial' : 'Produto Teste';
  esperado.imagem = loja + (etapa >= 12 ? '/especial.jpg' : '/principal.jpg');
  esperado.precoCentavos = etapa >= 14 ? 2490 : 2290;
  const segunda = etapa >= 13 ? 'Tomate Assado' : 'Tomate';
  const foto = loja + (etapa >= 13 ? '/assado.jpg' : '/tomate.jpg');
  if (etapa >= 11) {
    Object.assign(esperado.grupos[0].opcoes[0], { nome: 'Queijo', precoCentavos: 350, imagem: loja + '/queijo.jpg' });
    Object.assign(esperado.grupos[0].opcoes[1], { nome: segunda, precoCentavos: etapa >= 15 ? 300 : 250, imagem: foto });
  }
  const venda = (n: number, base: number, atual: number, pausa: boolean) => {
    const status = pausa ? 'UNAVAILABLE' : 'AVAILABLE';
    return { id: id(n), externalCode: id(n), productId: id(n + 1), status: porCanal ? 'AVAILABLE' : status,
      price: { value: porCanal ? base : atual },
      contextModifiers: porCanal ? [{ catalogContext: 'DEFAULT', status, price: { value: atual } }] : [],
    };
  };
  const produto = (n: number, name: string, path: string) => ({ id: id(n), externalCode: id(n), name,
    imagePath: 'https://static-images.ifood.com.br/pratos/' + path });
  const flat = {
    item: { ...venda(4, 22.9, etapa >= 14 ? 24.9 : 22.9, etapa === 17), categoryId: categoria, type: 'DEFAULT' },
    products: [
      { ...produto(5, esperado.nome, esperado.imagem), description: esperado.descricao,
        optionGroups: etapa >= 11 ? [{ id: id(6), min: 0, max: 2 }] : [] },
      ...(etapa >= 11 ? [produto(10, segunda, foto), produto(8, 'Queijo', loja + '/queijo.jpg')] : []),
    ],
    optionGroups: etapa >= 11 ? [{ id: id(6), name: 'Adicionais', optionGroupType: 'OFFER_UNIT',
      status: 'AVAILABLE', optionIds: [id(9), id(7)] }] : [],
    options: etapa >= 11 ? [venda(9, 2.5, etapa >= 15 ? 3 : 2.5, etapa >= 16), venda(7, 3.5, 3.5, false)] : [],
  };
  return { esperado, flat };
}

describe('escritas da homologação de Catalog Food', () => {
  it('cria a categoria no catálogo sem incluir parâmetros de listagem', () => {
    const externalCode = 'ff-'+id(4).replaceAll('-','');
    expect(montarEscritaOficial(loja.toUpperCase(), 9, null, null, catalogo, externalCode)).toStrictEqual({
      metodo: 'POST', familia: 'catalog', caminho: base + '/catalogs/' + catalogo + '/categories',
      corpo: { name: 'Teste Homologação', externalCode, status: 'AVAILABLE', template: 'DEFAULT' },
    });
  });

  it('cadastra o produto ativo com foto e preserva sua identidade ao incluir o grupo', () => {
    const item = { id: id(4), productId: id(5), externalCode: id(4), price: { value: 19.99 },
      status: 'AVAILABLE', type: 'DEFAULT', categoryId: categoria };
    const principal = { id: id(5), externalCode: id(5), name: 'Produto Teste', description: 'Lanche de teste',
      imagePath: loja + '/principal.jpg', serving: 'SERVES_1' };
    const put = { metodo: 'PUT', familia: 'catalog', caminho: base + '/items' };
    expect(requisicao(10, simples)).toStrictEqual({ ...put, corpo: {
      item, products: [principal], options: [], optionGroups: [],
    } });
    const vinculo = { id: id(6), index: 0, min: 0, max: 2 };
    expect(requisicao(11)).toStrictEqual({ ...put, corpo: {
      item,
      products: [
        { ...principal, optionGroups: [vinculo] },
        { id: id(8), externalCode: id(8), name: 'Molho', imagePath: loja + '/molho.png', serving: 'NOT_APPLICABLE' },
        { id: id(10), externalCode: id(10), name: 'Queijo', imagePath: loja + '/queijo.jpg', serving: 'NOT_APPLICABLE' },
      ],
      optionGroups: [{ ...vinculo, name: 'Adicionais', externalCode: id(6), status: 'AVAILABLE',
        optionGroupType: 'OFFER_UNIT', optionIds: [id(7), id(9)] }],
      options: [
        { id: id(7), productId: id(8), externalCode: id(7), price: { value: 1.19 },
          status: 'AVAILABLE', index: 0, fractions: [], contextModifiers: [] },
        { id: id(9), productId: id(10), externalCode: id(9), price: { value: 2.79 },
          status: 'AVAILABLE', index: 1, fractions: [], contextModifiers: [] },
      ],
    } });
    expect(() => montarItemTeste(loja, categoria, composto)).toThrow(ErroContratoCatalog);
  });

  it('edita nome e foto pelo ID de produto sem alterar preço, status ou a primeira opção', () => {
    const editar = structuredClone(composto);
    editar.nome = 'Lanche especial';
    editar.imagem = loja + '/especial.jpg';
    expect(requisicao(12, editar)).toStrictEqual({
      metodo: 'PATCH', familia: 'catalog', caminho: base + '/products/' + id(5),
      corpo: { name: 'Lanche especial', imagePath: loja + '/especial.jpg' },
    });
    editar.grupos[0].opcoes[1].nome = 'Queijo duplo';
    editar.grupos[0].opcoes[1].imagem = loja + '/duplo.jpg';
    expect(requisicao(13, editar)).toStrictEqual({
      metodo: 'PATCH', familia: 'catalog', caminho: base + '/products/' + id(10),
      corpo: { name: 'Queijo duplo', imagePath: loja + '/duplo.jpg' },
    });
  });

  it.each([
    [14, 'items/price', { itemId: id(4), price: { value: 21.49 } }],
    [15, 'options/price', { optionId: id(9), price: { value: 4.79 } }],
    [16, 'options/status', { optionId: id(9), status: 'UNAVAILABLE' }],
    [17, 'items/status', { itemId: id(4), status: 'UNAVAILABLE' }],
  ] as const)('na etapa %d altera somente o campo solicitado em %s', (etapa, caminho, corpo) => {
    const alvo = structuredClone(composto);
    alvo.precoCentavos = 2149;
    alvo.grupos[0].opcoes[1].precoCentavos = 479;
    const antes = structuredClone(alvo);
    expect(requisicao(etapa, alvo)).toStrictEqual({
      metodo: 'PATCH', familia: 'catalog', caminho: base + '/' + caminho, corpo,
    });
    expect(alvo).toStrictEqual(antes);
  });

  it.each([0, 8, 9, 10, 14.5, 18, NaN, Infinity])('recusa etapa inválida para item composto (%s)', etapa => {
    expect(() => requisicao(etapa)).toThrow(ErroContratoCatalog);
  });

  it('rejeita categorias, lojas e catálogos inconsistentes', () => {
    expect(() => montarEscritaOficial(loja, 9, categoria, null, catalogo)).toThrow(ErroContratoCatalog);
    expect(() => montarEscritaOficial(loja, 9, null, null, '../outra')).toThrow(ErroContratoCatalog);
    expect(() => montarEscritaOficial(loja, 10, null, simples, catalogo)).toThrow(ErroContratoCatalog);
    expect(() => montarEscritaOficial(loja, 10, categoria, null, catalogo)).toThrow(ErroContratoCatalog);
    for (const destino of [catalogo, loja, id(9), '../outra', 'cat?loja=outra']) {
      expect(() => montarEscritaOficial(loja, 15, destino, composto, catalogo)).toThrow(ErroContratoCatalog);
    }
    expect(() => montarEscritaOficial(id(11), 13, categoria, composto, catalogo)).toThrow(ErroContratoCatalog);
    expect(() => montarEscritaOficial(loja, 14, categoria, composto, id(8))).toThrow(ErroContratoCatalog);
  });

  it('exige o nome oficial ao cadastrar e as fotos de cada produto', () => {
    expect(() => requisicao(10, { ...simples, nome: 'Outro' })).toThrow(ErroContratoCatalog);
    expect(() => requisicao(10, { ...simples, imagem: undefined })).toThrow(ErroContratoCatalog);
    expect(() => requisicao(11, { ...composto, nome: 'Outro' })).toThrow(ErroContratoCatalog);
    for (const imagem of [undefined, loja + '/molho.png', id(2) + '/q.jpg', 'https://outra/foto.jpg']) {
      const invalido = structuredClone(composto);
      invalido.grupos[0].opcoes[1].imagem = imagem;
      expect(() => requisicao(11, invalido)).toThrow(ErroContratoCatalog);
    }
  });

  it('recusa identidade duplicada, quantidade incorreta de opções e preços ambíguos', () => {
    const invalido = structuredClone(composto);
    invalido.grupos[0].opcoes[1].id = id(4).toUpperCase();
    expect(() => requisicao(16, invalido)).toThrow(ErroContratoCatalog);
    invalido.grupos[0].opcoes.pop();
    expect(() => requisicao(13, invalido)).toThrow(ErroContratoCatalog);
    for (const precoCentavos of [0, -1, 10_000_001, 0.51, Infinity]) {
      expect(() => requisicao(14, { ...composto, precoCentavos })).toThrow(ErroContratoCatalog);
    }
  });
});

describe('conferência de Catalog Food após cada escrita oficial', () => {
  it.each([10, 11, 12, 13, 14, 15, 16, 17])('confere etapa %d na raiz e por DEFAULT', etapa => {
    for (const porCanal of [true, false]) {
      const { esperado, flat } = leituraOficial(etapa, porCanal);
      conferirItemOficial(loja, categoria, esperado, flat, etapa);
      if (etapa >= 11) {
        expect(() => conferirItemTeste(loja, categoria, esperado, flat)).toThrow(ErroContratoCatalog);
      }
    }
  });

  it.each([10, 11, 12, 13, 14, 15, 16, 17])('recusa repetir a leitura anterior como prova da etapa %d', etapa => {
    const { esperado } = leituraOficial(etapa);
    const anterior = etapa === 10 ? {} : leituraOficial(etapa - 1).flat;
    expect(() => conferirItemOficial(loja, categoria, esperado, anterior, etapa)).toThrow(ErroContratoCatalog);
  });

  it.each<[string, (flat: ReturnType<typeof leituraOficial>['flat']) => void]>([
    ['categoria alheia', f => { f.item.categoryId = id(25); }],
    ['outro item', f => { f.item.id = id(26); }],
    ['produto de opção trocado', f => { f.options[0].productId = id(8); }],
    ['outro grupo', f => { f.optionGroups[0].id = id(27); }],
    ['grupo adicional', f => { f.optionGroups.push({ ...f.optionGroups[0], id: id(28) }); }],
    ['opção extra', f => { f.options.push({ ...f.options[0], id: id(29) }); }],
    ['opções repetidas', f => { f.optionGroups[0].optionIds = [id(9), id(9)]; }],
    ['nome anterior', f => { f.products[1].name = 'Tomate'; }],
    ['foto trocada', f => { f.products[1].imagePath = f.products[2].imagePath; }],
    ['preço da raiz arbitrário no item', f => { f.item.price.value = 20; }],
    ['preço da raiz arbitrário na opção', f => { f.options[0].price.value = 4; }],
    ['preço errado em DEFAULT', f => { f.item.contextModifiers[0].price.value = 22.9; }],
    ['preço anterior na opção', f => { f.options[0].contextModifiers[0].price.value = 2.5; }],
    ['canal estranho', f => { f.item.contextModifiers[0].catalogContext = 'INDOOR'; }],
    ['canal duplicado', f => { f.options[0].contextModifiers.push(f.options[0].contextModifiers[0]); }],
    ['item ativo na entrega apesar da raiz pausada', f => {
      f.item.status = 'UNAVAILABLE'; f.item.contextModifiers[0].status = 'AVAILABLE';
    }],
    ['segunda opção reativada', f => { f.options[0].contextModifiers[0].status = 'AVAILABLE'; }],
    ['primeira opção pausada na entrega', f => { f.options[1].contextModifiers[0].status = 'UNAVAILABLE'; }],
    ['primeira opção pausada na raiz', f => { f.options[1].status = 'UNAVAILABLE'; }],
  ])('rejeita %s mesmo quando as outras alterações foram confirmadas', (_, alterar) => {
    const { esperado, flat } = leituraOficial(17);
    alterar(flat);
    expect(() => conferirItemOficial(loja, categoria, esperado, flat, 17)).toThrow(ErroContratoCatalog);
  });
});
