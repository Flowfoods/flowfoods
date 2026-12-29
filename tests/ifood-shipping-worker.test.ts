import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { PONTO_SHIPPING_TEST } from '@/lib/integracoes/core/cotacao-shipping-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import type { PedidoHttp, Transporte } from '@/lib/integracoes/ifood/transporte';
import { executarRotinaCotacaoShippingTest, processarUmaCotacaoShippingTest } from '@/lib/integracoes/ifood/worker-cotacao-shipping-test';

const mock = vi.hoisted(() => ({ parceiro: vi.fn(), origem: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: { parceiroFlow: { findFirst: mock.parceiro } } }));
vi.mock('@/lib/erp/tenant', () => ({ doParceiro: mock.origem }));

const app: AppDeIntegracao = {
  id: 'app-teste', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App fictício', clientId: 'app-ficticio', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const merchantId = '96000000-0000-4000-8000-000000000002';
const id = '96000000-0000-4000-8000-000000000003';
const parceiroId = 'parceiro';
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

function preparar(opcoes: { etapa?: 'oauth' | 'merchant' | 'shipping'; http?: number; erro?: boolean;
  ponto?: string; apos?: (etapa: string) => void } = {}) {
  const servico = new AbortController();
  const tarefa = { appId: app.id, id: 'tarefa', merchantId, limiteEm: new Date(Date.now() + 90_000),
    ponto: opcoes.ponto ?? PONTO_SHIPPING_TEST.id, lojaId: 'loja', conexaoId: 'conexao', moduloId: 'modulo',
    usuarioId: 'operador', marcaId: null };
  const chamadas: PedidoHttp[] = [];
  const recibos: { situacao: string; valores: unknown[] }[] = [];
  const estado = { autorizada: true, reservada: false };
  const sql = vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    const texto = partes.join('?');
    if (texto.includes("motivo='prazo-vencido'")) return [];
    if (texto.includes('FOR UPDATE SKIP LOCKED')) {
      if (estado.reservada) return [];
      estado.reservada = true;
      return [{ ...tarefa, posse: valores[0] }];
    }
    if (texto.includes('erp_cotacao_shipping_test_valida') && !estado.autorizada) return [];
    if (texto.includes("SET situacao='COTADA'")) recibos.push({ situacao: 'COTADA', valores });
    if (texto.includes("SET situacao='BLOQUEADA'")) recibos.push({ situacao: 'BLOQUEADA', valores });
    return [{ id: tarefa.id }];
  });
  const tx = { sql, parceiroId };
  mock.origem.mockReturnValue({ ...tx, transacao: (f: (cliente: typeof tx) => unknown) => f(tx) });
  const transporte: Transporte = async pedido => {
    chamadas.push(pedido);
    const etapa = pedido.metodo === 'POST' ? 'oauth' : pedido.url.includes('/shipping/') ? 'shipping' : 'merchant';
    const corpo = etapa === 'oauth' ? { accessToken: 'token-ficticio', expiresIn: 3600 } : etapa === 'merchant' ? [{ id: merchantId }] : {
      id, createdAt: new Date(Date.now() - 5000).toISOString(), expirationAt: new Date(Date.now() + 60_000).toISOString(),
      distance: 2300, deliveryTime: { min: 500, max: 1000 }, quote: { grossValue: 7.50, discount: 1, raise: 0, netValue: 6.50 },
      detalhe: 'dado-privado', ...(opcoes.erro && { error: { code: 'FALHA' } }),
    };
    opcoes.apos?.(etapa);
    return { status: etapa === opcoes.etapa ? opcoes.http ?? 200 : 200, cabecalhos: {}, corpo: JSON.stringify(corpo) };
  };
  const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'segredo-ficticio',
    INTEGRACAO_CHAVE_CIFRAGEM: 'f'.repeat(64) };
  const deps = { env, buscarApp: async () => app, armazem: armazemEmMemoria(), transporte, signal: servico.signal };
  return { executar: () => processarUmaCotacaoShippingTest(parceiroId, deps), chamadas, recibos, estado, env, servico };
}

describe('Fila Shipping TEST sem acesso a banco ou rede', () => {
  it('não busca tarefas na web, com a integração desligada ou em desligamento', async () => {
    const r = preparar();
    r.env.SERVICO_DA_INTEGRACAO = '0';
    await r.executar();
    r.env.SERVICO_DA_INTEGRACAO = '1';
    r.env.INTEGRACAO_IFOOD_ATIVA = 'false';
    await r.executar();
    r.env.INTEGRACAO_IFOOD_ATIVA = 'true';
    r.servico.abort();
    await r.executar();
    expect(mock.origem).not.toHaveBeenCalled();
  });

  it('limita o pedido ao ponto cadastrado, registra o valor em centavos uma vez e não armazena o JSON', async () => {
    const r = preparar();
    await r.executar();
    await r.executar();
    expect(r.chamadas.map(c => c.metodo)).toEqual(['POST', 'GET', 'GET']);
    expect(r.chamadas[2].url).toContain(`deliveryAvailabilities?latitude=${PONTO_SHIPPING_TEST.latitude}&longitude=${PONTO_SHIPPING_TEST.longitude}`);
    expect(r.recibos).toEqual([{ situacao: 'COTADA', valores: expect.arrayContaining([id, 650, 2300]) }]);
    expect(JSON.stringify(r.recibos)).not.toMatch(/dado-privado|token-ficticio|segredo-ficticio/);
  });

  it('recusa um ponto diferente antes do OAuth', async () => {
    const r = preparar({ ponto: 'outro-ponto' });
    await r.executar();
    expect(r.chamadas).toHaveLength(0);
    expect(r.recibos[0].situacao).toBe('BLOQUEADA');
  });

  it.each(['oauth', 'merchant', 'shipping'] as const)('não avança com a origem revogada depois de %s', async etapa => {
    const r = preparar({ apos: fase => { if (fase === etapa) r.estado.autorizada = false; } });
    await r.executar();
    expect(r.chamadas).toHaveLength(etapa === 'oauth' ? 1 : etapa === 'merchant' ? 2 : 3);
    expect(r.recibos).toEqual([{ situacao: 'BLOQUEADA', valores: expect.arrayContaining(['origem-indisponivel']) }]);
    expect(r.recibos[0].valores).not.toContain(id);
  });

  it.each(['sinal', 'serviço', 'integração'])('interrompe a cotação quando muda o estado de %s', async alteracao => {
    const r = preparar({ apos: etapa => {
      if (etapa !== 'merchant') return;
      if (alteracao === 'sinal') r.servico.abort();
      if (alteracao === 'serviço') r.env.SERVICO_DA_INTEGRACAO = '0';
      if (alteracao === 'integração') r.env.INTEGRACAO_IFOOD_ATIVA = 'false';
    } });
    await r.executar();
    expect(r.chamadas).toHaveLength(2);
    expect(r.recibos[0].situacao).toBe('BLOQUEADA');
  });

  for (const etapa of ['oauth', 'merchant', 'shipping'] as const) {
    it.each([401, 403, 429])(`${etapa} HTTP %i impede novos envios e não confunde os status`, async http => {
      const r = preparar({ etapa, http });
      await r.executar();
      expect(r.chamadas).toHaveLength(etapa === 'oauth' ? 1 : etapa === 'merchant' ? 2 : 3);
      expect(r.recibos).toEqual([{ situacao: 'BLOQUEADA', valores: expect.arrayContaining([
        etapa === 'shipping' ? http : null, http === 429 ? 'limite-ifood' : 'sem-permissao',
      ]) }]);
    });
  }

  it('trata erro de negócio com HTTP 200 como bloqueio sem cotação', async () => {
    const r = preparar({ erro: true });
    await r.executar();
    expect(r.recibos).toEqual([{ situacao: 'BLOQUEADA', valores: expect.arrayContaining([200]) }]);
    expect(r.recibos[0].valores).not.toContain(id);
  });

  it('a rotina termina sem reservar uma tarefa após o sinal de encerramento', async () => {
    vi.stubEnv('SERVICO_DA_INTEGRACAO', '1');
    vi.stubEnv('INTEGRACAO_IFOOD_ATIVA', 'true');
    const servico = new AbortController(), aviso = vi.fn();
    mock.parceiro.mockImplementation(async () => { servico.abort(); return { id: parceiroId }; });
    await executarRotinaCotacaoShippingTest(servico.signal, aviso);
    expect(mock.origem).not.toHaveBeenCalled();
    expect(aviso).not.toHaveBeenCalled();
  });
});
