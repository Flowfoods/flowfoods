import { describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { consultarStatusMerchantTest } from '@/lib/integracoes/ifood/consultar-status-merchant-test';
import { FalhaDeRede, type Transporte } from '@/lib/integracoes/ifood/transporte';

const app: AppDeIntegracao = {
  id: 'app-test', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'App de teste', clientId: 'client-sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const origem = { appId: app.id, merchantId: '90000000-0000-4000-8000-000000000001' };
const canal = { operation: 'delivery', salesChannel: 'ifood-app', available: true, state: 'OK', validations: [] };
const lojas = '/merchant/v1.0/merchants', status = lojas + '/' + origem.merchantId + '/status';
const oauth = '/authentication/v1.0/oauth/token';
const identificador = (n: number) => '91000000-0000-4000-8000-' + n.toString(16).padStart(12, '0');

function preparar(opcoes: { pagina?: (numero: number) => unknown; resultado?: unknown; http?: number; falhaRede?: boolean } = {}) {
  const chamadas: string[] = [];
  const transporte: Transporte = async pedido => {
    const url = new URL(pedido.url);
    expect(url.origin).toBe('https://merchant-api.ifood.com.br');
    chamadas.push(url.pathname + url.search);
    if (url.pathname === oauth) {
      expect(pedido.metodo).toBe('POST');
      return { status: 200, corpo: '{"accessToken":"bearer-sintetico","expiresIn":3600}', cabecalhos: {} };
    }
    expect(pedido.metodo).toBe('GET');
    expect(pedido.cabecalhos.Authorization).toBe('Bearer bearer-sintetico');
    expect(pedido.cabecalhos['x-request-homologation']).toBe('true');
    if (url.pathname === lojas) {
      expect(url.searchParams.get('size')).toBe('100');
      const lista = opcoes.pagina ? opcoes.pagina(Number(url.searchParams.get('page'))) : [{ id: origem.merchantId }];
      return { status: 200, corpo: JSON.stringify(lista), cabecalhos: {} };
    }
    expect(url.pathname + url.search).toBe(status);
    if (opcoes.falhaRede) throw new FalhaDeRede('rede');
    return { status: opcoes.http ?? 200, corpo: JSON.stringify(opcoes.resultado ?? [canal]), cabecalhos: {} };
  };
  const deps = { transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async (): Promise<AppDeIntegracao | null> => app),
    env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'segredo-sintetico',
      INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64) } };
  return { chamadas, deps };
}

describe('consulta pontual de disponibilidade Merchant TEST', () => {
  it('confirma a segunda página com o mesmo bearer e preserva o ERROR observado na entrega', async () => {
    const primeiraPagina = Array.from({ length: 100 }, (_, i) => ({ id: identificador(i), name: 'dado-privado' }));
    const canalAlvo = { ...canal, available: false, state: 'ERROR', message: { title: 'dado-privado' }, validations: [
      { code: 'is-connected', state: 'ERROR', id: 'dado-privado' }, { code: 'is-connected', state: 'ERROR' },
      { code: 'dado-privado', state: 'dado-privado' },
    ] };
    const { chamadas, deps } = preparar({ pagina: n => n === 1 ? primeiraPagina : [{ id: origem.merchantId }],
      resultado: [{ ...canal, operation: 'TAKEOUT' }, canalAlvo] });
    const leitura = await consultarStatusMerchantTest(origem, deps);
    expect(leitura).toEqual({ estado: 'OBSERVADA', canalRecebido: 'ifood-app', disponivel: false, estadoCanal: 'ERROR',
      httpStatus: 200, quantidadeValidacoes: 3, validacoes: [{ codigo: 'is-connected', estado: 'ERROR' }, { codigo: 'OUTRO', estado: 'OUTRO' }] });
    expect(chamadas).toEqual([oauth, lojas + '?page=1&size=100', lojas + '?page=2&size=100', status]);
  });

  it('preserva MARKETPLACE e distingue canal disponível de validações vazias', async () => {
    const { deps } = preparar({ resultado: [{ ...canal, salesChannel: 'MARKETPLACE' }] });
    expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({ estado: 'OBSERVADA', canalRecebido: 'MARKETPLACE',
      disponivel: true, estadoCanal: 'OK', quantidadeValidacoes: 0, validacoes: [] });
  });

  it('conserva as grafias de conexão e horário e agrupa validações desconhecidas do mesmo estado', async () => {
    const validations = [
      { code: 'is.connected.config', state: 'OK' },
      { code: 'is.not.connected.config', state: 'ERROR' },
      { code: 'during.opening-hours.config', state: 'OK' },
      { code: 'outra.config', state: 'WARNING' },
      { code: 'mais-uma.config', state: 'WARNING' },
    ];
    const { deps } = preparar({ resultado: [{ ...canal, validations }] });
    expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({
      estado: 'OBSERVADA', quantidadeValidacoes: 5,
      validacoes: [
        { codigo: 'is.connected.config', estado: 'OK' },
        { codigo: 'is.not.connected.config', estado: 'ERROR' },
        { codigo: 'during.opening-hours.config', estado: 'OK' },
        { codigo: 'OUTRO', estado: 'WARNING' },
      ],
    });
  });

  it('aceita UNAVAILABLE e as validações documentadas sobre o canal desabilitado', async () => {
    const validacao = { code: 'status-availability', state: 'UNAVAILABLE' };
    const { deps } = preparar({ resultado: [{ ...canal, available: false, state: 'UNAVAILABLE', validations: [validacao] }] });
    expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({ estado: 'OBSERVADA', disponivel: false,
      estadoCanal: 'UNAVAILABLE', quantidadeValidacoes: 1, validacoes: [{ codigo: 'status-availability', estado: 'UNAVAILABLE' }] });
  });

  it.each([[], [{ ...canal, salesChannel: 'OUTRO' }], [canal, { ...canal, salesChannel: 'MARKETPLACE' }],
    [{ ...canal, available: 'false' }], { errorType: 'ERRO_SINTETICO' }].map(resultado => ({ resultado })))(
    'preserva o HTTP sem atribuir disponibilidade a um canal ausente, ambíguo ou inválido (%#)', async ({ resultado }) => {
      const { deps } = preparar({ resultado });
      expect(await consultarStatusMerchantTest(origem, deps)).toEqual({
        estado: 'INCONCLUSIVA', motivo: expect.any(String), httpStatus: 200,
      });
    });

  it.each([401, 403, 404, 429, 500])('preserva HTTP %s sem renovar a identidade e sem inferir loja fechada', async http => {
    const { deps, chamadas } = preparar({ http, resultado: { detail: 'dado-privado' } });
    expect(await consultarStatusMerchantTest(origem, deps)).toEqual({ estado: 'FALHA', httpStatus: http, motivo: expect.any(String) });
    expect(chamadas).toEqual([oauth, lojas + '?page=1&size=100', status]);
  });

  it('separa a ausência de resposta de status de uma recusa HTTP', async () => {
    const { deps } = preparar({ falhaRede: true });
    expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({ estado: 'FALHA', httpStatus: null });
  });

  it.each(['loja ausente', 'loja duplicada', 'página repetida', 'limite de páginas'] as const)(
    'interrompe a conferência da identidade antes da leitura do status (%s)', async cenario => {
      const { deps, chamadas } = preparar({ pagina: pagina => {
        if (cenario === 'loja ausente') return [];
        if (cenario === 'loja duplicada') return [{ id: origem.merchantId }, { id: origem.merchantId }];
        const inicio = cenario === 'página repetida' ? 0 : pagina * 100;
        return Array.from({ length: 100 }, (_, i) => ({ id: identificador(inicio + i) }));
      } });
      expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({ estado: 'FALHA', httpStatus: null });
      expect(chamadas).not.toContain(status);
      if (cenario === 'limite de páginas') expect(chamadas).toHaveLength(11);
    });

  it('recusa worker inativo, app de produção e app sem módulo Merchant antes do OAuth', async () => {
    const { deps, chamadas } = preparar();
    deps.env.SERVICO_DA_INTEGRACAO = '0';
    expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({ estado: 'FALHA', httpStatus: null });
    expect(deps.buscarApp).not.toHaveBeenCalled();
    deps.env.SERVICO_DA_INTEGRACAO = '1';
    for (const cadastro of [{ ...app, ambiente: 'PRODUCAO' as const }, { ...app, modulos: [] }]) {
      deps.buscarApp.mockResolvedValueOnce(cadastro);
      expect(await consultarStatusMerchantTest(origem, deps)).toMatchObject({ estado: 'FALHA', httpStatus: null });
    }
    expect(chamadas).toEqual([]);
  });
});
