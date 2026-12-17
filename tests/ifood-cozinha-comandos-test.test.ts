import { expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { enviarComandoCozinhaTest, type AlvoComandoCozinhaTest } from '@/lib/integracoes/ifood/cozinha-comandos-test';
import { acoesCozinhaTest, eventoEsperadoCozinhaTest } from '@/lib/integracoes/ifood/cozinha-regras-test';
import { Limitador } from '@/lib/integracoes/ifood/limitador';
import { FalhaDeRede, type Transporte } from '@/lib/integracoes/ifood/transporte';

const merchantId = '90000000-0000-4000-8000-000000000001';
const pedidoExternoId = '90000000-0000-4000-8000-000000000002';
const criadoNoIfoodEm = new Date('2026-12-01T12:00:00Z');
const alvo: AlvoComandoCozinhaTest = {
  appId: 'app-local', ambiente: 'TEST', merchantId, pedidoExternoId, numeroExibicao: '0901', criadoNoIfoodEm,
  modalidade: 'DELIVERY', orderTiming: 'IMMEDIATE', deliveredBy: 'MERCHANT', estado: 'PLACED', acao: 'CONFIRMAR',
  // Hash da projeção que já era persistida antes das colunas orderTiming e deliveredBy.
  detalheSha256: 'ff0d5d8e5394810ffb31f064772a9c0e49a4aabae04eab54af1fa77f9aa998bf',
};
const app: AppDeIntegracao = {
  id: alvo.appId, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App sintético', clientId: 'fixture', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const item = {
  id: '90000000-0000-4000-8000-000000000003', uniqueId: '90000000-0000-4000-8000-000000000004',
  index: 0, name: 'Item de teste', quantity: 1,
};
const detalhe = {
  id: pedidoExternoId, merchant: { id: merchantId }, isTest: true, category: 'FOOD', displayId: '0901',
  orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', salesChannel: 'IFOOD', createdAt: criadoNoIfoodEm.toISOString(),
  delivery: { deliveredBy: 'MERCHANT' }, items: [item], total: { subTotal: 25, orderAmount: 25 },
  customer: { name: 'DADO_PRIVADO' },
};
const oauth = '/authentication/v1.0/oauth/token', merchants = '/merchant/v1.0/merchants';
const orders = '/order/v1.0/orders/' + pedidoExternoId;
const depois = (ms: number) => new Date(criadoNoIfoodEm.getTime() + ms);

function massa() {
  const loja = { id: merchantId };
  const consulta = { status: 200, corpo: JSON.stringify(detalhe), cabecalhos: {} };
  const resposta = { status: 202, corpo: '', cabecalhos: { 'x-request-id': 'DADO_PRIVADO' } };
  const executar = vi.fn(async () => resposta);
  const transporte = vi.fn<Transporte>(async p => {
    const rota = new URL(p.url).pathname;
    if (rota === oauth) return { status: 200, corpo: '{"accessToken":"token-local","expiresIn":3600}', cabecalhos: {} };
    if (rota === merchants) return { status: 200, corpo: JSON.stringify([loja]), cabecalhos: {} };
    if (rota === orders) return consulta;
    return executar();
  });
  const d = {
    transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async () => app),
    confirmar: vi.fn(async () => true), antesDeEnviar: vi.fn(async () => true), agora: vi.fn(() => depois(5_000)),
    env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
      IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) },
  };
  return { d, loja, consulta, resposta, executar, rotas: () => transporte.mock.calls.map(([p]) => new URL(p.url).pathname) };
}

it('limita a confirmação aos oito primeiros minutos desde a criação', () => {
  expect(acoesCozinhaTest(alvo, depois(-1))).toEqual([]);
  expect(acoesCozinhaTest(alvo, depois(0))).toEqual(['CONFIRMAR']);
  expect(acoesCozinhaTest(alvo, depois(479_999))).toEqual(['CONFIRMAR']);
  expect(acoesCozinhaTest(alvo, depois(480_000))).toEqual([]);
  expect(acoesCozinhaTest(alvo, new Date(NaN))).toEqual([]);
});

it('permite pular o preparo opcional sem pular o pronto, e não oferece conclusão manual', () => {
  const acoes = (estado: string, deliveredBy = 'MERCHANT') =>
    acoesCozinhaTest({ ...alvo, estado, deliveredBy }, depois(15 * 60_000));
  expect(acoes('CONFIRMED')).toEqual(['PREPARAR', 'PRONTO']);
  expect(acoes('PREPARATION_STARTED', 'IFOOD')).toEqual(['PRONTO']);
  expect(acoes('READY_TO_PICKUP')).toEqual(['DESPACHAR']);
  expect(acoes('READY_TO_PICKUP', 'IFOOD')).toEqual([]);
  expect(acoesCozinhaTest({ ...alvo, estado: 'CONFIRMED' }, depois(60 * 60_000))).toEqual([]);
  for (const estado of ['DISPATCHED', 'CONCLUDED', 'CANCELLED', 'DESCONHECIDO']) expect(acoes(estado)).toEqual([]);
});

it.each([
  ['PLACED', 'CONFIRMAR', 'confirm', 'CONFIRMED'],
  ['CONFIRMED', 'PREPARAR', 'startPreparation', 'PREPARATION_STARTED'],
  ['CONFIRMED', 'PRONTO', 'readyToPickup', 'READY_TO_PICKUP'],
  ['PREPARATION_STARTED', 'PRONTO', 'readyToPickup', 'READY_TO_PICKUP'],
  ['READY_TO_PICKUP', 'DESPACHAR', 'dispatch', 'DISPATCHED'],
] as const)('em %s envia %s uma vez após validar app, loja, detalhe e posse', async (estado, acao, rota, evento) => {
  const { d, rotas } = massa();
  expect(await enviarComandoCozinhaTest({ ...alvo, estado, acao }, d))
    .toEqual({ situacao: 'ACEITO', motivo: 'aguardando-evento', http: 202 });
  expect(eventoEsperadoCozinhaTest(acao)).toBe(evento);
  expect(rotas()).toEqual([oauth, merchants, orders, orders + '/' + rota]);
  expect(d.confirmar).toHaveBeenCalledTimes(4);
  expect(d.antesDeEnviar).toHaveBeenCalledTimes(1);
  expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeGreaterThan(d.transporte.mock.invocationCallOrder[2]);
  expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeLessThan(d.transporte.mock.invocationCallOrder[3]);
  const chamadas = d.transporte.mock.calls.map(([p]) => p);
  expect(chamadas.map(p => p.metodo)).toEqual(['POST', 'GET', 'GET', 'POST']);
  for (const p of chamadas.slice(1)) {
    expect(p.cabecalhos).toMatchObject({ Authorization: 'Bearer token-local', 'x-request-homologation': 'true' });
  }
  expect(chamadas[3].corpo).toBe(acao === 'DESPACHAR' ? '{"deliveredBy":"MERCHANT"}' : undefined);
});

it('permite avisar pronto na entrega iFood sem alterar o hash legado', async () => {
  const { d, consulta, resposta } = massa();
  consulta.corpo = JSON.stringify({ ...detalhe, delivery: { deliveredBy: 'IFOOD' } });
  resposta.corpo = '{"status":"ACCEPTED"}';
  expect(await enviarComandoCozinhaTest({ ...alvo, deliveredBy: 'IFOOD', estado: 'CONFIRMED', acao: 'PRONTO' }, d))
    .toMatchObject({ situacao: 'ACEITO' });
});

it('não sai do worker TEST, nem aceita rotas livres, etapas obsoletas ou logística indefinida', async () => {
  const { d } = massa();
  for (const alteracao of [
    { ambiente: 'PRODUCAO' }, { acao: 'cancel' }, { pedidoExternoId: '../outro' }, { acao: 'PREPARAR' },
    { modalidade: 'TAKEOUT' }, { orderTiming: null }, { orderTiming: 'SCHEDULED' }, { deliveredBy: null },
    { deliveredBy: 'IFOOD', estado: 'READY_TO_PICKUP', acao: 'DESPACHAR' }, { estado: 'CANCELLED' },
  ]) {
    expect(await enviarComandoCozinhaTest({ ...alvo, ...alteracao } as AlvoComandoCozinhaTest, d))
      .toMatchObject({ situacao: 'BLOQUEADO' });
  }
  for (const env of [{ SERVICO_DA_INTEGRACAO: '0' }, { INTEGRACAO_IFOOD_ATIVA: 'false' }]) {
    expect(await enviarComandoCozinhaTest(alvo, { ...d, env: { ...d.env, ...env } })).toMatchObject({ situacao: 'BLOQUEADO' });
  }
  expect(d.buscarApp).not.toHaveBeenCalled();
  d.buscarApp.mockResolvedValueOnce({ ...app, ambiente: 'PRODUCAO' });
  expect(await enviarComandoCozinhaTest(alvo, d)).toMatchObject({ situacao: 'BLOQUEADO' });
  expect(d.transporte).not.toHaveBeenCalled();
});

it('não consulta o pedido de um merchant fora da lista autorizada', async () => {
  const { d, loja, rotas } = massa();
  loja.id = pedidoExternoId;
  expect(await enviarComandoCozinhaTest(alvo, d)).toMatchObject({ situacao: 'BLOQUEADO' });
  expect(rotas()).toEqual([oauth, merchants]);
});

it.each([
  { isTest: false }, { category: 'GROCERY' }, { id: merchantId }, { merchant: { id: pedidoExternoId } },
  { orderTiming: 'SCHEDULED' }, { orderType: 'DINE_IN' }, { delivery: null }, { delivery: { deliveredBy: 'IFOOD' } },
  { createdAt: depois(10).toISOString() }, { displayId: '0000' }, { items: [] },
  { items: [{ ...item, quantity: 2 }] }, { error: { code: 'DADO_PRIVADO' } }, { errors: ['DADO_PRIVADO'] }, { success: false },
])('bloqueia divergência ou erro na releitura Orders #%#', async alteracao => {
  const { d, consulta, rotas } = massa();
  consulta.corpo = JSON.stringify({ ...detalhe, ...alteracao });
  const resultado = await enviarComandoCozinhaTest(alvo, d);
  expect(resultado.situacao).toBe('BLOQUEADO');
  expect(JSON.stringify(resultado)).not.toContain('DADO_PRIVADO');
  expect(rotas()).toEqual([oauth, merchants, orders]);
  expect(d.antesDeEnviar).not.toHaveBeenCalled();
});

it('não começa a requisição cuja posse foi perdida, inclusive na última conferência', async () => {
  for (let i = 0; i < 4; i++) {
    const { d } = massa();
    d.confirmar.mockImplementation(async () => d.transporte.mock.calls.length < i);
    expect(await enviarComandoCozinhaTest(alvo, d)).toMatchObject({ situacao: 'BLOQUEADO' });
    expect(d.transporte).toHaveBeenCalledTimes(i);
    expect(d.antesDeEnviar).not.toHaveBeenCalled();
  }
});

it('confere novamente o prazo após esperar no limitador de Orders', async () => {
  const { d, rotas } = massa();
  let chamadas = 0;
  const limitador = vi.spyOn(Limitador.prototype, 'esperarVez').mockImplementation(async familia => {
    if (familia === 'orders' && ++chamadas === 2) d.agora.mockReturnValue(depois(480_000));
  });
  try {
    expect(await enviarComandoCozinhaTest(alvo, d)).toMatchObject({ situacao: 'BLOQUEADO' });
    expect(d.antesDeEnviar).not.toHaveBeenCalled();
    expect(rotas()).toEqual([oauth, merchants, orders]);
  } finally {
    limitador.mockRestore();
  }
});

it('não envia se a reserva falhar ou se o prazo vencer dentro dela', async () => {
  for (const falha of ['reserva', 'prazo', 'excecao']) {
    const { d, rotas } = massa();
    d.antesDeEnviar.mockImplementationOnce(async () => {
      if (falha === 'excecao') throw new Error('DADO_PRIVADO');
      if (falha === 'prazo') d.agora.mockReturnValue(depois(480_000));
      return falha !== 'reserva';
    });
    const resultado = await enviarComandoCozinhaTest(alvo, d);
    expect(resultado).toEqual(falha === 'prazo'
      ? { situacao: 'INCERTO', motivo: 'conferir-eventos', http: null }
      : { situacao: 'BLOQUEADO', motivo: 'envio-bloqueado', http: null });
    expect(rotas()).toEqual([oauth, merchants, orders]);
  }
});

it.each([
  [400, 'RECUSADO'], [401, 'RECUSADO'], [403, 'RECUSADO'], [404, 'RECUSADO'], [422, 'RECUSADO'], [429, 'RECUSADO'],
  [408, 'INCERTO'], [409, 'INCERTO'], [503, 'INCERTO'], [200, 'INCERTO'], [204, 'INCERTO'],
] as const)('não repete nem revela o corpo após HTTP %i', async (status, situacao) => {
  const { d, resposta, rotas } = massa();
  resposta.status = status;
  resposta.corpo = '{"error":{"code":"DADO_PRIVADO"}}';
  const resultado = await enviarComandoCozinhaTest(alvo, d);
  expect(resultado).toMatchObject({ situacao, http: status });
  expect(JSON.stringify(resultado)).not.toContain('DADO_PRIVADO');
  expect(rotas()).toEqual([oauth, merchants, orders, orders + '/confirm']);
  expect(d.antesDeEnviar).toHaveBeenCalledTimes(1);
});

it.each(['{"status":"FAILED"}', '{"error":true}', '{"status":"ACCEPTED","success":false}', 'incompleto', 'null'])
('não presume sucesso com resposta 202 ambígua #%#', async corpo => {
  const { d, resposta, executar } = massa();
  resposta.corpo = corpo;
  expect(await enviarComandoCozinhaTest(alvo, d)).toMatchObject({ situacao: 'INCERTO', http: 202 });
  expect(executar).toHaveBeenCalledTimes(1);
});

it('aguarda reconciliação sem repetir após exceção ou falha de transporte do POST', async () => {
  for (const erro of [new FalhaDeRede('tempo-esgotado'), new Error('DADO_PRIVADO')]) {
    const { d, executar } = massa();
    executar.mockRejectedValueOnce(erro);
    expect(await enviarComandoCozinhaTest(alvo, d)).toEqual({ situacao: 'INCERTO', motivo: 'conferir-eventos', http: null });
    expect(executar).toHaveBeenCalledTimes(1);
  }
});
