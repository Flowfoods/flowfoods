import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { executarConferenciaCatalogItemTest, type ObservacaoOfertaCatalogTest } from '@/lib/integracoes/ifood/conferencia-catalog-item-test';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import type { PedidoHttp, Transporte } from '@/lib/integracoes/ifood/transporte';

const APP: AppDeIntegracao = {
  id: 'app-catalog-local', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App sintético', clientId: 'cliente-sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const ENV = {
  SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
  IFOOD_TEST_CLIENT_SECRET: 'segredo-sintetico-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64),
};
const TOKEN = 'token-sintetico-local';
const LOJA = 'aa00bb00-ca11-4120-a101-000000000001';
const OUTRA_LOJA = 'aa00bb00-ca11-4120-a101-000000000002';
const ITEM = 'aa00bb00-ca11-4120-a101-000000000003';
const CATEGORIA = 'aa00bb00-ca11-4120-a101-000000000004';
const ITEM_CONTEXTO = 'aa00bb00-ca11-4120-a101-000000000005';
const OUTRO_ITEM = 'aa00bb00-ca11-4120-a101-000000000006';
const OUTRA_CATEGORIA = 'aa00bb00-ca11-4120-a101-000000000007';
const CATALOGO = 'Menu-TEST-a';
const GRUPO = 'Grupo-TEST-a';
const ARGUMENTOS = ['--app-id', APP.id, '--loja', LOJA.toUpperCase(), '--catalogo', CATALOGO, '--item', ITEM];
const SEM_CATALOGO = ['--app-id', APP.id, '--loja', LOJA.toUpperCase(), '--item', ITEM];
const OAUTH = '/authentication/v1.0/oauth/token';
const API = '/catalog/v2.0/merchants/' + LOJA;
const CATALOGOS = API + '/catalogs';
const FLAT = API + '/items/' + ITEM + '/flat';
const CATEGORIAS = CATALOGOS + '/' + CATALOGO + '/categories';
const VENDAVEIS = CATALOGOS + '/' + GRUPO + '/sellableItems';
const ROTAS = [OAUTH, CAMINHO_DAS_LOJAS, CATALOGOS, FLAT, CATEGORIAS, VENDAVEIS];
const catalogo = { catalogId: CATALOGO, groupId: GRUPO, context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 123 };
const contexto = { catalogContext: 'DEFAULT', itemContextId: ITEM_CONTEXTO, externalCode: 'SKU-SINTETICO', status: 'AVAILABLE' };
const item = { id: ITEM, categoryId: CATEGORIA, status: 'AVAILABLE', contextModifiers: [contexto] };
const categoria = { id: CATEGORIA, name: 'Categoria sintética privada', index: 0, status: 'AVAILABLE' };
const vendavel = { itemId: ITEM_CONTEXTO, categoryId: CATEGORIA, itemExternalCode: contexto.externalCode, itemPrice: { value: 32.5 } };

function json(dados: unknown, status = 200) {
  return { status, cabecalhos: { 'x-request-id': ITEM }, corpo: JSON.stringify(dados) };
}

interface Opcoes {
  respostas?: Record<string, ReturnType<typeof json>>;
  env?: Readonly<Record<string, string | undefined>>;
  app?: AppDeIntegracao | null;
  agora?: () => number;
  aposChamada?: (caminho: string) => void;
  aoConferirOferta?: (oferta: ObservacaoOfertaCatalogTest) => Promise<void>;
}
function montar(opcoes: Opcoes = {}) {
  const respostas = {
    [OAUTH]: json({ accessToken: TOKEN, expiresIn: 3600 }),
    [CAMINHO_DAS_LOJAS]: json([{ id: OUTRA_LOJA, name: 'Outra loja sintética' }, { id: LOJA, name: 'Loja sintética' }]),
    [CATALOGOS]: json([{ ...catalogo, catalogId: 'Outro-menu', groupId: 'Outro-grupo' }, catalogo]),
    [FLAT]: json({ item }),
    [CATEGORIAS]: json([{ ...categoria, id: OUTRA_CATEGORIA }, categoria]),
    [VENDAVEIS]: json([{ ...vendavel, itemId: OUTRO_ITEM, itemExternalCode: 'OUTRO-SKU' }, vendavel]),
    ...opcoes.respostas,
  };
  const pedidos: PedidoHttp[] = [];
  const transporte: Transporte = async pedido => {
    pedidos.push(pedido);
    const caminho = new URL(pedido.url).pathname;
    opcoes.aposChamada?.(caminho);
    if (!respostas[caminho]) throw new Error('Caminho fora da fixture de Catalog.');
    return respostas[caminho];
  };
  const buscarApp = vi.fn(async () => opcoes.app === undefined ? APP : opcoes.app);
  return {
    pedidos, caminhos: () => pedidos.map(p => new URL(p.url).pathname), buscarApp,
    executar: (args = ARGUMENTOS) => executarConferenciaCatalogItemTest(args, {
      env: opcoes.env ?? ENV, buscarApp, transporte, armazem: armazemEmMemoria(), agora: opcoes.agora,
      aoConferirOferta: opcoes.aoConferirOferta,
    }),
  };
}

describe('conferência Catalog TEST de um item', () => {
  it.each([
    ['lojas', CAMINHO_DAS_LOJAS, [{ id: LOJA, success: false }]],
    ['catalogos', CATALOGOS, [{ ...catalogo, errors: ['falha privada'] }]],
    ['item', FLAT, { item: { ...item, contextModifiers: [{ ...contexto, errorCode: 'falha privada' }] } }],
    ['categorias', CATEGORIAS, [{ ...categoria, resultado: { status: 'FAILED' } }]],
    ['vendaveis', VENDAVEIS, [{ ...vendavel, itemPrice: { value: 32.5, ok: false } }]],
  ] as const)('interrompe em %s quando o HTTP 200 contém falha além dos dados válidos', async (passo, rota, corpo) => {
    const aoConferirOferta = vi.fn();
    const m = montar({ respostas: { [rota]: json(corpo) }, aoConferirOferta });
    const r = await m.executar();
    expect(r).toMatchObject({
      codigo: 1, evidencia: { passos: { [passo]: { http: 200, estado: 'erro-contrato' } } },
    });
    expect(m.caminhos()).toEqual(ROTAS.slice(0, ROTAS.indexOf(rota) + 1));
    expect(aoConferirOferta).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toContain('falha privada');
  });

  it('aceita indicadores positivos e listas de erro vazias sem exigir um único catálogo para leitura', async () => {
    const m = montar({ respostas: { [FLAT]: json({ item, ok: true, success: true, errors: [] }) } });
    expect((await m.executar()).codigo).toBe(0);
  });

  it('confirma categoria, contexto e preço pela cadeia de GETs da loja autorizada', async () => {
    const m = montar();
    const r = await m.executar();
    expect(r).toMatchObject({ codigo: 0, evidencia: {
      resultado: 'vendavel-confirmado', ambiente: 'TEST', contexto: 'DEFAULT',
      passos: { vendaveis: { http: 200, estado: 'conferido' } },
      observado: {
        statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE', statusContexto: 'AVAILABLE',
        statusItem: 'AVAILABLE', listagem: 'presente', preco: 32.5,
      },
    } });
    expect(m.buscarApp).toHaveBeenCalledExactlyOnceWith(APP.id);
    expect(m.caminhos()).toEqual(ROTAS);
    expect(m.pedidos[0].metodo).toBe('POST');
    for (const p of m.pedidos.slice(1)) {
      expect(p.metodo).toBe('GET');
      expect(p.corpo).toBeUndefined();
      expect(p.cabecalhos).toMatchObject({ Authorization: 'Bearer ' + TOKEN, 'x-request-homologation': 'true' });
    }
    expect(Object.fromEntries(new URL(m.pedidos[4].url).searchParams)).toEqual({ includeItems: 'false' });
    const recibo = JSON.stringify(r).toLowerCase();
    for (const privado of [ENV.IFOOD_TEST_CLIENT_SECRET, TOKEN, LOJA, OUTRA_LOJA, ITEM, CATEGORIA, ITEM_CONTEXTO,
      CATALOGO, GRUPO, categoria.name, contexto.externalCode, 'Loja sintética']) {
      expect(recibo).not.toContain(privado.toLowerCase());
    }
  });

  it.each([
    { caso: 'sem item', args: ARGUMENTOS.slice(0, -2) },
    { caso: 'catálogo inválido', args: [...ARGUMENTOS.slice(0, 5), 'menu/outro', ...ARGUMENTOS.slice(6)] },
    { caso: 'item inválido', args: [...ARGUMENTOS.slice(0, -1), 'produto'] },
    { caso: 'loja repetida', args: [...ARGUMENTOS, '--loja', OUTRA_LOJA] },
    { caso: 'escrita solicitada', args: [...ARGUMENTOS, '--preco', '15'] },
  ])('recusa argumentos sem abrir conexão ($caso)', async ({ args }) => {
    const m = montar();
    expect((await m.executar(args)).codigo).toBe(2);
    expect(m.pedidos).toHaveLength(0);
    expect(m.buscarApp).not.toHaveBeenCalled();
  });

  it.each([
    { caso: 'fora do worker', env: { ...ENV, SERVICO_DA_INTEGRACAO: undefined } },
    { caso: 'integração desligada', env: { ...ENV, INTEGRACAO_IFOOD_ATIVA: 'false' } },
    { caso: 'app ausente', app: null },
    { caso: 'outro app', app: { ...APP, id: 'app-distinto' } },
    { caso: 'app de produção', app: { ...APP, ambiente: 'PRODUCAO', estadoHomologacao: 'HOMOLOGADO' } },
    { caso: 'categoria de produção', app: { ...APP, categoria: 'AVALIACOES' } },
    { caso: 'Merchant fora do cadastro', app: { ...APP, modulos: ['REVIEW'] } },
    { caso: 'segredo de outro app', app: { ...APP, nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET' } },
    { caso: 'cofre incompleto', env: { ...ENV, IFOOD_TEST_CLIENT_SECRET: undefined } },
    { caso: 'origem HTTP configurada fora do iFood', env: { ...ENV, IFOOD_API_BASE: 'https://example.invalid' } },
  ] satisfies Array<Opcoes & { caso: string }>)('recusa configuração sem tráfego ($caso)', async opcoes => {
    const m = montar(opcoes);
    expect((await m.executar()).codigo).toBe(2);
    expect(m.pedidos).toHaveLength(0);
  });

  it.each([
    { caso: 'loja ausente', caminho: CAMINHO_DAS_LOJAS, resposta: json([{ id: OUTRA_LOJA }]) },
    { caso: 'lista de lojas inválida', caminho: CAMINHO_DAS_LOJAS, resposta: json({ error: TOKEN }) },
    { caso: '401 nos catálogos', caminho: CATALOGOS, resposta: json({ message: TOKEN }, 401) },
    { caso: 'catálogo não autorizado', caminho: CATALOGOS, resposta: json({ message: TOKEN }, 403) },
    { caso: 'item inexistente', caminho: FLAT, resposta: json({}, 404) },
  ])('interrompe na etapa que falhou e preserva o sigilo ($caso)', async ({ caminho, resposta }) => {
    const m = montar({ respostas: { [caminho]: resposta } });
    const r = await m.executar();
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva' } });
    expect(m.caminhos()).toEqual(ROTAS.slice(0, ROTAS.indexOf(caminho) + 1));
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  it('registra a recusa do OAuth sem atribuir HTTP à listagem de lojas', async () => {
    const m = montar({ respostas: { [OAUTH]: json({ message: TOKEN }, 401) } });
    const r = await m.executar();
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva', passos: { lojas: { http: null } } } });
    expect(m.caminhos()).toEqual([OAUTH]);
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  it('encerra antes do próximo GET quando o token confirmado no Merchant expira', async () => {
    let agora = Date.parse('2026-11-28T12:00:00Z');
    const m = montar({ agora: () => agora, aposChamada: caminho => {
      if (caminho === CAMINHO_DAS_LOJAS) agora += 3_700_000;
    } });
    expect(await m.executar()).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva' } });
    expect(m.caminhos()).toEqual([OAUTH, CAMINHO_DAS_LOJAS]);
  });
});

describe('observação interna para vincular a oferta de Catalog', () => {
  it('entrega o produto principal apenas na observação interna', async () => {
    const produto = { id: 'aa00bb00-ca11-4120-a101-000000000008', name: 'Produto da origem', externalCode: 'SKU-PRODUTO' };
    const agora = () => Date.UTC(2026, 10, 29, 13);
    const aoConferirOferta = vi.fn(async (_oferta: ObservacaoOfertaCatalogTest) => {});
    const comProduto = montar({ agora, aoConferirOferta, respostas: {
      [FLAT]: json({ item: { ...item, productId: produto.id }, products: [produto] }),
    } });
    const recibo = await comProduto.executar();
    expect(aoConferirOferta).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      produtoPrincipal: { id: produto.id, nome: produto.name, codigoExterno: produto.externalCode },
      codigoExterno: contexto.externalCode,
    }));
    expect(recibo).toEqual(await montar({ agora }).executar());
  });

  it('entrega somente a projeção da origem confirmada e mantém o recibo sanitizado', async () => {
    const aoConferirOferta = vi.fn(async (_oferta: ObservacaoOfertaCatalogTest) => {});
    const agora = Date.UTC(2026, 10, 29, 13);
    const m = montar({ aoConferirOferta, agora: () => agora, respostas: {
      [FLAT]: json({ item: { ...item, name: 'Prato de exemplo', contextModifiers: [{ ...contexto, externalCode: null }], campoPrivado: 'campo que não pertence à oferta' } }),
    } });
    const recibo = await m.executar();
    const consultaSha256 = createHash('sha256').update(JSON.stringify([APP.id, LOJA, CATALOGO, ITEM, 'DEFAULT'])).digest('hex');
    expect(aoConferirOferta).toHaveBeenCalledExactlyOnceWith({
      ambiente: 'TEST', appId: APP.id, merchantId: LOJA, catalogoId: CATALOGO, grupoId: GRUPO,
      itemId: ITEM, contexto: 'DEFAULT', itemContextoId: ITEM_CONTEXTO, categoriaId: CATEGORIA, nome: 'Prato de exemplo',
      codigoExterno: contexto.externalCode, statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE',
      statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE', listagem: 'presente', preco: 32.5,
      observadoEm: new Date(agora).toISOString(), consultaSha256,
    });
    expect(m.caminhos()).toEqual(ROTAS);
    expect(JSON.stringify(recibo)).not.toContain('Prato de exemplo');
    for (const privado of [APP.id, LOJA, ITEM, ITEM_CONTEXTO, CATEGORIA, CATALOGO, GRUPO, contexto.externalCode]) {
      expect(JSON.stringify(recibo)).not.toContain(privado);
    }
  });

  it.each([
    { caso: 'ausência na lista completa', presentes: [], listagem: 'ausente', preco: null },
    { caso: 'preço ausente', presentes: [{ ...vendavel, itemPrice: null }], listagem: 'presente', preco: null },
    { caso: 'preço zero', presentes: [{ ...vendavel, itemPrice: { value: 0 } }], listagem: 'presente', preco: 0 },
  ])('preserva a indisponibilidade do item e distingue $caso', async ({ presentes, listagem, preco }) => {
    const aoConferirOferta = vi.fn(async (_oferta: ObservacaoOfertaCatalogTest) => {});
    const m = montar({ aoConferirOferta, respostas: {
      [FLAT]: json({ item: { ...item, status: 'UNAVAILABLE' } }), [VENDAVEIS]: json(presentes),
    } });
    expect(await m.executar()).toMatchObject({ codigo: 1 });
    expect(aoConferirOferta).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      statusItem: 'UNAVAILABLE', listagem, preco, codigoExterno: contexto.externalCode,
    }));
  });

  it.each([
    { caso: 'falha de acesso', caminho: CATEGORIAS, resposta: json({}, 403) },
    { caso: 'merchant divergente', caminho: FLAT, resposta: json({ merchantId: OUTRA_LOJA, item }) },
    { caso: 'linha ambígua no último GET', caminho: VENDAVEIS, resposta: json([vendavel, vendavel]) },
  ])('não entrega observação parcial se ocorrer $caso', async ({ caminho, resposta }) => {
    const aoConferirOferta = vi.fn(async (_oferta: ObservacaoOfertaCatalogTest) => {});
    const m = montar({ aoConferirOferta, respostas: { [caminho]: resposta } });
    expect(await m.executar()).toMatchObject({ codigo: 1 });
    expect(aoConferirOferta).not.toHaveBeenCalled();
  });
});

describe('descoberta do catálogo DEFAULT na loja', () => {
  const outroCatalogo = { ...catalogo, catalogId: 'Outro-menu', groupId: 'Outro-grupo', context: ['WHITELABEL'] };

  it('usa o único DEFAULT e o seu grupo com as mesmas requisições e evidência da seleção explícita', async () => {
    const respostas = { [CATALOGOS]: json([outroCatalogo, { ...catalogo, context: ['DEFAULT', 'WHITELABEL'] }]) };
    const descoberta = montar({ respostas });
    const explicita = montar({ respostas });
    const resultado = await descoberta.executar(SEM_CATALOGO);
    const referencia = await explicita.executar(ARGUMENTOS);
    expect(resultado).toMatchObject({ codigo: 0, evidencia: {
      resultado: 'vendavel-confirmado',
      catalogoSha256: createHash('sha256').update(CATALOGO).digest('hex'),
      consultaSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    } });
    expect(referencia.codigo).toBe(0);
    if (resultado.codigo === 2 || referencia.codigo === 2) throw new Error('A fixture precisa chegar ao Catalog.');
    expect(resultado.evidencia.consultaSha256).toBe(referencia.evidencia.consultaSha256);
    expect(resultado.evidencia.catalogoSha256).toBe(referencia.evidencia.catalogoSha256);
    expect(descoberta.caminhos()).toEqual(ROTAS);
    expect(descoberta.pedidos.map(p => p.url)).toEqual(explicita.pedidos.map(p => p.url));
    for (const identificador of [CATALOGO, GRUPO, outroCatalogo.catalogId, outroCatalogo.groupId]) {
      expect(JSON.stringify(resultado)).not.toContain(identificador);
    }
  });

  it.each([
    { caso: 'lista vazia', catalogos: [] },
    { caso: 'apenas outro contexto', catalogos: [outroCatalogo] },
    { caso: 'dois catálogos DEFAULT disponíveis', catalogos: [catalogo, { ...outroCatalogo, context: ['DEFAULT'] }] },
    { caso: 'segundo DEFAULT indisponível', catalogos: [catalogo, { ...outroCatalogo, context: ['DEFAULT'], status: 'UNAVAILABLE' }] },
    { caso: 'catálogo repetido', catalogos: [catalogo, catalogo] },
    { caso: 'mesmo ID em dois grupos e contextos', catalogos: [catalogo, { ...outroCatalogo, catalogId: CATALOGO }] },
    { caso: 'lista inclui catálogo atribuído a outra loja', catalogos: [catalogo, { ...outroCatalogo, merchantId: OUTRA_LOJA }] },
    { caso: 'DEFAULT duplicado em um catálogo', catalogos: [{ ...catalogo, context: ['DEFAULT', 'DEFAULT'] }] },
    { caso: 'ID do catálogo fora de um segmento', catalogos: [{ ...catalogo, catalogId: 'menu/inesperado' }] },
    { caso: 'ID do grupo fora de um segmento', catalogos: [{ ...catalogo, groupId: 'grupo?outro' }] },
  ])('encerra no único GET de catálogos quando a seleção é incerta ($caso)', async ({ catalogos }) => {
    const m = montar({ respostas: { [CATALOGOS]: json(catalogos) } });
    const r = await m.executar([...SEM_CATALOGO, '--contexto', 'DEFAULT']);
    expect(r).toMatchObject({ codigo: 1, evidencia: {
      resultado: 'inconclusiva', passos: {
        catalogos: { http: 200, estado: 'erro-contrato' }, item: { http: null, estado: 'nao-consultado' },
      },
    } });
    expect(r).not.toHaveProperty('evidencia.catalogoSha256');
    expect(m.caminhos()).toEqual([OAUTH, CAMINHO_DAS_LOJAS, CATALOGOS]);
  });
});

describe('identidade e disponibilidade do item no Catalog TEST', () => {
  it.each([
    { caso: 'catálogo solicitado ausente', caminho: CATALOGOS, dados: [{ ...catalogo, catalogId: 'Outro-menu' }] },
    { caso: 'catálogo ambíguo', caminho: CATALOGOS, dados: [catalogo, { ...catalogo, groupId: 'Outro-grupo' }] },
    { caso: 'grupo ausente', caminho: CATALOGOS, dados: [{ ...catalogo, groupId: undefined }] },
    { caso: 'catálogo em outro contexto', caminho: CATALOGOS, dados: [{ ...catalogo, context: ['WHITELABEL'] }] },
    { caso: 'grupo fora da loja', caminho: CATALOGOS, dados: [{ ...catalogo, merchantId: OUTRA_LOJA }] },
    { caso: 'flat de outro item base', caminho: FLAT, dados: { item: { ...item, id: OUTRO_ITEM } } },
    { caso: 'flat de outra loja', caminho: FLAT, dados: { merchantId: OUTRA_LOJA, item } },
    { caso: 'flat sem ID do contexto', caminho: FLAT, dados: { ...item, contextModifiers: [{ ...contexto, itemContextId: undefined }] } },
    { caso: 'dois itens no mesmo contexto', caminho: FLAT, dados: { ...item, contextModifiers: [contexto, { ...contexto, itemContextId: OUTRO_ITEM }] } },
    { caso: 'categoria efetiva ausente', caminho: CATEGORIAS, dados: [{ ...categoria, id: OUTRA_CATEGORIA }] },
    { caso: 'categoria de outra loja', caminho: CATEGORIAS, dados: [{ ...categoria, merchantId: OUTRA_LOJA }] },
    { caso: 'categoria de outro catálogo', caminho: CATEGORIAS, dados: [{ ...categoria, catalogId: 'Outro-menu' }] },
    { caso: 'categoria duplicada', caminho: CATEGORIAS, dados: [categoria, categoria] },
    { caso: 'linha de outra categoria', caminho: VENDAVEIS, dados: [{ ...vendavel, categoryId: OUTRA_CATEGORIA }] },
    { caso: 'categoria da linha ausente', caminho: VENDAVEIS, dados: [{ ...vendavel, categoryId: undefined }] },
    { caso: 'linha de outra loja', caminho: VENDAVEIS, dados: [{ ...vendavel, merchantId: OUTRA_LOJA }] },
    { caso: 'código do item divergente', caminho: VENDAVEIS, dados: [{ ...vendavel, itemExternalCode: 'SKU-DIVERGENTE' }] },
    { caso: 'duas linhas para o item de contexto', caminho: VENDAVEIS, dados: [vendavel, { ...vendavel, itemPrice: { value: 7 } }] },
  ])('mantém a leitura inconclusiva quando não consegue identificar o alvo ($caso)', async ({ caminho, dados }) => {
    const m = montar({ respostas: { [caminho]: json(dados) } });
    const r = await m.executar();
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva' } });
    expect(m.caminhos()).toEqual(ROTAS.slice(0, ROTAS.indexOf(caminho) + 1));
  });

  it.each([
    { caso: 'lista vazia', dados: [] },
    { caso: 'item base com o mesmo SKU', dados: [{ ...vendavel, itemId: ITEM }] },
    { caso: 'outro item com o mesmo SKU', dados: [{ ...vendavel, itemId: OUTRO_ITEM }] },
  ])('confirma ausência somente da lista completa de itens de contexto ($caso)', async ({ dados }) => {
    const m = montar({ respostas: { [VENDAVEIS]: json(dados) } });
    expect(await m.executar()).toMatchObject({ codigo: 1, evidencia: {
      resultado: 'inconclusiva', observado: { listagem: 'ausente' },
    } });
  });

  it.each([
    { caso: 'próxima página', dados: { items: [], hasNext: true } },
    { caso: 'dois envelopes incompatíveis', dados: { items: [], data: [vendavel] } },
    { caso: 'entrada sem identidade', dados: [{ itemExternalCode: contexto.externalCode }] },
    { caso: 'lista que só identifica outra loja', dados: [{ ...vendavel, itemId: OUTRO_ITEM, merchantId: OUTRA_LOJA }] },
  ])('não declara ausência com lista incompleta ou ambígua ($caso)', async ({ dados }) => {
    const m = montar({ respostas: { [VENDAVEIS]: json(dados) } });
    const r = await m.executar();
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva' } });
    expect(r).toMatchObject({ evidencia: { passos: { vendaveis: { estado: 'erro-contrato', http: 200 } } } });
    expect(r).not.toMatchObject({ evidencia: { observado: { listagem: 'ausente' } } });
  });

  it.each([
    { caso: 'zero explícito', campos: { itemPrice: { value: 0 } }, preco: 0 },
    { caso: 'preço omitido', campos: {}, preco: null },
    { caso: 'preço nulo', campos: { itemPrice: null }, preco: null },
  ])('lê o preço efetivo do item vendável ($caso)', async ({ campos, preco }) => {
    const m = montar({ respostas: {
      [FLAT]: json({ ...item, price: { value: 90 }, contextModifiers: [{ ...contexto, price: { value: 85 } }] }),
      [VENDAVEIS]: json({ items: [{ itemId: ITEM_CONTEXTO, categoryId: CATEGORIA, ...campos }] }),
    } });
    expect(await m.executar([...ARGUMENTOS, '--contexto', 'DEFAULT'])).toMatchObject({ codigo: 0, evidencia: {
      resultado: 'vendavel-confirmado', observado: { listagem: 'presente', preco },
    } });
  });

  it('aceita o envelope data com um item único do contexto solicitado', async () => {
    const m = montar({ respostas: {
      [FLAT]: json({ ...item, contextModifiers: [{ ...contexto, catalogContext: 'WHITELABEL', itemContextId: OUTRO_ITEM }, contexto] }),
      [VENDAVEIS]: json({ data: [vendavel] }),
    } });
    expect(await m.executar()).toMatchObject({ codigo: 0, evidencia: { observado: { listagem: 'presente', preco: 32.5 } } });
  });

  it.each([
    { caso: 'preço textual', caminho: VENDAVEIS, dados: [{ ...vendavel, itemPrice: { value: '0' } }] },
    { caso: 'categoria indisponível', caminho: CATEGORIAS, dados: [{ ...categoria, status: 'UNAVAILABLE' }] },
    { caso: 'item indisponível', caminho: FLAT, dados: { ...item, status: 'UNAVAILABLE' } },
    { caso: 'contexto indisponível', caminho: FLAT, dados: { ...item, contextModifiers: [{ ...contexto, status: 'UNAVAILABLE' }] } },
    { caso: 'catálogo indisponível', caminho: CATALOGOS, dados: [{ ...catalogo, status: 'UNAVAILABLE' }] },
  ])('preserva resultado inconclusivo diante de $caso', async ({ caminho, dados }) => {
    const m = montar({ respostas: { [caminho]: json(dados) } });
    expect(await m.executar()).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva' } });
  });
});
