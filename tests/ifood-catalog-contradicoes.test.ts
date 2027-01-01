import { describe, expect, it } from 'vitest';
import { capturarCatalogDetalhado, validarCoberturaDetalhada } from '@/lib/integracoes/ifood/captura-catalog-detalhada';
import { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';

const id = (n: number) => 'abcd0000-0000-4000-8000-' + String(n).padStart(12, '0');
const origem = { parceiroId: 'rede', lojaId: 'loja', marcaId: null, moduloId: 'modulo', merchantId: id(1) };
const base = '/catalog/v2.0/merchants/' + origem.merchantId;
const fotos = 'https://static-images.ifood.com.br/pratos/';
const caminho = origem.merchantId + '/principal.png';
const status = 'AVAILABLE';

// Duas vendas distintas compartilham as relações da primeira categoria.
// A lista e cada flat são cópias independentes para testar divergências reais.
function cenario(categoria = 'Doces-A', categoryId = categoria) {
  const catalogo = { catalogId: 'Menu-A', groupId: 'Cardapio-B', context: ['DEFAULT', 'INDOOR'], status, modifiedAt: 1 };
  const item = (n: number) => ({
    id: id(n), productId: id(20), type: 'DEFAULT', categoryId, status, price: { value: 25 },
    contextModifiers: [
      { catalogContext: 'DEFAULT', itemContextId: id(n + 100) },
      { catalogContext: 'INDOOR', itemContextId: id(n + 200), price: { value: 22 } },
    ],
  });
  const vinculos = [{ id: id(30), index: 0, min: 0, max: 2 }, { id: id(31), index: 1, min: 1, max: 1 }];
  const grupo = (n: number, optionIds: string[]) => ({
    id: id(n), name: 'Grupo ' + n, status, optionGroupType: 'OFFER_UNIT', optionIds,
  });
  const opcao = (n: number) => ({
    id: id(n), productId: id(n + 10), status, price: { value: 3 },
    contextModifiers: [
      { catalogContext: 'DEFAULT', optionContextId: id(n + 100), status },
      { catalogContext: 'INDOOR', optionContextId: id(n + 200), status, price: { value: 2 } },
    ],
  });
  const products: { id: string; name: string; imagePath?: string; optionGroups?: typeof vinculos }[] = [
    { id: id(20), name: 'Prato', imagePath: caminho, optionGroups: vinculos },
    ...[50, 51, 52].map(n => ({ id: id(n), name: 'Produto ' + n })),
  ];
  const relacoes = {
    products,
    optionGroups: [grupo(30, [id(40), id(41)]), grupo(31, [id(42)])],
    options: [opcao(40), opcao(41), opcao(42)],
  };
  const lista = structuredClone({ categoryId, items: [item(10), item(11)], ...relacoes });
  const flats = lista.items.map(venda => structuredClone({ item: venda, ...relacoes }));
  const declaracao = { id: categoria, name: 'Doces', status, itemsCount: 2 };
  const respostas = new Map<string, unknown>([
    [base + '/catalogs', [catalogo]],
    [base + '/catalogs/Menu-A/categories?includeItems=false', [declaracao]],
    [base + '/categories/' + categoryId + '/items', lista],
  ]);
  for (const flat of flats) respostas.set(base + '/items/' + flat.item.id + '/flat', flat);
  const chamadas: string[] = [];
  const capturar = () => capturarCatalogDetalhado(origem, async rota => {
    chamadas.push(rota);
    if (!respostas.has(rota)) throw new Error('Rota inesperada');
    return respostas.get(rota);
  });
  async function confirmar() {
    const antes = structuredClone(respostas);
    const { inventario, envelope, ofertas } = await capturar();
    expect(chamadas).toEqual([...respostas.keys()]);
    expect(respostas).toEqual(antes);
    expect(envelope.categorias[0].detalhes).toEqual(flats);
    expect(inventario.categorias[0].id).toBe(categoryId);
    expect(inventario.categorias[0].itens.map(i => i.produtoId)).toEqual([id(20), id(20)]);
    expect(ofertas).toHaveLength(4);
    expect(ofertas.map(o => o.preco)).toEqual([25, 22, 25, 22]);
    expect(ofertas.every(o => o.opcoes.length === 3)).toBe(true);
    const relido = lerProjecaoCardapio(envelope.origem, JSON.parse(JSON.stringify(envelope)));
    if (relido.versao !== 2) throw new Error('Esperada captura V2.');
    expect(relido.ofertas).toEqual(ofertas);
    expect(validarCoberturaDetalhada(inventario, relido.captura, relido.ofertas)).toBe(true);
    return ofertas;
  }
  async function recusar() {
    await expect(capturar()).rejects.toThrow();
    // Uma falha por rota errada ou repetida não é prova da recusa dos dados.
    expect(chamadas.length).toBeGreaterThanOrEqual(3);
    expect(chamadas).toEqual([...respostas.keys()].slice(0, chamadas.length));
  }
  return { lista, flats, chamadas, recusar, confirmar, capturar, declaracao };
}

describe('C2 · equivalência por identidade na lista de categoria e nos detalhes', () => {
  it('mantém identificadores opacos, duas vendas e seus contextos', async () => {
    await cenario().confirmar();
  });

  it('aceita o grupo repetido na primeira lista com optionIds em outra ordem e UUIDs equivalentes', async () => {
    const t = cenario();
    const g = t.lista.optionGroups[0];
    t.lista.optionGroups.push({ ...g, id: g.id.toUpperCase(), optionIds: [id(41).toUpperCase(), id(40)] });
    await t.confirmar();
  });

  it('preserva vínculos com os mesmos índices e limites fora de ordem entre a lista e os flats', async () => {
    const t = cenario();
    t.flats[1].products[0].optionGroups!.reverse();
    const ofertas = await t.confirmar();
    for (const o of ofertas) expect(o.opcoes.find(p => p.grupoId === id(30))).toMatchObject({ min: 0, max: 2 });
  });

  it('reconhece produto repetido na lista com os mesmos vínculos em outra ordem', async () => {
    const t = cenario();
    const outro = structuredClone(t.lista.products[0]);
    outro.optionGroups!.reverse();
    t.lista.products.push(outro);
    await t.confirmar();
  });

  it('reconhece a mesma opção repetida com modificadores em outra ordem', async () => {
    const t = cenario();
    const outra = structuredClone(t.lista.options[0]);
    outra.contextModifiers.reverse();
    t.lista.options.push(outra);
    const ofertas = await t.confirmar();
    expect(ofertas.map(o => o.opcoes[0].preco)).toEqual([3, 2, 3, 2]);
  });

  it('aceita caixa diferente na categoria somente para UUID', async () => {
    await cenario(id(2).toUpperCase(), id(2)).confirmar();
  });

  it.each([true, false])('confirma foto relativa e URL exata da mesma loja, URL no flat = %s', async noFlat => {
    const t = cenario();
    for (const r of noFlat ? t.flats : [t.lista]) r.products[0].imagePath = fotos + caminho;
    const ofertas = await t.confirmar();
    expect(ofertas[0].imagem).toBe(noFlat ? fotos + caminho : caminho);
  });

  it.each([true, false])('preserva o UUID e o arquivo literais da própria loja, URL no flat = %s', async noFlat => {
    const t = cenario();
    const original = origem.merchantId.toUpperCase() + '/Prato_A-1.JpEg';
    t.lista.products[0].imagePath = (noFlat ? '' : fotos) + original;
    for (const flat of t.flats) flat.products[0].imagePath = (noFlat ? fotos : '') + original;
    const ofertas = await t.confirmar();
    expect(ofertas.every(o => o.imagem === t.flats[0].products[0].imagePath)).toBe(true);
  });

  it('não confunde um UUID no nome do arquivo com uma pasta divergente', async () => {
    const t = cenario();
    const imagem = origem.merchantId + '/' + id(999) + '.png';
    t.lista.products[0].imagePath = imagem;
    for (const flat of t.flats) flat.products[0].imagePath = fotos + imagem;
    const ofertas = await t.confirmar();
    expect(ofertas.every(o => o.imagem === fotos + imagem)).toBe(true);
  });

  it.each([id(999), id(999) + '/foto.png', origem.merchantId + '/' + id(999) + '/foto.png'])(
    'preserva o bloqueio de referência divergente também na releitura em uma extensão · %#', async imagePath => {
      const { envelope } = await cenario().capturar();
      const referencia = { id: id(1000), imagePath: caminho };
      for (const detalhe of envelope.categorias[0].detalhes) {
        Object.assign(detalhe.products[0], { extensao: { products: [referencia] } });
      }
      expect(lerProjecaoCardapio(envelope.origem, envelope).versao).toBe(2);
      referencia.imagePath = imagePath;
      expect(() => lerProjecaoCardapio(envelope.origem, envelope)).toThrow();
    });

  it('não equipara duas chaves de arquivo diferentes só por conterem o mesmo UUID', async () => {
    const t = cenario();
    t.lista.products[0].imagePath = fotos + origem.merchantId.toUpperCase() + '/principal.png';
    await expect(t.capturar()).rejects.toMatchObject({
      regra: 'contradicao', diagnostico: { campo: 'imagePath', conflito: 'lista-detalhe' },
    });
    expect(t.chamadas).toHaveLength(4);
  });

  it('interrompe no grupo divergente da categoria antes de pedir os itens', async () => {
    const t = cenario();
    Object.assign(t.declaracao, { groupId: 'Cardapio-C' });
    await expect(t.capturar()).rejects.toMatchObject({ regra: 'origem' });
    expect(t.chamadas).toHaveLength(2);
  });

  it.each(['price', 'optionContextId'])('identifica %s ausente no detalhe sem expor a lista', async campo => {
    const t = cenario();
    if (campo === 'price') Object.assign(t.flats[0].item, { price: null });
    else Reflect.deleteProperty(t.flats[0].options[0].contextModifiers[0], campo);
    await expect(t.capturar()).rejects.toMatchObject({
      regra: 'contradicao', diagnostico: { campo, conflito: 'lista-detalhe' },
    });
    expect(t.chamadas).toHaveLength(4);
  });

  it.each([
    fotos + id(999).toUpperCase() + '/Prato_A-1.JpEg',
    fotos.toUpperCase() + caminho, fotos + origem.merchantId + '/pasta/foto.png',
    fotos + origem.merchantId + '/%2e%2e/foto.png', fotos + origem.merchantId + '/arquivo.png?x=valor',
  ])('não flexibiliza a origem em extensões descartadas · %#', async imagePath => {
    const t = cenario();
    Object.assign(t.lista.options[0], { dados: [{ imagePath }] });
    await expect(t.capturar()).rejects.toMatchObject({ regra: 'origem' });
    expect(t.chamadas).toHaveLength(3);
  });

  it('confere os limites declarados no grupo da lista contra os vínculos do flat', async () => {
    const t = cenario();
    Object.assign(t.lista.optionGroups[0], { min: 0, max: 2 });
    const ofertas = await t.confirmar();
    expect(ofertas[0].opcoes[0]).toMatchObject({ min: 0, max: 2 });
  });

  it.each(['item', 'opção'])('não troca preço nulo explícito do modificador por herança positiva do flat · %s', async alvo => {
    const t = cenario();
    const venda = alvo === 'item' ? t.lista.items[0] : t.lista.options[0];
    Object.assign(venda.contextModifiers[0], { price: null });
    await t.recusar();
    expect(t.chamadas).not.toContain(base + '/items/' + id(11) + '/flat');
  });

  it.each([{ price: { value: 0 } }, { status: 'UNAVAILABLE' }, { item: { price: { value: 99 } } }])
  ('rejeita declaração comercial contraditória da categoria na captura e na releitura · %#', async mudanca => {
    const t = cenario();
    const items = structuredClone(t.lista.items);
    Object.assign(items[0], mudanca);
    Object.assign(t.declaracao, { items });
    await t.recusar();
    expect(t.chamadas).toHaveLength(4);
    const { envelope } = await cenario().capturar();
    Object.assign(envelope.categorias[0].categoria, { items });
    expect(() => lerProjecaoCardapio(envelope.origem, envelope)).toThrow();
  });

  it.each(['parceiroId', 'lojaId', 'marcaId', 'moduloId'])('bloqueia %s estranho ainda na listagem', async campo => {
    const t = cenario();
    Object.assign(t.lista.options[0], { extensao: { [campo]: 'outra-origem' } });
    await expect(t.capturar()).rejects.toMatchObject({ regra: 'origem' });
    expect(t.chamadas).toHaveLength(3);
  });

  it.each([fotos + caminho + '?assinatura=privada', fotos + id(999) + '/principal.png', id(999) + '/outra.jpg',
    'https://outro.example/foto.jpg', '/foto.jpg', 'teste/../foto.jpg', 'foto.jpg#segredo'])
  ('não guarda URL ou caminho não comprovado mesmo se idêntico nos dois recursos · %#', async imagePath => {
    const t = cenario();
    for (const r of [t.lista, ...t.flats]) Object.assign(r.products[0], { imagePath });
    await expect(t.capturar()).rejects.toMatchObject({ regra: 'origem' });
    expect(t.chamadas).toHaveLength(3);
  });

  it.each(['categoria opaca', 'opção omitida', 'preço', 'limite', 'índice', 'outra loja', 'host', 'caixa no arquivo'])
  ('bloqueia divergência de %s sem repetir rotas', async caso => {
    const t = cenario();
    const { lista } = t;
    if (caso === 'categoria opaca') t.flats[0].item.categoryId = 'doces-a';
    if (caso === 'opção omitida') lista.optionGroups.push({ ...lista.optionGroups[0], optionIds: [id(41)] });
    if (caso === 'preço') {
      const outra = structuredClone(lista.options[0]);
      Object.assign(outra.contextModifiers[1], { price: { value: 8 } });
      lista.options.push(outra);
    }
    if (caso === 'limite') Object.assign(lista.optionGroups[0], { min: 1, max: 2 });
    if (caso === 'índice') lista.products[0].optionGroups![1].index = 7;
    if (caso === 'outra loja') lista.products[0].imagePath = fotos + id(999) + '/principal.png';
    if (caso === 'host') lista.products[0].imagePath = 'https://static-images.ifood.com.br.example/pratos/' + caminho;
    if (caso === 'caixa no arquivo') lista.products[0].imagePath = fotos + origem.merchantId + '/Principal.png';
    await t.recusar();
    if (caso === 'índice') expect(t.chamadas).toHaveLength(4);
  });
});
