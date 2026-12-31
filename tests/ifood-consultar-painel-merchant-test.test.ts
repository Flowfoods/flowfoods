import { describe, expect, it, vi } from 'vitest';
import * as ciclo from '@/lib/integracoes/ifood/ciclo-merchant-tipos';
import { compararPausaSemFuso, diagnosticarPausaRecusada } from '@/lib/integracoes/ifood/diagnostico-pausas-test';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { consultarPainelMerchantTest } from '@/lib/integracoes/ifood/consultar-painel-merchant-test';
import type { OrigemDaLeitura } from '@/lib/integracoes/ifood/merchant-recibo-test';
import { FalhaDeRede, type PedidoHttp, type Transporte } from '@/lib/integracoes/ifood/transporte';

const app: AppDeIntegracao = {
  id: 'app-teste', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'Teste', clientId: 'sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const id = '90000000-0000-4000-8000-000000000001';
const outro = '90000000-0000-4000-8000-000000000002';
const alvo: OrigemDaLeitura = { ambiente: 'TEST', parceiroId: 'parceiro', lojaId: 'loja', conexaoId: 'conexao',
  merchantId: id, appId: app.id, marcaId: null, marcaAtiva: true };
const lista = '/merchant/v1.0/merchants';
const base = lista + '/' + id;
const oauth = '/authentication/v1.0/oauth/token';
const caminhos = [lista + '?page=1&size=100', base, base + '/status', base + '/interruptions', base + '/opening-hours'];
const etapas = ['LISTA', 'DETALHE', 'STATUS', 'PAUSAS', 'HORARIOS'];
const loja = { id, name: 'oculto', corporateName: 'oculto' };
const detalhe = { ...loja, test: 'TEST', operations: [{ name: 'DELIVERY' }],
  address: { street: 'oculto', number: '1', district: 'oculto', city: 'oculto', state: 'AC', country: 'BR',
    postalCode: '00000-000', latitude: -10, longitude: -60 } };
const canal = { operation: 'delivery', salesChannel: 'ifood-app', available: false, state: 'ERROR',
  validations: [{ code: 'is.not.connected.config', state: 'ERROR', message: 'oculto' }] };
const pausa = { id: 'oculto', description: 'oculto', start: '2026-01-01T12:00:00Z', end: '2026-01-01T13:00:00Z' };
const grade = { storeId: id, shifts: [{ dayOfWeek: 'MONDAY', start: '09:00:00', duration: 60 }] };
const dados: unknown[] = [[loja], detalhe, [canal], [pausa], grade];

function simular(op: { app?: AppDeIntegracao; etapa?: number; resposta?: unknown; http?: number;
  oauth?: number; falha?: boolean; invalido?: boolean; repetido?: boolean; primeiraPagina?: unknown } = {}) {
  const pedidos: PedidoHttp[] = [];
  const transporte: Transporte = async pedido => {
    pedidos.push(pedido);
    const url = new URL(pedido.url);
    if (url.pathname === oauth) {
      return { status: op.oauth ?? 200, corpo: '{"accessToken":"token-sintetico","expiresIn":3600}', cabecalhos: {} };
    }
    const indice = url.pathname === lista ? 0 : caminhos.indexOf(url.pathname);
    const alterado = op.etapa === indice;
    if (alterado && op.falha) throw new FalhaDeRede('rede');
    const valor = indice === 0 && op.primeiraPagina && url.searchParams.get('page') === '1'
      ? op.primeiraPagina : alterado && 'resposta' in op ? op.resposta : dados[indice];
    const cabecalhos: Record<string, string> = {};
    if (op.repetido) cabecalhos['x-request-id'] = 'oculto';
    return { status: alterado ? op.http ?? 200 : 200, cabecalhos,
      corpo: alterado && op.invalido ? 'oculto' : JSON.stringify(valor) };
  };
  const env: Record<string, string> = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
    IFOOD_TEST_CLIENT_SECRET: 'valor-sintetico', INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64) };
  const deps = { env, transporte, armazem: armazemEmMemoria(), buscarApp: async () => op.app ?? app };
  return { deps, pedidos };
}

describe('Merchant TEST · comparação de uma pausa sem fuso', () => {
  const description = 'FlowFoods TEST ' + outro;
  const proposta = { description, start: '2026-12-31T02:13:25Z', end: '2026-12-31T02:18:25Z' };
  const copia = { tipo: 'PAUSA' as const, proposta, idPausa: 'controle' };
  const local = { id: 'controle', description, start: '2026-12-30T21:13:25', end: '2026-12-30T21:18:25.000' };
  it.each([
    [{}, 'pausas-local-acre'],
    [{ start: '2026-12-31T02:13:25', end: '2026-12-31T02:18:25' }, 'pausas-local-literal'],
    [{ end: '2026-12-30T21:18:26' }, 'pausas-local-divergente'],
    [{ start: '2026-12-30T21:13:24' }, 'pausas-local-divergente'],
    [{ start: '2026-12-30T21:13:25.001' }, 'pausas-local-incompativel'],
    [{ start: '2026-12-30T21:13' }, 'pausas-local-incompativel'],
    [{ end: '2026-12-30T21:18:25Z' }, 'pausas-local-incompativel'],
    [{ end: local.start }, 'pausas-ordem'],
    [{ id: 'diferente' }, 'pausas-local-id'],
    [{ description: description + ' conflito' }, 'pausas-local-marcador'],
    [{ storeId: outro }, 'pausas-loja'],
    [{ merchantId: outro }, 'pausas-loja'],
    [{ error: 'oculto' }, 'pausas-local-incompativel'],
  ] as const)('rejeita inferências e compara somente as referências exatas %#', (dados, codigo) => {
    expect(compararPausaSemFuso(id, [{ ...local, ...dados }], copia)).toBe(codigo);
  });

  it.each([true, false])('M1 interpreta só o intervalo exato em UTC e preserva o registro (ID gravado %s)', async comId => {
    const registro = { ...local, start: proposta.start.slice(0, -1), end: proposta.end.slice(0, -1) + '.000' };
    const s = simular({ etapa: 3, resposta: [registro] });
    const lerPausaPendente = vi.fn(async () => comId ? copia : { tipo: 'PAUSA' as const, proposta });
    const unico = vi.spyOn(ciclo, 'alvoCiclo').mockReturnValue(true);
    try {
      const r = await consultarPainelMerchantTest(alvo, { ...s.deps, lerPausaPendente });
      expect(r).toMatchObject({ situacao: 'CONFERIDA', motivo: null,
        resultado: { painel: { pausas: [{ inicio: proposta.start, fim: proposta.end }] } } });
      expect(lerPausaPendente).toHaveBeenCalledOnce();
      expect(s.pedidos.slice(1).map(p => p.metodo)).toEqual(['GET', 'GET', 'GET', 'GET', 'GET']);
      expect(JSON.stringify(r)).not.toMatch(/FlowFoods TEST|controle|oculto/);
    } finally { unico.mockRestore(); }
  });

  it('mantém o resultado inconclusivo mesmo se o marcador coincidir na hora do Acre', async () => {
    const s = simular({ etapa: 3, resposta: [local] });
    const lerPausaPendente = vi.fn(async () => ({ tipo: 'PAUSA' as const, proposta }));
    const unico = vi.spyOn(ciclo, 'alvoCiclo').mockReturnValue(true);
    try {
      const r = await consultarPainelMerchantTest(alvo, { ...s.deps, lerPausaPendente });
      expect(r).toMatchObject({ situacao: 'INCONCLUSIVA', motivo: 'pausas-local-acre', resultado: { painel: null } });
      expect(lerPausaPendente).toHaveBeenCalledOnce();
      expect(s.pedidos.slice(1).map(p => p.metodo)).toEqual(['GET', 'GET', 'GET', 'GET']);
      expect(JSON.stringify(r)).not.toMatch(/FlowFoods TEST|controle|21:13:25/);
    } finally { unico.mockRestore(); }
  });

  it('não consulta a cópia fora do alvo e não compara várias pausas', async () => {
    const lerPausaPendente = vi.fn(async () => copia);
    const s = simular({ etapa: 3, resposta: [local] });
    expect((await consultarPainelMerchantTest(alvo, { ...s.deps, lerPausaPendente })).motivo).toBe('pausas-invalidas');
    expect(lerPausaPendente).not.toHaveBeenCalled();
    expect(compararPausaSemFuso(id, [local, local], copia)).toBe('pausas-local-incompativel');
  });
});

describe('Merchant TEST · consulta pontual do painel', () => {
  it('diagnostica apenas a loja permitida sem expor a resposta nem continuar uma leitura inválida', async () => {
    const registro = { ...pausa, start: '2026-01-01T09:00:00', end: '2026-01-01T10:00:00', adicionalOculto: 'privado' };
    const s = simular({ etapa: 3, resposta: [registro] });
    const unico = vi.spyOn(ciclo, 'alvoCiclo').mockReturnValue(true);
    try {
      const r = await consultarPainelMerchantTest(alvo, s.deps);
      expect(unico).toHaveBeenCalledWith(alvo.lojaId, id);
      expect(r).toMatchObject({ situacao: 'INCONCLUSIVA', motivo: 'pausas-local-extras', resultado: { painel: null } });
      expect(r.resultado?.chamadas.at(-1)).toMatchObject({ etapa: 'PAUSAS', http: 200 });
      expect(s.pedidos.slice(1).map(p => p.metodo)).toEqual(['GET', 'GET', 'GET', 'GET']);
      expect(JSON.stringify(r)).not.toMatch(/oculto|privado|adicional|2026-01-01T09:00:00/i);
    } finally { unico.mockRestore(); }
    const fora = simular({ etapa: 3, resposta: [registro] });
    expect(await consultarPainelMerchantTest(alvo, fora.deps)).toMatchObject({ motivo: 'pausas-invalidas' });
  });

  it.each([
    [{ ...pausa, merchantId: outro }, 'pausas-loja'],
    [{ ...pausa, storeId: 'oculto', extra: true }, 'pausas-loja'],
    [{ ...pausa, start: '2026-01-01T10:30:00' }, 'pausas-tempos-distintos'],
    [{ ...pausa, start: '2026-01-01T10:30:00', end: '2026-01-01T11:30:00' }, 'pausas-local'],
    [{ ...pausa, start: '2026-01-01T10:30:00.111111Z', end: '2026-01-01T11:30:00.111111Z' }, 'pausas-precisao'],
    [{ start: null, end: 2 }, 'pausas-tempos-ausentes'],
    [{ start: 'a', end: 'b' }, 'pausas-formato'],
    [{ ...pausa, id: 123 }, 'pausas-id'],
    [{ ...pausa, description: null }, 'pausas-descricao'],
    [{ ...pausa, start: pausa.end }, 'pausas-ordem'],
    [{ ...pausa, campoLivre: 'privado' }, 'pausas-extras'],
    [null, 'pausas-invalidas'],
  ] as const)('só produz um motivo de diagnóstico predefinido para o caso %#', (registro, codigo) => {
    expect(diagnosticarPausaRecusada(id, [registro])).toBe(codigo);
    expect(diagnosticarPausaRecusada(id, [registro, pausa])).toBe('pausas-invalidas');
  });

  it('confere a loja na segunda página, sem expor os corpos ou inferir abertura da loja', async () => {
    const primeiraPagina = Array.from({ length: 100 }, (_, i) => ({ ...loja,
      id: '91000000-0000-4000-8000-' + i.toString().padStart(12, '0') }));
    const { deps, pedidos } = simular({ primeiraPagina });
    const r = await consultarPainelMerchantTest(alvo, deps);
    expect(r).toMatchObject({ situacao: 'CONFERIDA', motivo: null, resultado: { painel: { estado: 'CONFERIDA',
      quantidadeOperacoes: 1, canais: [{ canal: 'ifood-app', estado: 'ERROR', disponivel: false,
        validacoes: [{ codigo: 'is.not.connected.config', estado: 'ERROR' }] }],
      pausas: [{ inicio: pausa.start, fim: pausa.end }], grade: { restauravel: true, turnos: [{ inicioLocal: '09:00:00' }] } } } });
    expect(JSON.stringify(r)).not.toMatch(/oculto|sintetico|90000000-|latitude|requisicaoId|corporateName/);
    expect(r.resultado?.chamadas.map(c => c.etapa)).toEqual(['LISTA', ...etapas]);
    expect(r.resultado?.chamadas.every(c => c.http === 200 && Number.isFinite(Date.parse(c.em)))).toBe(true);
    expect(pedidos.map(p => p.url)).toEqual([oauth, caminhos[0], lista + '?page=2&size=100', ...caminhos.slice(1)]
      .map(path => 'https://merchant-api.ifood.com.br' + path));
    expect(pedidos[0].metodo).toBe('POST');
    for (const p of pedidos.slice(1)) {
      expect(p.metodo).toBe('GET');
      expect(p.corpo).toBeUndefined();
      expect(p.cabecalhos).toMatchObject({ Authorization: 'Bearer token-sintetico', 'x-request-homologation': 'true' });
    }
  });

  it.each([{ ambiente: 'PRODUCAO' }, { marcaAtiva: false }, { merchantId: 'invalido' }, { appId: 'outro' },
    { parceiroId: '' }, { lojaId: '' }, { conexaoId: '' }])('bloqueia origem inválida (%#)', async troca => {
    const { deps, pedidos } = simular();
    const r = await consultarPainelMerchantTest({ ...alvo, ...troca } as OrigemDaLeitura, deps);
    expect(r).toMatchObject({ situacao: 'BLOQUEADA', resultado: null });
    expect(pedidos).toHaveLength(0);
  });

  it.each([{ SERVICO_DA_INTEGRACAO: '0' }, { INTEGRACAO_IFOOD_ATIVA: 'false' },
    { IFOOD_API_BASE: 'https://example.org' }, { IFOOD_TEST_CLIENT_SECRET: '' }])('recusa ambiente inseguro (%#)', async troca => {
    const { deps, pedidos } = simular();
    Object.assign(deps.env, troca);
    expect((await consultarPainelMerchantTest(alvo, deps)).situacao).toBe('BLOQUEADA');
    expect(pedidos).toHaveLength(0);
  });

  it('não consulta sem módulo Merchant', async () => {
    const { deps, pedidos } = simular({ app: { ...app, modulos: [] } });
    expect((await consultarPainelMerchantTest(alvo, deps)).situacao).toBe('BLOQUEADA');
    expect(pedidos).toHaveLength(0);
  });

  it('não contabiliza bloqueio de OAuth como consulta', async () => {
    const { deps, pedidos } = simular({ oauth: 401 });
    expect(await consultarPainelMerchantTest(alvo, deps)).toMatchObject({ situacao: 'BLOQUEADA', resultado: null });
    expect(pedidos).toHaveLength(1);
  });

  it.each([401, 403, 429, 500, 202])('não repete nem troca o token em HTTP %s', async http => {
    const { deps, pedidos } = simular({ etapa: 1, http });
    const r = await consultarPainelMerchantTest(alvo, deps);
    expect(r).toMatchObject({ situacao: 'INCONCLUSIVA', motivo: [401, 403].includes(http) ? 'acesso-negado' : 'consulta-recusada',
      resultado: { painel: null, chamadas: [{ etapa: 'LISTA', http: 200 }, { etapa: 'DETALHE', http }] } });
    expect(pedidos).toHaveLength(3);
  });

  it.each([0, 1, 2, 3, 4])('distingue falha de rede de resposta inválida na etapa %s', async etapa => {
    for (const falha of [true, false]) {
      const { deps, pedidos } = simular({ etapa, falha, invalido: !falha });
      const r = await consultarPainelMerchantTest(alvo, deps);
      expect(r.situacao).toBe('INCONCLUSIVA');
      expect(r.resultado?.chamadas.at(-1)).toMatchObject({ etapa: etapas[etapa], http: falha ? null : 200 });
      expect(r.resultado?.painel).toBeNull();
      expect(pedidos).toHaveLength(etapa + 2);
    }
  });

  it.each([
    [0, [], 'lista-invalida'], [0, [{ ...loja, id: outro }], 'lista-invalida'],
    [0, [{ ...loja, success: false }], 'lista-invalida'], [0, [loja, loja], 'lista-invalida'],
    [1, { ...detalhe, test: 'PRODUCTION' }, 'detalhe-invalido'], [1, { ...detalhe, id: outro }, 'detalhe-invalido'],
    [1, { ...detalhe, errorMessage: 'oculto' }, 'detalhe-invalido'], [1, { ...detalhe, address: {} }, 'detalhe-invalido'],
    [2, [canal, canal], 'status-invalido'], [2, [{ ...canal, storeId: outro }], 'status-invalido'],
    [3, [{ ...pausa, merchantId: outro }], 'pausas-invalidas'], [3, { error: 'oculto' }, 'pausas-invalidas'],
    [4, { ...grade, success: false }, 'horarios-invalidos'], [4, { ...grade, storeId: outro }, 'horarios-invalidos'],
  ] as const)('interrompe a leitura diante de erros de negócio em HTTP 200 (%#)', async (etapa, resposta, motivo) => {
    const { deps, pedidos } = simular({ etapa, resposta });
    const r = await consultarPainelMerchantTest(alvo, deps);
    expect(r).toMatchObject({ situacao: 'INCONCLUSIVA', motivo, resultado: { painel: null } });
    expect(r.resultado?.chamadas.at(-1)).toMatchObject({ etapa: etapas[etapa], http: 200 });
    expect(pedidos).toHaveLength(etapa + 2);
    expect(JSON.stringify(r)).not.toContain('oculto');
  });

  it('não usa comprovantes com o mesmo identificador para etapas diferentes', async () => {
    const { deps } = simular({ repetido: true });
    expect(await consultarPainelMerchantTest(alvo, deps)).toMatchObject({ situacao: 'INCONCLUSIVA',
      motivo: 'sequencia-invalida', resultado: { painel: null } });
  });
});
