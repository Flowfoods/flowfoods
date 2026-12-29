import { describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { conferirLojaOutsideTest, criarPedidoOutsideTest } from '@/lib/integracoes/ifood/shipping-outside-test';
import { FalhaDeRede, type PedidoHttp, type Transporte } from '@/lib/integracoes/ifood/transporte';

const app: AppDeIntegracao = {
  id: 'app-test', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'Teste', clientId: 'client-sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const loja = { appId: app.id, merchantId: '90000000-0000-4000-8000-000000000001' };
const destino = { latitude: -10.1, longitude: -54.8, cep: '99999999', logradouro: 'Rua de Teste',
  numero: '100', bairro: 'Centro', cidade: 'Cidade de Teste', uf: 'AC' };
const pedido = { ...loja, destino, referencia: '0123', cotacaoId: '90000000-0000-4000-8000-000000000002', liquidoCentavos: 1199 };
const pedidoId = '90000000-0000-4000-8000-000000000003';
const oauth = 'https://merchant-api.ifood.com.br/authentication/v1.0/oauth/token';
const lista = 'https://merchant-api.ifood.com.br/merchant/v1.0/merchants';
const detalhe = lista + '/' + loja.merchantId;
const envio = 'https://merchant-api.ifood.com.br/shipping/v1.0/merchants/' + loja.merchantId + '/orders';

function preparar(opcoes: { lojas?: unknown; detalhe?: unknown; httpDetalhe?: number; http?: number;
  resposta?: unknown; falha?: boolean; semJson?: boolean; apagar?: boolean } = {}) {
  const chamadas: PedidoHttp[] = [];
  const ordem: string[] = [];
  const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'sintetico',
    INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64), IFOOD_API_BASE: 'https://merchant-api.ifood.com.br' };
  const transporte: Transporte = async p => {
    chamadas.push(p);
    ordem.push(p.url);
    const json = (corpo: unknown, status = 200) => ({ status, cabecalhos: {}, corpo: JSON.stringify(corpo) });
    if (p.url === oauth) return json({ accessToken: 'token-ficticio', expiresIn: 3600 });
    if (p.url === lista + '?page=1&size=100') return json(opcoes.lojas ?? [{ id: loja.merchantId }]);
    if (p.url === detalhe) {
      if (opcoes.apagar) env.INTEGRACAO_IFOOD_ATIVA = 'false';
      return json(opcoes.detalhe ?? { id: loja.merchantId, test: 'TEST' }, opcoes.httpDetalhe);
    }
    if (p.url !== envio) throw new Error('Destino indevido');
    if (opcoes.falha) throw new FalhaDeRede('tempo-esgotado');
    if (opcoes.semJson) return { status: 202, corpo: 'segredo de teste', cabecalhos: {} };
    return json(opcoes.resposta ?? { id: pedidoId, trackingUrl: 'https://example.org/segredo' }, opcoes.http ?? 202);
  };
  const reservar = vi.fn(async () => { ordem.push('reserva'); return true; });
  const deps = { env, transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async (): Promise<AppDeIntegracao | null> => app) };
  const executar = () => criarPedidoOutsideTest(pedido, deps, reservar);
  return { chamadas, ordem, deps, reservar, executar };
}

describe('Shipping Outside · apenas TEST em transporte simulado', () => {
  it('confere detalhe do merchant e encerra a leitura sem reservar nem criar', async () => {
    const { deps, chamadas } = preparar();
    expect(await conferirLojaOutsideTest(loja, deps)).toEqual({ ok: true, http: 200 });
    expect(chamadas.map(p => p.url)).toEqual([oauth, lista + '?page=1&size=100', detalhe]);
    expect(chamadas.slice(1).every(p => p.metodo === 'GET' && !p.corpo)).toBe(true);
  });

  it('reserva após confirmar ambiente e loja, envia uma vez e só expõe o ID aceito', async () => {
    const { chamadas, ordem, executar } = preparar();
    expect(await executar()).toEqual({ ok: true, http: 202, pedidoId });
    expect(ordem).toEqual([oauth, lista + '?page=1&size=100', detalhe, 'reserva', envio]);
    for (const p of chamadas.slice(1)) expect(p.cabecalhos).toMatchObject({
      Authorization: 'Bearer token-ficticio', 'x-request-homologation': 'true',
    });
    expect(chamadas[3].metodo).toBe('POST');
    expect(JSON.parse(chamadas[3].corpo!)).toEqual({
      displayId: '0123', customer: { name: 'PEDIDO FICTÍCIO TEST 0123', phone: { type: 'STORE' } },
      delivery: { merchantFee: 11.99, quoteId: pedido.cotacaoId, deliveryAddress: {
        postalCode: destino.cep, streetName: destino.logradouro, streetNumber: destino.numero, neighborhood: destino.bairro,
        city: destino.cidade, state: destino.uf, country: 'BR', coordinates: { latitude: destino.latitude, longitude: destino.longitude },
      } },
      items: [{ id: '90000000-0000-4000-8000-000000000123', externalCode: 'TEST-0123', name: 'Item fictício TEST',
        quantity: 1, unitPrice: 25, price: 25, optionsPrice: 0, totalPrice: 25 }],
    });
  });

  it('recusa campos adulterados antes de acessar qualquer serviço', async () => {
    const { deps, chamadas, reservar } = preparar();
    for (const alteracao of [{ appId: '' }, { merchantId: '../invalido' }, { cotacaoId: 'id' }, { referencia: 'AB12' },
      { referencia: '123' }, { referencia: '12345' }, { liquidoCentavos: -1 }, { liquidoCentavos: 0.1 },
      { ambiente: 'PRODUCAO' }, { merchantId: '00000000-0000-0000-0000-000000000000' }]) {
      expect(await criarPedidoOutsideTest({ ...pedido, ...alteracao }, deps, reservar)).toMatchObject({ ok: false, http: null });
    }
    for (const campo of [{ latitude: 0, longitude: 0 }, { longitude: -181 }, { latitude: 91 }, { longitude: NaN },
      { cep: '00000000' }, { cep: '123' }, { logradouro: '  ' }, { numero: '' }, { cidade: '1' },
      { bairro: 'Bairro\nTeste' }, { uf: 'ZZ' }, { complemento: 'injetado' }]) {
      expect(await criarPedidoOutsideTest({ ...pedido, destino: { ...destino, ...campo } }, deps, reservar))
        .toEqual({ ok: false, motivo: 'pedido-invalido', http: null });
    }
    expect(chamadas).toEqual([]);
    expect(reservar).not.toHaveBeenCalled();
    expect(deps.buscarApp).not.toHaveBeenCalled();
  });

  it('recusa web, integração desligada, host, credencial, módulo ou app divergentes', async () => {
    for (const env of [{ SERVICO_DA_INTEGRACAO: '0' }, { INTEGRACAO_IFOOD_ATIVA: 'false' }, { IFOOD_API_BASE: 'https://example.org' }]) {
      const { deps, chamadas, executar } = preparar();
      Object.assign(deps.env, env);
      expect((await executar()).ok).toBe(false);
      expect(chamadas).toEqual([]);
    }
    for (const alteracao of [{ id: 'outro' }, { ambiente: 'PRODUCAO' as const }, { modulos: [] }, { nomeDoSegredo: 'IFOOD_PDV_CLIENT_SECRET' }]) {
      const { deps, chamadas, executar } = preparar();
      deps.buscarApp.mockResolvedValue({ ...app, ...alteracao });
      expect((await executar()).ok).toBe(false);
      expect(chamadas).toEqual([]);
    }
  });

  it('não avança ao detalhe com loja ausente ou ambígua na lista', async () => {
    const item = { id: loja.merchantId };
    for (const lojas of [[], [item, item], [{ id: pedidoId }]]) {
      const { chamadas, executar, reservar } = preparar({ lojas });
      expect((await executar()).ok).toBe(false);
      expect(chamadas).toHaveLength(2);
      expect(reservar).not.toHaveBeenCalled();
    }
  });

  it.each([{ id: pedidoId, test: 'TEST' }, { id: loja.merchantId }, { id: loja.merchantId, test: true },
    { id: loja.merchantId, test: 'PRODUCTION' }, { id: loja.merchantId, test: 'TEST', success: false },
    { id: loja.merchantId, test: 'TEST', error: { code: 'FALHA' } }])('barra detalhe insuficiente %#', async dados => {
    const { executar, reservar, chamadas } = preparar({ detalhe: dados });
    expect((await executar()).ok).toBe(false);
    expect(chamadas).toHaveLength(3);
    expect(reservar).not.toHaveBeenCalled();
  });

  it.each([202, 400, 401, 403, 429, 500])('não envia após HTTP %i no detalhe', async httpDetalhe => {
    const { executar, reservar, chamadas } = preparar({ httpDetalhe });
    expect((await executar()).ok).toBe(false);
    expect(chamadas).toHaveLength(3);
    expect(reservar).not.toHaveBeenCalled();
  });

  it('interrompe se a integração desligar após a leitura ou durante a reserva', async () => {
    const a = preparar({ apagar: true });
    expect((await a.executar()).ok).toBe(false);
    expect(a.reservar).not.toHaveBeenCalled();
    const b = preparar();
    b.reservar.mockImplementationOnce(async () => { b.deps.env.SERVICO_DA_INTEGRACAO = '0'; return true; });
    expect((await b.executar()).ok).toBe(false);
    for (const r of [a, b]) expect(r.chamadas.some(p => p.url === envio)).toBe(false);
  });

  it('reserva negada ou inconclusiva impede o POST', async () => {
    const a = preparar(), b = preparar();
    a.reservar.mockResolvedValue(false);
    b.reservar.mockRejectedValue(new Error('erro privado'));
    expect(await a.executar()).toEqual({ ok: false, motivo: 'reserva-recusada', http: null });
    expect(await b.executar()).toEqual({ ok: false, motivo: 'reserva-incerta', http: null });
    for (const r of [a, b]) expect(r.chamadas.some(p => p.url === envio)).toBe(false);
  });

  it.each([200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500])('não repete POST em HTTP %i', async http => {
    const { executar, reservar, chamadas } = preparar({ http });
    expect(await executar()).toMatchObject({ ok: false, http });
    expect(chamadas).toHaveLength(4);
    expect(reservar).toHaveBeenCalledTimes(1);
  });

  it.each([{ falha: true }, { semJson: true }, { resposta: {} }, { resposta: { id: 'inválido' } },
    { resposta: { id: loja.merchantId } }, { resposta: { id: pedido.cotacaoId } },
    { resposta: { id: pedidoId, error: { code: 'segredo' } } }, { resposta: { id: pedidoId, errors: ['segredo'] } },
    { resposta: { id: pedidoId, success: false } }])('preserva incerteza sem novo envio %#', async opcao => {
    const { executar, reservar, chamadas } = preparar(opcao);
    expect(await executar()).toEqual({ ok: false, motivo: 'envio-incerto', http: opcao.falha ? null : 202 });
    expect(chamadas).toHaveLength(4);
    expect(reservar).toHaveBeenCalledTimes(1);
  });
});
