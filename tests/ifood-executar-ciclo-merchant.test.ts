import { afterEach, describe, expect, it, vi } from 'vitest';
import * as tipos from '@/lib/integracoes/ifood/ciclo-merchant-tipos';
import { executarCicloMerchantTest } from '@/lib/integracoes/ifood/executar-ciclo-merchant-test';
import { FalhaDeRede, type PedidoHttp } from '@/lib/integracoes/ifood/transporte';
import { merchantSintetico, respostaCiclo, simularCiclo } from './ifood-apoio-ciclo';

const origem = { ambiente: 'TEST' as const, parceiroId: 'parceiro', lojaId: 'sintetica', conexaoId: 'conexao',
  merchantId: merchantSintetico, appId: 'app-teste', marcaId: null, marcaAtiva: true as const };
const alvo = { origem, acao: 'GRADE', dia: 'MONDAY', conflito: false, backup: null, salvar: async () => {} };
afterEach(() => vi.restoreAllMocks());

function preparar(acao = 'GRADE', conflito = false) {
  vi.spyOn(tipos, 'alvoCiclo').mockImplementation((loja, id) => loja === origem.lojaId && id === origem.merchantId);
  const s = simularCiclo();
  const controle = { ...alvo, acao, dia: acao === 'GRADE' ? alvo.dia : null, conflito, backup: null as unknown,
    salvar: vi.fn(async (b: unknown) => { salvo = structuredClone(b); }) };
  let salvo: unknown = null;
  const escritas: PedidoHttp[] = [];
  const interceptor = { enviar: s.transporte };
  let desprotegida = false;
  s.deps.transporte = async p => {
    if (p.metodo !== 'GET' && !p.url.includes('/authentication/')) {
      if (!salvo) desprotegida = true;
      escritas.push(p);
    }
    return interceptor.enviar(p);
  };
  const executar = () => executarCicloMerchantTest(controle, s.deps);
  const recuperar = () => executarCicloMerchantTest({ ...controle, backup: salvo }, s.deps);
  return { ...s, controle, executar, recuperar, interceptor, escritas, salvo: () => salvo, desprotegida: () => desprotegida };
}

describe('Ciclos Merchant TEST sem transporte externo', () => {
  it('recusa um par não autorizado mesmo com sufixo igual e sem abrir a rede', async () => {
    const s = simularCiclo();
    const outro = { ...origem, merchantId: merchantSintetico.slice(0, -4) + '2815' };
    expect((await executarCicloMerchantTest({ ...alvo, origem: outro }, s.deps)).situacao).toBe('FALHOU');
    expect(s.pedidos).toEqual([]);
  });
  it.each(['PAUSA','GRADE'])('proíbe %s com cadastro de produção, vínculo errado ou módulo ausente', async acao => {
    for (const chave of ['cadastro','loja','ambiente','modulo','segredo','caminho']) {
      const s = preparar(acao);
      if (chave === 'cadastro') s.estado.detalhe.test = 'PRODUCTION';
      if (chave === 'loja') s.controle.origem = { ...origem, lojaId: 'estranha' };
      if (chave === 'ambiente') s.deps.env.SERVICO_DA_INTEGRACAO = '0';
      if (chave === 'modulo') s.app.modulos = [];
      if (chave === 'segredo') s.deps.env.IFOOD_TEST_CLIENT_SECRET = '';
      if (chave === 'caminho') s.deps.env.IFOOD_API_BASE = 'https://example.org';
      expect((await s.executar()).situacao).toBe('FALHOU');
      expect(s.escritas).toEqual([]);
    }
  });
  it.each(['PAUSA','GRADE'])('não escreve %s se a cópia falhar', async acao => {
    const s = preparar(acao);
    s.controle.salvar.mockRejectedValueOnce(new Error('Banco offline'));
    expect((await s.executar()).situacao).not.toBe('CONFERIDO');
    expect(s.escritas).toEqual([]);
  });
  it.each([false,true])('pausa com marcador e restauração, conflito %s', async conflito => {
    const s = preparar('PAUSA', conflito);
    const r = await s.executar();
    expect(r.situacao).toBe('CONFERIDO');
    expect(r.passos.filter(p => p.rota === 'STATUS')).toHaveLength(3);
    expect(s.desprotegida()).toBe(false);
    expect(s.escritas.map(p => p.metodo)).toEqual(conflito ? ['POST','POST','DELETE'] : ['POST','DELETE']);
    expect(s.estado.pausas).toEqual([]);
    expect(tipos.passosCiclo.parse(r.passos)).toEqual(r.passos);
    expect(JSON.stringify(r)).not.toMatch(/ocult|token-sintetico|FlowFoods TEST|Authorization|description|accessToken/);
  });
  it.each([true,false])('alteração e restauração com e sem conflito (%s), preservando os seis dias', async conflito => {
    const s = preparar('GRADE', conflito);
    const r = await s.executar();
    expect(r.situacao).toBe('CONFERIDO');
    expect(s.desprotegida()).toBe(false);
    expect(s.salvo()).toEqual({ tipo: 'GRADE', dia: 'MONDAY', original: s.grade });
    expect(s.escritas).toHaveLength(conflito ? 3 : 2);
    for (const p of s.escritas) {
      expect(p.metodo).toBe('PUT');
      expect(JSON.parse(p.corpo!).shifts).toEqual(expect.arrayContaining(s.grade.shifts.slice(1)));
    }
    expect(s.estado.grade).toEqual(s.grade);
    expect(r.passos.filter(p => p.conflito).map(p => p.http)).toEqual(conflito ? [400] : []);
    expect(tipos.passosCiclo.parse(r.passos)).toEqual(r.passos);
    expect(JSON.stringify(r)).not.toMatch(/ocult|token-sintetico|storeId|accessToken/);
  });
  it('atributos gerados podem mudar, ordem também, preservando turnos habilitados', async () => {
    const s = preparar();
    s.interceptor.enviar = async p => {
      const r = await s.transporte(p);
      if (p.url.endsWith('/opening-hours')) {
        const lido = JSON.parse(r.corpo);
        return respostaCiclo(r.status, [{ ...lido, shifts: lido.shifts.reverse().map((t: object, i: number) =>
          ({ ...t, enabled: true, id: 'turno-' + i })) }]);
      }
      return r;
    };
    expect((await s.executar()).situacao).toBe('CONFERIDO');
    expect(s.escritas).toHaveLength(2);
    expect(s.escritas.some(p => /enabled|turno-/.test(p.corpo!))).toBe(false);
  });
  it.each(['truncada','desabilitada','outra','semana','iguais','pausas'])('bloqueia grade insegura antes do PUT (%s)', async tipo => {
    const s = preparar();
    if (tipo === 'truncada') s.estado.grade.shifts.pop();
    if (tipo === 'desabilitada') Object.assign(s.estado.grade.shifts[0], { enabled: false });
    if (tipo === 'outra') s.estado.grade.storeId = '90000000-0000-4000-8000-000000000002';
    if (tipo === 'semana') s.estado.grade.shifts[6].dayOfWeek = 'MONDAY';
    if (tipo === 'iguais') s.estado.grade.shifts.splice(0,1,
      { dayOfWeek:'MONDAY', start:'09:00:00', duration:180 }, { dayOfWeek:'MONDAY', start:'13:00:00', duration:300 });
    if (tipo === 'pausas') s.estado.pausas.push({ id: 'alheia', description:'outra', start:'2026-12-25T10:00:00Z',end:'2026-12-25T11:00:00Z' });
    expect((await s.executar()).situacao).toBe('FALHOU');
    expect(s.escritas).toEqual([]);
  });
  it.each(['PAUSA','GRADE'])('uma recusa genérica não prova conflito (%s)', async acao => {
    const s = preparar(acao, true);
    s.interceptor.enviar = async p => {
      const r = await s.transporte(p);
      if (r.status === 409 || r.status === 400) return respostaCiclo(r.status, { code: 'outro' });
      return r;
    };
    expect((await s.executar()).motivo).toMatch(/^conflito-/);
    expect(s.estado.grade).toEqual(s.grade);
    expect(s.estado.pausas).toEqual([]);
  });
  it('não repete PUT sem resposta. Compara a semana real e só restaura a proposta', async () => {
    const s = preparar();
    s.interceptor.enviar = async p => {
      const r = await s.transporte(p);
      if (p.metodo === 'PUT' && s.escritas.length === 1) throw new FalhaDeRede('tempo-esgotado');
      return r;
    };
    expect((await s.executar()).situacao).toBe('FALHOU');
    expect(s.escritas).toHaveLength(2);
    expect(s.estado.grade).toEqual(s.grade);
    expect(s.escritas[0].corpo).not.toBe(s.escritas[1].corpo);
  });
  it('reconcilia após reinício, mesmo com conflito habilitado, sem reexecutar alteração nem conflito', async () => {
    const s = preparar('GRADE', true);
    s.interceptor.enviar = async p => {
      if (s.escritas.length && p.metodo === 'GET') throw new FalhaDeRede('rede');
      return s.transporte(p);
    };
    expect((await s.executar()).situacao).toBe('RECUPERAR');
    s.interceptor.enviar = s.transporte;
    expect((await s.recuperar()).situacao).toBe('CONFERIDO');
    expect(s.escritas).toHaveLength(2);
    expect(s.estado.grade).toEqual(s.grade);
    expect((await s.recuperar()).situacao).toBe('CONFERIDO');
    expect(s.escritas).toHaveLength(2);
  });
  it('não apaga alteração de terceiros ao recuperar', async () => {
    const s = preparar();
    s.interceptor.enviar = async p => {
      const r = await s.transporte(p);
      if (p.metodo === 'PUT') s.estado.grade.shifts[0].duration = 310;
      return r;
    };
    expect((await s.executar()).situacao).toBe('RECUPERAR');
    expect((await s.recuperar()).motivo).toBe('grade-divergente');
    expect(s.escritas).toHaveLength(1);
  });
  it('não arma a cópia se outra pessoa alterar um turno antes do envio', async () => {
    const s = preparar();
    let leituras = 0;
    s.interceptor.enviar = async p => {
      if (p.url.endsWith('/opening-hours') && ++leituras === 2) s.estado.grade.shifts[1].duration = 280;
      return s.transporte(p);
    };
    expect((await s.executar()).motivo).toBe('grade-divergente');
    expect(s.salvo()).toBeNull();
    expect(s.escritas).toHaveLength(0);
  });
  it('não envia uma semana maior que o limite que o leitor consegue restaurar', async () => {
    const s = preparar();
    const intervalos = Array.from({ length: 94 }, (_, i) => ({
      dayOfWeek: 'TUESDAY', start: String(Math.floor(i / 4)).padStart(2, '0') + ':' +
        String((i % 4) * 15).padStart(2, '0') + ':00', duration: 10,
    }));
    s.estado.grade.shifts.splice(1, 1, ...intervalos);
    expect(s.estado.grade.shifts).toHaveLength(100);
    expect((await s.executar()).motivo).toBe('grade-insegura');
    expect(s.salvo()).toBeNull();
    expect(s.escritas).toHaveLength(0);
  });
  it.each(['NotAnOverlap','InvalidTimezone'])('não toma %s como prova de sobreposição', async code => {
    const s = preparar('GRADE', true);
    s.interceptor.enviar = async p => {
      const r = await s.transporte(p);
      return r.status === 400 ? respostaCiclo(400, { code, message: 'no overlap detected' }) : r;
    };
    expect((await s.executar()).motivo).toBe('conflito-grade-inconclusivo');
    expect(s.estado.grade).toEqual(s.grade);
  });
  it('aguarda reconciliação se a tentativa de conflito expirou e ainda não apareceu', async () => {
    const s = preparar('GRADE', true);
    s.interceptor.enviar = async p => {
      if (p.metodo === 'PUT' && s.escritas.length === 2) throw new FalhaDeRede('tempo-esgotado');
      return s.transporte(p);
    };
    expect((await s.executar()).situacao).toBe('RECUPERAR');
    expect(s.escritas).toHaveLength(2);
    // O servidor pode ter gravado a tentativa negativa após o timeout.
    s.estado.grade = JSON.parse(s.escritas[1].corpo!);
    s.interceptor.enviar = s.transporte;
    expect((await s.recuperar()).situacao).toBe('FALHOU');
    expect(s.escritas).toHaveLength(3);
    expect(s.estado.grade).toEqual(s.grade);
  });
  it('restaura a semana após uma aceitação indevida do teste de sobreposição', async () => {
    const s = preparar('GRADE', true);
    s.interceptor.enviar = async p => {
      if (p.metodo === 'PUT' && s.escritas.length === 2) {
        s.estado.grade = JSON.parse(p.corpo!);
        return respostaCiclo(201, s.estado.grade);
      }
      return s.transporte(p);
    };
    expect((await s.executar()).motivo).toBe('conflito-grade-inconclusivo');
    expect(s.estado.grade).toEqual(s.grade);
    expect(s.escritas).toHaveLength(3);
  });
  it('recupera os turnos habilitados após reinício com metadados recriados pelo servidor', async () => {
    const s = preparar();
    let interromper = true;
    s.interceptor.enviar = async p => {
      if (interromper && s.escritas.length && p.metodo === 'GET') throw new FalhaDeRede('rede');
      const r = await s.transporte(p);
      if (p.url.endsWith('/opening-hours')) {
        const g = JSON.parse(r.corpo);
        return respostaCiclo(r.status, { ...g, shifts: g.shifts.map((t: object) => ({ ...t, enabled: true })) });
      }
      return r;
    };
    expect((await s.executar()).situacao).toBe('RECUPERAR');
    interromper = false;
    expect((await s.recuperar()).situacao).toBe('CONFERIDO');
    expect(s.escritas).toHaveLength(2);
    expect(s.estado.grade).toEqual(s.grade);
  });
  it('401 de PUT interrompe o ciclo sem renovar credencial nem repetir a escrita', async () => {
    const s = preparar();
    s.interceptor.enviar = async p => p.metodo === 'PUT' ? respostaCiclo(401, null) : s.transporte(p);
    expect((await s.executar()).situacao).toBe('RECUPERAR');
    expect(s.escritas).toHaveLength(1);
    expect(s.pedidos.filter(p => p.url.includes('authentication'))).toHaveLength(1);
  });
  it('rejeita a mistura de um backup de outra loja, sem PUT', async () => {
    const s = preparar();
    s.controle.backup = { tipo:'GRADE', dia:'MONDAY', original: { ...s.grade, storeId:'90000000-0000-4000-8000-000000000002' } };
    expect((await s.executar()).situacao).toBe('RECUPERAR');
    expect(s.escritas).toHaveLength(0);
  });
});
