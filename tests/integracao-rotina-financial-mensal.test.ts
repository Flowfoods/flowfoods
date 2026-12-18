/**
 * Coleta Financial mensal pelo worker (decisões de 10/12/2026), sem banco: competência anterior no fuso de São Paulo,
 * só a partir do dia 8, nada sem integração ligada ou sem posse, recibo confirmado não é lido de novo, no máximo uma
 * tentativa por dia, erro num parceiro não para os demais, log sem valores e o laço do worker parando no sinal.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  competenciaAnterior, competenciaDaColeta, criarRotinaFinancialMensal, executarRotinaFinancialMensal, ESPERA_ENTRE_TENTATIVAS_MS,
  type DependenciasFinancialMensal,
} from '@/lib/integracoes/core/rotina-financial-mensal';
import { FALHA_INTERNA, resumirTentativaFinancial, type ResumoTentativaFinancial } from '@/lib/integracoes/core/tentativas-financial';

type Conferir = DependenciasFinancialMensal['conferir'];
const coletada: Awaited<ReturnType<Conferir>> = {
  codigo: 0,
  recibo: {
    fonte: 'FINANCIAL_EVENTS_V3', coberturaMensal: 'NAO_COMPROVADA', estado: 'EVENTOS_OBSERVADOS', origemSha256: 'a'.repeat(64),
    competencia: '2026-11', inicio: '2026-11-01', fim: '2026-11-30', observadoEm: '2026-12-10T12:00:00.000Z',
    paginacao: 'CONCLUIDA', paginas: 1, eventos: 7, eventosComId: 5, impactoCentavos: '123456', pendencias: [], registroERP: 'CONFIRMADO',
  },
};
const recusada: Awaited<ReturnType<Conferir>> = {
  codigo: 2,
  recibo: { fonte: 'FINANCIAL_EVENTS_V3', coberturaMensal: 'NAO_COMPROVADA', estado: 'RECUSADA', motivo: 'origem-nao-autorizada', http: null, impactoCentavos: null },
};

const inconclusiva: Awaited<ReturnType<Conferir>> = {
  codigo: 1,
  recibo: {
    fonte: 'FINANCIAL_EVENTS_V3', coberturaMensal: 'NAO_COMPROVADA', estado: 'INCONCLUSIVA', origemSha256: 'b'.repeat(64),
    competencia: '2026-11', inicio: '2026-11-01', fim: '2026-11-30', observadoEm: '2026-12-10T12:00:00.000Z',
    paginacao: 'CONCLUIDA', paginas: 1, eventos: 0, eventosComId: 0, impactoCentavos: null, pendencias: ['SEM_EVENTOS'],
  },
};

type Registrar = DependenciasFinancialMensal['fontes']['registrar'];

function montar(opcoes: {
  agora?: Date; ativa?: boolean; posse?: boolean; confirmadas?: Set<string>; resultado?: Awaited<ReturnType<Conferir>>;
  conexoes?: DependenciasFinancialMensal['fontes']['conexoes']; registrar?: Registrar; conferir?: Conferir;
} = {}) {
  let agora = opcoes.agora ?? new Date('2026-12-10T15:00:00Z');
  const confirmadas = opcoes.confirmadas ?? new Set<string>();
  const conferir = vi.fn<Conferir>(opcoes.conferir ?? (async e => {
    const r = opcoes.resultado ?? coletada;
    if (r.codigo === 0) confirmadas.add(`${e.parceiroId}:${e.conexaoId}:${e.competencia}`);
    return r;
  }));
  const registrar = vi.fn<Registrar>(opcoes.registrar ?? (async () => true));
  const logs: { estado: string; detalhe?: Record<string, string | number> }[] = [];
  const d: DependenciasFinancialMensal = {
    fontes: {
      parceiros: async () => ['p1', 'p2'],
      conexoes: opcoes.conexoes ?? (async p => (p === 'p1' ? ['c1', 'c2'] : ['c3'])),
      confirmada: async (p, c, m) => confirmadas.has(`${p}:${c}:${m}`),
      registrar,
    },
    conferir,
    ativa: () => opcoes.ativa ?? true,
    agora: () => agora,
    posse: async executar => (opcoes.posse === false ? null : executar(async () => true)),
  };
  const volta = criarRotinaFinancialMensal((estado, detalhe) => logs.push({ estado, detalhe }), d);
  return { volta, conferir, registrar, logs, avancar: (ms: number) => { agora = new Date(agora.getTime() + ms); } };
}

describe('coleta Financial mensal · competência', () => {
  it('é o mês anterior no fuso de São Paulo, inclusive na virada do ano e na madrugada do dia 1 em UTC', () => {
    expect(competenciaAnterior(new Date('2026-12-10T15:00:00Z'))).toBe('2026-11');
    expect(competenciaAnterior(new Date('2027-01-01T12:00:00Z'))).toBe('2026-12');
    // 01/12 às 01h UTC ainda é 30/11 em São Paulo: o mês corrente é novembro, a competência é outubro.
    expect(competenciaAnterior(new Date('2026-12-01T01:00:00Z'))).toBe('2026-10');
    expect(competenciaAnterior(new Date('2026-12-01T03:00:00Z'))).toBe('2026-11');
  });

  it('só a partir do dia 8 em São Paulo: antes disso, nenhuma competência', () => {
    expect(competenciaDaColeta(new Date('2026-12-01T12:00:00Z'))).toBeNull();
    expect(competenciaDaColeta(new Date('2026-12-07T15:00:00Z'))).toBeNull();
    // 08/12 às 02h59 UTC ainda é 07/12 em São Paulo.
    expect(competenciaDaColeta(new Date('2026-12-08T02:59:00Z'))).toBeNull();
    expect(competenciaDaColeta(new Date('2026-12-08T03:00:00Z'))).toBe('2026-11');
    expect(competenciaDaColeta(new Date('2026-12-31T20:00:00Z'))).toBe('2026-11');
    expect(competenciaDaColeta(new Date('2027-01-08T12:00:00Z'))).toBe('2026-12');
  });
});

describe('coleta Financial mensal · volta', () => {
  it('lê cada conexão candidata uma vez, na competência anterior, e registra estado e contagem sem valores', async () => {
    const { volta, conferir, logs } = montar();
    await volta();
    expect(conferir.mock.calls.map(c => c[0])).toEqual([
      { parceiroId: 'p1', conexaoId: 'c1', competencia: '2026-11' },
      { parceiroId: 'p1', conexaoId: 'c2', competencia: '2026-11' },
      { parceiroId: 'p2', conexaoId: 'c3', competencia: '2026-11' },
    ]);
    expect(logs).toHaveLength(3);
    expect(logs[0]).toEqual({ estado: 'coletada', detalhe: { parceiroId: 'p1', conexaoId: 'c1', competencia: '2026-11', codigo: 0, motivo: '', eventos: 7 } });
    expect(JSON.stringify(logs)).not.toContain('123456');
  });

  it('competência com recibo confirmado não é lida de novo', async () => {
    const { volta, conferir, avancar } = montar({ confirmadas: new Set(['p1:c2:2026-11']) });
    await volta();
    expect(conferir.mock.calls.map(c => c[0].conexaoId)).toEqual(['c1', 'c3']);
    avancar(ESPERA_ENTRE_TENTATIVAS_MS + 1);
    await volta();
    expect(conferir).toHaveBeenCalledTimes(2); // as três agora têm recibo
  });

  it('sem recibo, no máximo uma tentativa por dia; depois de 24 h tenta de novo', async () => {
    const { volta, conferir, logs, avancar } = montar({ resultado: recusada });
    await volta();
    expect(conferir).toHaveBeenCalledTimes(3);
    expect(logs[0]).toMatchObject({ estado: 'recusada', detalhe: { codigo: 2, motivo: 'origem-nao-autorizada', eventos: 0 } });
    avancar(6 * 60 * 60 * 1000);
    await volta();
    expect(conferir).toHaveBeenCalledTimes(3);
    avancar(ESPERA_ENTRE_TENTATIVAS_MS);
    await volta();
    expect(conferir).toHaveBeenCalledTimes(6);
  });

  it('do dia 1 ao 7 nada é lido; no dia 8 entra a competência nova', async () => {
    const { volta, conferir, avancar } = montar({ agora: new Date('2026-12-31T20:00:00Z'), resultado: recusada });
    await volta();
    expect(conferir).toHaveBeenCalledTimes(3);
    avancar(8 * 60 * 60 * 1000); // 01/01 às 01h em São Paulo
    await volta();
    avancar(6 * 24 * 60 * 60 * 1000); // 07/01
    await volta();
    expect(conferir).toHaveBeenCalledTimes(3);
    avancar(24 * 60 * 60 * 1000); // 08/01 às 01h em São Paulo
    await volta();
    expect(conferir.mock.calls.map(c => c[0].competencia)).toEqual(['2026-11', '2026-11', '2026-11', '2026-12', '2026-12', '2026-12']);
  });

  it('erro de banco num parceiro fica no log, sem texto do erro, e não impede os seguintes', async () => {
    const { volta, conferir, logs } = montar({
      conexoes: async p => { if (p === 'p1') throw new Error('detalhe interno do banco'); return ['c3']; },
    });
    await volta();
    expect(conferir.mock.calls.map(c => c[0].conexaoId)).toEqual(['c3']);
    expect(logs[0]).toEqual({ estado: 'falha-parceiro', detalhe: { parceiroId: 'p1', competencia: '2026-11', erro: 'Error' } });
    expect(logs[1]).toMatchObject({ estado: 'coletada', detalhe: { parceiroId: 'p2', conexaoId: 'c3' } });
    expect(JSON.stringify(logs)).not.toContain('detalhe interno');
  });

  it('nada com a integração desligada ou sem a posse exclusiva', async () => {
    const desligada = montar({ ativa: false });
    await desligada.volta();
    expect(desligada.conferir).not.toHaveBeenCalled();
    const semPosse = montar({ posse: false });
    await semPosse.volta();
    expect(semPosse.conferir).not.toHaveBeenCalled();
    expect(semPosse.logs).toEqual([{ estado: 'sem-posse', detalhe: { competencia: '2026-11' } }]);
  });

  it('para no meio quando a posse se perde', async () => {
    const { conferir } = montar();
    let confirmacoes = 0;
    const d: DependenciasFinancialMensal = {
      fontes: { parceiros: async () => ['p1'], conexoes: async () => ['c1', 'c2'], confirmada: async () => false, registrar: async () => true },
      conferir, ativa: () => true, agora: () => new Date('2026-12-10T15:00:00Z'),
      posse: async executar => executar(async () => ++confirmacoes === 1),
    };
    await criarRotinaFinancialMensal(() => {}, d)();
    expect(conferir).toHaveBeenCalledTimes(1);
  });
});

describe('coleta Financial mensal · registro de cada tentativa', () => {
  const resumoDe = (registrar: ReturnType<typeof montar>['registrar']) => registrar.mock.calls.map(c => c[1]);

  it('registra o resultado de cada tentativa na conexão e competência lidas, sem valores', async () => {
    const { volta, registrar } = montar();
    await volta();
    expect(registrar.mock.calls.map(c => c[0])).toEqual([
      { parceiroId: 'p1', conexaoId: 'c1', competencia: '2026-11' },
      { parceiroId: 'p1', conexaoId: 'c2', competencia: '2026-11' },
      { parceiroId: 'p2', conexaoId: 'c3', competencia: '2026-11' },
    ]);
    expect(resumoDe(registrar)[0]).toEqual({ estado: 'COLETADA', motivo: null, http: null, eventos: 7, pendencias: [] });
    expect(JSON.stringify(registrar.mock.calls)).not.toContain('123456');
  });

  it('recusa e leitura sem eventos ficam registradas com o motivo, e a volta seguinte respeita as 24 horas', async () => {
    const recusa = montar({ resultado: recusada });
    await recusa.volta();
    expect(resumoDe(recusa.registrar)[0]).toEqual({ estado: 'RECUSADA', motivo: 'origem-nao-autorizada', http: null, eventos: null, pendencias: [] });
    recusa.avancar(6 * 60 * 60 * 1000);
    await recusa.volta();
    expect(recusa.registrar).toHaveBeenCalledTimes(3);
    const semEventos = montar({ resultado: inconclusiva });
    await semEventos.volta();
    expect(resumoDe(semEventos.registrar)[0]).toEqual({ estado: 'INCONCLUSIVA', motivo: null, http: null, eventos: 0, pendencias: ['SEM_EVENTOS'] });
  });

  it('falha ao registrar fica no log sem o texto do erro, e a coleta segue para as outras conexões', async () => {
    const { volta, conferir, logs } = montar({ registrar: async () => { throw new Error('detalhe interno do banco'); } });
    await volta();
    expect(conferir).toHaveBeenCalledTimes(3);
    expect(logs.filter(l => l.estado === 'tentativa-nao-registrada')).toHaveLength(3);
    expect(logs[1]).toEqual({ estado: 'tentativa-nao-registrada', detalhe: { parceiroId: 'p1', conexaoId: 'c1', competencia: '2026-11', erro: 'Error' } });
    expect(JSON.stringify(logs)).not.toContain('detalhe interno');
  });

  it('conexão que some antes do registro fica no log com motivo em código', async () => {
    const { volta, conferir, logs } = montar({ registrar: async () => false });
    await volta();
    expect(conferir).toHaveBeenCalledTimes(3);
    expect(logs[1]).toEqual({ estado: 'tentativa-nao-registrada', detalhe: { parceiroId: 'p1', conexaoId: 'c1', competencia: '2026-11', erro: 'conexao-ausente' } });
  });

  it('leitura que estoura fica registrada como falha interna, e o erro segue como falha do parceiro', async () => {
    const { volta, registrar, logs } = montar({ conferir: async e => {
      if (e.parceiroId === 'p1') throw new Error('detalhe interno');
      return coletada;
    } });
    await volta();
    expect(registrar.mock.calls.map(c => [c[0].conexaoId, c[1].estado, c[1].motivo])).toEqual([
      ['c1', 'INCONCLUSIVA', 'falha-interna'], ['c3', 'COLETADA', null],
    ]);
    expect(logs.map(l => l.estado)).toEqual(['falha-parceiro', 'coletada']);
  });
});

describe('coleta Financial mensal · resumo da tentativa', () => {
  const recusa = (motivo: unknown, http: unknown = null, estado = 'RECUSADA') => resumirTentativaFinancial({ codigo: estado === 'RECUSADA' ? 2 : 1,
    recibo: { fonte: 'FINANCIAL_EVENTS_V3', coberturaMensal: 'NAO_COMPROVADA', estado, motivo, http, impactoCentavos: null },
  } as Awaited<ReturnType<Conferir>>);

  it('guarda só estado, motivo em código, código HTTP válido e contagem', () => {
    expect(resumirTentativaFinancial(coletada)).toEqual({ estado: 'COLETADA', motivo: null, http: null, eventos: 7, pendencias: [] });
    expect(recusa('consulta-merchant', 503, 'INCONCLUSIVA')).toEqual<ResumoTentativaFinancial>(
      { estado: 'INCONCLUSIVA', motivo: 'consulta-merchant', http: 503, eventos: null, pendencias: [] });
    expect(recusa('consulta-merchant', 42, 'INCONCLUSIVA').http).toBeNull();
    expect(recusa('Texto Livre com espaço').motivo).toBe('motivo-desconhecido');
    expect(recusa(undefined).motivo).toBe('motivo-desconhecido');
  });

  it('leitura inconclusiva guarda as pendências em código, sem repetir nem aceitar texto livre', () => {
    const r = resumirTentativaFinancial({ ...inconclusiva, recibo: { ...inconclusiva.recibo,
      pendencias: ['SEM_EVENTOS', 'SEM_EVENTOS', 'texto livre', 'MOEDA_NAO_COMPROVADA'] } } as Awaited<ReturnType<Conferir>>);
    expect(r).toEqual({ estado: 'INCONCLUSIVA', motivo: null, http: null, eventos: 0, pendencias: ['SEM_EVENTOS', 'MOEDA_NAO_COMPROVADA'] });
    const vazia = resumirTentativaFinancial({ ...inconclusiva, recibo: { ...inconclusiva.recibo, pendencias: ['texto livre'] } } as Awaited<ReturnType<Conferir>>);
    expect(vazia).toMatchObject({ estado: 'INCONCLUSIVA', motivo: 'leitura-inconclusiva', pendencias: [] });
  });

  it.each([10_001, 100_000])('mantém %i eventos na tentativa confirmada de uma leitura extensa', eventos => {
    const leitura = { ...coletada, recibo: { ...coletada.recibo, paginas: Math.ceil(eventos / 100), eventos } };
    expect(resumirTentativaFinancial(leitura)).toEqual({ estado: 'COLETADA', motivo: null, http: null, eventos, pendencias: [] });
  });

  it('recusa contagem acima do teto de 1.000 páginas e distingue o limite da continuação vazia', () => {
    const excedente = { ...coletada, recibo: { ...coletada.recibo, paginas: 1000, eventos: 100_001 } };
    expect(resumirTentativaFinancial(excedente)).toEqual({ ...FALHA_INTERNA, motivo: 'recibo-sem-contagem' });
    expect(recusa('limite-paginas-eventos', null, 'INCONCLUSIVA')).toEqual({
      estado: 'INCONCLUSIVA', motivo: 'limite-paginas-eventos', http: null, eventos: null, pendencias: [],
    });
  });

  it('recibo confirmado sem contagem válida não vira coleta', () => {
    const semContagem = { ...coletada, recibo: { ...coletada.recibo, eventos: 0 } } as Awaited<ReturnType<Conferir>>;
    expect(resumirTentativaFinancial(semContagem)).toEqual({ ...FALHA_INTERNA, motivo: 'recibo-sem-contagem' });
  });
});

describe('coleta Financial mensal · laço do worker', () => {
  it('espera a subida, roda, continua depois de uma falha e para no sinal', async () => {
    vi.useFakeTimers();
    try {
      const controle = new AbortController();
      const logs: string[] = [];
      let voltas = 0;
      const d: DependenciasFinancialMensal = {
        fontes: {
          parceiros: async () => { voltas++; if (voltas === 1) throw new Error('banco fora'); return []; },
          conexoes: async () => [], confirmada: async () => false, registrar: async () => true,
        },
        conferir: vi.fn(), ativa: () => true, agora: () => new Date('2026-12-10T15:00:00Z'),
        posse: async executar => executar(async () => true),
      };
      const laco = executarRotinaFinancialMensal(controle.signal, e => logs.push(e), d, { inicial: 1000, intervalo: 5000 });
      await vi.advanceTimersByTimeAsync(999);
      expect(voltas).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(voltas).toBe(1);
      expect(logs).toEqual(['falha']);
      await vi.advanceTimersByTimeAsync(5000);
      expect(voltas).toBe(2);
      controle.abort();
      await laco;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(voltas).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
