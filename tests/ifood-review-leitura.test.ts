import { describe, expect, it } from 'vitest';
import { armazemEmMemoria, ServicoDeToken, type AppParaToken } from '@/lib/integracoes/ifood/auth';
import { criarClienteIfood } from '@/lib/integracoes/ifood/http';
import { Limitador } from '@/lib/integracoes/ifood/limitador';
import {
  acompanharPaginacaoReview, chamadaDaListagemReview, chamadaDoDetalheReview, chamadaDoResumoReview,
  conferirDetalheReview, conferirDetalheReviewPorPedido, conferirPaginaReview, conferirPaginaReviewPorPedido,
  conferirResumoReview, itemDoReciboReviewTest,
} from '@/lib/integracoes/ifood/review-leitura';
import type { PedidoHttp, Transporte } from '@/lib/integracoes/ifood/transporte';

const loja = 'd05ecab0-7bb7-4a5e-badf-0c6111111111';
const outraLoja = 'd05ecab0-7bb7-4a5e-badf-0c6222222222';
const avaliacaoId = (numero: number) => `8fcac37a-47dd-4dc4-a802-${String(numero).padStart(12, '0')}`;
const criadaEm = '2026-11-20T12:10:00.000Z';
const periodo = { merchantId: loja, de: '2026-11-20T09:00:00-03:00', ate: '2026-11-20T18:00:00-03:00' };
const escolha = { merchantId: loja, reviewId: avaliacaoId(1) };
const consultaResumo = { merchantId: loja.toUpperCase() };

const avaliacao = (i = 1, campos: Record<string, unknown> = {}) => ({
  id: avaliacaoId(i), createdAt: criadaEm, score: 2, status: 'NOT_REPLIED', version: 'V2', visibility: 'PRIVATE', replies: [], ...campos,
});
const pagina = (reviews: unknown[], campos: Record<string, unknown> = {}) => ({
  page: 0, size: 10, reviews, total: reviews.length, pageCount: reviews.length ? 1 : 0, ...campos,
});

describe('Review v2 · solicitações de leitura', () => {
  it('usa o caminho e os nomes v2, datas UTC, contagem e tamanho de fronteira', () => {
    expect(chamadaDaListagemReview({ ...periodo, pagina: 2, tamanho: 50, ordem: 'ASC' })).toEqual({
      metodo: 'GET', familia: 'review', caminho: `/review/v2.0/merchants/${loja}/reviews`,
      consulta: { page: '2', pageSize: '50', addCount: 'true', dateFrom: '2026-11-20T12:00:00.000Z',
        dateTo: '2026-11-20T21:00:00.000Z', sort: 'ASC', sortBy: 'CREATED_AT' },
    });
    expect(chamadaDaListagemReview(periodo).consulta).toMatchObject({ page: '1', pageSize: '10', sort: 'DESC' });
    expect(chamadaDoDetalheReview(escolha)).toEqual({
      metodo: 'GET', familia: 'review', caminho: `/review/v2.0/merchants/${loja}/reviews/${escolha.reviewId}`,
    });
  });

  it.each([
    { tamanho: 51 }, { tamanho: 0 }, { tamanho: 10.5 }, { pagina: 0 }, { pagina: -1 }, { pagina: '2' },
    { de: '2026-11-20T09:00:00' }, { de: '2026-11-31T09:00:00Z' }, { ate: '2026-11-20T11:59:59Z' },
    { size: 100 }, { startDate: '2026-11-20T12:00:00Z' }, { merchantId: `${loja}/reviews?` },
  ])('recusa parâmetros fora do contrato (%j)', campos => {
    expect(() => chamadaDaListagemReview({ ...periodo, ...campos })).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
  });

  it('recusa um caminho de detalhe fora dos IDs informados', () => {
    expect(() => chamadaDoDetalheReview({ ...escolha, reviewId: '../summary' })).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
  });

  it('mantém a fração de segundo em UTC e recusa limites invertidos no mesmo milissegundo', () => {
    const de = '2026-11-20T09:00:00.1234-03:00';
    const ate = '2026-11-20T12:00:00.1239Z';
    expect(chamadaDaListagemReview({ ...periodo, de, ate }).consulta).toMatchObject({
      dateFrom: '2026-11-20T12:00:00.1234Z', dateTo: '2026-11-20T12:00:00.1239Z',
    });
    expect(() => chamadaDaListagemReview({ ...periodo, de: ate, ate: de })).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
  });
});

describe('Review v2 · consistência do retorno', () => {
  it.each([
    { success: false }, { errors: [{ code: 'FALHA' }] }, { error: { code: 'FALHA' } }, { errorType: 'INVALID_PARAMETER' },
  ])('recusa sinal de falha junto de dados aparentemente válidos (%j)', campos => {
    const erro = expect.objectContaining({ codigo: 'ESQUEMA' });
    expect(() => conferirPaginaReview(periodo, pagina([], campos))).toThrow(erro);
    expect(() => conferirPaginaReview(periodo, pagina([avaliacao()], campos))).toThrow(erro);
    expect(() => conferirPaginaReview(periodo, pagina([avaliacao(), avaliacao(2, campos)]))).toThrow(erro);
    expect(() => conferirDetalheReview(escolha, avaliacao(1, { merchant: { id: loja }, ...campos }))).toThrow(erro);
    expect(() => conferirResumoReview(consultaResumo, { totalReviewsCount: 0, ...campos })).toThrow(erro);
  });

  it('recusa outra loja na raiz mesmo com uma lista vazia ou um identificador correto em paralelo', () => {
    const erro = expect.objectContaining({ codigo: 'IDENTIDADE' });
    expect(() => conferirPaginaReview(periodo, pagina([], { merchantId: outraLoja }))).toThrow(erro);
    expect(() => conferirPaginaReview(periodo, pagina([], { merchantId: loja, merchant: { id: outraLoja } }))).toThrow(erro);
    expect(() => conferirPaginaReview(periodo, pagina([avaliacao(1, { merchantId: loja, merchant: { id: outraLoja } })]))).toThrow(erro);
    expect(() => conferirDetalheReview(escolha, avaliacao(1, { merchantId: outraLoja, merchant: { id: loja } }))).toThrow(erro);
    expect(() => conferirResumoReview(consultaResumo, { totalReviewsCount: 0, merchantId: outraLoja })).toThrow(erro);
  });

  it('aceita o zero explícito e dados de sucesso da loja solicitada', () => {
    const campos = { success: true, error: false, errors: [], merchantId: loja.toUpperCase(), merchant: { id: loja } };
    expect(conferirPaginaReview(periodo, pagina([], campos))).toMatchObject({ estado: 'vazia', total: 0 });
    expect(conferirPaginaReview(periodo, pagina([avaliacao(1, campos)]))).toEqual(conferirPaginaReview(periodo, pagina([avaliacao()])));
    expect(conferirDetalheReview(escolha, avaliacao(1, campos)).estado).toBe('conferido');
    expect(conferirResumoReview(consultaResumo, { totalReviewsCount: 0, ...campos }).totalAvaliacoes).toBe(0);
  });
});

describe('Review v2 · conferência da listagem', () => {
  it.each([{ paginas: [1, 2, 3] }, { paginas: [0, 50, 100] }])('aceita uma sequência estável $paginas', ({ paginas }) => {
    const conferir = acompanharPaginacaoReview(50);
    paginas.forEach((informada, i) => conferir(i + 1, informada));
  });

  it.each([
    { paginas: [2] }, { paginas: [1, 1] }, { paginas: [1, 3] }, { paginas: [1, 50] },
    { paginas: [0, 2] }, { paginas: [0, 0] }, { paginas: [0, 100] },
  ])('recusa a sequência incompatível $paginas', ({ paginas }) => {
    const conferir = acompanharPaginacaoReview(50);
    expect(() => paginas.forEach((informada, i) => conferir(i + 1, informada))).toThrow(expect.objectContaining({ codigo: 'PAGINACAO' }));
  });

  it('preserva página solicitada e offset informado e aceita a última página com o tamanho efetivo', () => {
    const r = conferirPaginaReview({ ...periodo, pagina: 2 }, pagina([avaliacao()], { page: 10, size: 1, total: 11, pageCount: 2 }));
    expect(r).toMatchObject({ estado: 'observada', merchantIdSolicitado: loja, paginaSolicitada: 2, paginaInformada: 10, tamanhoInformado: 1, total: 11, paginas: 2 });
    expect(r.avaliacoes[0]).toEqual({ id: avaliacaoId(1), criadaEm, nota: 2, status: 'NOT_REPLIED', versao: 'V2',
      visibilidade: 'PRIVATE', temRespostaDaLoja: false });
  });

  it.each([0, 1])('considera vazia a primeira página com total zero e pageCount=%i', pageCount => {
    expect(conferirPaginaReview(periodo, pagina([], { size: 0, pageCount }))).toMatchObject({ estado: 'vazia', total: 0, avaliacoes: [] });
  });

  it('separa falta de contagem de página solicitada além do total', () => {
    expect(conferirPaginaReview(periodo, pagina([], { pageCount: undefined }))).toMatchObject({ estado: 'contagem-incompleta', total: 0, paginas: null });
    expect(conferirPaginaReview(periodo, pagina([avaliacao()], { total: undefined }))).toMatchObject({ estado: 'contagem-incompleta', total: null });
    expect(conferirPaginaReview({ ...periodo, pagina: 3 }, pagina([], { page: 20, total: 11, pageCount: 2 }))).toMatchObject({
      estado: 'fora-das-paginas', total: 11, avaliacoes: [],
    });
  });

  it.each([
    pagina([avaliacao()], { size: 50 }), pagina([avaliacao()], { total: 0 }), pagina([], { total: 11, pageCount: 1 }),
    pagina([avaliacao()], { total: 11, pageCount: 2 }), pagina([], { total: 0, pageCount: 2 }),
    pagina([avaliacao()], { total: undefined, pageCount: 0 }),
  ])('recusa contagens e tamanhos incompatíveis (%j)', resposta => {
    expect(() => conferirPaginaReview(periodo, resposta)).toThrow(expect.objectContaining({ codigo: 'PAGINACAO' }));
  });

  it('recusa avaliações fora do período e IDs repetidos na mesma página', () => {
    expect(() => conferirPaginaReview(periodo, pagina([avaliacao(1, { createdAt: '2026-11-20T08:59:59.999-03:00' })])))
      .toThrow(expect.objectContaining({ codigo: 'PERIODO' }));
    expect(() => conferirPaginaReview(periodo, pagina([avaliacao(), avaliacao(1, { id: avaliacaoId(1).toUpperCase() })])))
      .toThrow(expect.objectContaining({ codigo: 'IDENTIDADE' }));
  });

  it('distingue o fim do intervalo de uma avaliação posterior no mesmo milissegundo', () => {
    const consulta = { ...periodo, ate: '2026-11-20T09:00:00.123-03:00' };
    const observada = (createdAt: string) => conferirPaginaReview(consulta, pagina([avaliacao(1, { createdAt })]));
    expect(observada('2026-11-20T12:00:00.123000Z').estado).toBe('observada');
    expect(() => observada('2026-11-20T12:00:00.123999Z')).toThrow(expect.objectContaining({ codigo: 'PERIODO' }));
  });

  it('recusa corpo de erro e objeto sem replies em uma resposta bem sucedida', () => {
    for (const corpo of [{ status: 400, errorType: 'INVALID_PARAMETER' }, pagina([avaliacao(1, { replies: undefined })])]) {
      expect(() => conferirPaginaReview(periodo, corpo)).toThrow(expect.objectContaining({ codigo: 'ESQUEMA' }));
    }
  });
});

describe('Review v2 · estados da avaliação', () => {
  const pedidoId = '1ba6f227-af7b-43d3-bc48-555555555555';

  it.each(['CREATED', 'NOT_REPLIED', 'REPLIED', 'PUBLISHED', 'INVALID', 'DISCARDED', 'UNKNOWN'])(
    'preserva %s na lista, no recibo e no detalhe sem conceder envio', status => {
      const temRespostaDaLoja = status === 'REPLIED';
      const dados = avaliacao(1, {
        merchant: { id: loja }, order: { id: pedidoId }, status,
        replies: temRespostaDaLoja ? [{ from: 'MERCHANT' }] : [],
      });
      const [listada] = conferirPaginaReviewPorPedido(periodo, pagina([dados])).avaliacoes;
      const fatos = { nota: 2, status, versao: 'V2', visibilidade: 'PRIVATE', temRespostaDaLoja };
      expect(listada).toEqual({ id: escolha.reviewId, pedidoId, criadaEm, ...fatos });
      expect(itemDoReciboReviewTest(listada)).toEqual({
        avaliacaoId: escolha.reviewId, criadaEm: '2026-11-20T12:10:00.000000000Z', ...fatos,
      });
      expect(conferirDetalheReview(escolha, dados)).toEqual({
        estado: 'conferido', merchantId: loja, avaliacao: { id: escolha.reviewId, criadaEm, ...fatos },
      });
      expect(conferirDetalheReviewPorPedido({ ...periodo, listada, pedidoId }, dados))
        .toEqual({ estado: 'conferido', criadaEm, nota: 2 });
    },
  );

  it.each([null, 'ESTADO_FORA_DO_CONTRATO'])('não confunde %j com o estado oficial UNKNOWN', status => {
    const dados = avaliacao(1, { merchant: { id: loja }, order: { id: pedidoId }, status });
    const [listada] = conferirPaginaReviewPorPedido(periodo, pagina([dados])).avaliacoes;
    expect(itemDoReciboReviewTest(listada).status).toBeNull();
    expect(() => conferirDetalheReviewPorPedido({ ...periodo, listada, pedidoId }, dados))
      .toThrow(expect.objectContaining({ codigo: 'ESQUEMA' }));
  });

  it('recusa a mudança de INVALID para DISCARDED entre lista e detalhe', () => {
    const dados = avaliacao(1, { merchant: { id: loja }, order: { id: pedidoId }, status: 'INVALID' });
    const [listada] = conferirPaginaReviewPorPedido(periodo, pagina([dados])).avaliacoes;
    expect(() => conferirDetalheReviewPorPedido({ ...periodo, listada, pedidoId }, { ...dados, status: 'DISCARDED' }))
      .toThrow(expect.objectContaining({ codigo: 'DIVERGENCIA' }));
  });
});

describe('Review v2 · conferência do detalhe', () => {
  it('vincula ID e loja e detecta resposta da loja mesmo com status NOT_REPLIED', () => {
    const r = conferirDetalheReview(escolha, avaliacao(1, { merchant: { id: loja.toUpperCase(), name: 'Loja fictícia' },
      replies: [{ from: 'MERCHANT', text: 'Resposta privada de teste' }], customerName: 'Pessoa de teste', comment: 'Avaliação de teste',
    }));
    expect(r).toEqual({ estado: 'conferido', merchantId: loja, avaliacao: { id: avaliacaoId(1), criadaEm, nota: 2, status: 'NOT_REPLIED',
      versao: 'V2', visibilidade: 'PRIVATE', temRespostaDaLoja: true } });
  });

  it('diferencia identidade ausente ou incorreta e autores ainda desconhecidos', () => {
    expect(conferirDetalheReview(escolha, avaliacao())).toEqual({ estado: 'loja-nao-confirmada' });
    expect(() => conferirDetalheReview(escolha, avaliacao(1, { merchant: { id: outraLoja } }))).toThrow(expect.objectContaining({ codigo: 'IDENTIDADE' }));
    expect(() => conferirDetalheReview(escolha, avaliacao(2, { merchant: { id: loja } }))).toThrow(expect.objectContaining({ codigo: 'IDENTIDADE' }));
    const dados = avaliacao(1, { merchant: { id: loja }, replies: [{ from: 'OUTRO' }], status: null, version: null, visibility: null });
    expect(conferirDetalheReview(escolha, dados)).toMatchObject({ avaliacao: { temRespostaDaLoja: null, status: null, versao: null, visibilidade: null } });
  });
});

describe('Review v2 · resumo por loja', () => {
  it('solicita o resumo da loja sem filtros de listagem', () => {
    expect(chamadaDoResumoReview(consultaResumo)).toEqual({
      metodo: 'GET', familia: 'review', caminho: `/review/v2.0/merchants/${loja}/summary`,
    });
    expect(() => chamadaDoResumoReview({ merchantId: `${loja}/reviews?` })).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
    expect(() => chamadaDoResumoReview({ ...consultaResumo, dateFrom: periodo.de })).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
  });

  it('preserva os agregados e a precisão da nota fornecida no resumo', () => {
    const resposta = { totalReviewsCount: 12, validReviewsCount: 10, score: 4.375, comentario: 'Texto fictício' };
    expect(conferirResumoReview(consultaResumo, resposta)).toEqual({
      merchantIdSolicitado: loja, totalAvaliacoes: 12, avaliacoesValidas: 10, nota: 4.375,
    });
  });

  it.each([
    { totalReviewsCount: 1, validReviewsCount: 2 },
    { totalReviewsCount: 3, validReviewsCount: 0, score: 4.5 },
    { totalReviewsCount: 0, score: 5 },
  ])('recusa métricas contraditórias no resumo (%j)', resposta => {
    expect(() => conferirResumoReview(consultaResumo, resposta)).toThrow(expect.objectContaining({ codigo: 'DIVERGENCIA' }));
  });

  it('não deduz contagem zero quando apenas a nota foi informada', () => {
    expect(conferirResumoReview(consultaResumo, { score: 4.5 })).toMatchObject({
      totalAvaliacoes: null, avaliacoesValidas: null, nota: 4.5,
    });
  });

  it('preserva zero explícito nas contagens e só retorna nota dentro da escala', () => {
    expect(conferirResumoReview(consultaResumo, { totalReviewsCount: 0, validReviewsCount: 0, score: 0 })).toMatchObject({
      totalAvaliacoes: 0, avaliacoesValidas: 0, nota: null,
    });
    expect(conferirResumoReview(consultaResumo, { validReviewsCount: 0, score: null })).toMatchObject({
      totalAvaliacoes: null, avaliacoesValidas: 0, nota: null,
    });
    expect(conferirResumoReview(consultaResumo, { totalReviewsCount: 3 })).toMatchObject({
      totalAvaliacoes: 3, avaliacoesValidas: null, nota: null,
    });
  });

  it.each([
    {}, null, { errorType: 'NOT_FOUND' }, { totalReviewsCount: -1 }, { validReviewsCount: 1.5 },
    { validReviewsCount: '0' }, { score: '4.5' }, { score: 0.5 }, { score: 5.1 },
  ])('recusa formatos de resumo não reconhecidos (%j)', resposta => {
    expect(() => conferirResumoReview(consultaResumo, resposta)).toThrow(expect.objectContaining({ codigo: 'ESQUEMA' }));
  });
});

it('envia apenas GET de Review pelo cliente existente e preserva falhas HTTP no transporte simulado', async () => {
  const registros: PedidoHttp[] = [];
  const app: AppParaToken = { id: 'review-local', clientId: 'cliente-sintetico', ambiente: 'TEST',
    nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', homologacao: 'NAO_SE_APLICA' };
  const env = { INTEGRACAO_IFOOD_ATIVA: 'true', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64), IFOOD_TEST_CLIENT_SECRET: 'fixture-local' };
  const transporte: Transporte = async pedido => {
    if (pedido.url.endsWith('/oauth/token')) return { status: 200, cabecalhos: {}, corpo: '{"accessToken":"token-sintetico","expiresIn":3600}' };
    registros.push(pedido);
    if (pedido.url.endsWith(`/merchants/${loja}/summary`)) {
      return { status: 200, cabecalhos: {}, corpo: '{"totalReviewsCount":0,"validReviewsCount":0}' };
    }
    if (pedido.url.endsWith(`/merchants/${outraLoja}/summary`)) {
      return { status: 403, cabecalhos: {}, corpo: '{"errorType":"FORBIDDEN"}' };
    }
    return pedido.url.includes('?')
      ? { status: 200, cabecalhos: {}, corpo: JSON.stringify(pagina([avaliacao()])) }
      : { status: 404, cabecalhos: {}, corpo: '{"errorType":"NOT_FOUND"}' };
  };
  const limitador = new Limitador();
  const tokens = new ServicoDeToken({ armazem: armazemEmMemoria(), transporte, limitador, env });
  const cliente = criarClienteIfood({ app, tokens, limitador, transporte, env, maxTentativas: 1 });
  const lista = await cliente.chamar(chamadaDaListagemReview(periodo));
  expect(lista.ok && conferirPaginaReview(periodo, lista.dados)).toMatchObject({ estado: 'observada' });
  await expect(cliente.chamar(chamadaDoDetalheReview(escolha))).resolves.toMatchObject({ ok: false, status: 404 });
  const resumo = await cliente.chamar(chamadaDoResumoReview(consultaResumo));
  expect(resumo.ok && conferirResumoReview(consultaResumo, resumo.dados)).toMatchObject({
    totalAvaliacoes: 0, avaliacoesValidas: 0, nota: null,
  });
  await expect(cliente.chamar(chamadaDoResumoReview({ merchantId: outraLoja }))).resolves.toMatchObject({ ok: false, status: 403 });
  await expect(cliente.chamar(chamadaDoResumoReview({ merchantId: avaliacaoId(3) }))).resolves.toMatchObject({ ok: false, status: 404 });
  expect(registros.map(p => p.metodo)).toEqual(['GET', 'GET', 'GET', 'GET', 'GET']);
  expect([...new URL(registros[0].url).searchParams.keys()]).toEqual(['page', 'pageSize', 'addCount', 'dateFrom', 'dateTo', 'sort', 'sortBy']);
  expect(registros.slice(2).map(p => new URL(p.url).search)).toEqual(['', '', '']);
});
