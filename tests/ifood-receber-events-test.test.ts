import { expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { receberEventsTest, type DependenciasReceberEventsTest as Deps } from '@/lib/integracoes/ifood/receber-events-test';
import { FalhaDeRede, type Transporte } from '@/lib/integracoes/ifood/transporte';

const parceiroId = 'parceiro-test';
const merchantId = '90000000-0000-4000-8000-000000000001';
const outro = '90000000-0000-4000-8000-000000000002';
const alvo = { merchantId, ambiente: 'TEST' as const, lojaId: 'loja-test', conexaoId: 'conexao-test', appId: 'app-test' };
const app: AppDeIntegracao = {
  id: alvo.appId, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App de teste', clientId: 'client-fixture', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const args = ['--parceiro', parceiroId, '--conexao', alvo.conexaoId, '--app', alvo.appId];
const origem = 'https://merchant-api.ifood.com.br';
const oauth = '/authentication/v1.0/oauth/token', merchants = '/merchant/v1.0/merchants';
const polling = '/events/v1.0/events:polling?categories=FOOD', ack = '/events/v1.0/events/acknowledgment';
const evento = { id: 'evt-food', merchantId, orderId: outro, code: 'PLC', fullCode: 'PLACED',
  createdAt: '2026-11-29T12:00:00.123456789-03:00', category: 'FOOD' };
const disputa = { ...evento, id: 'evt-negociacao', code: 'HSD', fullCode: 'HANDSHAKE_DISPUTE' };
const reserva = { appId: alvo.appId, merchantId, ambiente: alvo.ambiente, metodo: 'POST' as const,
  caminho: '/events/v1.0/events/acknowledgment' as const, corpo: [{ id: 'pendencia-anterior-do-mesmo-app' }] };

function rodada(opcoes: {
  status?: number; corpo?: string; merchants?: unknown; statusAck?: number; semAck?: boolean; reentregue?: boolean;
} = {}) {
  const sequencia: string[] = [];
  const transporte = vi.fn<Transporte>(async pedido => {
    const url = new URL(pedido.url);
    expect(url.origin).toBe(origem);
    const rota = url.pathname + url.search;
    sequencia.push(rota);
    const resposta = (status: number, corpo: string) => ({ status, corpo, cabecalhos: {} });
    if (rota === oauth) {
      expect(pedido.metodo).toBe('POST');
      return resposta(200, '{"accessToken":"token-fixture","expiresIn":3600}');
    }
    expect(pedido.cabecalhos.Authorization).toBe('Bearer token-fixture');
    expect(pedido.cabecalhos['x-request-homologation']).toBe('true');
    expect(pedido.cabecalhos['x-polling-merchants']).toBe(rota === polling ? merchantId : undefined);
    if (rota === merchants) {
      expect(pedido.metodo).toBe('GET');
      return resposta(200, JSON.stringify(opcoes.merchants ?? [{ id: outro }, { id: merchantId }]));
    }
    if (rota === polling) {
      expect(pedido.metodo).toBe('GET');
      return resposta(opcoes.status ?? 200, opcoes.corpo ?? JSON.stringify([evento, evento, disputa]));
    }
    expect(rota).toBe(ack);
    expect(pedido.metodo).toBe('POST');
    expect(pedido.cabecalhos['Content-Type']).toBe('application/json');
    expect(JSON.parse(pedido.corpo!)).toEqual(reserva.corpo);
    if (opcoes.statusAck === 0) throw new FalhaDeRede('tempo-esgotado');
    return resposta(opcoes.statusAck ?? 202, '');
  });
  const d = {
    transporte, armazem: armazemEmMemoria(), resolver: vi.fn<Deps['resolver']>(async () => alvo),
    buscarApp: vi.fn<Deps['buscarApp']>(async () => app),
    env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
      IFOOD_TEST_CLIENT_SECRET: 'segredo-fixture', INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64) },
    gravar: vi.fn<Deps['gravar']>(async () => {
      sequencia.push('commit');
      if (opcoes.status === 204) return { novos: 0, reentregues: 0 };
      return opcoes.reentregue ? { novos: 0, reentregues: 2 } : { novos: 2, reentregues: 0 };
    }),
    recibos: vi.fn<Deps['recibos']>(async () => {
      sequencia.push('recibos');
      return ['recibo-interno'];
    }),
    ack: vi.fn<Deps['ack']>(async (_parceiro, _alvo, enviar) => {
      sequencia.push('reservar');
      if (opcoes.semAck) return { situacao: 'sem-lote-disponivel', quantidade: 0 };
      const { status } = await enviar(reserva);
      if (status === 202) return { situacao: 'aceito', quantidade: 1 };
      return { situacao: status === null || status >= 500 ? 'inconclusivo' : 'pendente', quantidade: 1 };
    }),
  };
  return { d, sequencia };
}

it.each([false, true])('recebe FOOD por loja, grava antes do ACK e devolve só o recibo operacional (reentrega %s)', async reentregue => {
  const { d, sequencia } = rodada({ reentregue });
  expect(await receberEventsTest(args, d)).toEqual({ codigo: 0, situacao: 'lote-recebido',
    novos: reentregue ? 0 : 2, reentregues: reentregue ? 2 : 0,
    recebimentos: ['recibo-interno'], ack: { situacao: 'aceito', quantidade: 1 } });
  expect(d.resolver).toHaveBeenCalledExactlyOnceWith(parceiroId, alvo.conexaoId, alvo.appId);
  expect(d.gravar).toHaveBeenCalledExactlyOnceWith(parceiroId, alvo, { status: 200, dados: [evento, disputa] });
  expect(d.recibos).toHaveBeenCalledExactlyOnceWith(parceiroId, alvo, [evento.id]);
  expect(d.ack).toHaveBeenCalledExactlyOnceWith(parceiroId, alvo, expect.any(Function));
  expect(sequencia).toEqual([oauth, merchants, polling, 'commit', 'recibos', 'reservar', ack]);
});

it.each([false, true])('204 distingue um lote vazio da existência de ACK anterior (sem pendência %s)', async semAck => {
  const { d, sequencia } = rodada({ status: 204, corpo: '', semAck });
  expect(await receberEventsTest(args, d)).toEqual({ codigo: 0, situacao: 'sem-eventos-pendentes', novos: 0,
    reentregues: 0, recebimentos: [], ack: { situacao: semAck ? 'sem-lote-disponivel' : 'aceito', quantidade: semAck ? 0 : 1 } });
  expect(d.recibos).not.toHaveBeenCalled();
  expect(sequencia).toEqual([oauth, merchants, polling, 'commit', 'reservar', ...(semAck ? [] : [ack])]);
});

it('recusa argumentos, ambiente do worker, fonte e app antes do transporte', async () => {
  const { d } = rodada();
  for (const fora of [[...args, '--header', 'h'], [...args.slice(0, 4), '--url', 'https://example.invalid'],
    ['--parceiro', parceiroId, '--app', 'a', '--app', 'b']]) {
    expect(await receberEventsTest(fora, d)).toMatchObject({ codigo: 2, motivo: 'argumentos-invalidos' });
  }
  expect(await receberEventsTest(args, { ...d, env: { ...d.env, SERVICO_DA_INTEGRACAO: '0' } })).toMatchObject({ codigo: 2 });
  expect(await receberEventsTest(args, { ...d, env: { ...d.env, INTEGRACAO_IFOOD_ATIVA: 'false' } })).toMatchObject({ codigo: 2 });
  expect(d.resolver).not.toHaveBeenCalled();
  for (const origem of [null, { ...alvo, appId: 'outro' }, { ...alvo, conexaoId: 'outra' }, { ...alvo, merchantId: 'm/errado' }]) {
    d.resolver.mockResolvedValueOnce(origem);
    expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 2, motivo: 'origem-invalida' });
  }
  expect(d.buscarApp).not.toHaveBeenCalled();
  d.buscarApp.mockResolvedValueOnce({ ...app, ambiente: 'PRODUCAO' }).mockResolvedValueOnce({ ...app, modulos: [] });
  expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 2 });
  expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 2 });
  await expect(receberEventsTest(args, { ...d, env: { ...d.env, IFOOD_API_BASE: 'https://example.invalid' } })).rejects.toThrow();
  expect(d.transporte).not.toHaveBeenCalled();
});

it.each([[{ id: outro }], [{ id: merchantId }, { id: merchantId }]])('exige autorização única do merchant selecionado', async (...lojas) => {
  const { d, sequencia } = rodada({ merchants: lojas });
  expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 1, motivo: 'merchant-nao-confirmado' });
  expect(sequencia).toEqual([oauth, merchants]);
});

it.each([
  { status: 200, corpo: JSON.stringify([evento, { ...disputa, merchantId: outro }]) },
  { status: 200, corpo: JSON.stringify([evento, { ...disputa, category: 'GROCERY' }]) },
  { status: 200, corpo: JSON.stringify([evento, { ...disputa, id: evento.id }]) },
  { status: 200, corpo: '{}'}, { status: 204, corpo: 'null' }, { status: 204, corpo: '[]' },
  { status: 401 }, { status: 403 }, { status: 429 }, { status: 503 },
])('nenhuma gravação ou ACK de resposta recusada ($status $corpo)', async opcoes => {
  const { d, sequencia } = rodada(opcoes);
  expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 1 });
  expect(sequencia).toEqual([oauth, merchants, polling]);
  expect(d.gravar).not.toHaveBeenCalled();
  expect(d.ack).not.toHaveBeenCalled();
});

it('falha durante o commit interrompe antes de iniciar o ACK', async () => {
  const { d } = rodada();
  d.gravar.mockRejectedValueOnce(new Error('gravação indisponível'));
  await expect(receberEventsTest(args, d)).rejects.toThrow('gravação indisponível');
  expect(d.ack).not.toHaveBeenCalled();
  expect(d.recibos).not.toHaveBeenCalled();
});

it.each([[403, 'pendente'], [503, 'inconclusivo'], [0, 'inconclusivo']] as const)(
  'preserva o recibo mesmo com ACK recusado ou incerto (%s)', async (statusAck, situacao) => {
    const { d, sequencia } = rodada({ statusAck });
    expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 1, recebimentos: ['recibo-interno'],
      ack: { situacao, quantidade: 1 } });
    expect(sequencia.filter(rota => rota === ack)).toHaveLength(1);
  },
);

it('não envia reserva de ACK de outro app, merchant ou ambiente', async () => {
  const { d, sequencia } = rodada();
  d.ack.mockImplementationOnce(async (_parceiro, _alvo, enviar) => {
    for (const mudanca of [{ appId: 'vizinho' }, { merchantId: outro }, { ambiente: 'PRODUCAO' as const }]) {
      await expect(enviar({ ...reserva, ...mudanca })).rejects.toThrow();
    }
    return { situacao: 'inconclusivo', quantidade: 1 };
  });
  expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 1, recebimentos: ['recibo-interno'] });
  expect(sequencia).not.toContain(ack);
});

it('envia no máximo um ACK por rodada mesmo se o executor repetir o callback', async () => {
  const { d, sequencia } = rodada();
  d.ack.mockImplementationOnce(async (_parceiro, _alvo, enviar) => {
    expect(await enviar(reserva)).toEqual({ status: 202 });
    await expect(enviar(reserva)).rejects.toThrow();
    return { situacao: 'aceito', quantidade: 1 };
  });
  expect(await receberEventsTest(args, d)).toMatchObject({ codigo: 0 });
  expect(sequencia.filter(rota => rota === ack)).toHaveLength(1);
});
