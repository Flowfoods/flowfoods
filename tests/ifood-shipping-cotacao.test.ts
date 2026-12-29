import { describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { Limitador } from '@/lib/integracoes/ifood/limitador';
import { consultarCotacaoShippingTest, coordenadasShippingValidas } from '@/lib/integracoes/ifood/shipping-cotacao-test';
import { FalhaDeRede, type PedidoHttp, type Transporte } from '@/lib/integracoes/ifood/transporte';

const app: AppDeIntegracao = {
  id: 'app-test', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'Teste', clientId: 'client-sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const alvo = { appId: app.id, ambiente: 'TEST' as const, merchantId: '90000000-0000-4000-8000-000000000001',
  latitude: -10.12, longitude: -52.34 };
const id = '80000000-0000-4000-8000-000000000009';
const oauth = 'https://merchant-api.ifood.com.br/authentication/v1.0/oauth/token';
const lojas = 'https://merchant-api.ifood.com.br/merchant/v1.0/merchants';
const caminho = 'https://merchant-api.ifood.com.br/shipping/v1.0/merchants/' + alvo.merchantId +
  '/deliveryAvailabilities?latitude=-10.12&longitude=-52.34';
const quote = { grossValue: 9.99, discount: 2.15, raise: 0.29, netValue: 8.13 };
const data = (ms: number) => new Date(Date.now() + ms).toISOString();
const exemplo = () => ({
  id, createdAt: data(-10_000), expirationAt: data(60_000), quote, distance: 1300,
  deliveryTime: { min: 1800, max: 2400 }, detalhe: 'dado-privado',
});
function preparar(opcoes: { pagina?: (numero: number) => unknown; resposta?: unknown; http?: number; falha?: boolean;
  semJson?: boolean; httpLoja?: number } = {}) {
  const chamadas: PedidoHttp[] = [];
  const transporte: Transporte = async pedido => {
    chamadas.push(pedido);
    if (pedido.url === oauth) return { status: 200, cabecalhos: {}, corpo: '{"accessToken":"token-sintetico","expiresIn":3600}' };
    if (pedido.url.startsWith(lojas)) {
      const pagina = Number(new URL(pedido.url).searchParams.get('page'));
      return { status: opcoes.httpLoja ?? 200, cabecalhos: {},
        corpo: JSON.stringify(opcoes.pagina ? opcoes.pagina(pagina) : [{ id: alvo.merchantId }]) };
    }
    if (opcoes.falha) throw new FalhaDeRede('tempo-esgotado');
    return { status: opcoes.http ?? 200, cabecalhos: {}, corpo: opcoes.semJson ? 'dado-privado' : JSON.stringify(opcoes.resposta ?? exemplo()) };
  };
  const deps = { transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async (): Promise<AppDeIntegracao | null> => app),
    env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'sintetico',
      INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64), IFOOD_API_BASE: 'https://merchant-api.ifood.com.br' } };
  return { chamadas, deps };
}

describe('Shipping Outside · cotação somente no TEST', () => {
  it('usa uma só autorização paginada, os destinos exatos e devolve apenas o recibo mínimo em centavos', async () => {
    const resposta = exemplo();
    const { deps, chamadas } = preparar({ resposta, pagina: n => n === 1
      ? Array.from({ length: 100 }, (_, i) => ({ id: '91000000-0000-4000-8000-' + String(i).padStart(12, '0') }))
      : [{ id: alvo.merchantId }] });
    expect(await consultarCotacaoShippingTest(alvo, deps)).toEqual({ ok: true, http: 200, cotacao: {
      id, criadaEm: resposta.createdAt, expiraEm: resposta.expirationAt, distanciaMetros: 1300,
      minSegundos: 1800, maxSegundos: 2400, liquidoCentavos: 813,
    } });
    expect(chamadas.map(p => [p.metodo, p.url])).toEqual([
      ['POST', oauth], ['GET', lojas + '?page=1&size=100'], ['GET', lojas + '?page=2&size=100'], ['GET', caminho],
    ]);
    for (const p of chamadas.slice(1)) {
      expect(p.corpo).toBeUndefined();
      expect(p.cabecalhos).toMatchObject({ Authorization: 'Bearer token-sintetico', 'x-request-homologation': 'true' });
    }
    expect(new Limitador().capacidade('shipping')).toBe(54);
  });

  it('aceita frete integralmente descontado e coordenadas nos limites geográficos', async () => {
    expect(coordenadasShippingValidas(90, -180)).toBe(true);
    expect(coordenadasShippingValidas(-90, 180)).toBe(true);
    expect(coordenadasShippingValidas(0, 0)).toBe(false);
    expect(coordenadasShippingValidas(-10, 0)).toBe(true);
    const { deps } = preparar({ resposta: { ...exemplo(), quote: { grossValue: 5, discount: 5, raise: 0, netValue: 0 } } });
    expect(await consultarCotacaoShippingTest(alvo, deps)).toMatchObject({ ok: true, cotacao: { liquidoCentavos: 0 } });
  });

  it('barra origem, coordenadas, serviço e chave geral incorretos antes de buscar o app', async () => {
    const { deps, chamadas } = preparar();
    for (const alteracao of [{ ambiente: 'PRODUCAO' as 'TEST' }, { appId: '' }, { merchantId: '../outra' },
      { merchantId: '00000000-0000-0000-0000-000000000000' }, { latitude: 90.01 }, { longitude: -180.001 },
      { latitude: 0, longitude: 0 }, { latitude: Infinity }, { latitude: NaN }, { longitude: '0' as unknown as number }]) {
      expect(await consultarCotacaoShippingTest({ ...alvo, ...alteracao }, deps)).toMatchObject({ ok: false, http: null });
    }
    for (const alteracao of [{ SERVICO_DA_INTEGRACAO: '0' }, { INTEGRACAO_IFOOD_ATIVA: 'false' }]) {
      expect(await consultarCotacaoShippingTest(alvo, { ...deps, env: { ...deps.env, ...alteracao } })).toMatchObject({ ok: false });
    }
    expect(deps.buscarApp).not.toHaveBeenCalled();
    expect(chamadas).toEqual([]);
  });

  it('não consulta com cadastro divergente, credencial externa, cofre ausente ou destino diferente', async () => {
    const { deps, chamadas } = preparar();
    for (const alteracao of [{ id: 'outro' }, { ambiente: 'PRODUCAO' as const }, { modulos: [] },
      { nomeDoSegredo: 'IFOOD_PDV_CLIENT_SECRET' }]) {
      deps.buscarApp.mockResolvedValueOnce({ ...app, ...alteracao });
      expect(await consultarCotacaoShippingTest(alvo, deps)).toMatchObject({ ok: false, http: null });
    }
    for (const alteracao of [{ IFOOD_TEST_CLIENT_SECRET: '' }, { IFOOD_API_BASE: 'https://localhost' }]) {
      expect(await consultarCotacaoShippingTest(alvo, { ...deps, env: { ...deps.env, ...alteracao } })).toMatchObject({ ok: false });
    }
    expect(chamadas).toEqual([]);
  });

  it('não confunde a recusa Merchant, uma lista ambígua ou o grant ausente com resposta Shipping', async () => {
    for (const opcoes of [{ httpLoja: 403 }, { pagina: () => [] }, { pagina: () => [{ id: alvo.merchantId }, { id: alvo.merchantId }] }]) {
      const { deps, chamadas } = preparar(opcoes);
      expect(await consultarCotacaoShippingTest(alvo, deps)).toMatchObject({ ok: false, http: null });
      expect(chamadas.map(p => p.url)).toEqual([oauth, lojas + '?page=1&size=100']);
    }
  });

  it.each([200, 201, 202, 204, 400, 401, 403, 404, 422, 429, 500])('HTTP %i com erro não vira cotação nem repete GET', async http => {
    const { deps, chamadas } = preparar({ http, resposta: { ...exemplo(), error: { code: 'dado-privado' } } });
    const resultado = await consultarCotacaoShippingTest(alvo, deps);
    expect(resultado).toEqual({ ok: false, motivo: expect.any(String), http });
    expect(JSON.stringify(resultado)).not.toContain('dado-privado');
    expect(chamadas.map(p => p.url)).toEqual([oauth, lojas + '?page=1&size=100', caminho]);
  });

  it('separa falha de rede de HTTP 200 com JSON corrompido', async () => {
    expect(await consultarCotacaoShippingTest(alvo, preparar({ falha: true }).deps)).toMatchObject({ ok: false, http: null });
    expect(await consultarCotacaoShippingTest(alvo, preparar({ semJson: true }).deps)).toMatchObject({ ok: false, http: 200 });
  });

  it('não aceita cotação vencida, futura ou incoerente, nem moeda e tempos inválidos', async () => {
    for (const campos of [{ id: 'dado-privado' }, { success: false }, { errorType: 'erro' }, { errors: ['erro'] },
      { createdAt: '2026-02-29T00:00:00Z' }, { expirationAt: '2099-05-12T03:00:00-03:00' },
      { createdAt: data(30_000) }, { expirationAt: data(-1000) }, { expirationAt: data(-60_000) },
      { quote: { ...quote, raise: -1 } }, { quote: { ...quote, netValue: 8.14 } },
      { quote: { grossValue: 2.001, netValue: 2.001, discount: 0, raise: 0 } },
      { quote: { ...quote, discount: '2.15' } }, { quote: { ...quote, grossValue: 1e16 } },
      { distance: -1 }, { distance: 1.1 }, { distance: 2_147_483_648 }, { deliveryTime: { min: 10, max: 1 } },
      { deliveryTime: { min: 1.5, max: 2 } }, { quote: { grossValue: 25_000_000, discount: 0, raise: 0, netValue: 25_000_000 } }]) {
      const { deps } = preparar({ resposta: { ...exemplo(), ...campos } });
      expect(await consultarCotacaoShippingTest(alvo, deps)).toEqual({ ok: false, http: 200, motivo: expect.any(String) });
    }
  });
});
