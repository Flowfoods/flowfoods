import { expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { importarPedidoTest, type RecebimentoParaOrders } from '@/lib/integracoes/ifood/importar-pedido-test';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';

const merchantId = '90000000-0000-4000-8000-000000000001';
const pedidoId = '90000000-0000-4000-8000-000000000002';
const alvo = { appId: 'app-local', ambiente: 'TEST' as const, lojaId: 'loja-local', conexaoId: 'conexao-local',
  eventoId: 'evt-local', merchantId, pedidoId };
const app: AppDeIntegracao = {
  id: alvo.appId, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App sintético', clientId: 'fixture', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const args = ['--parceiro', 'parceiro-local', '--recebimento', 'recibo-local'];
const oauth = '/authentication/v1.0/oauth/token', merchants = '/merchant/v1.0/merchants';
const orders = '/order/v1.0/orders/' + pedidoId;

function massa(falha?: 'outro-merchant' | 'orders-404' | 'token-recusado') {
  const detalhe = { id: pedidoId, marcaDePrivacidade: 'fixture-apenas-no-transporte' };
  const transporte = vi.fn<Transporte>(async p => {
    const rota = new URL(p.url).pathname;
    if (rota === oauth && p.metodo === 'POST') return { status: 200, corpo: '{"accessToken":"token-local","expiresIn":3600}', cabecalhos: {} };
    expect(p.metodo).toBe('GET');
    expect(p.cabecalhos['x-request-homologation']).toBe('true');
    if (rota === merchants) return { status: 200, corpo: JSON.stringify([{ id: falha === 'outro-merchant' ? pedidoId : merchantId }]), cabecalhos: {} };
    expect(rota).toBe(orders);
    const status = falha === 'orders-404' ? 404 : falha === 'token-recusado' ? 401 : 200;
    return { status, corpo: JSON.stringify(detalhe), cabecalhos: {} };
  });
  const resolver = vi.fn(async (): Promise<RecebimentoParaOrders> => ({ situacao: 'consultar', alvo }));
  const buscarApp = vi.fn(async () => app);
  const gravar = vi.fn(async () => ({ situacao: 'criado', revisao: 1 }));
  const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
    IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) };
  const comPosse = <T>(executar: (confirmar: () => Promise<boolean>) => Promise<T>) => executar(async () => true);
  return { detalhe, d: { transporte, armazem: armazemEmMemoria(), resolver, buscarApp, gravar, env, comPosse },
    rotas: () => transporte.mock.calls.map(([p]) => new URL(p.url).pathname) };
}

it('usa a origem do evento recebido, confirma a loja e entrega o corpo somente ao gravador', async () => {
  const { d, rotas, detalhe } = massa();
  expect(await importarPedidoTest(args, d)).toEqual({ codigo: 0, situacao: 'criado', revisao: 1 });
  expect(rotas()).toEqual([oauth, merchants, orders]);
  expect(d.resolver).toHaveBeenCalledExactlyOnceWith('parceiro-local', 'recibo-local');
  expect(d.gravar).toHaveBeenCalledExactlyOnceWith('parceiro-local', alvo, detalhe);
});

it('somente o worker TEST pode hidratar um recebimento autorizado', async () => {
  const { d } = massa();
  expect(await importarPedidoTest([...args, '--pedido', pedidoId], d)).toMatchObject({ codigo: 2 });
  expect(await importarPedidoTest(args, { ...d, env: { ...d.env, SERVICO_DA_INTEGRACAO: '0' } })).toMatchObject({ codigo: 2 });
  expect(d.resolver).not.toHaveBeenCalled();
  d.resolver.mockResolvedValueOnce({ situacao: 'indisponivel' });
  expect(await importarPedidoTest(args, d)).toMatchObject({ codigo: 2 });
  d.resolver.mockResolvedValueOnce({ situacao: 'fora-da-janela' });
  expect(await importarPedidoTest(args, d)).toMatchObject({ codigo: 2 });
  expect(d.buscarApp).not.toHaveBeenCalled();
  d.buscarApp.mockResolvedValueOnce({ ...app, ambiente: 'PRODUCAO' });
  expect(await importarPedidoTest(args, d)).toMatchObject({ codigo: 2 });
  d.resolver.mockResolvedValueOnce({ situacao: 'ja-processado', revisao: 3 });
  expect(await importarPedidoTest(args, d)).toEqual({ codigo: 0, situacao: 'ja-processado', revisao: 3 });
  expect(d.transporte).not.toHaveBeenCalled();
  expect(d.gravar).not.toHaveBeenCalled();
});

it('deixa o titular concluir antes de uma segunda execução consultar o provedor', async () => {
  const { d } = massa();
  expect(await importarPedidoTest(args, { ...d, comPosse: async () => null }))
    .toEqual({ codigo: 2, motivo: 'importacao-em-andamento' });
  expect(d.resolver).not.toHaveBeenCalled();
  expect(d.transporte).not.toHaveBeenCalled();
});

it.each(['outro-merchant', 'orders-404', 'token-recusado'] as const)('encerra sem gravação após %s', async falha => {
  const { d, rotas } = massa(falha);
  expect(await importarPedidoTest(args, d)).toMatchObject({ codigo: 1 });
  expect(rotas()).toEqual(falha === 'outro-merchant' ? [oauth, merchants] : [oauth, merchants, orders]);
  expect(d.gravar).not.toHaveBeenCalled();
});
