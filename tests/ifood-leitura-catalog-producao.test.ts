import { describe, expect, it, vi } from 'vitest';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { conflitoDaListagem, conflitoDeOrigem } from '@/lib/integracoes/ifood/inventario-producao';
import { Limitador } from '@/lib/integracoes/ifood/limitador';
import { conferirCatalogProducao, importarCatalogDetalhado, importarCatalogProducao, type DependenciasCatalogProducao } from '@/lib/integracoes/ifood/leitura-catalog-producao';
import { FalhaDeRede, type PedidoHttp } from '@/lib/integracoes/ifood/transporte';

const alvo = { parceiroId: 'rede', conexaoId: 'conexao', lojaId: 'unidade', marcaId: 'marca',
  merchantId: '00000000-0000-4000-8000-000000000001', appId: 'app', clientId: 'cliente-sintetico' };
const entrada = { ...alvo, autorizacaoId: 'autorizacao' };
const app = { alvo, provedor: 'IFOOD', ambiente: 'PRODUCAO', conexao: 'ATIVA', homologacao: 'HOMOLOGADO',
  parceiroAtivo: true, lojaAtiva: true, marcaAtiva: true, revisaoConexao: 4, modulo: 'CATALOG',
  modulos: ['CATALOG'], nomeDoSegredo: 'IFOOD_CATALOG_CLIENT_SECRET', moduloId: 'modulo',
  estado: 'AUTORIZADO', autorizadoEm: 1, revisaoApp: 2, revisaoModulo: 3 };
const catalogo = { catalogId: 'catalogo-ficticio', status: 'AVAILABLE', context: ['DEFAULT'], modifiedAt: 123.45 };
const outro = '00000000-0000-4000-8000-000000000002';
const resposta = (dados: unknown, status = 200) => ({ status, cabecalhos: {}, corpo: JSON.stringify(dados) });
const acesso = resposta({ accessToken: 'token-sintetico', expiresIn: 3600 });

function cenario(lista = resposta([catalogo])) {
  const cadastro = structuredClone(app);
  const origem = vi.fn<DependenciasCatalogProducao['origem']>(async () => cadastro);
  let consumida = false;
  const consumirUmaVez = vi.fn<DependenciasCatalogProducao['consumirUmaVez']>(async solic => {
    if (consumida) return null;
    consumida = true;
    return { ...solic, expiraEm: 2000 };
  });
  const transporte = vi.fn(async (p: PedidoHttp) => p.metodo === 'POST' ? acesso : lista);
  const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
    INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'exemplo-sintetico' };
  const d = { env, origem, consumirUmaVez, transporte, armazem: armazemEmMemoria(),
    relogio: vi.fn(() => 1000), limitador: new Limitador() };
  return { d, cadastro, executar: () => conferirCatalogProducao(entrada, d) };
}

describe('Recibo de inventário sem detalhes da loja', () => {
  const categoria = { id: 'pratos', name: 'Nome reservado', status: 'AVAILABLE', index: 0 };
  const item = { id: outro, productId: outro, categoryId: categoria.id, status: 'AVAILABLE' };
  const envelope = { categoryId: categoria.id, items: [item], products: [{ id: outro, name: 'Reservado' }] };
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const segunda = { ...categoria, id: 'segunda', index: 1 };
  const conflito = { ...envelope, products: [...envelope.products, { id: outro, name: 'Outro reservado' }] };

  async function simular(respostas: (ReturnType<typeof resposta> | FalhaDeRede)[], gravar = vi.fn(async () => true)) {
    const { d } = cenario();
    d.transporte.mockImplementation(async p => {
      if (p.metodo === 'POST') return acesso;
      const proxima = respostas.shift();
      if (!proxima) throw new Error('GET inesperado');
      if (proxima instanceof FalhaDeRede) throw proxima;
      return proxima;
    });
    const resultado = await importarCatalogProducao(entrada, d, gravar);
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte).toHaveBeenCalledTimes(1 + Number('consultas' in resultado.recibo && resultado.recibo.consultas));
    expect(JSON.stringify(resultado)).not.toMatch(/reservado|sintetico|catalogo-ficticio|merchant-api|pratos|00000000|autorizacao/i);
    return resultado.recibo;
  }

  // A coleta detalhada pode parar antes do primeiro /flat. O recibo precisa
  // distinguir as causas sem expor nem reutilizar a resposta recusada.
  const pendente = { id: outro, itemContextoId: id(3), produtoId: null, nome: null, nomeProduto: null,
    codigoExterno: null, pendencia: 'PRODUTO_DIVERGENTE' as const, status: 'AVAILABLE' as const };
  const anterior = { catalogoId: catalogo.catalogId, grupoId: null,
    categorias: [{ id: categoria.id, nome: categoria.name, status: 'AVAILABLE' as const, itens: [pendente] }] };
  const duplicado = [{ id: outro, name: 'Reservado A' }, { id: outro, name: 'Reservado B' }];
  const canal = (mudar: object) => ({ contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(3),
    externalCode: 'Código reservado', status: 'AVAILABLE', ...mudar }] });
  const naLinha = (itemInterno: object) => ({ ...envelope, items: [{ ...item, name: 'Reservado',
    externalCode: 'Código reservado', ...canal({}), item: itemInterno }] });

  it.each([
    { campo: 'options', conflito: 'componente-repetido', lista: { ...envelope, options: duplicado } },
    { campo: 'optionGroups', conflito: 'componente-repetido', lista: { ...envelope, optionGroups: duplicado } },
    { campo: 'products', conflito: 'componente-repetido', lista: { ...conflito, products: [
      ...duplicado, ...duplicado.map(produto => ({ ...produto, id: id(7) })),
    ] } },
    { campo: 'products', conflito: 'sem-pendencia-compativel', lista: conflito, base: { ...anterior, grupoId: 'outro' } },
    { campo: 'products', conflito: 'produto-em-uso', lista: conflito, base: { ...anterior,
      categorias: [{ ...anterior.categorias[0], itens: [pendente, { ...pendente, id: id(4), itemContextoId: id(5),
        pendencia: undefined, produtoId: outro }] }] } },
    { campo: 'products', conflito: 'numero-de-copias', lista: { ...conflito, products: [...duplicado, duplicado[0]] } },
    { campo: 'items', conflito: 'numero-de-vendas', lista: { ...conflito, items: [item, { ...item, id: id(5) }] } },
    { campo: 'id', conflito: 'venda-pendente', lista: { ...conflito, items: [{ ...item, id: id(6) }] } },
    { campo: 'name', conflito: 'venda-pendente', lista: { ...conflito, items: [{ ...item, name: 'Reservado' }] } },
    { campo: 'productId', conflito: 'produto-em-opcao', lista: { ...conflito, options: [{ id: id(5), productId: outro }] } },
    { campo: 'id', conflito: 'item', lista: naLinha({ id: id(5) }) },
    { campo: 'itemId', conflito: 'item', lista: { ...envelope, items: [{ ...item, itemId: id(4) }] } },
    { campo: 'productId', conflito: 'item', lista: naLinha({ productId: id(4) }) },
    { campo: 'status', conflito: 'item', lista: naLinha({ status: 'UNAVAILABLE' }) },
    { campo: 'externalCode', conflito: 'item', lista: naLinha({ externalCode: 'Outro reservado' }) },
    { campo: 'name', conflito: 'item', lista: naLinha({ name: 'Outro reservado' }) },
    { campo: 'itemContextId', conflito: 'canal', lista: naLinha(canal({ itemContextId: id(4) })) },
    { campo: 'status', conflito: 'canal', lista: naLinha(canal({ status: 'UNAVAILABLE' })) },
    { campo: 'externalCode', conflito: 'canal', lista: naLinha(canal({ externalCode: 'Outro reservado' })) },
  ])('detalhado · separa $conflito por $campo sem gravar ou consultar de novo', async caso => {
    const { d } = cenario();
    const respostas = [resposta([catalogo]), resposta([categoria]), resposta(caso.lista)];
    d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
    const gravar = vi.fn(async () => true);
    const resultado = await importarCatalogDetalhado(entrada, {
      ...d, anterior: async () => 'base' in caso && caso.base ? caso.base : anterior,
    }, gravar);
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET', 'GET', 'GET']);
    expect(gravar).not.toHaveBeenCalled();
    expect(JSON.stringify(resultado)).not.toMatch(/reservado|sintetico|catalogo-ficticio|merchant-api|pratos|00000000|autorizacao/i);
    expect(resultado).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo: 'consulta',
      versao: 2, etapa: 'itens', consultas: 3, http: 200, regra: 'contradicao', campo: caso.campo, conflito: caso.conflito,
      recibos: Array.from({ length: 3 }, () => ({ http: 200, resposta: expect.stringMatching(/^[a-f0-9]{64}$/) })) } });
  });

  it('atribui à lista a divergência no segundo item mesmo após consultar o primeiro detalhe', async () => {
    const { d } = cenario();
    const primeiro = { ...item, type: 'DEFAULT', ...canal({}) };
    const segundo = { ...item, id: id(6), productId: id(7), name: 'Reservado A', item: { name: 'Reservado B' } };
    const lista = { ...envelope, items: [primeiro, segundo] };
    const detalhe = { item: primeiro, products: envelope.products, options: [], optionGroups: [] };
    const respostas = [resposta([catalogo]), resposta([categoria]), resposta(lista), resposta(detalhe)];
    d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
    const gravar = vi.fn(async () => true);
    const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte).toHaveBeenCalledTimes(5);
    expect(d.transporte.mock.calls.at(-1)?.[0].url).toContain('/items/' + outro + '/flat');
    expect(gravar).not.toHaveBeenCalled();
    expect(resultado.recibo).toMatchObject({ estado: 'INCONCLUSIVA', etapa: 'itens', consultas: 4,
      regra: 'contradicao', campo: 'name', conflito: 'item' });
    expect(JSON.stringify(resultado)).not.toMatch(/reservado|sintetico|catalogo-ficticio|merchant-api|pratos|00000000/i);
  });

  it('não confunde a contradição do detalhe com a da lista nem avança para outro item', async () => {
    const { d } = cenario();
    const respostas = [resposta([catalogo]), resposta([categoria]), resposta(envelope),
      resposta({ item: { ...item, status: 'UNAVAILABLE' } })];
    d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
    const gravar = vi.fn(async () => true);
    const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
    expect(resultado.recibo).toMatchObject({ estado: 'INCONCLUSIVA', etapa: 'detalhe', consultas: 4, regra: 'contradicao' });
    expect(resultado.recibo).not.toHaveProperty('conflito');
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte).toHaveBeenCalledTimes(5);
    expect(gravar).not.toHaveBeenCalled();
  });

  it.each([
    ...['parceiroId', 'lojaId', 'marcaId', 'moduloId', 'catalogId', 'categoryId'].map(campo =>
      ({ campo, conflito: 'escopo', dado: { [campo]: 'outro-reservado' } })),
    { campo: 'merchantId', conflito: 'escopo', dado: { merchantId: outro } },
    { campo: 'merchant', conflito: 'escopo', dado: { merchant: { id: outro } } },
    { campo: 'imagePath', conflito: 'pasta-imagem', dado: { imagePath: 'pasta/' + outro + '/foto.png' } },
    ...[42, 'foto.png?chave=reservada', '../foto.png', 'pasta//foto.png', 'https://outro.invalid/foto.png'].map(imagePath =>
      ({ campo: 'imagePath', conflito: 'formato-imagem', dado: { imagePath } })),
    { campo: 'imagePath', conflito: 'pasta-imagem', dado: { imagePath: outro + '/foto.png' } },
    { campo: 'imagePath', conflito: 'pasta-imagem',
      dado: { imagePath: 'https://static-images.ifood.com.br/pratos/' + outro + '/foto.png' } },
    ...['foto.png?chave=reservada', 'foto.svg', 'sub/foto.png'].map(nome => ({
      campo: 'imagePath', conflito: 'formato-imagem',
      dado: { imagePath: 'https://static-images.ifood.com.br/pratos/' + outro + '/' + nome },
    })),
  ])('identifica a origem recusada em campo aninhado sem guardar a resposta ($campo, $conflito, %#)', async caso => {
    const { d } = cenario();
    const lista = { ...envelope, products: [{ ...envelope.products[0], extensaoPrivada: [caso.dado] }] };
    const respostas = [resposta([catalogo]), resposta([categoria]), resposta(lista)];
    d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
    const gravar = vi.fn(async () => true);
    const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET', 'GET', 'GET']);
    expect(gravar).not.toHaveBeenCalled();
    expect(JSON.stringify(resultado)).not.toMatch(/extensaoPrivada|reservad|foto[.]png|outro[.]invalid|00000000|sintetico|pratos/i);
    expect(resultado).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', versao: 2, etapa: 'itens',
      consultas: 3, http: 200, regra: 'origem', campo: caso.campo, conflito: caso.conflito,
      recibos: Array.from({ length: 3 }, () => ({ http: 200, resposta: expect.stringMatching(/^[a-f0-9]{64}$/) })) } });
  });

  it.each([
    { etapa: 'catalogos', campo: 'merchantId', fim: [[{ ...catalogo, merchantId: outro }]] },
    { etapa: 'categorias', campo: 'categoryId', fim: [[catalogo], [{ ...categoria, categoryId: 'outra' }]] },
    { etapa: 'categorias', campo: 'groupId', fim: [[catalogo], [{ ...categoria, groupId: 'outro-grupo' }]] },
    { etapa: 'detalhe', campo: 'groupId', fim: [[catalogo], [categoria], envelope, { item, groupId: 'outro-grupo' }] },
    { etapa: 'detalhe', campo: 'itemId', fim: [[catalogo], [categoria], envelope, { item: { ...item, id: id(9) } }] },
    { etapa: 'detalhe', campo: 'categoryId', fim: [[catalogo], [categoria], envelope, { item: { ...item, categoryId: undefined } }] },
  ])('mantém a etapa da recusa de origem em $etapa para $campo', async ({ etapa, campo, fim }) => {
    const { d } = cenario();
    const respostas = fim.map(v => resposta(v));
    d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
    const gravar = vi.fn(async () => true);
    const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte).toHaveBeenCalledTimes(fim.length + 1);
    expect(gravar).not.toHaveBeenCalled();
    expect(resultado.recibo).toMatchObject({ estado: 'INCONCLUSIVA', versao: 2, etapa, consultas: fim.length,
      regra: 'origem', campo, conflito: 'escopo' });
  });

  it('preserva o recibo de origem da leitura legada sem expor o novo diagnóstico', async () => {
    const recibo = await simular([resposta([catalogo]), resposta([categoria]), resposta({ ...envelope, merchantId: outro })]);
    expect(recibo).toMatchObject({ estado: 'INCONCLUSIVA', regra: 'origem', etapa: 'itens', consultas: 3 });
    expect(recibo).not.toHaveProperty('campo');
    expect(recibo).not.toHaveProperty('conflito');
  });

  // Uma referência de foto nunca pode encobrir, no mesmo retorno, o desvio
  // do recurso consultado. A resposta deve ser examinada antes do GET seguinte.
  const fotoExterna = { imagePath: outro + '/reservada.jpg' };
  const produtoComFoto = { ...envelope.products[0], ...fotoExterna };
  const listaComFoto = (imagePath: unknown) => ({ ...envelope, products: [{ ...envelope.products[0], imagePath }] });

  it.each([
    { posicaoImagem: 'produto', causaImagem: 'pasta-inicial', fim: [listaComFoto(fotoExterna.imagePath)] },
    { posicaoImagem: 'produto', causaImagem: 'pasta-inicial',
      fim: [listaComFoto('https://static-images.ifood.com.br/pratos/' + fotoExterna.imagePath)] },
    { posicaoImagem: 'produto', causaImagem: 'pasta-intermediaria',
      fim: [listaComFoto(alvo.merchantId + '/' + fotoExterna.imagePath)] },
    { posicaoImagem: 'produto', causaImagem: 'uuid-isolado', fim: [listaComFoto(outro)] },
    { posicaoImagem: 'produto', causaImagem: 'formato', fim: [listaComFoto(42)] },
    { posicaoImagem: 'produto', causaImagem: 'caminho', fim: [listaComFoto('../reservada.jpg')] },
    { posicaoImagem: 'produto', causaImagem: 'pasta-inicial', fim: [envelope, { item, products: [produtoComFoto] }] },
    { posicaoImagem: 'produto', causaImagem: 'pasta-inicial', fim: [[{ ...item, products: [produtoComFoto] }]] },
    { posicaoImagem: 'outro', causaImagem: 'pasta-inicial', fim: [{ ...envelope, items: [{ ...item, ...fotoExterna }] }] },
    { posicaoImagem: 'outro', causaImagem: 'pasta-inicial', fim: [{ ...envelope, options: [produtoComFoto] }] },
    ...[{ item: fotoExterna }, { items: [fotoExterna] }, { options: [fotoExterna] }, { contextModifiers: [fotoExterna] },
      { optionGroups: [fotoExterna] }, { weight: fotoExterna }].map(extra => ({
      posicaoImagem: 'extensao', causaImagem: 'pasta-inicial',
      fim: [{ ...envelope, products: [{ ...envelope.products[0], ...extra }] }],
    })),
    { posicaoImagem: 'extensao', causaImagem: 'pasta-inicial',
      fim: [{ ...envelope, products: [{ ...envelope.products[0], extensaoPrivada: [fotoExterna] }] }] },
    { posicaoImagem: 'extensao', causaImagem: 'pasta-inicial',
      fim: [{ ...envelope, options: [{ extensaoPrivada: { products: [produtoComFoto] } }] }] },
    { posicaoImagem: 'extensao', causaImagem: 'uuid-isolado',
      fim: [envelope, { item, extensaoPrivada: { products: [{ id: outro, imagePath: outro }] } }] },
  ])('recusa a imagem por posição e causa sem revelar a referência ($posicaoImagem, $causaImagem, %#)',
    async ({ posicaoImagem, causaImagem, fim }) => {
      const { d } = cenario();
      const respostas = [[catalogo], [categoria], ...fim].map(dado => resposta(dado));
      d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
      const gravar = vi.fn(async () => true);
      const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
      expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
      expect(d.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET', 'GET', ...fim.map(() => 'GET')]);
      expect(gravar).not.toHaveBeenCalled();
      expect(resultado.recibo).toMatchObject({ estado: 'INCONCLUSIVA', etapa: fim.length === 1 ? 'itens' : 'detalhe',
        consultas: 2 + fim.length, regra: 'origem', campo: 'imagePath', posicaoImagem, causaImagem,
        conflito: causaImagem.startsWith('pasta-') ? 'pasta-imagem' : 'formato-imagem' });
      expect(JSON.stringify(resultado)).not.toMatch(/reservad|extensaoPrivada|sintetico|merchant-api|pratos|00000000|\.jpg/i);
    });

  it.each([
    { etapa: 'catalogos', campo: 'merchantId', fim: [[{ ...catalogo, ...fotoExterna, merchantId: outro }]] },
    { etapa: 'categorias', campo: 'groupId', fim: [[catalogo], [{ ...categoria, ...fotoExterna, groupId: 'outro' }]] },
    { etapa: 'categorias', campo: 'categoryId', fim: [[catalogo], [{ ...categoria, ...fotoExterna, categoryId: 'outra' }]] },
    { etapa: 'categorias', campo: 'categoryId', fim: [[catalogo], [{ ...categoria, ...fotoExterna,
      items: [{ id: outro, item: { categoryId: 'outra' } }] }]] },
    ...[{}, fotoExterna].map(foto => ({
      etapa: 'categorias', campo: 'categoryId', fim: [[catalogo], [{ ...categoria, ...foto,
        extensao: { metadados: [{ categoryId: 'outra' }] } }]],
    })),
    ...[
      { campo: 'merchantId', conflito: { merchantId: outro } },
      { campo: 'merchant', conflito: { merchant: { id: outro } } },
      { campo: 'lojaId', conflito: { lojaId: 'outra' } },
      { campo: 'catalogId', conflito: { catalogId: 'outro' } },
      { campo: 'categoryId', conflito: { categoryId: 'outra' } },
    ].flatMap(({ campo, conflito }) => [
      { ...envelope, products: [{ ...envelope.products[0], ...fotoExterna }], options: [{ extensao: conflito }] },
      { ...envelope, products: [{ ...envelope.products[0], extensao: conflito }], options: [fotoExterna] },
    ].map(lista => ({ etapa: 'itens', campo, fim: [[catalogo], [categoria], lista] }))),
    { etapa: 'detalhe', campo: 'itemId', fim: [[catalogo], [categoria], envelope, { ...fotoExterna, item: { ...item, id: id(9) } }] },
    ...[{ id: id(8), item }, { itemId: id(8), item }, { item: { ...item, itemId: id(8) } }].map(flat => ({
      etapa: 'detalhe', campo: 'itemId', fim: [[catalogo], [categoria], envelope, { ...fotoExterna, ...flat }],
    })),
    { etapa: 'detalhe', campo: 'groupId', fim: [[catalogo], [categoria], envelope, { ...fotoExterna, item, groupId: 'outro' }] },
  ])('prioriza escopo sobre imagem em $etapa ($campo, %#)', async ({ etapa, campo, fim }) => {
    const { d } = cenario();
    const respostas = fim.map(v => resposta(v));
    d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
    const gravar = vi.fn(async () => true);
    const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', ...fim.map(() => 'GET')]);
    expect(gravar).not.toHaveBeenCalled();
    expect(JSON.stringify(resultado)).not.toMatch(/reservada|00000000|sintetico|pratos|merchant-api/);
    expect(resultado.recibo).toMatchObject({ estado: 'INCONCLUSIVA', versao: 2, etapa, consultas: fim.length,
      regra: 'origem', campo, conflito: 'escopo' });
  });

  it.each([{ campo: 'id', item: { id: id(8) } }, { campo: 'itemId', item: { itemId: id(8) } }])(
    'identifica a contradição de $campo na segunda linha antes da foto e de outro GET', async caso => {
      const { d } = cenario();
      const lista = { ...envelope, items: [{ ...item, ...fotoExterna }, { ...item, id: id(7), item: caso.item }] };
      const respostas = [resposta([catalogo]), resposta([categoria]), resposta(lista)];
      d.transporte.mockImplementation(async p => p.metodo === 'POST' ? acesso : respostas.shift()!);
      const gravar = vi.fn(async () => true);
      const resultado = await importarCatalogDetalhado(entrada, { ...d, anterior: async () => anterior }, gravar);
      expect(d.transporte).toHaveBeenCalledTimes(4);
      expect(gravar).not.toHaveBeenCalled();
      expect(resultado.recibo).toMatchObject({ estado: 'INCONCLUSIVA', etapa: 'itens', consultas: 3,
        regra: 'contradicao', campo: caso.campo, conflito: 'item' });
    });

  it('não aceita valores, propriedades excedentes ou pares incompatíveis no diagnóstico de origem', () => {
    const valido = { campo: 'imagePath', conflito: 'formato-imagem' };
    expect(conflitoDeOrigem.safeParse(valido).success).toBe(true);
    expect(conflitoDeOrigem.safeParse({ ...valido, conflito: 'pasta-imagem' }).success).toBe(true);
    const detalhado = { ...valido, posicaoImagem: 'extensao', causaImagem: 'uuid-isolado' };
    expect(conflitoDeOrigem.safeParse(detalhado).success).toBe(true);
    for (const extra of [{ causaImagem: 'pasta-inicial' }, { conflito: 'pasta-imagem' }, { posicaoImagem: outro },
      { causaImagem: 'reservado' }, { caminho: outro }, { campo: 'merchantId', conflito: 'escopo' }]) {
      expect(conflitoDeOrigem.safeParse({ ...detalhado, ...extra }).success).toBe(false);
    }
    expect(conflitoDeOrigem.safeParse({ ...valido, posicaoImagem: 'produto' }).success).toBe(false);
    expect(conflitoDeOrigem.safeParse({ ...valido, causaImagem: 'formato' }).success).toBe(false);
    for (const extra of [{ campo: outro }, { conflito: 'valor reservado' }, { merchantId: outro },
      { campo: 'lojaId' }, { conflito: 'escopo' }, { campo: 'name', conflito: 'item' }]) {
      expect(conflitoDeOrigem.safeParse({ ...valido, ...extra }).success).toBe(false);
    }
  });

  it('não aceita valores livres ou informação excedente no diagnóstico da listagem', () => {
    const valido = { campo: 'name', conflito: 'item' };
    expect(conflitoDaListagem.safeParse(valido).success).toBe(true);
    for (const extra of [{ campo: outro }, { conflito: 'valor reservado' }, { merchantId: outro }]) {
      expect(conflitoDaListagem.safeParse({ ...valido, ...extra }).success).toBe(false);
    }
  });

  it('preserva o formato da consulta anterior sem diagnóstico de captura detalhada', async () => {
    const recibo = await simular([resposta([catalogo]), resposta([categoria]), resposta(naLinha({ id: id(4) }))]);
    expect(recibo).toMatchObject({ estado: 'INCONCLUSIVA', regra: 'contradicao' });
    expect(recibo).not.toHaveProperty('campo');
    expect(recibo).not.toHaveProperty('conflito');
  });

  it('aceita catálogo sem grupo, mantém o recibo de sucesso e não lança GET adicional', async () => {
    const gravar = vi.fn(async () => true);
    const recibo = await simular([resposta([catalogo]), resposta([categoria]), resposta(envelope)], gravar);
    expect(recibo).toMatchObject({ estado: 'IMPORTADO', consultas: 3, itens: 1, produtos: 1,
      pendentes: 0, produtosDivergentes: 0, semProduto: 0 });
    expect(recibo).not.toHaveProperty('regra');
    expect(gravar).toHaveBeenCalledTimes(1);
  });

  it('exibe somente indicadores fixos de repetição e distingue conflitos da terceira consulta', async () => {
    const inicio = [resposta([catalogo]), resposta([categoria])];
    const contextModifiers = ['DEFAULT', 'WHITELABEL'].map(catalogContext => ({ catalogContext, itemContextId: outro }));
    const linha = { ...item, contextModifiers };
    const products = [...envelope.products, ...envelope.products];
    const repetida = { ...envelope, items: [linha, linha], products };
    expect(await simular([...inicio, resposta(repetida)]))
      .toMatchObject({ estado: 'IMPORTADO', consultas: 3, itens: 1, produtos: 1, produtoRepetido: true,
        itemRepetido: true, contextoCompartilhado: true, pendentes: 1, semProduto: 0, produtosDivergentes: 0 });
    const dupla = { ...repetida, products: [...products, { id: outro, name: 'outro reservado' }] };
    const gravar = vi.fn(async () => true);
    expect(await simular([...inicio, resposta(dupla)], gravar))
      .toMatchObject({ estado: 'IMPORTADO', consultas: 3, itens: 1, produtos: 0, pendentes: 1, produtosDivergentes: 1, semProduto: 1 });
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(gravar).toHaveBeenCalledWith(expect.anything(), entrada.autorizacaoId, expect.objectContaining({
      categorias: [expect.objectContaining({ itens: [expect.objectContaining({
        id: item.id, produtoId: null, nomeProduto: null, itemContextoId: null, pendencia: 'PRODUTO_DIVERGENTE',
      })] })],
    }));
  });

  it('não conta como pendência cópias conflitantes exclusivas de adicionais', async () => {
    const products = [...envelope.products, { id: id(3), name: 'Reservado' }, { id: id(3), name: 'Outro reservado' }];
    const gravar = vi.fn(async () => true);
    const recibo = await simular([resposta([catalogo]), resposta([categoria]), resposta({ ...envelope, products })], gravar);
    expect(recibo).toMatchObject({ estado: 'IMPORTADO', consultas: 3, categorias: 1, itens: 1, produtos: 1,
      pendentes: 0, produtosDivergentes: 0, semProduto: 0 });
    expect(gravar).toHaveBeenCalledTimes(1);
  });

  it('conta produtos distintos e vendas pendentes depois de revisar também as categorias anteriores', async () => {
    const venda = (n: number, productId: string | null) => ({ ...item, id: id(n), categoryId: segunda.id, productId });
    const compartilhado = ['DEFAULT', 'WHITELABEL'].map(catalogContext => ({ catalogContext, itemContextId: id(30) }));
    const ausente = venda(14, null);
    const lista = {
      categoryId: segunda.id,
      items: [venda(10, outro), venda(11, id(20)), { ...venda(12, id(20)), contextModifiers: compartilhado },
        venda(13, id(21)), ausente],
      products: [
        { id: outro, name: 'Outra versão reservada' }, { id: id(20), name: 'Confirmado reservado' },
        { id: id(21), externalCode: 'A' }, { id: id(21), externalCode: 'B' },
        { id: id(22), name: 'Adicional reservado' }, { id: id(22), name: 'Outro adicional reservado' },
      ],
    };
    const gravar = vi.fn(async () => true);
    const recibo = await simular([resposta([catalogo]), resposta([categoria, segunda]), resposta(envelope),
      resposta(lista), resposta({ item: ausente, products: [] })], gravar);
    expect(recibo).toMatchObject({ estado: 'IMPORTADO', consultas: 5, categorias: 2, itens: 6,
      produtos: 1, semProduto: 4, pendentes: 5, produtosDivergentes: 2 });
    expect(gravar).toHaveBeenCalledTimes(1);
    const divergente = expect.objectContaining({ produtoId: null, nomeProduto: null, pendencia: 'PRODUTO_DIVERGENTE' });
    expect(gravar).toHaveBeenCalledWith(expect.anything(), entrada.autorizacaoId, expect.objectContaining({
      categorias: [
        expect.objectContaining({ id: categoria.id, itens: [divergente] }),
        expect.objectContaining({ id: segunda.id, itens: [
          divergente, expect.objectContaining({ produtoId: id(20) }),
          expect.objectContaining({ produtoId: id(20), itemContextoId: null, pendencia: 'CONTEXTO_AMBIGUO' }),
          divergente, expect.objectContaining({ id: ausente.id, produtoId: null, nomeProduto: null }),
        ] }),
      ],
    }));
  });

  it.each([
    { caso: 'HTTP', ultima: resposta({}, 503), regra: 'requisicao' },
    { caso: 'rede', ultima: new FalhaDeRede('tempo-esgotado'), regra: 'requisicao' },
    { caso: 'origem', ultima: resposta({ ...envelope, merchantId: outro }), regra: 'origem' },
    { caso: 'categoria', ultima: resposta(envelope), regra: 'origem' },
    { caso: 'paginação', ultima: { ...resposta([]), cabecalhos: { link: '<reservado>; rel="next"' } }, regra: 'paginacao' },
  ])('não grava pendências parciais se a categoria seguinte falhar por $caso', async ({ ultima, regra }) => {
    const gravar = vi.fn(async () => true);
    const recibo = await simular([resposta([catalogo]), resposta([categoria, segunda]), resposta(conflito), ultima], gravar);
    expect(recibo).toMatchObject({ estado: 'INCONCLUSIVA', consultas: 4, etapa: 'itens', regra });
    expect(gravar).not.toHaveBeenCalled();
  });

  it('recusa o lote se a quantidade declarada divergir, mesmo quando o produto está pendente', async () => {
    const gravar = vi.fn(async () => true);
    const recibo = await simular([resposta([catalogo]), resposta([{ ...categoria, itemsCount: 2 }]), resposta(conflito)], gravar);
    expect(recibo).toMatchObject({ estado: 'INCONCLUSIVA', consultas: 3, etapa: 'itens', regra: 'cobertura' });
    expect(gravar).not.toHaveBeenCalled();
  });

  it('distingue erro de campo de falha na gravação após vários retornos 200', async () => {
    const inicio = [resposta([catalogo]), resposta([categoria])];
    const falha = await simular([...inicio, resposta({ ...envelope, items: [{ ...item, id: 'reservado' }] })]);
    expect(falha).toMatchObject({ estado: 'INCONCLUSIVA', etapa: 'itens', consultas: 3, campo: 'id', http: 200 });
    const banco = vi.fn(async () => { throw new Error('reservado'); });
    expect(await simular([...inicio, resposta(envelope)], banco))
      .toMatchObject({ estado: 'INCONCLUSIVA', etapa: 'gravacao', regra: 'execucao', consultas: 3, http: 200 });
    expect(banco).toHaveBeenCalledTimes(1);
  });

  it('separa a resposta do detalhe, as chaves extras e a falha de requisição', async () => {
    const inicio = [resposta([catalogo]), resposta([categoria])];
    expect(await simular([...inicio, resposta([{ id: outro }]), resposta({ ...item, categoryId: 'reservado' })]))
      .toMatchObject({ etapa: 'detalhe', consultas: 4, regra: 'origem' });
    expect(await simular([...inicio, resposta({ ...envelope, reservado: 'reservado' })]))
      .toMatchObject({ etapa: 'itens', consultas: 3, regra: 'unrecognized_keys' });
    expect(await simular([resposta([catalogo]), resposta({}, 429)]))
      .toMatchObject({ etapa: 'categorias', consultas: 2, regra: 'requisicao', http: 429 });
    const parcial = { ...resposta([catalogo]), cabecalhos: { link: '<reservado>; rel="next"' } };
    expect(await simular([parcial])).toMatchObject({ etapa: 'catalogos', consultas: 1, regra: 'paginacao' });
  });
});

describe('Leitura única de Catalog em produção com dependências sintéticas', () => {
  it('consome uma única autorização antes do token e lê só os catálogos, sem Merchant', async () => {
    const { d, executar } = cenario(resposta([catalogo, { ...catalogo, catalogId: 'outro',
      groupId: 'grupo', merchantId: alvo.merchantId, status: 'UNAVAILABLE', modifiedAt: '2024-02-01T00:00:00Z' }]));
    const [a, b] = await Promise.all([executar(), executar()]);
    expect(a).toEqual({ codigo: 0, recibo: { estado: 'OBSERVADA', http: 200, catalogos: 2,
      inicioGet: '1970-01-01T00:00:01.000Z', duracaoMs: 0 } });
    expect(b.codigo).toBe(2);
    expect(d.consumirUmaVez).toHaveBeenCalledWith({
      autorizacaoId: entrada.autorizacaoId, operacao: 'LISTAR_CATALOGOS', origem: app,
    });
    expect(d.consumirUmaVez).toHaveBeenCalledBefore(d.transporte);
    const base = 'https://merchant-api.ifood.com.br';
    expect(d.transporte.mock.calls.map(([p]) => [p.metodo, p.url])).toEqual([
      ['POST', base + '/authentication/v1.0/oauth/token'],
      ['GET', base + '/catalog/v2.0/merchants/' + alvo.merchantId + '/catalogs'],
    ]);
    const [[token], [get]] = d.transporte.mock.calls;
    expect(new URLSearchParams(token.corpo).get('clientId')).toBe(alvo.clientId);
    expect(get.corpo).toBeUndefined();
    expect(get.cabecalhos).toEqual({ Authorization: 'Bearer token-sintetico', Accept: 'application/json' });
  });

  it('aceita a conexão direta apenas com a mesma loja, conexão e merchant', async () => {
    const { d } = cenario();
    const direto = { ...alvo, marcaId: null };
    d.origem.mockResolvedValue({ ...app, alvo: direto, marcaAtiva: null });
    expect((await conferirCatalogProducao({ ...entrada, marcaId: null }, d)).codigo).toBe(0);
    expect(d.transporte.mock.calls[1][0].url).toContain('/merchants/' + alvo.merchantId + '/catalogs');
  });

  it.each([
    { marcaAtiva: true }, { alvo: { ...alvo, marcaId: null, merchantId: outro } },
    { alvo: { ...alvo, marcaId: null, conexaoId: 'vizinha' } }, { alvo }, { estado: 'ATIVO' },
  ])('vínculo direto não é curinga para marca, conexão ou operação (%#)', async troca => {
    const { d } = cenario();
    d.origem.mockResolvedValue({ ...app, alvo: { ...alvo, marcaId: null }, marcaAtiva: null, ...troca });
    expect((await conferirCatalogProducao({ ...entrada, marcaId: null }, d)).codigo).toBe(2);
    expect(d.consumirUmaVez).not.toHaveBeenCalled();
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it('preserva o HTTP e a duração de uma lista vazia sem confirmar cobertura', async () => {
    const { d, executar } = cenario();
    d.transporte.mockImplementation(async p => {
      if (p.metodo === 'POST') return acesso;
      d.relogio.mockReturnValue(1051);
      return resposta([]);
    });
    expect(await executar()).toEqual({
      codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo: 'lista-vazia', http: 200, catalogos: null,
        inicioGet: '1970-01-01T00:00:01.000Z', duracaoMs: 51 },
    });
  });

  it('aceita o eco aninhado da mesma loja e preserva a caixa de identificadores opacos', async () => {
    const { executar } = cenario(resposta([
      { ...catalogo, catalogId: 'opaco/abc', merchant: { id: alvo.merchantId }, items: [{ name: 'Item' }] },
      { ...catalogo, catalogId: 'opaco/ABC' },
    ]));
    expect(await executar()).toMatchObject({ codigo: 0, recibo: { catalogos: 2 } });
  });

  it.each([
    null, {}, { ambiente: 'TEST' }, { homologacao: 'PENDENTE' }, { conexao: 'DESLIGADA' },
    { parceiroAtivo: false }, { lojaAtiva: false }, { marcaAtiva: false }, { alvo: { ...alvo, marcaId: null } },
    { modulo: 'MERCHANT' }, { revisaoConexao: 1001 },
    { estado: 'SOLICITADO' }, { estado: 'PAUSADO' }, { estado: 'ERRO_PERMISSAO' },
    { modulos: ['MERCHANT'] }, { modulos: ['CATALOG', 'MERCHANT'] }, { revisaoApp: 2001 },
    { nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET' }, { nomeDoSegredo: 'IFOOD_FIN_CLIENT_SECRET' },
    ...Object.keys(alvo).map(k => ({ alvo: { ...alvo, [k]: k === 'merchantId' ? outro : 'divergente' } })),
  ])('recusa cadastro ausente, bloqueado ou de outra origem (%#)', async divergencia => {
    const { d, executar } = cenario();
    d.origem.mockResolvedValue(divergencia && Object.keys(divergencia).length ? { ...app, ...divergencia } : divergencia);
    expect((await executar()).codigo).toBe(2);
    expect(d.consumirUmaVez).not.toHaveBeenCalled();
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it.each(['SERVICO_DA_INTEGRACAO', 'INTEGRACAO_IFOOD_ATIVA', 'INTEGRACAO_CHAVE_CIFRAGEM', 'IFOOD_CATALOG_CLIENT_SECRET'])(
    'não consome autorização sem %s', async campo => {
      const { d, executar } = cenario();
      Object.assign(d.env, { [campo]: '', IFOOD_FIN_CLIENT_SECRET: 'outra-chave-ficticia' });
      expect((await executar()).codigo).toBe(2);
      expect(d.consumirUmaVez).not.toHaveBeenCalled();
      expect(d.transporte).not.toHaveBeenCalled();
    });

  it('registra como inconclusiva a tentativa consumida que venceu entre o commit e a resposta', async () => {
    const { d, executar } = cenario();
    d.consumirUmaVez.mockImplementation(async p => ({ ...p, expiraEm: 1000 }));
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo: 'autorizacao-vencida' } });
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it('registra a recusa confirmada pelo retorno nulo do consumo', async () => {
    const { d, executar } = cenario();
    d.consumirUmaVez.mockResolvedValue(null);
    expect(await executar()).toMatchObject({ codigo: 2, recibo: { estado: 'RECUSADA', motivo: 'autorizacao' } });
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it('trata perda de resposta após o commit como inconclusiva sem repetir o consumo', async () => {
    const { d, executar } = cenario();
    const resultado = await conferirCatalogProducao(entrada, {
      ...d,
      async consumirUmaVez(p) {
        await d.consumirUmaVez(p);
        throw new Error('Detalhe privado da sessão.');
      },
    });
    expect(resultado).toEqual({
      codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo: 'consumo', http: null,
        inicioGet: null, duracaoMs: null, catalogos: null },
    });
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect((await executar()).codigo).toBe(2);
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it.each([undefined, false, true, { expiraEm: 0 }, { autorizacaoId: 'outra' }, { operacao: 'PUBLICAR' },
    { origem: { ...app, revisaoModulo: 4 } }, { origem: { ...app, alvo: { ...alvo, merchantId: outro } } },
  ])('interrompe como inconclusiva se o retorno do consumo for inválido ou divergente (%#)', async troca => {
    const { d, executar } = cenario();
    d.consumirUmaVez.mockImplementation(async p => typeof troca === 'object'
      ? { ...p, expiraEm: 2000, ...troca } : troca);
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo: 'consumo' } });
    expect(d.consumirUmaVez).toHaveBeenCalledTimes(1);
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it.each([[2, 0], [3, 0], [4, 1], [5, 1], [6, 2]])('revalida após o consumo, antes de cada saída e antes do recibo (%i)', async (n, saidas) => {
    const { d, cadastro, executar } = cenario();
    d.origem.mockImplementation(async () => {
      if (d.origem.mock.calls.length === n) cadastro.revisaoModulo++;
      return cadastro;
    });
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { catalogos: null } });
    expect(d.transporte).toHaveBeenCalledTimes(saidas);
  });

  it.each(['revisaoApp', 'revisaoConexao', 'revisaoModulo'] as const)(
    'não guarda token se %s mudar durante OAuth e autentica de novo sob nova autorização', async campo => {
      const { d, cadastro, executar } = cenario();
      d.transporte.mockImplementationOnce(async () => {
        cadastro[campo]++;
        return acesso;
      });
      expect((await executar()).codigo).toBe(1);
      expect(d.armazem.dados.size).toBe(0);
      expect(d.transporte).toHaveBeenCalledTimes(1);
      d.consumirUmaVez.mockImplementationOnce(async p => ({ ...p, expiraEm: 2000 }));
      expect((await conferirCatalogProducao({ ...entrada, autorizacaoId: 'nova' }, d)).codigo).toBe(0);
      expect(d.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'POST', 'GET']);
    });

  it('interrompe a leitura se a credencial mudar durante OAuth', async () => {
    const { d, executar } = cenario();
    d.transporte.mockImplementationOnce(async () => {
      d.env.IFOOD_CATALOG_CLIENT_SECRET = 'substituta-sintetica';
      return acesso;
    });
    expect((await executar()).codigo).toBe(1);
    expect(d.armazem.dados.size).toBe(0);
    expect(d.transporte).toHaveBeenCalledTimes(1);
  });

  it('não emite recibo positivo após o vencimento durante o GET', async () => {
    const { d, executar } = cenario();
    d.transporte.mockImplementation(async p => {
      if (p.metodo === 'POST') return acesso;
      d.relogio.mockReturnValue(2000);
      return resposta([catalogo]);
    });
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { http: 200, catalogos: null } });
  });

  it('interrompe antes do GET se o prazo vencer entre a conferência e o envio', async () => {
    const { d, executar, cadastro } = cenario();
    d.origem.mockImplementation(async () => {
      if (d.origem.mock.calls.length === 5) d.relogio.mockReturnValueOnce(1999).mockReturnValue(2000);
      return cadastro;
    });
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { inicioGet: null, http: null, catalogos: null } });
    expect(d.transporte).toHaveBeenCalledTimes(1);
  });

  it.each([202, 204, 401, 403, 404, 429, 502])('não repete a consulta nem renova o token após HTTP %i', async status => {
    const { d, executar } = cenario(resposta([catalogo], status));
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { http: status, catalogos: null } });
    expect((await executar()).codigo).toBe(2);
    expect(d.transporte).toHaveBeenCalledTimes(2);
  });

  it.each([401, 429, 502])('não tenta novo OAuth nem atribui o HTTP %i do token ao catálogo', async status => {
    const { d, executar } = cenario();
    d.transporte.mockResolvedValue(resposta({}, status));
    expect(await executar()).toMatchObject({ codigo: 1, recibo: { http: null, catalogos: null } });
    expect(d.transporte).toHaveBeenCalledTimes(1);
  });

  it('mantém a autorização consumida sob timeout', async () => {
    const { d, executar } = cenario();
    d.transporte.mockResolvedValueOnce(acesso).mockRejectedValueOnce(new FalhaDeRede('tempo-esgotado'));
    expect((await executar()).codigo).toBe(1);
    expect((await executar()).codigo).toBe(2);
    expect(d.transporte).toHaveBeenCalledTimes(2);
  });

  it.each([
    { error: 'privado' }, null, [catalogo, catalogo], [{ ...catalogo, merchantId: outro }],
    [{ ...catalogo, merchant: { id: outro } }], [{ ...catalogo, items: [{ error: 'privado' }] }],
    [{ ...catalogo, items: [{ merchantId: outro }] }],
    [{ ...catalogo, items: [{ merchant: { id: outro } }] }],
    [{ ...catalogo, items: [{ opcoes: [{ merchant: { id: outro } }] }] }],
    [{ ...catalogo, catalogId: 'fa000000-0000-4000-8000-000000000001' },
      { ...catalogo, catalogId: 'FA000000-0000-4000-8000-000000000001' }],
    [{ ...catalogo, error: 'privado' }], [{ ...catalogo, success: false }], [{ ...catalogo, status: 'FAILED' }],
    [{ ...catalogo, modifiedAt: 'inválido' }], [{ ...catalogo, catalogId: ' ' }],
  ].map(dados => ({ dados })))('descarta erro de negócio, duplicidade e contrato inválido (%#)', async ({ dados }) => {
    const resultado = await cenario(resposta(dados)).executar();
    expect(resultado).toMatchObject({ codigo: 1, recibo: { http: 200, catalogos: null } });
    expect(JSON.stringify(resultado)).not.toContain('privado');
  });
});
