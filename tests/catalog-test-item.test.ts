import { describe, expect, it } from 'vitest';
import { conferirItemTeste, conferirPrecoListaTeste, montarItemTeste, type EntradaItemTeste } from '@/lib/integracoes/ifood/catalog-test-item';
import { ErroContratoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';

const id = (n: number) => 'abcd0000-0000-4000-8000-' + String(n).padStart(12, '0');
const loja = id(1), outraLoja = id(2), categoria = 'categoria-teste';
const pratos = 'https://static-images.ifood.com.br/pratos/';
const simples: EntradaItemTeste = {
  id: id(3), produtoId: id(4), nome: 'Sanduíche de pão de queijo com rúcula, tomate e cebola roxa',
  descricao: 'Pão de queijo, rúcula, tomate e cebola roxa. Teste do catálogo.', precoCentavos: 1999, grupos: [],
};
const composto: EntradaItemTeste = {
  ...simples, imagem: loja + '/principal.png',
  grupos: [
    { id: id(5), nome: 'Molhos', min: 1, max: 1, opcoes: [
      { id: id(6), produtoId: id(7), nome: 'Alho', precoCentavos: 0, imagem: loja + '/alho.jpg' },
      { id: id(8), produtoId: id(9), nome: 'Limão', precoCentavos: 29 },
    ] },
    { id: id(10), nome: 'Extras', min: 0, max: 2, opcoes: [
      { id: id(11), produtoId: id(12), nome: 'Queijo', precoCentavos: 350 },
    ] },
  ],
};

// Resposta sintética independente do montador, com listas em outra ordem e campos adicionais do GET.
function leitura() {
  const venda = (n: number, value: number) => ({
    id: id(n), productId: id(n + 1), status: 'AVAILABLE', price: { value }, externalCode: id(n),
  });
  const produto = (n: number, name: string) => ({ id: id(n), name, externalCode: id(n) });
  const grupo = (n: number, name: string, optionIds: string[]) => ({
    id: id(n), name, status: 'AVAILABLE', optionGroupType: 'OFFER_UNIT', optionIds,
  });
  return {
    merchantId: loja, item: {
      ...venda(3, 19.99), categoryId: categoria, type: 'DEFAULT',
      contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(13), price: { value: 19.99 },
        status: 'AVAILABLE', externalCode: id(3) }],
    },
    products: [
      { ...produto(7, 'Alho'), imagePath: loja + '/alho.jpg' }, produto(12, 'Queijo'),
      { ...produto(4, simples.nome), description: simples.descricao, imagePath: loja + '/principal.png',
        optionGroups: [{ id: id(10), min: 0, max: 2 }, { id: id(5), min: 1, max: 1 }] },
      produto(9, 'Limão'),
    ],
    optionGroups: [grupo(10, 'Extras', [id(11)]), grupo(5, 'Molhos', [id(8), id(6)])],
    options: [venda(8, 0.29), venda(6, 0), venda(11, 3.5)],
  };
}

describe('PUT do item de homologação Catalog', () => {
  it('monta as quatro partes até no item simples e não habilita reenvio', () => {
    const chamada = montarItemTeste(loja.toUpperCase(), categoria, simples);
    expect(chamada).toEqual({
      metodo: 'PUT', familia: 'catalog', caminho: '/catalog/v2.0/merchants/' + loja + '/items',
      corpo: {
        item: {
          id: id(3), productId: id(4), categoryId: categoria, type: 'DEFAULT', status: 'AVAILABLE',
          price: { value: 19.99 }, externalCode: id(3),
        },
        products: [{ id: id(4), name: simples.nome, description: simples.descricao, externalCode: id(4), serving: 'SERVES_1' }],
        optionGroups: [], options: [],
      },
    });
    conferirItemTeste(loja, categoria, simples, chamada.corpo);
  });

  it('vincula adicionais por UUID e mantém centavos, caminhos de foto e limites por produto', () => {
    const { corpo } = montarItemTeste(loja, categoria, composto);
    expect(corpo).toMatchObject({
      products: [
        { id: id(4), serving: 'SERVES_1', imagePath: loja + '/principal.png', optionGroups: [
          { id: id(5), min: 1, max: 1, index: 0 }, { id: id(10), min: 0, max: 2, index: 1 },
        ] },
        { id: id(7), serving: 'NOT_APPLICABLE', imagePath: loja + '/alho.jpg' },
        { id: id(9), serving: 'NOT_APPLICABLE' }, { id: id(12), serving: 'NOT_APPLICABLE' },
      ],
      optionGroups: [
        { id: id(5), externalCode: id(5), index: 0, min: 1, max: 1, optionGroupType: 'OFFER_UNIT', optionIds: [id(6), id(8)] },
        { id: id(10), externalCode: id(10), index: 1, min: 0, max: 2, optionGroupType: 'OFFER_UNIT', optionIds: [id(11)] },
      ],
      options: [
        { id: id(6), productId: id(7), price: { value: 0 }, externalCode: id(6) },
        { id: id(8), productId: id(9), price: { value: 0.29 }, externalCode: id(8) },
        { id: id(11), productId: id(12), price: { value: 3.5 }, externalCode: id(11) },
      ],
    });
    expect(corpo).toMatchObject({ options: [0, 1, 0].map(index => ({ index, fractions: [], contextModifiers: [] })) });
    conferirItemTeste(loja, categoria, composto, corpo);
  });

  it('recusa rota, categoria e identificadores fora do contrato', () => {
    expect(() => montarItemTeste('outra/loja', categoria, simples)).toThrow(ErroContratoCatalog);
    expect(() => montarItemTeste(loja, '../outra', simples)).toThrow(ErroContratoCatalog);
    expect(() => montarItemTeste(loja, simples.id, simples)).toThrow(ErroContratoCatalog);
  });

  it('permite o título de 100 caracteres, a descrição de 500 e o valor de um centavo', () => {
    const limite = { ...simples, nome: 'á'.repeat(100), descricao: 'ç'.repeat(500), precoCentavos: 1 };
    const { corpo } = montarItemTeste(loja, categoria, limite);
    expect(corpo).toMatchObject({ item: { price: { value: 0.01 } } });
    conferirItemTeste(loja, categoria, limite, corpo);
  });

  it.each<[string, (entrada: EntradaItemTeste) => void]>([
    ['ID sem versão 4', e => { e.id = e.id.replace('-4000-', '-1000-'); }],
    ['mesmo ID em tipos diferentes', e => { e.grupos[0].id = e.id.toUpperCase(); }],
    ['produto de opção repetido', e => { e.grupos[0].opcoes[0].produtoId = id(12); }],
    ['nome em branco', e => { e.nome = '   '; }],
    ['nome acima de 100 caracteres', e => { e.nome = 'a'.repeat(101); }],
    ['descrição acima de 500 caracteres', e => { e.descricao = 'a'.repeat(501); }],
    ['descrição de controle', e => { e.descricao = 'teste\u0000texto'; }],
    ['centavos fracionários', e => { e.precoCentavos = 29.5; }],
    ['item sem preço positivo', e => { e.precoCentavos = 0; }],
    ['adicional negativo', e => { e.grupos[0].opcoes[0].precoCentavos = -1; }],
    ['apenas um grupo', e => { e.grupos.pop(); }],
    ['grupo sem opções', e => { e.grupos[0].opcoes = []; }],
    ['mínimo maior que o máximo', e => { e.grupos[0].min = 2; }],
    ['limite fracionário', e => { e.grupos[0].max = 1.2; }],
    ['imagem externa', e => { e.imagem = 'https://invalido.example/foto.jpg'; }],
    ['URL de leitura no produto', e => { e.imagem = pratos + loja + '/principal.png'; }],
    ['URL de leitura no adicional', e => { e.grupos[0].opcoes[0].imagem = pratos + loja + '/alho.jpg'; }],
    ['caminho acima de 120 caracteres', e => { e.imagem = loja + '/' + 'a'.repeat(80) + '.png'; }],
    ['imagem de outra loja', e => { e.grupos[0].opcoes[0].imagem = outraLoja + '/alho.jpg'; }],
    ['código externo imposto', e => { Object.assign(e.grupos[0].opcoes[0], { externalCode: 'outro' }); }],
  ])('rejeita entrada com %s', (_, alterar) => {
    const e = structuredClone(composto);
    alterar(e);
    expect(() => montarItemTeste(loja, categoria, e)).toThrow(ErroContratoCatalog);
    expect(() => conferirItemTeste(loja, categoria, e, leitura())).toThrow(ErroContratoCatalog);
  });
});

describe('conferência do GET flat após escrita TEST', () => {
  it('não deixa o item aninhado encobrir outro preço ou contexto, nem o inverso', () => {
    const correto = { ...leitura().item, price:{value:17.36} };
    for (const erro of [{price:{value:19.99}}, {contextModifiers:[]}, {contextModifiers:null}]) {
      for (const linha of [{...correto,item:erro}, {...erro,item:correto}]) {
        expect(() => conferirPrecoListaTeste(linha, 1736, 1999)).toThrow(ErroContratoCatalog);
      }
    }
  });

  it('valida separadamente base histórica e DEFAULT do composto, inclusive após as pausas', () => {
    const flat = leitura();
    flat.item.price.value = 17.36;
    expect(() => conferirItemTeste(loja, categoria, composto, flat)).toThrow(ErroContratoCatalog);
    conferirItemTeste(loja, categoria, composto, flat, {}, 1736);
    flat.item.status = flat.item.contextModifiers[0].status = flat.options[2].status = 'UNAVAILABLE';
    conferirItemTeste(loja, categoria, composto, flat, { item:true, opcaoId:id(11) }, 1736);
    expect(() => conferirItemTeste(loja, categoria, composto, flat, {}, 1736)).toThrow(ErroContratoCatalog);
  });

  it.each<[string, (flat: ReturnType<typeof leitura>) => void]>([
    ['raiz diferente', f => { f.item.price.value = 17.37; }],
    ['DEFAULT ausente', f => { f.item.contextModifiers = []; }],
    ['DEFAULT apenas aninhado', f => {
      Object.assign(f.item, {item:{contextModifiers:f.item.contextModifiers}, contextModifiers:undefined});
    }],
    ['DEFAULT repetido', f => { f.item.contextModifiers.push(f.item.contextModifiers[0]); }],
    ['outro canal', f => { f.item.contextModifiers[0].catalogContext = 'INDOOR'; }],
    ['preço implícito', f => { Object.assign(f.item.contextModifiers[0], {price:undefined}); }],
    ['preço antigo em DEFAULT', f => { f.item.contextModifiers[0].price.value = 17.36; }],
    ['status divergente', f => { f.item.contextModifiers[0].status = 'UNAVAILABLE'; }],
    ['código divergente', f => { f.item.contextModifiers[0].externalCode = id(13); }],
    ['preço sobreposto no complemento', f => {
      Object.assign(f.options[2], {contextModifiers:[{catalogContext:'DEFAULT', price:{value:4}}]});
    }],
  ])('recusa a conferência por contexto com %s', (_, alterar) => {
    const flat = leitura();
    flat.item.price.value = 17.36;
    alterar(flat);
    expect(() => conferirItemTeste(loja, categoria, composto, flat, {}, 1736)).toThrow(ErroContratoCatalog);
  });

  it('reconhece a URL exata da foto pelo produto, inclusive nos adicionais, sem alterar o PUT', () => {
    const flat = leitura();
    Object.assign(flat.products[2], { imagePath: pratos + loja + '/principal.png' });
    Object.assign(flat.products[0], { imagePath: pratos + loja + '/alho.jpg' });
    const entrada = structuredClone(composto);
    const antes = structuredClone(flat);
    conferirItemTeste(loja, categoria, entrada, flat);
    expect(flat).toEqual(antes);
    expect(entrada).toEqual(composto);
    expect(montarItemTeste(loja, categoria, entrada).corpo).toMatchObject({
      products: [{ imagePath: loja + '/principal.png' }, { imagePath: loja + '/alho.jpg' }, {}, {}],
    });
    Object.assign(flat.products[0], { imagePath: pratos + loja + '/principal.png' });
    expect(() => conferirItemTeste(loja, categoria, entrada, flat)).toThrow(ErroContratoCatalog);
  });

  it.each([
    ['outro host', 'https://imagens.example/pratos/' + loja + '/principal.png'],
    ['subdomínio enganoso', 'https://static-images.ifood.com.br.example/pratos/' + loja + '/principal.png'],
    ['HTTP', 'http://static-images.ifood.com.br/pratos/' + loja + '/principal.png'],
    ['host em maiúsculas', 'https://STATIC-IMAGES.ifood.com.br/pratos/' + loja + '/principal.png'],
    ['porta explícita', 'https://static-images.ifood.com.br:443/pratos/' + loja + '/principal.png'],
    ['outra loja', pratos + outraLoja + '/principal.png'],
    ['pasta com caixa alterada', pratos + loja.toUpperCase() + '/principal.png'],
    ['nome com caixa alterada', pratos + loja + '/Principal.png'],
    ['caminho relativo alterado', loja + '/Principal.png'],
    ['barra adicional', pratos + '/' + loja + '/principal.png'],
    ['segmento relativo', pratos + 'outra/../' + loja + '/principal.png'],
    ['caractere codificado', pratos + loja + '/%70rincipal.png'],
    ['consulta', pratos + loja + '/principal.png?t=1'],
    ['fragmento', pratos + loja + '/principal.png#foto'],
    ['espaço no fim', pratos + loja + '/principal.png '],
  ])('recusa imagem do GET com %s', (_, imagePath) => {
    const flat = leitura();
    Object.assign(flat.products[2], { imagePath });
    expect(() => conferirItemTeste(loja, categoria, composto, flat)).toThrow(ErroContratoCatalog);
  });

  it('confere o catálogo exclusivo DEFAULT sem sobrescritas, com limites comprovados nos grupos', () => {
    const flat = leitura();
    flat.item.contextModifiers = [];
    Object.assign(flat.products[2], { optionGroups: [{ id: id(5) }, { id: id(10) }] });
    Object.assign(flat.optionGroups[0], { min: 0, max: 2, externalCode: id(10) });
    Object.assign(flat.optionGroups[1], { min: 1, max: 1, externalCode: id(5) });
    conferirItemTeste(loja, categoria, composto, flat);
    Object.assign(flat.optionGroups[1], { min: undefined });
    expect(() => conferirItemTeste(loja, categoria, composto, flat)).toThrow(ErroContratoCatalog);
  });

  it('confere por ID, aceita ordem diferente e exige o novo preço sem trocar códigos', () => {
    const flat = leitura();
    flat.products[0].id = id(7).toUpperCase();
    conferirItemTeste(loja, categoria, composto, flat);
    const alterado = structuredClone(composto);
    alterado.precoCentavos = 2001;
    alterado.grupos[0].opcoes[1].precoCentavos = 30;
    expect(() => conferirItemTeste(loja, categoria, alterado, flat)).toThrow(ErroContratoCatalog);
    flat.item.price.value = flat.item.contextModifiers[0].price.value = 20.01;
    flat.options[0].price.value = 0.3;
    conferirItemTeste(loja, categoria, alterado, flat);
  });

  it('pausa somente os alvos pedidos e exige AVAILABLE de novo na reativação', () => {
    const flat = leitura();
    const pausa = { opcaoId: id(6) };
    expect(() => conferirItemTeste(loja, categoria, composto, flat, { opcaoId: id(20) })).toThrow(ErroContratoCatalog);
    expect(() => conferirItemTeste(loja, categoria, composto, flat, pausa)).toThrow(ErroContratoCatalog);
    flat.options[1].status = 'UNAVAILABLE';
    conferirItemTeste(loja, categoria, composto, flat, pausa);
    expect(() => conferirItemTeste(loja, categoria, composto, flat, { opcaoId: id(8) })).toThrow(ErroContratoCatalog);
    flat.item.status = flat.item.contextModifiers[0].status = 'UNAVAILABLE';
    conferirItemTeste(loja, categoria, composto, flat, { ...pausa, item: true });
    expect(() => conferirItemTeste(loja, categoria, composto, flat, { item: true })).toThrow(ErroContratoCatalog);
    flat.options[1].status = 'AVAILABLE';
    conferirItemTeste(loja, categoria, composto, flat, { item: true });
    expect(() => conferirItemTeste(loja, categoria, composto, flat)).toThrow(ErroContratoCatalog);
    flat.item.status = flat.item.contextModifiers[0].status = 'AVAILABLE';
    conferirItemTeste(loja, categoria, composto, flat);
  });

  it.each<[string, (flat: ReturnType<typeof leitura>) => void]>([
    ['loja externa', f => { f.merchantId = outraLoja; }],
    ['outra loja em um produto', f => { Object.assign(f.products[0], { merchantId: outraLoja }); }],
    ['outra loja em opção', f => { Object.assign(f.options[0], { merchantId: outraLoja }); }],
    ['outra loja no contexto', f => { Object.assign(f.item.contextModifiers[0], { merchantId: outraLoja }); }],
    ['outra categoria', f => { f.item.categoryId = 'outra'; }],
    ['outro produto principal', f => { f.item.productId = id(7); }],
    ['produto ausente', f => { f.products.pop(); }],
    ['produto repetido', f => { f.products[1].id = id(7).toUpperCase(); }],
    ['nome de produto trocado', f => { f.products[1].name = 'Outro'; }],
    ['descrição divergente', f => { Object.assign(f.products[2], { description: 'Outra' }); }],
    ['foto principal removida', f => { Object.assign(f.products[2], { imagePath: null }); }],
    ['foto do adicional trocada', f => { Object.assign(f.products[0], { imagePath: composto.imagem }); }],
    ['preço fora do centavo', f => { f.options[0].price.value = 0.291; }],
    ['código da opção trocado', f => { f.options[2].externalCode = id(8); }],
    ['opção vinculada a outro produto', f => { f.options[1].productId = id(9); }],
    ['opção repetida', f => { f.options[0] = f.options[1]; }],
    ['grupo extra', f => { f.optionGroups.push({ ...f.optionGroups[0], id: id(16) }); }],
    ['grupo pausado', f => { f.optionGroups[0].status = 'UNAVAILABLE'; }],
    ['limites alterados', f => { Object.assign(f.products[2], { optionGroups: [{ id: id(10), min: 0, max: 1 }, { id: id(5), min: 1, max: 1 }] }); }],
    ['opção em grupo errado', f => { f.optionGroups[0].optionIds = [id(6)]; }],
    ['opção duplicada no grupo', f => { f.optionGroups[1].optionIds = [id(6), id(6)]; }],
    ['código do grupo trocado', f => { Object.assign(f.optionGroups[0], { externalCode: id(5) }); }],
    ['porção divergente', f => { Object.assign(f.products[2], { serving: 'SERVES_4' }); }],
    ['limites conflitantes', f => { Object.assign(f.optionGroups[0], { min: 1, max: 2 }); }],
    ['contexto declarado sem identidade', f => { Object.assign(f.item, { contextModifiers: [{ status: 'AVAILABLE' }] }); }],
    ['contexto repetido', f => { f.item.contextModifiers.push(f.item.contextModifiers[0]); }],
    ['contexto divergente', f => { f.item.contextModifiers[0].catalogContext = 'INDOOR'; }],
    ['preço por contexto divergente', f => { f.item.contextModifiers[0].price.value = 20; }],
    ['item pausado no contexto', f => { f.item.contextModifiers[0].status = 'UNAVAILABLE'; }],
    ['opção pausada no contexto', f => { Object.assign(f.options[0], { contextModifiers: [{ catalogContext: 'DEFAULT', status: 'UNAVAILABLE' }] }); }],
    ['erro na resposta', f => { Object.assign(f, { success: false }); }],
  ])('não confirma %s', (_, alterar) => {
    const flat = leitura();
    alterar(flat);
    expect(() => conferirItemTeste(loja, categoria, composto, flat)).toThrow(ErroContratoCatalog);
  });

  it('não expõe campos rejeitados nem o corpo da resposta', () => {
    const privado = 'informacao-privada-de-teste';
    const extra = { ...simples, [privado]: privado };
    expect(() => montarItemTeste(loja, categoria, extra)).toThrow(/^Dados inválidos para o item do catálogo TEST\.$/);
    expect(() => conferirItemTeste(loja, categoria, composto, { ...leitura(), error: privado }))
      .toThrow(/^O iFood não confirmou o item esperado no catálogo TEST\.$/);
  });
});
