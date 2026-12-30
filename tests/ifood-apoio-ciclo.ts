import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import type { PedidoHttp, RespostaHttp, Transporte } from '@/lib/integracoes/ifood/transporte';

export const merchantSintetico = '90000000-0000-4000-8000-000000000001';
export function respostaCiclo(status: number, dados: unknown): RespostaHttp {
  return { status, corpo: status === 204 ? '' : JSON.stringify(dados), cabecalhos: {} };
}

export function simularCiclo(id = merchantSintetico, appId = 'app-teste') {
  const app: AppDeIntegracao = {
    id: appId, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
    nome: 'Teste', clientId: 'sintetico', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
    estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
  };
  const loja = { id, name: 'oculto', corporateName: 'oculto' };
  const detalhe = { ...loja, test: 'TEST', operations: [{ name: 'DELIVERY' }],
    address: { street: 'oculto', number: '1', district: 'oculto', city: 'oculto', state: 'AC', country: 'BR',
      postalCode: '00000-000', latitude: -10, longitude: -60 } };
  const canal = { operation: 'delivery', salesChannel: 'ifood-app', available: false, state: 'ERROR',
    validations: [{ code: 'is.not.connected.config', state: 'ERROR', message: 'oculto' }] };
  const grade = { storeId: id, shifts: ['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']
    .map(dayOfWeek => ({ dayOfWeek, start: '00:00:00', duration: 1439 })) };
  const estado = { grade: structuredClone(grade), pausas: [] as unknown[], detalhe };
  const pedidos: PedidoHttp[] = [];
  const lista = '/merchant/v1.0/merchants';
  const base = lista + '/' + id;
  const transporte: Transporte = async pedido => {
    pedidos.push(pedido);
    const url = new URL(pedido.url);
    if (url.pathname === '/authentication/v1.0/oauth/token') {
      return respostaCiclo(200, { accessToken: 'token-sintetico', expiresIn: 3600 });
    }
    if (url.pathname === lista) return respostaCiclo(200, [loja]);
    if (url.pathname === base) return respostaCiclo(200, estado.detalhe);
    if (url.pathname === base + '/status') return respostaCiclo(200, [canal]);
    if (url.pathname === base + '/interruptions') {
      if (pedido.metodo === 'GET') return respostaCiclo(200, estado.pausas);
      if (pedido.metodo === 'POST') {
        if (estado.pausas.length) return respostaCiclo(409, { error: { code: 'InterruptionOverlap' } });
        const pausa = { ...JSON.parse(pedido.corpo!), id: 'pausa-oculta' };
        estado.pausas.push(pausa);
        return respostaCiclo(201, pausa);
      }
    }
    if (url.pathname === base + '/interruptions/pausa-oculta' && pedido.metodo === 'DELETE') {
      estado.pausas = [];
      return respostaCiclo(204, null);
    }
    if (url.pathname === base + '/opening-hours') {
      if (pedido.metodo === 'GET') return respostaCiclo(200, estado.grade);
      if (pedido.metodo === 'PUT') {
        const nova: typeof grade = JSON.parse(pedido.corpo!);
        if (nova.shifts.some(t => t.start === '11:45:00')) return respostaCiclo(400, { message: 'Overlapping shifts' });
        estado.grade = nova;
        return respostaCiclo(201, nova);
      }
    }
    throw new Error('Pedido inesperado no simulador.');
  };
  const env: Record<string, string> = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
    IFOOD_TEST_CLIENT_SECRET: 'valor-sintetico', INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64) };
  const deps = { env, transporte, armazem: armazemEmMemoria(), buscarApp: async () => app };
  return { deps, pedidos, app, grade, estado, transporte };
}
