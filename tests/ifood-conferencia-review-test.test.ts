import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria, ServicoDeToken } from '@/lib/integracoes/ifood/auth';
import { executarConferenciaReviewTest, type EvidenciaConferenciaReviewTest } from '@/lib/integracoes/ifood/conferencia-review-test';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import { Limitador } from '@/lib/integracoes/ifood/limitador';
import type { PedidoHttp, Transporte } from '@/lib/integracoes/ifood/transporte';

const APP: AppDeIntegracao = {
  id: 'app-teste-registrado', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['REVIEW'],
  nome: 'nome-interno-sintetico', clientId: 'client-id-sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const SEGREDO = 'segredo-da-fixture-local';
const TOKEN = 'token-da-fixture-local';
const ENV = {
  SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
  IFOOD_TEST_CLIENT_SECRET: SEGREDO, INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64),
};
const LOJA = 'ab72fb80-5546-4ebd-8c2a-000000000001';
const OUTRA_LOJA = 'ab72fb80-5546-4ebd-8c2a-000000000002';
const AVALIACAO = 'ab72fb80-5546-4ebd-8c2a-000000000005';
const OUTRA_AVALIACAO = 'ab72fb80-5546-4ebd-8c2a-000000000006';
const API = '/review/v2.0/merchants/' + LOJA;
const TOKEN_PATH = '/authentication/v1.0/oauth/token';
const LISTA = API + '/reviews';
const DETALHE = LISTA + '/' + AVALIACAO;
const RESUMO = API + '/summary';
const DE = '2026-11-01T00:00:00-03:00';
const ATE = '2026-11-25T23:59:59-03:00';
const ARGUMENTOS = ['--app-id', APP.id, '--loja', LOJA.toUpperCase(), '--de', DE, '--ate', ATE];
const AGORA = Date.parse('2026-11-27T12:00:00Z');
const COMENTARIO = 'Comentário sintético privado';
const REVISAO = {
  id: AVALIACAO, createdAt: '2026-11-12T21:10:05.12345Z', score: 2,
  version: 'V2', visibility: 'PRIVATE', status: 'NOT_REPLIED', comment: COMENTARIO,
  customer: { id: 'id-consumidor-sintetico', name: 'Nome sintético', email: 'pessoa@example.invalid' },
  replies: [{ from: 'CUSTOMER', text: 'Resposta sintética privada' }],
};

function json(dados: unknown, requestId = 'request-001', status = 200) {
  return { status, cabecalhos: { 'x-request-id': requestId }, corpo: JSON.stringify(dados) };
}

function montar(opcoes: {
  app?: AppDeIntegracao | null;
  env?: Readonly<Record<string, string | undefined>>;
  respostas?: Record<string, ReturnType<typeof json>>;
  listarPagina?: (consulta: URLSearchParams) => ReturnType<typeof json>;
  aposPedido?: (caminho: string) => void | Promise<void>;
  agora?: () => number;
  falhaDeAuditoria?: boolean;
} = {}) {
  const respostas = {
    [TOKEN_PATH]: json({ accessToken: TOKEN, expiresIn: 3600 }),
    [CAMINHO_DAS_LOJAS]: json([{ id: OUTRA_LOJA, name: 'Outra loja sintética' }, { id: LOJA.toUpperCase(), name: 'Loja sintética' }], 'lojas-1'),
    [LISTA]: json({ page: 0, size: 10, total: 1, pageCount: 1, reviews: [REVISAO] }, 'lista-1'),
    [DETALHE]: json({ ...REVISAO, merchant: { id: LOJA, name: 'Nome sintético na resposta' } }, 'detalhe-1'),
    [RESUMO]: json({ totalReviewsCount: 18, validReviewsCount: 15, score: 4.1 }, 'resumo-1'),
    ...opcoes.respostas,
  };
  const pedidos: PedidoHttp[] = [];
  const transporte: Transporte = async pedido => {
    pedidos.push(pedido);
    const url = new URL(pedido.url);
    const caminho = url.pathname;
    await opcoes.aposPedido?.(caminho);
    if (caminho === LISTA && opcoes.listarPagina) return opcoes.listarPagina(url.searchParams);
    if (!respostas[caminho]) throw new Error('Caminho fora da fixture.');
    return respostas[caminho];
  };
  const buscarApp = vi.fn(async () => opcoes.app === undefined ? APP : opcoes.app);
  const registrar = vi.fn(async (_dados: EvidenciaConferenciaReviewTest) => {
    if (opcoes.falhaDeAuditoria) throw new Error(SEGREDO);
  });
  const armazem = armazemEmMemoria();
  return {
    buscarApp, registrar, pedidos, armazem,
    caminhos: () => pedidos.map(pedido => new URL(pedido.url).pathname),
    executar: (args = ARGUMENTOS) => executarConferenciaReviewTest(args, {
      env: opcoes.env ?? ENV, buscarApp, armazem, transporte, registrar,
      agora: opcoes.agora ?? (() => AGORA),
    }),
  };
}

function emitirToken(armazem: ReturnType<typeof armazemEmMemoria>, agora: () => number, valor: string) {
  const servico = new ServicoDeToken({
    armazem, env: ENV, relogio: agora, limitador: new Limitador(agora),
    transporte: async () => json({ accessToken: valor, expiresIn: 3600 }),
  });
  return servico.token({
    id: APP.id, ambiente: 'TEST', clientId: APP.clientId, nomeDoSegredo: APP.nomeDoSegredo, homologacao: APP.estadoHomologacao,
  });
}

function evidencia(resultado: Awaited<ReturnType<typeof executarConferenciaReviewTest>>) {
  if (resultado.codigo === 2) throw new Error('A fixture foi recusada antes da leitura.');
  return resultado.evidencia;
}

describe('guardas da conferência Review TEST', () => {
  it.each([
    { args: ARGUMENTOS.slice(0, -1) },
    { args: [...ARGUMENTOS.slice(0, -2), '--de', ATE] },
    { args: [...ARGUMENTOS.slice(0, -2), '--dados-sinteticos', ATE] },
    { args: ['--app-id', 'app?id=outro', ...ARGUMENTOS.slice(2)] },
    { args: [...ARGUMENTOS.slice(0, 3), LOJA + '/reviews', ...ARGUMENTOS.slice(4)] },
    { args: [...ARGUMENTOS.slice(0, 5), '2026-11-01T03:00:00', ...ARGUMENTOS.slice(6)] },
    { args: [...ARGUMENTOS.slice(0, 5), '2026-11-29T03:00:00Z', ...ARGUMENTOS.slice(6)] },
    { args: [...ARGUMENTOS.slice(0, 4), '--de', '2026-11-01T03:00:00.0002Z', '--ate', '2026-11-01T03:00:00.0001Z'] },
    { args: [...ARGUMENTOS, '--pedido', 'pedido-sem-uuid'] },
    { args: [...ARGUMENTOS, '--pedido', AVALIACAO, '--pedido', OUTRA_AVALIACAO] },
  ])('recusa argumentos ausentes, duplicados ou inválidos antes de buscar o app', async ({ args }) => {
    const m = montar();
    await expect(m.executar(args)).resolves.toEqual({ codigo: 2, motivo: 'argumentos-invalidos' });
    expect(m.buscarApp).not.toHaveBeenCalled();
    expect(m.pedidos).toHaveLength(0);
    expect(m.registrar).not.toHaveBeenCalled();
  });

  it.each([
    { motivo: 'fora-do-worker', env: { ...ENV, SERVICO_DA_INTEGRACAO: undefined } },
    { motivo: 'integracao-desligada', env: { ...ENV, INTEGRACAO_IFOOD_ATIVA: 'false' } },
    { motivo: 'app-nao-encontrado', app: null },
    { motivo: 'app-nao-encontrado', app: { ...APP, id: 'outro-app' } },
    { motivo: 'app-fora-do-teste', app: { ...APP, ambiente: 'PRODUCAO', estadoHomologacao: 'HOMOLOGADO' } },
    { motivo: 'app-fora-do-teste', app: { ...APP, categoria: 'AVALIACOES' } },
    { motivo: 'review-nao-cadastrado', app: { ...APP, modulos: ['MERCHANT'] } },
    { motivo: 'segredo-fora-do-teste', app: { ...APP, nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET' } },
    { motivo: 'cofre-incompleto', env: { ...ENV, IFOOD_TEST_CLIENT_SECRET: undefined } },
    { motivo: 'cofre-incompleto', env: { ...ENV, INTEGRACAO_CHAVE_CIFRAGEM: 'invalida' } },
    { motivo: 'cofre-incompleto', env: { ...ENV, IFOOD_API_BASE: 'https://example.invalid' } },
  ] satisfies Array<Parameters<typeof montar>[0] & { motivo: string }>)('recusa $motivo com zero tráfego e zero auditoria', async ({ motivo, ...opcoes }) => {
    const m = montar(opcoes);
    await expect(m.executar()).resolves.toEqual({ codigo: 2, motivo });
    expect(m.pedidos).toHaveLength(0);
    expect(m.registrar).not.toHaveBeenCalled();
  });
});

it('confere apenas a primeira página, um detalhe devolvido e o resumo com o mesmo token', async () => {
  const reviews = [REVISAO, ...Array.from({ length: 9 }, (_, i) => ({
    ...REVISAO, id: 'ab72fb80-5546-4ebd-8c2a-00000000001' + i,
  }))];
  const m = montar({ respostas: { [LISTA]: json({ page: 0, size: 10, total: 11, pageCount: 2, reviews }, 'lista-1') } });
  const r = await m.executar();
  expect(r).toMatchObject({ codigo: 0, auditoria: 'registrada' });
  const prova = evidencia(r);
  expect(prova).toMatchObject({
    ambiente: 'TEST', appId: APP.id, merchantId: LOJA, quando: new Date(AGORA).toISOString(),
    periodoDaListagem: { de: DE, ate: ATE }, paginaSolicitada: 1, resultado: 'amostra-conferida',
    passos: {
      lojas: { estado: 'loja-confirmada', lojasRecebidas: 2, http: 200, requestId: 'lojas-1' },
      listagem: { estado: 'observada', avaliacoesRecebidas: 10, total: 11, paginas: 2, http: 200, requestId: 'lista-1' },
      detalhe: { estado: 'conferido', http: 200, requestId: 'detalhe-1' },
      resumo: { estado: 'conferido', totalAvaliacoes: 18, avaliacoesValidas: 15, notaDisponivel: true, http: 200, requestId: 'resumo-1' },
    },
  });
  expect(m.buscarApp).toHaveBeenCalledExactlyOnceWith(APP.id);
  expect(m.registrar).toHaveBeenCalledExactlyOnceWith(prova);
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, DETALHE, RESUMO]);
  for (const pedido of m.pedidos.slice(1)) {
    expect(pedido.metodo).toBe('GET');
    expect(pedido.corpo).toBeUndefined();
    expect(pedido.cabecalhos).toMatchObject({ 'x-request-homologation': 'true', Authorization: 'Bearer ' + TOKEN });
  }
  expect(Object.fromEntries(new URL(m.pedidos[2].url).searchParams)).toEqual({
    page: '1', pageSize: '10', addCount: 'true', dateFrom: '2026-11-01T03:00:00.000Z',
    dateTo: '2026-11-26T02:59:59.000Z', sort: 'DESC', sortBy: 'CREATED_AT',
  });
  expect(new URL(m.pedidos[4].url).search).toBe('');
  for (const privado of [SEGREDO, TOKEN, APP.nome, APP.clientId, OUTRA_LOJA, AVALIACAO, COMENTARIO,
    'Nome sintético', 'pessoa@example.invalid', 'id-consumidor-sintetico', 'Resposta sintética privada', 'Loja sintética']) {
    expect(JSON.stringify(r)).not.toContain(privado);
    expect(JSON.stringify(m.registrar.mock.calls)).not.toContain(privado);
  }
});

it('distingue janela vazia de uma página sem contagens e consulta o resumo em ambas', async () => {
  for (const [contagem, dados, codigo] of [
    ['vazia', { total: 0, pageCount: 0 }, 0],
    ['contagem-incompleta', { total: 0 }, 1],
  ] as const) {
    const m = montar({ respostas: {
      [LISTA]: json({ page: 0, size: 10, reviews: [], ...dados }),
      [RESUMO]: json({ totalReviewsCount: 0, score: 0 }),
    } });
    const r = await m.executar();
    expect(r.codigo).toBe(codigo);
    expect(evidencia(r)).toMatchObject({
      resultado: codigo === 0 ? 'janela-vazia-confirmada' : 'inconclusiva',
      passos: {
        listagem: { estado: contagem, avaliacoesRecebidas: 0, total: 0, paginas: codigo === 0 ? 0 : null },
        detalhe: { estado: 'sem-avaliacao-na-pagina' },
        resumo: { estado: 'conferido', totalAvaliacoes: 0, avaliacoesValidas: null, notaDisponivel: false },
      },
    });
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, RESUMO]);
    expect(m.registrar).toHaveBeenCalledOnce();
  }
});

describe('conferência por amostra sem pedido', () => {
  it.each([
    { caso: 'nota zero isolada', dados: { score: 0 }, vazia: false },
    { caso: 'agregados nulos', dados: { totalReviewsCount: null, validReviewsCount: null, score: null }, vazia: true },
  ])('não confirma o recorte com resumo sem métricas ($caso)', async ({ dados, vazia }) => {
    const m = montar({ respostas: {
      ...(vazia ? { [LISTA]: json({ page: 1, size: 10, total: 0, pageCount: 0, reviews: [] }) } : {}),
      [RESUMO]: json(dados, 'resumo-vazio'),
    } });
    const r = await m.executar();
    expect(r.codigo).toBe(1);
    expect(evidencia(r)).toMatchObject({
      resultado: 'inconclusiva',
      passos: {
        listagem: { estado: vazia ? 'vazia' : 'observada' },
        resumo: { estado: 'sem-metricas', http: 200, requestId: 'resumo-vazio',
          totalAvaliacoes: null, avaliacoesValidas: null, notaDisponivel: false },
      },
    });
    expect(m.registrar).toHaveBeenCalledExactlyOnceWith(evidencia(r));
  });

  it.each([
    { caso: 'outra página', page: 17, reviews: [REVISAO], codigo: 'PAGINACAO' },
    { caso: 'outra página vazia', page: 17, reviews: [], codigo: 'PAGINACAO' },
    { caso: 'nota inválida fora do primeiro item', page: 1,
      reviews: [REVISAO, { ...REVISAO, id: OUTRA_AVALIACAO, score: 9 }], codigo: 'ESQUEMA' },
  ])('interrompe na lista se receber $caso', async ({ page, reviews, codigo }) => {
    const m = montar({ respostas: {
      [LISTA]: json({ page, size: 10, total: reviews.length, pageCount: reviews.length ? 1 : 0, reviews }),
    } });
    const r = await m.executar();
    expect(r.codigo).toBe(1);
    expect(evidencia(r)).toMatchObject({ resultado: 'inconclusiva', passos: {
      listagem: { estado: 'erro-contrato', codigoContrato: codigo, http: 200 },
      detalhe: { estado: 'nao-consultado' }, resumo: { estado: 'nao-consultado' },
    } });
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA]);
  });

  it.each([
    { campo: 'período', dados: { createdAt: '2026-11-26T02:59:59.000000001Z' }, codigo: 'PERIODO' },
    { campo: 'instante', dados: { createdAt: '2026-11-12T21:10:05.123450001Z' }, codigo: 'DIVERGENCIA' },
    { campo: 'nota', dados: { score: 5 }, codigo: 'DIVERGENCIA' },
    { campo: 'estado', dados: { status: 'PUBLISHED' }, codigo: 'DIVERGENCIA' },
    { campo: 'visibilidade', dados: { visibility: 'PUBLIC' }, codigo: 'DIVERGENCIA' },
    { campo: 'versão', dados: { version: 'V1' }, codigo: 'DIVERGENCIA' },
    { campo: 'resposta da loja', dados: { replies: [{ from: 'MERCHANT' }] }, codigo: 'DIVERGENCIA' },
  ])('não confirma o detalhe divergente em $campo', async ({ dados, codigo }) => {
    const m = montar({ respostas: {
      [DETALHE]: json({ ...REVISAO, merchant: { id: LOJA }, ...dados }),
    } });
    const r = await m.executar();
    expect(r.codigo).toBe(1);
    expect(evidencia(r)).toMatchObject({ resultado: 'inconclusiva', passos: {
      detalhe: { estado: 'erro-contrato', codigoContrato: codigo, http: 200 }, resumo: { estado: 'nao-consultado' },
    } });
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, DETALHE]);
    expect(JSON.stringify(m.registrar.mock.calls)).not.toContain(AVALIACAO);
  });

  it('aceita página 1, instantes equivalentes, campos opcionais ausentes e zero explícito', async () => {
    const item = { id: AVALIACAO, createdAt: REVISAO.createdAt, replies: [] };
    const m = montar({ respostas: {
      [LISTA]: json({ page: 1, size: 10, total: 1, pageCount: 1, reviews: [item] }),
      [DETALHE]: json({ ...item, merchant: { id: LOJA }, createdAt: '2026-11-12T18:10:05.123450-03:00' }),
      [RESUMO]: json({ validReviewsCount: 0 }),
    } });
    const r = await m.executar();
    expect(r.codigo).toBe(0);
    expect(evidencia(r)).toMatchObject({ resultado: 'amostra-conferida', passos: {
      listagem: { paginaInformada: 1 }, detalhe: { estado: 'conferido' },
      resumo: { estado: 'conferido', avaliacoesValidas: 0, totalAvaliacoes: null, notaDisponivel: false },
    } });
  });
});

it('mantém uma página com avaliações e contagens ausentes como inconclusiva após conferir o detalhe', async () => {
  const m = montar({ respostas: { [LISTA]: json({ page: 0, size: 10, pageCount: 1, reviews: [REVISAO] }) } });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r)).toMatchObject({
    resultado: 'inconclusiva',
    passos: {
      listagem: { estado: 'contagem-incompleta', avaliacoesRecebidas: 1, total: null, paginas: 1 },
      detalhe: { estado: 'conferido' },
      resumo: { estado: 'conferido' },
    },
  });
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, DETALHE, RESUMO]);
});

it('para no Merchant se a loja for ausente ou a lista estiver fora do contrato', async () => {
  for (const [estado, resposta] of [
    ['loja-nao-confirmada', [{ id: OUTRA_LOJA }]],
    ['erro-contrato', [{ id: LOJA }, { name: 'Loja sem identificador' }]],
    ['erro-contrato', { id: LOJA }],
  ] as const) {
    const m = montar({ respostas: { [CAMINHO_DAS_LOJAS]: json(resposta) } });
    const r = await m.executar();
    expect(r.codigo).toBe(1);
    expect(evidencia(r).passos).toMatchObject({ lojas: { estado }, listagem: { estado: 'nao-consultado' } });
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS]);
    expect(m.registrar).toHaveBeenCalledOnce();
  }
});

it.each([
  { passo: 'lojas', caminho: CAMINHO_DAS_LOJAS, antes: [] },
  { passo: 'listagem', caminho: LISTA, antes: [CAMINHO_DAS_LOJAS] },
  { passo: 'detalhe', caminho: DETALHE, antes: [CAMINHO_DAS_LOJAS, LISTA] },
] as const)('preserva o 403 em $passo e não sonda outros caminhos', async ({ passo, caminho, antes }) => {
  const m = montar({ respostas: { [caminho]: json({ error: { message: COMENTARIO } }, 'recusado-1', 403) } });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r).passos[passo]).toEqual({ estado: 'acesso-negado', http: 403, requestId: 'recusado-1', origem: 'endpoint' });
  expect(m.caminhos()).toEqual([TOKEN_PATH, ...antes, caminho]);
  expect(m.registrar).toHaveBeenCalledOnce();
  expect(JSON.stringify(r)).not.toContain(COMENTARIO);
});

it('preserva HTTP 401 do endpoint sem ir à autenticação nem a outras consultas após a falha', async () => {
  const m = montar({ respostas: { [LISTA]: json({}, 'auth-1', 401) } });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r).passos.listagem).toMatchObject({ estado: 'acesso-negado', http: 401, requestId: 'auth-1', origem: 'endpoint' });
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA]);
});

it('separa recusa no OAuth de uma resposta do Merchant e não a registra como consulta', async () => {
  const m = montar({ respostas: { [TOKEN_PATH]: json({ error: { message: SEGREDO } }, SEGREDO, 403) } });
  const r = await m.executar();
  expect(r).toMatchObject({ codigo: 1, auditoria: 'nao-registrada' });
  expect(evidencia(r).passos.lojas).toEqual({ estado: 'acesso-negado', http: 403, requestId: null, origem: 'autenticacao' });
  expect(m.caminhos()).toEqual([TOKEN_PATH]);
  expect(m.registrar).not.toHaveBeenCalled();
  expect(JSON.stringify(r)).not.toContain(SEGREDO);
});

it('para antes de usar outro token quando o token da lista deixa de servir', async () => {
  let agora = AGORA;
  const m = montar({
    agora: () => agora,
    aposPedido: caminho => { if (caminho === CAMINHO_DAS_LOJAS) agora += 3_500_000; },
  });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r).passos.listagem).toMatchObject({ estado: 'autenticacao-inconclusiva', http: null });
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS]);
});

it('renova um token vencido pelo serviço compartilhado antes da primeira consulta', async () => {
  const m = montar();
  await emitirToken(m.armazem, () => AGORA - 3_700_000, 'token-antigo-de-fixture');
  const r = await m.executar();
  expect(r.codigo).toBe(0);
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, DETALHE, RESUMO]);
  expect(m.pedidos[1].cabecalhos.Authorization).toBe('Bearer ' + TOKEN);
});

it('preserva o recibo e a auditoria se outra execução gravar um token entre Merchant e Review', async () => {
  let agora = AGORA;
  const m = montar({
    agora: () => agora,
    aposPedido: async caminho => {
      if (caminho !== CAMINHO_DAS_LOJAS) return;
      agora += 3_500_000;
      await emitirToken(m.armazem, () => agora, 'token-concorrente-de-fixture');
    },
  });
  const r = await m.executar();
  expect(r).toMatchObject({ codigo: 1, auditoria: 'registrada' });
  expect(evidencia(r).passos).toMatchObject({
    lojas: { estado: 'loja-confirmada', http: 200, requestId: 'lojas-1' },
    listagem: { estado: 'autenticacao-inconclusiva', http: null, requestId: null },
    detalhe: { estado: 'nao-consultado' },
    resumo: { estado: 'nao-consultado' },
  });
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS]);
  expect(m.registrar).toHaveBeenCalledExactlyOnceWith(evidencia(r));
  expect(JSON.stringify(r)).not.toContain('token-concorrente-de-fixture');
});

it.each([
  { campos: { merchant: { id: OUTRA_LOJA } }, estado: 'erro-identidade' },
  { campos: { merchant: { id: LOJA }, id: OUTRA_AVALIACAO }, estado: 'erro-identidade' },
  { campos: { merchant: {} }, estado: 'loja-nao-confirmada' },
])('contém a divergência de identidade do detalhe ($estado)', async ({ campos, estado }) => {
  const m = montar({ respostas: { [DETALHE]: json({ ...REVISAO, ...campos }, 'pessoa@example.invalid') } });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r).passos).toMatchObject({ detalhe: { estado, http: 200, requestId: null }, resumo: { estado: 'nao-consultado' } });
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, DETALHE]);
  expect(JSON.stringify(r)).not.toContain(OUTRA_LOJA);
  expect(JSON.stringify(r)).not.toContain(OUTRA_AVALIACAO);
});

it('informa falha de contrato na listagem em HTTP 200 e não consulta detalhe ou resumo', async () => {
  const m = montar({ respostas: { [LISTA]: json({ page: 0, size: 10, total: 0, pageCount: 0, reviews: [REVISAO] }, TOKEN) } });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r).passos.listagem).toMatchObject({ estado: 'erro-contrato', codigoContrato: 'PAGINACAO', http: 200, requestId: null });
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA]);
});

it('distingue resumo indisponível de zero com a listagem vazia confirmada', async () => {
  const m = montar({ respostas: {
    [LISTA]: json({ page: 0, size: 10, total: 0, pageCount: 0, reviews: [] }),
    [RESUMO]: json({ error: { message: COMENTARIO } }, 'resumo-404', 404),
  } });
  const r = await m.executar();
  expect(r.codigo).toBe(1);
  expect(evidencia(r)).toMatchObject({
    resultado: 'inconclusiva',
    passos: { listagem: { estado: 'vazia' }, resumo: { estado: 'indisponivel', http: 404, requestId: 'resumo-404' } },
  });
  expect(evidencia(r).passos.resumo).not.toHaveProperty('totalAvaliacoes');
  expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, LISTA, RESUMO]);
});

it('devolve o recibo sanitizado se a auditoria falhar', async () => {
  const m = montar({ falhaDeAuditoria: true });
  const r = await m.executar();
  expect(r).toMatchObject({ codigo: 1, auditoria: 'falhou', evidencia: { resultado: 'amostra-conferida' } });
  expect(JSON.stringify(r)).not.toContain(SEGREDO);
});

describe('conferência da avaliação de um pedido específico', () => {
  const PEDIDO = 'c8f9bd00-4201-491f-8ac0-000000007001';
  const OUTRO_PEDIDO = 'c8f9bd00-4201-491f-8ac0-000000007002';
  const argumentos = [...ARGUMENTOS, '--pedido', PEDIDO.toUpperCase()];
  const tamanho = 50;
  const alvo = { ...REVISAO, order: { id: PEDIDO.toUpperCase() } };
  const outro = { ...REVISAO, id: OUTRA_AVALIACAO, orderId: OUTRO_PEDIDO };
  const detalhe = { ...REVISAO, orderId: PEDIDO, merchant: { id: LOJA } };
  const sha256 = (id: string) => createHash('sha256').update(id).digest('hex');

  function pagina(reviews: unknown[], total = reviews.length, paginaInformada = 0) {
    return json({ page: paginaInformada, size: tamanho, total, pageCount: Math.ceil(total / tamanho), reviews });
  }

  function avaliacoesDeOutrosPedidos(primeira: number) {
    return Array.from({ length: tamanho }, (_, i) => {
      const final = String(primeira + i).padStart(12, '0');
      return { ...REVISAO, id: '3eab11d3-0480-4f05-bcfc-' + final, orderId: '8debcc96-e8e1-43df-945a-' + final };
    });
  }

  it.each([{ primeira: 0, segunda: tamanho }, { primeira: 1, segunda: 2 }])(
    'localiza o alvo e só abre o detalhe do pedido com páginas $primeira e $segunda', async ({ primeira, segunda }) => {
    const m = montar({
      listarPagina: consulta => consulta.get('page') === '1'
        ? pagina(avaliacoesDeOutrosPedidos(1), 52, primeira) : pagina([outro, alvo], 52, segunda),
      respostas: { [DETALHE]: json(detalhe) },
    });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({
      codigo: 0, auditoria: 'registrada',
      evidencia: {
        resultado: 'pedido-conferido',
        pedido: { sha256: sha256(PEDIDO), paginasConferidas: 2, cobertura: 'completa', localizacao: 'localizada', reviewSha256: sha256(AVALIACAO) },
        passos: {
          detalhe: { estado: 'conferido', http: 200, criadaEm: detalhe.createdAt, nota: 2 },
          resumo: { estado: 'conferido', totalAvaliacoes: 18, nota: 4.1 },
        },
      },
    });
    const listas = m.pedidos.map(p => new URL(p.url)).filter(u => u.pathname === LISTA);
    expect(listas).toHaveLength(2);
    for (const [indice, url] of listas.entries()) {
      expect(Object.fromEntries(url.searchParams)).toEqual({
        page: String(indice + 1), pageSize: String(tamanho), addCount: 'true',
        dateFrom: '2026-11-01T03:00:00.000Z', dateTo: '2026-11-26T02:59:59.000Z', sort: 'ASC', sortBy: 'CREATED_AT',
      });
    }
    expect(m.caminhos().filter(c => c.startsWith(LISTA + '/'))).toEqual([DETALHE]);
    expect(m.registrar).toHaveBeenCalledExactlyOnceWith(evidencia(r));
    const registro = JSON.stringify([r, m.registrar.mock.calls]);
    for (const privado of [PEDIDO, OUTRO_PEDIDO, AVALIACAO, OUTRA_AVALIACAO, COMENTARIO,
      'pessoa@example.invalid', SEGREDO, TOKEN, 'Resposta sintética privada']) {
      expect(registro.toLowerCase()).not.toContain(privado.toLowerCase());
    }
  });

  it.each([
    { campo: 'nota', mudanca: { score: 4 } },
    { campo: 'um nanossegundo', mudanca: { createdAt: '2026-11-12T21:10:05.123450001Z' } },
    { campo: 'situação', mudanca: { status: 'PUBLISHED' } },
    { campo: 'visibilidade', mudanca: { visibility: 'PUBLIC' } },
    { campo: 'versão', mudanca: { version: 'V1' } },
    { campo: 'resposta da loja', mudanca: { replies: [{ from: 'MERCHANT' }] } },
    { campo: 'campo ausente', mudanca: { visibility: undefined } },
  ])('recusa a divergência de $campo nos dois sentidos sem perder a localização do pedido', async ({ mudanca }) => {
    for (const mudarLista of [true, false]) {
      const m = montar({ respostas: {
        [LISTA]: pagina([mudarLista ? { ...alvo, ...mudanca } : alvo]),
        [DETALHE]: json(mudarLista ? detalhe : { ...detalhe, ...mudanca }),
      } });
      const r = await m.executar(argumentos);
      expect(r).toMatchObject({ codigo: 1, auditoria: 'registrada', evidencia: {
        resultado: 'inconclusiva',
        pedido: { cobertura: 'completa', localizacao: 'localizada' },
        passos: {
          resumo: { estado: 'conferido' },
          detalhe: { http: 200, estado: 'erro-contrato', codigoContrato: 'DIVERGENCIA' },
        },
      } });
      expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, RESUMO, LISTA, DETALHE]);
      expect(m.registrar).toHaveBeenCalledExactlyOnceWith(evidencia(r));
      const registro = JSON.stringify([r, m.registrar.mock.calls]);
      for (const privado of [PEDIDO, AVALIACAO, COMENTARIO, 'pessoa@example.invalid', 'NOT_REPLIED', 'PRIVATE']) {
        expect(registro.toLowerCase()).not.toContain(privado.toLowerCase());
      }
    }
  });

  it.each([
    { campo: 'nota', falta: { score: null } },
    { campo: 'nota fracionária', falta: { score: 2.5 } },
    { campo: 'situação inválida', falta: { status: 'NOT_KNOWN' } },
    { campo: 'versão inválida', falta: { version: '?' } },
    { campo: 'visibilidade inválida', falta: { visibility: 'OTHER' } },
    { campo: 'situação', falta: { status: null } },
    { campo: 'versão', falta: { version: null } },
    { campo: 'visibilidade', falta: { visibility: null } },
    { campo: 'autor da resposta', falta: { replies: [{ from: null }] } },
  ])('exige dados válidos nas duas leituras ($campo)', async ({ falta }) => {
    const m = montar({ respostas: {
      [LISTA]: pagina([{ ...alvo, ...falta }]), [DETALHE]: json({ ...detalhe, ...falta }),
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva', passos: {
      detalhe: { estado: 'erro-contrato', codigoContrato: 'ESQUEMA' },
    } } });
  });

  it('preserva o alvo da primeira página, aceita fusos equivalentes e não confunde conferência com permissão de responder', async () => {
    const respondida = { status: 'REPLIED', replies: [{ from: 'MERCHANT' }] };
    const m = montar({
      listarPagina: consulta => consulta.get('page') === '1'
        ? pagina([{ ...alvo, ...respondida }, ...avaliacoesDeOutrosPedidos(1).slice(1)], 51, 0)
        : pagina([{ ...outro, status: null }], 51, tamanho),
      respostas: { [DETALHE]: json({ ...detalhe, ...respondida, createdAt: '2026-11-12T18:10:05.123450000-03:00' }) },
    });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 0, evidencia: {
      resultado: 'pedido-conferido', pedido: { paginasConferidas: 2, cobertura: 'completa' },
    } });
  });

  it('registra divergência no detalhe mesmo com o resumo da loja indisponível', async () => {
    const m = montar({ respostas: {
      [LISTA]: pagina([alvo]), [DETALHE]: json({ ...detalhe, replies: [{ from: 'MERCHANT' }] }),
      [RESUMO]: json({}, 'resumo-ausente', 404),
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva', passos: {
      resumo: { estado: 'indisponivel', http: 404 }, detalhe: { estado: 'erro-contrato', codigoContrato: 'DIVERGENCIA' },
    } } });
  });

  it('confirma a ausência no pedido com a resposta vazia numerada a partir de um', async () => {
    const m = montar({ respostas: { [LISTA]: json({ page: 1, size: 10, total: 0, pageCount: 0, reviews: [] }) } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ evidencia: {
      pedido: { paginasConferidas: 1, cobertura: 'completa', localizacao: 'ausente' },
      passos: { detalhe: { http: null } },
    } });
    expect(m.caminhos().filter(c => c.startsWith(LISTA + '/'))).toEqual([]);
  });

  it('protege os UUIDs também quando o provedor os devolve nos cabeçalhos de correlação', async () => {
    const idResumo = AVALIACAO.toUpperCase();
    const idDetalhe = PEDIDO.toUpperCase();
    const m = montar({ respostas: {
      [RESUMO]: json({ totalReviewsCount: 1 }, idResumo),
      [LISTA]: pagina([alvo]),
      [DETALHE]: json(detalhe, idDetalhe),
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 0, evidencia: { passos: {
      resumo: { requestId: sha256(idResumo) }, detalhe: { requestId: sha256(idDetalhe) },
    } } });
    expect(m.registrar).toHaveBeenCalledExactlyOnceWith(evidencia(r));
    const registro = JSON.stringify([r, m.registrar.mock.calls]).toLowerCase();
    for (const id of [PEDIDO, AVALIACAO]) expect(registro).not.toContain(id);
  });

  it.each([
    { caso: 'sem pedido', vinculo: {} },
    { caso: 'outro pedido', vinculo: { order: { id: OUTRO_PEDIDO } } },
    { caso: 'dois identificadores divergentes', vinculo: { order: { id: PEDIDO }, orderId: OUTRO_PEDIDO } },
  ])('recusa o detalhe com avaliação e loja corretas mas vínculo inválido ($caso)', async ({ vinculo }) => {
    const m = montar({ respostas: {
      [LISTA]: pagina([alvo]), [DETALHE]: json({ ...REVISAO, merchant: { id: LOJA }, ...vinculo }),
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({
      codigo: 1, evidencia: { resultado: 'inconclusiva', passos: {
        detalhe: { http: 200, estado: 'erro-identidade' }, resumo: { estado: 'conferido' },
      } },
    });
  });

  it.each([
    { caso: 'vazia', reviews: [], localizacao: 'ausente', motivo: undefined },
    { caso: 'apenas outro pedido', reviews: [outro], localizacao: 'ausente', motivo: undefined },
    { caso: 'sem identificação de pedido', reviews: [REVISAO], localizacao: 'indeterminada', motivo: 'vinculo-com-pedido-omitido' },
    { caso: 'alvo e outra avaliação sem pedido', reviews: [alvo, { ...REVISAO, id: OUTRA_AVALIACAO }], localizacao: 'indeterminada', motivo: 'vinculo-com-pedido-omitido' },
    { caso: 'dois identificadores conflitantes', reviews: [{ ...alvo, orderId: OUTRO_PEDIDO }], localizacao: 'indeterminada', motivo: 'listagem-interrompida' },
    { caso: 'outra loja informada', reviews: [{ ...alvo, merchant: { id: OUTRA_LOJA } }], localizacao: 'indeterminada', motivo: 'listagem-interrompida' },
    { caso: 'duas avaliações do mesmo pedido', reviews: [alvo, { ...alvo, id: OUTRA_AVALIACAO }], localizacao: 'indeterminada', motivo: 'listagem-interrompida' },
  ])('não abre um detalhe por suposição quando a lista é inconclusiva para o alvo ($caso)', async ({ reviews, localizacao, motivo }) => {
    const m = montar({ respostas: { [LISTA]: pagina(reviews) } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: {
      resultado: 'inconclusiva', pedido: { localizacao },
      passos: { detalhe: { http: null }, resumo: { estado: 'conferido' } },
    } });
    expect(evidencia(r).pedido?.motivoIndeterminacao).toBe(motivo);
    expect(m.caminhos().filter(c => c.startsWith(LISTA + '/'))).toEqual([]);
  });

  it('conserva o detalhe do pedido mesmo quando o resumo da loja retorna 404', async () => {
    const m = montar({ respostas: {
      [LISTA]: pagina([{ ...REVISAO, orderId: PEDIDO }]),
      [DETALHE]: json({ ...REVISAO, order: { id: PEDIDO }, merchant: { id: LOJA } }),
      [RESUMO]: json({ error: { message: COMENTARIO } }, 'resumo-404', 404),
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: {
      resultado: 'inconclusiva', pedido: { localizacao: 'localizada' },
      passos: { detalhe: { estado: 'conferido', http: 200 }, resumo: { estado: 'indisponivel', http: 404 } },
    } });
    expect(evidencia(r).passos.resumo).not.toHaveProperty('notaDisponivel');
    expect(evidencia(r).passos.resumo).not.toHaveProperty('totalAvaliacoes');
  });

  it.each([
    { caso: 'merchantId de outra loja', dados: { totalReviewsCount: 1, merchantId: OUTRA_LOJA }, estado: 'erro-identidade' },
    { caso: 'merchant.id conflitante', dados: { totalReviewsCount: 1, merchantId: LOJA, merchant: { id: OUTRA_LOJA } }, estado: 'erro-identidade' },
    { caso: 'agregados nulos', dados: { totalReviewsCount: null, validReviewsCount: null, score: null }, estado: 'sem-metricas' },
    { caso: 'apenas nota zero', dados: { score: 0 }, estado: 'sem-metricas' },
    { caso: 'mais avaliações válidas que o total', dados: { totalReviewsCount: 1, validReviewsCount: 2 }, estado: 'erro-contrato' },
    { caso: 'nota sem avaliações válidas', dados: { validReviewsCount: 0, score: 5 }, estado: 'erro-contrato' },
    { caso: 'nota com total zero', dados: { totalReviewsCount: 0, score: 5 }, estado: 'erro-contrato' },
  ])('mantém o detalhe confirmado e o resultado inconclusivo para resumo com $caso', async ({ dados, estado }) => {
    const m = montar({ respostas: {
      [LISTA]: pagina([alvo]), [DETALHE]: json(detalhe), [RESUMO]: json(dados),
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva', passos: {
      resumo: { http: 200, estado }, detalhe: { http: 200, estado: 'conferido' },
    } } });
  });

  it('conserva a contagem zero explícita do resumo', async () => {
    const m = montar({ respostas: { [LISTA]: pagina([]), [RESUMO]: json({ totalReviewsCount: 0, score: 0 }) } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { pedido: { localizacao: 'ausente' }, passos: {
      resumo: { estado: 'conferido', totalAvaliacoes: 0, notaDisponivel: false },
    } } });
  });

  it.each([0, 6])('recusa o detalhe do pedido com nota fora da escala (%i)', async score => {
    const m = montar({ respostas: { [LISTA]: pagina([alvo]), [DETALHE]: json({ ...detalhe, score }) } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva', passos: {
      detalhe: { http: 200, estado: 'erro-contrato' }, resumo: { estado: 'conferido' },
    } } });
    expect(evidencia(r).passos.detalhe).not.toHaveProperty('nota');
  });

  it.each([
    { caso: 'contagem mudou', segunda: pagina([alvo, outro], 52, tamanho), motivo: 'paginacao-divergente' },
    { caso: 'offset repetido', segunda: pagina([alvo], 51, 0), motivo: 'paginacao-divergente' },
    { caso: 'avaliação repetida', segunda: pagina([{ ...alvo, id: avaliacoesDeOutrosPedidos(1)[0].id }], 51, tamanho), motivo: 'listagem-interrompida' },
    { caso: 'total omitido', segunda: json({ page: tamanho, size: tamanho, reviews: [alvo] }), motivo: 'contagem-nao-informada' },
  ])('não confirma o pedido com paginação instável ($caso)', async ({ segunda, motivo }) => {
    const m = montar({ listarPagina: consulta => consulta.get('page') === '1'
      ? pagina(avaliacoesDeOutrosPedidos(1), 51) : segunda });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva',
      pedido: { localizacao: 'indeterminada', motivoIndeterminacao: motivo }, passos: { resumo: { estado: 'conferido' } } } });
    expect(m.caminhos().filter(c => c.startsWith(LISTA + '/'))).toEqual([]);
  });

  it('distingue uma busca limitada de uma janela inteiramente examinada', async () => {
    const m = montar({ listarPagina: consulta => {
      const itensAnteriores = (Number(consulta.get('page')) - 1) * tamanho;
      return pagina(avaliacoesDeOutrosPedidos(itensAnteriores + 1), tamanho * 21, itensAnteriores);
    } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: { resultado: 'inconclusiva', pedido: {
      cobertura: 'parcial', paginasConferidas: 20, motivoIndeterminacao: 'limite-de-paginas',
    } } });
    expect(m.caminhos().filter(c => c === LISTA).length).toBeLessThanOrEqual(20);
    expect(m.caminhos().filter(c => c.startsWith(LISTA + '/'))).toEqual([]);
  });

  it.each([
    { caso: 'ausente', lojas: [{ id: OUTRA_LOJA }] },
    { caso: 'duplicada', lojas: [{ id: LOJA }, { id: OUTRA_LOJA }, { id: LOJA.toUpperCase() }] },
  ])('não consulta avaliações ou resumo quando a loja está $caso no Merchant', async ({ lojas }) => {
    const m = montar({ respostas: { [CAMINHO_DAS_LOJAS]: json(lojas), [LISTA]: pagina([alvo]), [DETALHE]: json(detalhe) } });
    const r = await m.executar(argumentos);
    expect(r.codigo).toBe(1);
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS]);
    expect(evidencia(r).passos.lojas).toMatchObject({ estado: 'loja-nao-confirmada', lojasRecebidas: lojas.length });
  });

  it('interrompe a busca antes do detalhe se a avaliação do pedido indicar falha com HTTP 200', async () => {
    const m = montar({ respostas: { [LISTA]: pagina([{ ...alvo, success: false }]), [DETALHE]: json(detalhe) } });
    const r = await m.executar(argumentos);
    expect(r).toMatchObject({ codigo: 1, evidencia: {
      resultado: 'inconclusiva', pedido: { localizacao: 'indeterminada', cobertura: 'parcial' },
      passos: { listagem: { http: 200, estado: 'erro-contrato', codigoContrato: 'ESQUEMA' } },
    } });
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, RESUMO, LISTA]);
    expect(JSON.stringify(m.registrar.mock.calls)).not.toContain(COMENTARIO);
  });

  it.each([401, 403])('interrompe o modo por pedido após uma recusa %i no resumo', async http => {
    const m = montar({ respostas: { [RESUMO]: json({}, 'recusa-resumo', http) } });
    const r = await m.executar(argumentos);
    expect(r.codigo).toBe(1);
    expect(m.caminhos()).toEqual([TOKEN_PATH, CAMINHO_DAS_LOJAS, RESUMO]);
    expect(evidencia(r).passos.resumo).toMatchObject({ estado: 'acesso-negado', http });
  });
});
