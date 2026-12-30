import { describe, expect, it } from 'vitest';
import { conferirPainelMerchantTest } from '@/lib/integracoes/ifood/merchant-painel-test';

const id = '90000000-0000-4000-8000-000000000001';
const outro = '90000000-0000-4000-8000-000000000002';
const origem = { ambiente: 'TEST', appId: 'teste', parceiroId: 'parceiro', conexaoId: 'conexao',
  lojaId: 'loja', marcaId: null, marcaAtiva: true, merchantId: id };
const lojas = '/merchant/v1.0/merchants';
const base = lojas + '/' + id;
const loja = { id, name: 'omitido', corporateName: 'omitido' };
const cadastro = { ...loja, test: 'TEST', status: 'AVAILABLE', operations: [{ name: 'DELIVERY' }],
  address: { street: 'omitido', number: '123', district: 'bairro', city: 'cidade', state: 'AC',
    country: 'BR', postalCode: '00000-000', latitude: -10, longitude: -60 } };
const entrega = { operation: 'delivery', salesChannel: 'ifood-app', available: false, state: 'ERROR',
  validations: [{ code: 'is.not.connected.config', state: 'ERROR', message: 'omitido' },
    { code: 'during.opening-hours.config', state: 'OK' }] };
const turno = { dayOfWeek: 'TUESDAY', start: '09:00:00', duration: 180 };

function get(n: number, caminho: string, corpo: unknown) {
  return { ...origem, requisicaoId: 'r-' + n, em: '2026-01-02T10:00:0' + n + 'Z', metodo: 'GET', caminho, corpo, http: 200 };
}
function exemplo() {
  return { ...origem, lista: get(1, lojas, [loja]), detalhe: get(2, base, cadastro),
    status: get(3, base + '/status', [entrega,
      { operation: 'TAKEOUT', salesChannel: 'MARKETPLACE', state: 'OK', available: true, validations: [] }]),
    pausas: get(4, base + '/interruptions', []), horarios: get(5, base + '/opening-hours', { storeId: id, shifts: [turno] }) };
}

describe('Merchant TEST · conferência local dos cinco recibos', () => {
  it('mantém as disponibilidades separadas e não divulga dados de cadastro', () => {
    const res = conferirPainelMerchantTest(exemplo());
    expect(res).toMatchObject({ estado: 'CONFERIDA', grade: { restauravel: true }, pausas: [], quantidadeOperacoes: 1,
      canais: [{ operacao: 'DELIVERY', disponivel: false, estado: 'ERROR', validacoes: [
        { codigo: 'is.not.connected.config', estado: 'ERROR' }, { codigo: 'during.opening-hours.config', estado: 'OK' }] },
      { operacao: 'TAKEOUT', disponivel: true }] });
    expect(JSON.stringify(res)).not.toMatch(/omitido|latitude|corporateName|merchantId|requisicaoId/);
  });
  it.each(['lista', 'detalhe', 'status', 'pausas', 'horarios'] as const)('exige o GET correto de %s', k => {
    for (const troca of [{ http: 403 }, { http: 202 }, { metodo: 'POST' }, { caminho: base + '/errado' },
      { appId: 'outro' }, { conexaoId: 'outra' }, { marcaId: 'outra' }, { lojaId: 'outra' }, { parceiroId: 'outro' },
      { merchantId: outro }, { ambiente: 'PRODUCAO' }, { marcaAtiva: false }]) {
      const m = exemplo();
      expect(conferirPainelMerchantTest({ ...m, [k]: { ...m[k], ...troca } }).estado).toBe('INCONCLUSIVA');
    }
  });
  it.each([{ requisicaoId: 'R-1' }, { em: '2026-01-02T10:00:01Z' }, { em: '2026-01-02T11:00:01+03:00' }])(
    'recusa registro reutilizado ou fora de sequência', troca => {
      const m = exemplo();
      expect(conferirPainelMerchantTest({ ...m, status: { ...m.status, ...troca } })).toMatchObject({ etapa: 'SEQUENCIA' });
    });
  it.each([
    ['lista', []], ['lista', [loja, loja]], ['lista', [{ ...loja, id: outro }]],
    ['detalhe', { ...cadastro, id: outro }], ['detalhe', { ...cadastro, test: 'PRODUCTION' }],
    ['lista', [{ ...loja, test: 'PRODUCTION' }]], ['detalhe', { ...cadastro, errorMessage: 'omitido' }],
    ['detalhe', { ...cadastro, status: 'FAILED' }], ['detalhe', { ...cadastro, store_id: outro }],
    ['detalhe', { ...cadastro, error_code: 'omitido' }], ['detalhe', { ...cadastro, operations: [{ name: 'TAKEOUT' }] }],
    ['status', [{ ...entrega, merchant_id: outro }]], ['status', [entrega, { ...entrega, salesChannel: 'IFOOD-APP' }]],
    ['detalhe', { ...cadastro, success: false }], ['detalhe', { ...cadastro, address: {} }],
    ['detalhe', { ...cadastro, operations: [] }], ['status', []], ['status', [{ ...entrega, available: true }]],
    ['status', [{ ...entrega, salesChannel: 'OUTRO' }]], ['status', [entrega, { ...entrega, salesChannel: 'MARKETPLACE' }]],
    ['status', [{ ...entrega, merchantId: outro }]], ['status', [{ ...entrega, error: 'omitido' }]],
    ['pausas', { error: 'omitido' }], ['horarios', { shifts: [turno], storeId: outro }],
  ] as const)('recusa resposta de %s inconclusiva, mesmo com HTTP 200 (%#)', (k, corpo) => {
    const m = exemplo();
    const res = conferirPainelMerchantTest({ ...m, [k]: { ...m[k], corpo } });
    expect(res).toEqual({ estado: 'INCONCLUSIVA', etapa: k.toUpperCase() });
  });
  it('distingue um retorno legado de uma grade restaurável', () => {
    const m = exemplo();
    m.horarios.corpo = [{ shifts: [turno] }];
    expect(conferirPainelMerchantTest(m)).toMatchObject({ estado: 'CONFERIDA', grade: { restauravel: false } });
  });
});
