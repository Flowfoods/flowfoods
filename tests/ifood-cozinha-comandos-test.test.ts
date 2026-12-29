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
const rotaMotivos = orders + '/cancellationReasons', rotaCancelar = orders + '/requestCancellation';
const pedirMotivos = { ...alvo, estado: 'CONFIRMED', acao: 'MOTIVOS' } as const;
const escolha = { codigo: '902', descricao: 'Segundo motivo sintético' };
const cancelar = { ...pedirMotivos, acao: 'CANCELAR', motivoCancelamento: escolha } as const;
const primeiro = { code: '901', description: 'Primeiro motivo sintético' };
const segundo = { code: escolha.codigo, description: escolha.descricao };
const depois = (ms: number) => new Date(criadoNoIfoodEm.getTime() + ms);

function massa() {
  const loja = { id: merchantId };
  const consulta = { status: 200, corpo: JSON.stringify(detalhe), cabecalhos: {} };
  const motivos = { status: 200, corpo: JSON.stringify({ reasons: [primeiro, segundo] }), cabecalhos: {} as Record<string, string> };
  const consultarMotivos = vi.fn(async () => motivos);
  const resposta = { status: 202, corpo: '', cabecalhos: { 'x-request-id': 'DADO_PRIVADO' } };
  const executar = vi.fn(async () => resposta);
  const transporte = vi.fn<Transporte>(async p => {
    const rota = new URL(p.url).pathname;
    if (rota === oauth) return { status: 200, corpo: '{"accessToken":"token-local","expiresIn":3600}', cabecalhos: {} };
    if (rota === merchants) return { status: 200, corpo: JSON.stringify([loja]), cabecalhos: {} };
    if (rota === orders) return consulta;
    if (rota === rotaMotivos) return consultarMotivos();
    return executar();
  });
  const d = {
    transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async () => app),
    confirmar: vi.fn(async () => true), antesDeEnviar: vi.fn(async () => true), agora: vi.fn(() => depois(5_000)),
    env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
      IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) },
  };
  return { d, loja, consulta, motivos, consultarMotivos, resposta, executar,
    rotas: () => transporte.mock.calls.map(([p]) => new URL(p.url).pathname) };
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

it('consulta somente os motivos do pedido TEST reservado, inclusive uma lista vazia, sem cancelar', async () => {
  for (const vazio of [false, true]) {
    const { d, motivos, rotas } = massa();
    if (vazio) motivos.corpo = '{"reasons":[]}';
    expect(await enviarComandoCozinhaTest(pedirMotivos, d)).toEqual({
      situacao: 'CONSULTADO', motivo: 'motivos-consultados', http: 200,
      motivos: vazio ? [] : [{ codigo: primeiro.code, descricao: primeiro.description }, escolha],
    });
    expect(rotas()).toEqual([oauth, merchants, orders, rotaMotivos]);
    expect(d.confirmar).toHaveBeenCalledTimes(4);
    expect(d.antesDeEnviar).toHaveBeenCalledTimes(1);
    expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeGreaterThan(d.transporte.mock.invocationCallOrder[2]);
    expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeLessThan(d.transporte.mock.invocationCallOrder[3]);
    const get = d.transporte.mock.calls[3][0];
    expect(get).toMatchObject({ metodo: 'GET', cabecalhos: { 'x-request-homologation': 'true' } });
    expect(get.corpo).toBeUndefined();
    expect(new URL(get.url).search).toBe('');
  }
});

it('reconfere as opções da mesma venda e reserva um único POST com o motivo escolhido, sem presumir cancelamento', async () => {
  const { d, rotas, resposta } = massa();
  resposta.corpo = '{"status":"ACCEPTED"}';
  expect(await enviarComandoCozinhaTest(cancelar, d)).toEqual({ situacao: 'ACEITO', motivo: 'aguardando-evento', http: 202 });
  expect(rotas()).toEqual([oauth, merchants, orders, rotaMotivos, rotaCancelar]);
  expect(d.confirmar).toHaveBeenCalledTimes(5);
  expect(d.antesDeEnviar).toHaveBeenCalledTimes(1);
  expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeGreaterThan(d.transporte.mock.invocationCallOrder[3]);
  expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeLessThan(d.transporte.mock.invocationCallOrder[4]);
  const [get, post] = d.transporte.mock.calls.slice(3).map(([p]) => p);
  expect(get.metodo).toBe('GET');
  expect(get.corpo).toBeUndefined();
  for (const p of [get, post]) {
    expect(p.cabecalhos).toMatchObject({ Authorization: 'Bearer token-local', 'x-request-homologation': 'true' });
    expect(new URL(p.url).search).toBe('');
  }
  expect(post).toMatchObject({ metodo: 'POST', cabecalhos: { 'Content-Type': 'application/json' } });
  expect(JSON.parse(post.corpo!)).toEqual({ cancellationCode: escolha.codigo, reason: escolha.descricao });
});

it('lê a lista da referência Order v1 e trata 202 sem corpo como aceite pendente de evento', async () => {
  const lista = [{ cancelCodeId: '503', description: 'Item indisponível' }];
  const opcao = { codigo: '503', descricao: 'Item indisponível' };
  const consulta = massa();
  consulta.motivos.corpo = JSON.stringify(lista);
  expect(await enviarComandoCozinhaTest(pedirMotivos, consulta.d)).toMatchObject({
    situacao: 'CONSULTADO', motivos: [opcao],
  });
  const envio = massa();
  envio.motivos.corpo = JSON.stringify(lista);
  envio.resposta.corpo = '';
  expect(await enviarComandoCozinhaTest({ ...cancelar, motivoCancelamento: opcao }, envio.d))
    .toEqual({ situacao: 'ACEITO', motivo: 'aguardando-evento', http: 202 });
  expect(envio.executar).toHaveBeenCalledTimes(1);
  expect(JSON.parse(envio.d.transporte.mock.calls[4][0].corpo!))
    .toEqual({ cancellationCode: '503', reason: 'Item indisponível' });
});

it('admite cancelar pedido PLACED de entrega iFood só dentro do prazo e com motivo oficial', async () => {
  for (const entrada of [pedirMotivos, cancelar]) {
    const { d, consulta, resposta, rotas } = massa();
    const pedido = { ...entrada, estado: 'PLACED', deliveredBy: 'IFOOD' };
    resposta.corpo = '{"status":"ACCEPTED"}';
    consulta.corpo = JSON.stringify({ ...detalhe, delivery: { deliveredBy: 'IFOOD' } });
    d.agora.mockReturnValue(depois(480_000));
    expect(await enviarComandoCozinhaTest(pedido, d)).toMatchObject({ situacao: 'BLOQUEADO' });
    expect(rotas()).toEqual([]);
    d.agora.mockReturnValue(depois(479_999));
    expect(await enviarComandoCozinhaTest(pedido, d)).toMatchObject({
      situacao: entrada === pedirMotivos ? 'CONSULTADO' : 'ACEITO',
    });
    expect(rotas().slice(3)).toEqual(entrada === pedirMotivos ? [rotaMotivos] : [rotaMotivos, rotaCancelar]);
  }
});

it('exige escolha válida exclusivamente no cancelamento e recusa origens ou etapas indevidas antes da rede', async () => {
  const { d } = massa();
  for (const entrada of [
    { ...cancelar, motivoCancelamento: undefined }, { ...cancelar, motivoCancelamento: { ...escolha, codigo: 'livre' } },
    { ...cancelar, motivoCancelamento: { ...escolha, descricao: ' ' } }, { ...pedirMotivos, motivoCancelamento: escolha },
    { ...alvo, motivoCancelamento: escolha }, { ...cancelar, ambiente: 'PRODUCAO' }, { ...pedirMotivos, ambiente: 'PRODUCAO' },
    { ...pedirMotivos, estado: 'CANCELLED' }, { ...cancelar, estado: 'DISPATCHED' }, { ...cancelar, orderTiming: 'SCHEDULED' },
  ]) {
    expect(await enviarComandoCozinhaTest(entrada as AlvoComandoCozinhaTest, d)).toMatchObject({ situacao: 'BLOQUEADO' });
  }
  expect(d.transporte).not.toHaveBeenCalled();
});

it('recusa motivos e cancelamento se a releitura não confirmar exatamente loja e venda TEST', async () => {
  for (const entrada of [pedirMotivos, cancelar]) {
    for (const divergencia of [{ isTest: false }, { id: merchantId }, { merchant: { id: pedidoExternoId } }]) {
      const { d, consulta, rotas } = massa();
      consulta.corpo = JSON.stringify({ ...detalhe, ...divergencia });
      expect(await enviarComandoCozinhaTest(entrada, d)).toMatchObject({ situacao: 'BLOQUEADO' });
      expect(rotas()).toEqual([oauth, merchants, orders]);
      expect(d.antesDeEnviar).not.toHaveBeenCalled();
    }
  }
});

it('nunca substitui a escolha por outro motivo, mesmo que apenas a descrição tenha mudado', async () => {
  for (const opcoes of [[], [primeiro], [{ ...segundo, description: 'Outro' }], [{ ...segundo, code: '903' }]]) {
    const { d, motivos, rotas } = massa();
    motivos.corpo = JSON.stringify({ reasons: opcoes });
    expect(await enviarComandoCozinhaTest(cancelar, d))
      .toEqual({ situacao: 'BLOQUEADO', motivo: 'motivo-indisponivel', http: 200 });
    expect(d.antesDeEnviar).not.toHaveBeenCalled();
    expect(rotas()).toEqual([oauth, merchants, orders, rotaMotivos]);
  }
});

it('rejeita todo o conjunto de motivos em caso de ambiguidade, erro, truncamento ou entrada malformada', async () => {
  for (const entrada of [pedirMotivos, cancelar]) {
    for (const dados of [
      { error: 'DADO_PRIVADO' }, [segundo], { reasons: [segundo], success: false }, { reasons: [segundo, segundo] },
      [{ cancelCodeId: 503, description: 'Texto' }], [{ ...segundo, cancelCodeId: '503' }],
      [{ cancelCodeId: '503', description: 'Texto' }, { cancelCodeId: '503', description: 'Outro' }],
      [{ cancelCodeId: '503', description: 'Texto' }, segundo],
      { reasons: [segundo, { ...segundo, description: 'Outro' }] }, { reasons: [{ ...segundo, code: 902 }] },
      { reasons: [segundo, { ...primeiro, code: 'X' }] }, { reasons: [segundo, { ...primeiro, description: 'não\naceitar' }] },
      { reasons: [segundo, { ...primeiro, description: ' ' }] }, { reasons: [segundo, { ...primeiro, description: 'a'.repeat(241) }] },
      { reasons: Array.from({ length: 101 }, (_, i) => ({ ...segundo, code: String(900 + i) })) },
      { reasons: [{ ...segundo, orderId: merchantId }] }, null, 'incompleto', 'paginado',
    ]) {
      const { d, motivos, rotas } = massa();
      if (dados === 'paginado') motivos.cabecalhos.link = '<proxima>; rel="next"';
      else motivos.corpo = dados === 'incompleto' ? '[' : JSON.stringify(dados);
      expect(await enviarComandoCozinhaTest(entrada, d)).toEqual({
        situacao: entrada === pedirMotivos ? 'RECUSADO' : 'BLOQUEADO', motivo: 'motivos-invalidos', http: 200,
      });
      expect(rotas()).toEqual([oauth, merchants, orders, rotaMotivos]);
      expect(d.antesDeEnviar).toHaveBeenCalledTimes(entrada === pedirMotivos ? 1 : 0);
    }
  }
});

it('não divulga opções nem envia cancelamento com falha na consulta de motivos', async () => {
  for (const entrada of [pedirMotivos, cancelar]) {
    for (const http of [null, 204, 401, 403, 429, 503]) {
      const { d, motivos, consultarMotivos, rotas } = massa();
      if (http === null) consultarMotivos.mockRejectedValueOnce(new FalhaDeRede('tempo-esgotado'));
      else motivos.status = http;
      expect(await enviarComandoCozinhaTest(entrada, d)).toEqual({
        situacao: entrada === pedirMotivos ? 'RECUSADO' : 'BLOQUEADO', motivo: 'consulta-motivos', http,
      });
      expect(rotas()).toEqual([oauth, merchants, orders, rotaMotivos]);
      expect(d.antesDeEnviar).toHaveBeenCalledTimes(entrada === pedirMotivos ? 1 : 0);
    }
  }
});

it('não inicia a operação final se a posse, o prazo ou a reserva falharem', async () => {
  for (const entrada of [pedirMotivos, cancelar]) {
    for (const falha of ['posse', 'prazo', 'reserva']) {
      const { d, rotas } = massa();
      const anteriores = entrada === pedirMotivos ? [oauth, merchants, orders] : [oauth, merchants, orders, rotaMotivos];
      if (falha === 'posse') d.confirmar.mockImplementation(async () => rotas().length < anteriores.length);
      if (falha === 'prazo') d.antesDeEnviar.mockImplementationOnce(async () => {
        d.agora.mockReturnValue(depois(60 * 60_000));
        return true;
      });
      if (falha === 'reserva') d.antesDeEnviar.mockResolvedValueOnce(false);
      const r = await enviarComandoCozinhaTest(entrada, d);
      expect(r.situacao).toBe(falha !== 'prazo' ? 'BLOQUEADO' : entrada === pedirMotivos ? 'RECUSADO' : 'INCERTO');
      expect(rotas()).toEqual(anteriores);
    }
  }
});

it.each(['null', '{}', '{"status":"FAILED"}', '{"status":"ACCEPTED","error":true}'])
('rejeita um corpo ambíguo no aceite 202 e nunca repete um envio incerto #%#', async corpo => {
  const { d, resposta, executar } = massa();
  resposta.corpo = corpo;
  expect(await enviarComandoCozinhaTest(cancelar, d))
    .toEqual({ situacao: 'INCERTO', motivo: 'conferir-eventos', http: 202 });
  expect(executar).toHaveBeenCalledTimes(1);
});

it('não repete o POST nem confunde o HTTP da consulta com o resultado do cancelamento', async () => {
  for (const http of [null, 400, 401, 403, 404, 409, 429, 503, 202]) {
    const { d, resposta, executar, rotas } = massa();
    if (http === null) executar.mockRejectedValueOnce(new FalhaDeRede('tempo-esgotado'));
    else resposta.status = http;
    resposta.corpo = '{"error":{"code":"DADO_PRIVADO"}}';
    expect(await enviarComandoCozinhaTest(cancelar, d)).toEqual(http && [401, 403, 404, 429].includes(http)
      ? { situacao: 'RECUSADO', motivo: 'comando-recusado', http }
      : { situacao: 'INCERTO', motivo: 'conferir-eventos', http });
    expect(rotas()).toEqual([oauth, merchants, orders, rotaMotivos, rotaCancelar]);
    expect(executar).toHaveBeenCalledTimes(1);
  }
});
