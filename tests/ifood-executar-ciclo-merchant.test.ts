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
  const historicoGrade: { passos: tipos.PassoCiclo[] }[] = [];
  async function rodar(backup: unknown, historico: unknown) {
    const r = await executarCicloMerchantTest({ ...controle, backup, historicoGrade: historico }, s.deps);
    historicoGrade.push({ passos: structuredClone(r.passos) });
    return r;
  }
  const executar = () => rodar(controle.backup, undefined);
  const recuperar = (historico: unknown = historicoGrade) => rodar(salvo, historico);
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
  it.each(['{', '{"error":{"code":"oculto"}}'])('201 inválido não permite outro comando (%#)', async corpo => {
    const s = preparar('PAUSA', true);
    s.interceptor.enviar = async p => {
      const r = await s.transporte(p);
      return r.status === 201 ? { ...r, corpo } : r;
    };
    const r = await s.executar();
    expect(r).toMatchObject({ situacao: 'RECUPERAR', motivo: 'pausa-divergente' });
    expect(r.passos.at(-1)).toMatchObject({ metodo: 'POST', http: 201 });
    expect(s.escritas.map(p => p.metodo)).toEqual(['POST']);
    expect(JSON.stringify(r)).not.toContain('oculto');
  });

  it.each(['igual', 'id', 'marcador', 'loja', 'fracao', 'misto', 'extra', 'fim', 'acre', 'id-post', 'sem-id'])(
    'UTC sem sufixo apenas com eco exato do POST e novo GET da mesma pausa (%s)', async caso => {
      const s = preparar('PAUSA');
      s.interceptor.enviar = async p => {
        const r = await s.transporte(p);
        if (!p.url.endsWith('/interruptions') || !s.estado.pausas.length) return r;
        const post = p.metodo === 'POST';
        if (post && caso === 'sem-id') throw new FalhaDeRede('rede');
        const original = JSON.parse(r.corpo);
        const pausa = post ? original : original[0];
        const semZ = { ...pausa, start: pausa.start.slice(0, -1), end: pausa.end.slice(0, -1) + '.000' };
        if (post && caso === 'id-post') semZ.id = '../outra';
        if (!post) {
          if (caso === 'id') semZ.id = 'outra';
          if (caso === 'marcador') semZ.description += ' conflito';
          if (caso === 'loja') semZ.storeId = 'ae0f840c-62e7-4ec6-aeaa-fd4bdddd350c';
          if (caso === 'fracao') semZ.start += '.001';
          if (caso === 'misto') semZ.end += 'Z';
          if (caso === 'extra') semZ.adicional = 'oculto';
          if (caso === 'fim') semZ.end = semZ.start;
          if (caso === 'acre') semZ.start = new Date(Date.parse(pausa.start) - 18_000_000).toISOString().slice(0, -1);
        }
        return respostaCiclo(r.status, post ? semZ : [semZ]);
      };
      const r = await s.executar();
      expect(r.situacao).toBe(caso === 'igual' ? 'CONFERIDO' : 'RECUPERAR');
      expect(s.escritas.map(p => p.metodo)).toEqual(caso === 'igual' ? ['POST', 'DELETE'] : ['POST']);
      if (caso === 'id-post' || caso === 'sem-id') expect(s.controle.salvar).toHaveBeenCalledTimes(1);
      else expect(s.salvo()).toMatchObject({ idPausa: 'pausa-oculta' });
      expect(JSON.stringify(r)).not.toMatch(/ocult|FlowFoods TEST|description/);
    });

  it('o ID de uma cópia anterior não comprova o 201 para remover por GET sem fuso', async () => {
    const s = preparar('PAUSA');
    const inicio = Math.floor(Date.now() / 1000) * 1000;
    const proposta = { description: 'FlowFoods TEST 83346c93-94a6-47c3-a1bf-c602e9e14968',
      start: new Date(inicio).toISOString().replace('.000Z', 'Z'),
      end: new Date(inicio + 300_000).toISOString().replace('.000Z', 'Z') };
    s.controle.backup = { tipo: 'PAUSA', proposta, idPausa: 'pausa-oculta' };
    s.estado.pausas.push({ ...proposta, id: 'pausa-oculta', start: proposta.start.slice(0, -1), end: proposta.end.slice(0, -1) });
    expect(await s.executar()).toMatchObject({ situacao: 'RECUPERAR', motivo: 'pausa-divergente' });
    expect(s.escritas).toEqual([]);
    expect(s.controle.salvar).not.toHaveBeenCalled();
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
  describe('Propagação dos horários após PUT', () => {
    afterEach(() => vi.useRealTimers());

    async function comRelogio<T>(iniciar: () => Promise<T>) {
      const r = iniciar();
      await vi.runAllTimersAsync();
      return r;
    }

    function simularAtraso(atrasos: number[], aceitarConflito = false) {
      vi.useFakeTimers();
      const s = preparar('GRADE', true);
      let anterior = structuredClone(s.grade);
      let pendentes = 0;
      let leituras = 0;
      const transporte = async (p: PedidoHttp) => {
        if (!p.url.endsWith('/opening-hours')) return s.transporte(p);
        if (p.metodo === 'PUT') {
          anterior = structuredClone(s.estado.grade);
          const r = await s.transporte(p);
          if (aceitarConflito && r.status === 400) {
            s.estado.grade = JSON.parse(p.corpo!);
            pendentes = atrasos.shift() ?? 0;
            return respostaCiclo(201, s.estado.grade);
          }
          if (r.status === 201) pendentes = atrasos.shift() ?? 0;
          return r;
        }
        if (pendentes > 0) {
          leituras++;
          pendentes--;
          return respostaCiclo(200, anterior);
        }
        return s.transporte(p);
      };
      s.interceptor.enviar = transporte;
      const executar = () => comRelogio(s.executar);
      return { s, executar, transporte, atrasadas: () => leituras };
    }

    it('confirma 7 → 8 e 8 → 7 com atraso, preserva o 400 e nunca repete o PUT', async () => {
      const { s, executar, atrasadas } = simularAtraso([2, 1]);
      const t = Date.now();
      const r = await executar();
      expect(Date.now() - t).toBe(9_000);
      expect(r.situacao).toBe('CONFERIDO');
      expect(atrasadas()).toBe(3);
      expect(s.estado.grade).toEqual(s.grade);
      expect(s.escritas).toHaveLength(3);
      expect(r.passos.filter(p => p.metodo === 'PUT').map(p => p.http)).toEqual([201, 400, 201]);
      expect(r.passos.filter(p => p.rota === 'HORARIOS' && p.metodo === 'GET')
        .map(p => p.quantidade)).toEqual([7, 7, 7, 7, 8, 8, 8, 7, 7]);
    });

    it.each([true, false])('mantém a cópia após 7 → 8 → 7 sem restauração, conflito %s', async conflito => {
      vi.useFakeTimers();
      const s = preparar('GRADE', conflito);
      let leituras = 0;
      s.interceptor.enviar = async p =>
        p.metodo === 'GET' && p.url.endsWith('/opening-hours') && ++leituras === 4
          ? respostaCiclo(200, s.grade) : s.transporte(p);
      const r = await comRelogio(s.executar);
      expect(r.situacao).toBe('RECUPERAR');
      expect(r.passos.filter(p => p.rota === 'HORARIOS' && p.metodo === 'GET')
        .map(p => p.quantidade)).toEqual([7, 7, 8, 7]);
      expect(r.passos.filter(p => p.metodo === 'PUT').map(p => p.http)).toEqual(conflito ? [201, 400] : [201]);
      expect(s.estado.grade.shifts).toHaveLength(8);
      expect(s.salvo()).toMatchObject({ original: s.grade });

      // A primeira leitura de recuperação também pode mostrar um original antigo.
      leituras = 3;
      const instavel = await comRelogio(s.recuperar);
      expect(instavel.situacao).toBe('RECUPERAR');
      expect(instavel.passos.filter(p => p.rota === 'HORARIOS').map(p => p.quantidade)).toEqual([7, 8]);
      expect(s.escritas).toHaveLength(conflito ? 2 : 1);
      s.interceptor.enviar = s.transporte;
      const fim = await comRelogio(s.recuperar);
      expect(fim.situacao).toBe('CONFERIDO');
      expect(fim.passos.filter(p => p.rota === 'HORARIOS').map(p => [p.metodo, p.quantidade]))
        .toEqual([['GET', 8], ['GET', 8], ['PUT', 7], ['GET', 7], ['GET', 7]]);
      expect(s.estado.grade).toEqual(s.grade);
    });

    it('não libera a cópia se o segundo GET após restaurar voltar a mostrar a proposta', async () => {
      const { s, executar, transporte } = simularAtraso([]);
      let leituras = 0;
      s.interceptor.enviar = async p => p.metodo === 'GET' && p.url.endsWith('/opening-hours')
          && s.escritas.length === 3 && ++leituras === 2
        ? respostaCiclo(200, JSON.parse(s.escritas[0].corpo!)) : transporte(p);
      expect((await executar()).situacao).toBe('RECUPERAR');
      expect(s.escritas).toHaveLength(3);
      s.interceptor.enviar = s.transporte;
      expect((await comRelogio(s.recuperar)).situacao).toBe('CONFERIDO');
      expect(s.escritas).toHaveLength(3);
    });

    it('para ao primeiro turno de terceiro e não envia conflito nem restauração', async () => {
      const { s, executar, transporte } = simularAtraso([1]);
      s.interceptor.enviar = async p => {
        const r = await transporte(p);
        if (p.metodo === 'PUT') s.estado.grade.shifts[0].duration = 300;
        return r;
      };
      const t = Date.now();
      expect((await executar()).motivo).toBe('grade-divergente');
      expect(Date.now() - t).toBe(2_000);
      expect(s.escritas).toHaveLength(1);
      expect(s.estado.grade.shifts[0].duration).toBe(300);
    });

    it.each([false, true])('preserva a recuperação com leitura persistente, restauração %s', async fim => {
      const { s, executar, atrasadas } = simularAtraso(fim ? [0, 12] : [12]);
      const t = Date.now();
      const r = await executar();
      expect(r.situacao).toBe('RECUPERAR');
      expect(atrasadas()).toBe(5);
      expect(Date.now() - t).toBe(30_000);
      expect(s.escritas).toHaveLength(fim ? 3 : 1);
      // A resposta antiga pode durar mais que o primeiro ciclo e que duas releituras concordantes.
      for (let i = 0; i < 2; i++) {
        const r = await comRelogio(s.recuperar);
        expect(r.situacao).toBe('RECUPERAR');
        expect(r.passos.filter(p => p.rota === 'HORARIOS').map(p => p.quantidade)).toEqual(fim ? [8, 8] : [7, 7]);
        expect(s.escritas).toHaveLength(fim ? 3 : 1);
        expect(s.estado.grade.shifts).toHaveLength(fim ? 7 : 8);
      }
      s.interceptor.enviar = s.transporte;
      expect((await comRelogio(s.recuperar)).situacao).toBe('CONFERIDO');
      expect(s.estado.grade).toEqual(s.grade);
      expect(s.escritas).toHaveLength(fim ? 3 : 2);
    });

    it('mantém a trava sem histórico íntegro, mesmo com duas leituras da proposta', async () => {
      const { s, executar } = simularAtraso([12]);
      const primeira = await executar();
      expect(primeira.situacao).toBe('RECUPERAR');
      s.interceptor.enviar = s.transporte;
      for (const historico of [null, [], [{ passos: [] }], [{ passos: primeira.passos }, { passos: [] }],
        [{ passos: primeira.passos.filter(p => p.metodo !== 'PUT') }], [{ passos: [{ metodo: 'PUT' }] }]]) {
        expect((await comRelogio(() => s.recuperar(historico))).situacao).toBe('RECUPERAR');
        expect(s.escritas).toHaveLength(1);
      }
    });

    it('limita três propagações lentas e não transforma conflito aceito em prova', async () => {
      const { s, executar } = simularAtraso([4, 4, 4], true);
      const t = Date.now();
      const r = await executar();
      expect(r.motivo).toBe('conflito-grade-inconclusivo');
      expect(r.passos.length + 9).toBeLessThanOrEqual(35); // inclui nove páginas extras possíveis.
      expect(Date.now() - t).toBe(91_000);
      expect(s.estado.grade).toEqual(s.grade);
      expect(s.escritas).toHaveLength(3);
    });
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
