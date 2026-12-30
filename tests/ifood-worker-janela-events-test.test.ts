import { beforeEach, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { amostraMerchantJanelaEventsTestVigente, registrarAmostraMerchantJanelaEventsTest,
  registrarRodadaJanelaEventsTest, reservarRodadaJanelaEventsTest, rodadaJanelaEventsTestVigente,
  type RodadaJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { enviarAckPendenteIfood, gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { listarRecebimentosEventsTest, resolverOrigemEventsTest } from '@/lib/integracoes/ifood/origem-events-test';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';
import { processarUmaRodadaJanelaEventsTest } from '@/lib/integracoes/ifood/worker-janela-events-test';

vi.mock('@/lib/integracoes/core/janela-events-test', () => ({
  amostraMerchantJanelaEventsTestVigente: vi.fn(), registrarAmostraMerchantJanelaEventsTest: vi.fn(),
  registrarRodadaJanelaEventsTest: vi.fn(), reservarRodadaJanelaEventsTest: vi.fn(), rodadaJanelaEventsTestVigente: vi.fn(),
}));
vi.mock('@/lib/integracoes/ifood/events-inbox', () => ({ gravarLoteEventsIfood: vi.fn(), enviarAckPendenteIfood: vi.fn() }));
vi.mock('@/lib/integracoes/ifood/origem-events-test', () => ({ resolverOrigemEventsTest: vi.fn(), listarRecebimentosEventsTest: vi.fn() }));

const parceiroId = 'parceiro-sintetico';
const alvo = { ambiente: 'TEST' as const, lojaId: 'loja-test', conexaoId: 'conexao-test', appId: 'app-test',
  merchantId: '90000000-0000-4000-8000-000000000001' };
const app: AppDeIntegracao = { id: alvo.appId, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App de teste', clientId: 'cliente-sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', estadoHomologacao: 'NAO_SE_APLICA',
  criadoEm: new Date(0), atualizadoEm: new Date(0) };
const evento = { id: 'evento-sintetico', merchantId: alvo.merchantId, orderId: '90000000-0000-4000-8000-000000000002',
  code: 'PLC', fullCode: 'PLACED', createdAt: '2026-11-29T12:00:00-03:00', category: 'FOOD' };
const merchants = '/merchant/v1.0/merchants';
const polling = '/events/v1.0/events:polling?categories=FOOD';
const ack = '/events/v1.0/events/acknowledgment';
const statusMerchant = merchants + '/' + alvo.merchantId + '/status';
const canal = { operation: 'DELIVERY', salesChannel: 'ifood-app', available: false, state: 'ERROR', validations: [] };
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'segredo-sintetico',
  INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64) };

function preparar(op: { tentativa?: number; lote?: boolean; http?: number; statusMerchantHttp?: number; ackHttp?: number } = {}) {
  const agora = Date.now();
  const tarefa: RodadaJanelaEventsTest = { id: 'janela', posse: 'posse', ofertaId: 'oferta-test', parceiroId, acompanhamentoPedidoId: null,
    lojaId: alvo.lojaId, marcaId: null, appId: alvo.appId, conexaoId: alvo.conexaoId, merchantId: alvo.merchantId,
    tentativas: op.tentativa ?? 1, expiraEm: new Date(agora + 18_000), limiteEm: new Date(agora + 300_000) };
  vi.mocked(reservarRodadaJanelaEventsTest).mockResolvedValue(tarefa);
  vi.mocked(rodadaJanelaEventsTestVigente).mockResolvedValue(true);
  vi.mocked(registrarRodadaJanelaEventsTest).mockResolvedValue(true);
  vi.mocked(amostraMerchantJanelaEventsTestVigente).mockResolvedValue(true);
  vi.mocked(resolverOrigemEventsTest).mockResolvedValue(alvo);
  vi.mocked(gravarLoteEventsIfood).mockResolvedValue({ novos: 0, reentregues: op.lote ? 1 : 0 });
  vi.mocked(listarRecebimentosEventsTest).mockResolvedValue(['identificador-interno']);
  vi.mocked(enviarAckPendenteIfood).mockImplementation(async (_cliente, _alvo, enviar) => {
    if (!op.lote) return { situacao: 'sem-lote-disponivel', quantidade: 0 };
    const status = await enviar({ ...alvo, metodo: 'POST', caminho: ack, corpo: [{ id: evento.id }] })
      .then(r => r.status, () => null);
    if (status === null || status >= 500) return { situacao: 'inconclusivo', quantidade: 1 };
    return { situacao: status === 202 ? 'aceito' : 'pendente', quantidade: 1 };
  });
  const rotas: string[] = [];
  const resposta = (status: number, dados?: unknown) => ({ status, corpo: dados === undefined ? '' : JSON.stringify(dados), cabecalhos: {} });
  const transporte = vi.fn<Transporte>(async pedido => {
    const url = new URL(pedido.url);
    const rota = url.pathname + url.search;
    rotas.push(rota);
    if (rota === '/authentication/v1.0/oauth/token') return resposta(200, { accessToken: 'token-sintetico', expiresIn: 3600 });
    if (url.pathname === merchants) return resposta(200, [{ id: alvo.merchantId }]);
    if (rota === polling) return resposta(op.http ?? (op.lote ? 200 : 204), op.lote ? [evento] : undefined);
    if (rota === ack) return resposta(op.ackHttp ?? 202);
    if (rota === statusMerchant) return resposta(op.statusMerchantHttp ?? 200, [canal]);
    throw new Error('Rota inesperada.');
  });
  const deps = { env, transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async () => app) };
  return { tarefa, deps, rotas, processar: () => processarUmaRodadaJanelaEventsTest(parceiroId, deps) };
}

beforeEach(() => { vi.resetAllMocks(); });

it('o acompanhamento usa o mesmo polling e ACK sem nova importação nem amostra do canal', async () => {
  const { tarefa, rotas, processar } = preparar({ lote: true });
  tarefa.acompanhamentoPedidoId = 'pedido-comandado';
  await processar();
  expect(rotas.filter(rota => rota === polling)).toHaveLength(1);
  expect(rotas.filter(rota => rota === ack)).toHaveLength(1);
  expect(rotas).not.toContain(statusMerchant);
  expect(gravarLoteEventsIfood).toHaveBeenCalledExactlyOnceWith(expect.anything(), alvo, expect.anything(), undefined);
  expect(rodadaJanelaEventsTestVigente).toHaveBeenLastCalledWith(expect.anything(), tarefa, true);
  expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa,
    expect.objectContaining({ ack: 'aceito', situacao: 'OK' }));
});

it.each([35_000, 42_500])('reserva tempo para o recibo automático após %i ms até o ACK', async decorrido => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const { tarefa, deps, rotas, processar } = preparar({ lote: true });
    tarefa.acompanhamentoPedidoId = 'pedido-comandado';
    tarefa.expiraEm = new Date(Date.now() + 45_000);
    const enviar = deps.transporte.getMockImplementation()!;
    deps.transporte.mockImplementation(async pedido => {
      const resposta = await enviar(pedido);
      if (pedido.url.endsWith(polling)) vi.setSystemTime(Date.now() + decorrido);
      return resposta;
    });
    await processar();
    const chamadasAck = deps.transporte.mock.calls.filter(([p]) => p.url.endsWith(ack));
    expect(rotas.filter(rota => rota === polling)).toHaveLength(1);
    if (decorrido === 35_000) {
      expect(chamadasAck).toHaveLength(1);
      expect(chamadasAck[0][0].tempoMaximoMs).toBe(7_000);
      expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa,
        expect.objectContaining({ ack: 'aceito', situacao: 'OK' }));
    } else {
      expect(chamadasAck).toHaveLength(0);
      expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa,
        expect.objectContaining({ reentregues: 1, ack: 'inconclusivo', situacao: 'FALHA' }));
    }
  } finally {
    vi.useRealTimers();
  }
});

it('sem worker habilitado ou solicitação explícita, não chama o iFood', async () => {
  const { deps, processar } = preparar();
  await processarUmaRodadaJanelaEventsTest(parceiroId, { ...deps, env: { ...env, SERVICO_DA_INTEGRACAO: '0' } });
  expect(reservarRodadaJanelaEventsTest).not.toHaveBeenCalled();
  vi.mocked(reservarRodadaJanelaEventsTest).mockResolvedValue(null);
  await processar();
  expect(deps.transporte).not.toHaveBeenCalled();
  expect(registrarRodadaJanelaEventsTest).not.toHaveBeenCalled();
});

it.each([1, 2, 3, 10])('uma única recepção por passagem, com status na segunda rodada (rodada %i)', async tentativa => {
  const { tarefa, deps, rotas, processar } = preparar({ tentativa });
  await processar();
  const consultas = deps.transporte.mock.calls.map(([pedido]) => pedido);
  expect(consultas.filter(p => p.url.endsWith(polling)).map(p => p.cabecalhos['x-polling-merchants'])).toEqual([alvo.merchantId]);
  expect(consultas.every(p => p.tempoMaximoMs > 0 && p.tempoMaximoMs <= 18_000)).toBe(true);
  expect(rotas.filter(rota => rota === statusMerchant)).toHaveLength(tentativa === 2 ? 1 : 0);
  expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa, {
    situacao: 'OK', novos: 0, reentregues: 0, ack: 'sem-lote-disponivel', httpPolling: 204,
  });
  expect(registrarAmostraMerchantJanelaEventsTest).toHaveBeenCalledTimes(tentativa === 2 ? 1 : 0);
});

it.each([200, 503])('reentrega confirmada mantém seu recibo mesmo se Merchant falhar (status %i)', async statusMerchantHttp => {
  const { tarefa, rotas, processar } = preparar({ lote: true, statusMerchantHttp });
  await processar();
  expect(rotas.indexOf(ack)).toBeGreaterThan(rotas.indexOf(polling));
  expect(rotas.indexOf(statusMerchant)).toBeGreaterThan(rotas.indexOf(ack));
  expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa, {
    situacao: 'OK', novos: 0, reentregues: 1, ack: 'aceito', httpPolling: 200,
  });
  expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledBefore(vi.mocked(amostraMerchantJanelaEventsTestVigente));
  expect(registrarAmostraMerchantJanelaEventsTest).toHaveBeenCalledTimes(statusMerchantHttp === 200 ? 1 : 0);
});

it('só consulta Merchant após confirmar a persistência da rodada de Events', async () => {
  const { rotas, processar } = preparar({ lote: true });
  vi.mocked(registrarRodadaJanelaEventsTest).mockResolvedValue(false);
  await processar();
  expect(rotas).not.toContain(statusMerchant);
  expect(amostraMerchantJanelaEventsTestVigente).not.toHaveBeenCalled();
  expect(registrarAmostraMerchantJanelaEventsTest).not.toHaveBeenCalled();
});

it('preserva o recibo de Events com posse curta e deixa o status sem observação', async () => {
  const { tarefa, rotas, processar } = preparar({ lote: true });
  tarefa.expiraEm = new Date(Date.now() + 2_500);
  await processar();
  expect(rotas).toEqual(['/authentication/v1.0/oauth/token', merchants, polling, ack]);
  expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa,
    { situacao: 'OK', novos: 0, reentregues: 1, ack: 'aceito', httpPolling: 200 });
});

it('recusa origem alterada e distingue erro do polling de HTTP de outras rotas', async () => {
  const { tarefa, deps, processar } = preparar({ http: 429 });
  vi.mocked(resolverOrigemEventsTest).mockResolvedValueOnce({ ...alvo, lojaId: 'outra' });
  await processar();
  expect(deps.transporte).not.toHaveBeenCalled();
  expect(registrarRodadaJanelaEventsTest).toHaveBeenLastCalledWith(expect.anything(), tarefa,
    { situacao: 'FALHA', novos: 0, reentregues: 0, ack: null, httpPolling: null });
  await processar();
  expect(registrarRodadaJanelaEventsTest).toHaveBeenLastCalledWith(expect.anything(), tarefa,
    { situacao: 'FALHA', novos: 0, reentregues: 0, ack: null, httpPolling: 429 });
  expect(enviarAckPendenteIfood).not.toHaveBeenCalled();
});

it('recusa iniciar polling após a perda de posse durante a consulta de merchants', async () => {
  const { tarefa, rotas, processar } = preparar();
  vi.mocked(rodadaJanelaEventsTestVigente).mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false);
  await processar();
  expect(rotas).toEqual(['/authentication/v1.0/oauth/token', merchants]);
  expect(registrarRodadaJanelaEventsTest).toHaveBeenLastCalledWith(expect.anything(), tarefa,
    { situacao: 'FALHA', novos: 0, reentregues: 0, ack: null, httpPolling: null });
});

it.each(['pendente', 'sem-lote-disponivel'] as const)('encerra ao receber evento sem um ACK comprovado (%s)', async situacao => {
  const { tarefa, rotas, processar } = preparar({ lote: true, ackHttp: 403 });
  if (situacao === 'sem-lote-disponivel') {
    vi.mocked(enviarAckPendenteIfood).mockResolvedValue({ situacao, quantidade: 0 });
  }
  await processar();
  expect(rotas).not.toContain(statusMerchant);
  expect(registrarRodadaJanelaEventsTest).toHaveBeenCalledExactlyOnceWith(expect.anything(), tarefa,
    { situacao: 'FALHA', novos: 0, reentregues: 1, ack: situacao, httpPolling: 200 });
});
