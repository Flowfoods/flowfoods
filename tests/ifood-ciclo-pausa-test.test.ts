import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextoCiclo } from '@/lib/integracoes/ifood/ciclo-merchant-tipos';
import { executarCicloPausa } from '@/lib/integracoes/ifood/ciclo-pausa-test';

const origem: ContextoCiclo['origem'] = { ambiente: 'TEST', parceiroId: 'parceiro', appId: 'app', conexaoId: 'vinculo',
  lojaId: 'loja', marcaId: null, marcaAtiva: true, merchantId: 'ae0f840c-62e7-4ec6-aeaa-fd4bdddd350b' };
const proposta = { description: 'FlowFoods TEST 83346c93-94a6-47c3-a1bf-c602e9e14968',
  start: '2026-01-09T10:00:00Z', end: '2026-01-09T10:05:00Z' };
const backup = { tipo: 'PAUSA', proposta, idPausa: 'interrupt-001' };
const ativa = { ...proposta, id: backup.idPausa };
const outra = { ...ativa, id: 'externa', description: 'outra' };
const agora = Date.parse(proposta.start);
const resposta = (http: number | null, dados: unknown = null, sobreposicao = false) =>
  ({ ok: http !== null && http >= 200 && http < 300, http, dados, sobreposicao });

// O servidor em memória recebe apenas o caminho relativo. As respostas são independentes da persistência.
function ambiente() {
  const ordem: string[] = [];
  const gravacoes: unknown[] = [];
  const envios: typeof proposta[] = [];
  const estado = {
    lista: [] as typeof ativa[],
    conflito: resposta(409, null, true),
    criar: (p: typeof ativa) => resposta(201, p),
    remover: () => resposta(204),
    consultar: (lista: typeof ativa[], n: number) => resposta(200, n > 0 ? lista : []),
    status: (n: number) => resposta(200, n),
  };
  let consultas = 0;
  let nStatus = 0;
  const c: ContextoCiclo = {
    origem, backup: null, dia: null, conflito: false,
    async salvar(b) {
      gravacoes.push(structuredClone(b));
      ordem.push('salvar');
    },
    async chamar(metodo, caminho, corpo, conflito) {
      ordem.push(metodo + ' ' + caminho);
      if (metodo === 'GET' && caminho === '/status') return estado.status(++nStatus);
      if (metodo === 'GET' && caminho === '/interruptions') return estado.consultar(estado.lista, ++consultas);
      if (metodo === 'POST' && caminho === '/interruptions') {
        const p = corpo as typeof proposta;
        envios.push(p);
        if (conflito) return estado.conflito;
        const criada = { ...p, id: ativa.id };
        estado.lista = [criada];
        return estado.criar(criada);
      }
      if (metodo === 'DELETE' && caminho === '/interruptions/' + ativa.id) {
        estado.lista = [];
        return estado.remover();
      }
      throw new Error('chamada não esperada');
    },
  };
  const escritas = () => ordem.filter(s => /^(POST|PUT|DELETE)/.test(s));
  return { c, ordem, gravacoes, envios, estado, escritas };
}

beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(agora); });
afterEach(() => { vi.restoreAllMocks(); });

describe('M2 · uma pausa por solicitação', () => {
  it('grava antes de criar, guarda o ID, comprova o conflito e remove apenas a pausa identificada', async () => {
    const a = ambiente();
    a.c.conflito = true;
    expect(await executarCicloPausa(a.c)).toEqual({ situacao: 'CONFERIDO', motivo: null });
    const [p, segunda] = a.envios;
    expect(p).toEqual({ ...proposta, description: expect.stringMatching(/^FlowFoods TEST [a-f0-9-]{36}$/) });
    expect(segunda).toEqual({ description: p.description + ' conflito', start: p.start, end: '2026-01-09T10:04:00Z' });
    expect(a.gravacoes).toEqual([{ tipo: 'PAUSA', proposta: p }, { ...backup, proposta: p }]);
    expect(a.ordem).toEqual(['GET /interruptions', 'GET /status', 'salvar', 'POST /interruptions', 'salvar',
      'GET /interruptions', 'GET /status', 'GET /interruptions', 'POST /interruptions',
      'GET /interruptions', 'DELETE /interruptions/interrupt-001', 'GET /interruptions', 'GET /status']);
  });

  it('aceita ID isolado com GET completo em fuso equivalente e não ensaia conflito por padrão', async () => {
    const a = ambiente();
    a.estado.criar = p => resposta(201, { id: p.id });
    a.estado.consultar = lista => resposta(200, lista.map(p => ({ ...p, start: '2026-01-09T07:00:00-03:00' })));
    expect((await executarCicloPausa(a.c)).situacao).toBe('CONFERIDO');
    expect(a.escritas()).toEqual(['POST /interruptions', 'DELETE /interruptions/interrupt-001']);
    expect(a.ordem.filter(v => v === 'GET /status')).toHaveLength(3);
  });

  it.each(['pausa', 'leitura', 'status', 'backup', 'ambiente', 'dia'])('bloqueia antes do POST com falha em %s', async causa => {
    const a = ambiente();
    if (causa === 'pausa') a.estado.lista = [outra];
    if (causa === 'leitura') a.estado.consultar = () => resposta(200, { error: true });
    if (causa === 'status') a.estado.status = () => resposta(403);
    if (causa === 'backup') a.c.salvar = async () => { throw new Error(); };
    if (causa === 'ambiente') a.c.origem = { ...origem, ambiente: 'PRODUCAO' as 'TEST' };
    if (causa === 'dia') a.c.dia = 'SUNDAY';
    const resultado = await executarCicloPausa(a.c);
    expect(resultado.situacao).toBe('FALHOU');
    if (causa === 'pausa') expect(resultado.motivo).toBe('pausas-existentes');
    expect(a.escritas()).toEqual([]);
  });

  it.each([resposta(409), resposta(400), resposta(422)])(
    'não reconhece conflito por código genérico e ainda remove a própria pausa (%#)', async recusada => {
      const a = ambiente();
      a.c.conflito = true;
      a.estado.conflito = recusada;
      expect(await executarCicloPausa(a.c)).toEqual({ situacao: 'FALHOU', motivo: 'conflito-pausa-inconclusivo' });
      expect(a.escritas().at(-1)).toBe('DELETE /interruptions/interrupt-001');
      expect(a.estado.lista).toEqual([]);
    });

  it.each([201, 202, 500, null])('mantém a recuperação após conflito incerto (%s)', async http => {
    const a = ambiente();
    a.c.conflito = true;
    a.estado.conflito = resposta(http);
    expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
    expect(a.ordem.at(-1)).toBe('GET /interruptions');
    expect(a.escritas()).toEqual(['POST /interruptions', 'POST /interruptions']);
  });

  it('prioriza remoção após falha de status sem iniciar conflito', async () => {
    const a = ambiente();
    a.c.conflito = true;
    a.estado.status = n => { if (n === 2) throw new Error(); return resposta(200); };
    expect((await executarCicloPausa(a.c)).situacao).toBe('FALHOU');
    expect(a.escritas()).toEqual(['POST /interruptions', 'DELETE /interruptions/interrupt-001']);
    expect(a.ordem.at(-1)).toBe('GET /status');
  });

  it('nunca reenvia POST em timeout e só limpa se a pausa for exatamente a do marcador', async () => {
    const a = ambiente();
    a.estado.criar = () => { throw new Error(); };
    expect((await executarCicloPausa(a.c)).situacao).toBe('FALHOU');
    expect(a.gravacoes.at(-1)).toEqual({ ...backup, proposta: a.envios[0] });
    expect(a.escritas()).toEqual(['POST /interruptions', 'DELETE /interruptions/interrupt-001']);
  });

  it('não trata um 201 recusado pelo cliente como timeout, nem tenta apagar pelo marcador', async () => {
    const a = ambiente();
    a.estado.criar = p => ({ ...resposta(201, p), ok: false });
    expect(await executarCicloPausa(a.c)).toEqual({ situacao: 'RECUPERAR', motivo: 'pausa-divergente' });
    expect(a.ordem.at(-1)).toBe('POST /interruptions');
    expect(a.gravacoes).toHaveLength(1);
  });

  it('não interpreta lista ainda vazia após timeout como ausência definitiva', async () => {
    const a = ambiente();
    a.estado.criar = () => { a.estado.lista = []; return resposta(null); };
    expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
    expect(a.escritas()).toEqual(['POST /interruptions']);
  });

  it.each([200, 404, 500, null])('não comprova 204 por mera ausência da pausa após DELETE (%s)', async http => {
    const a = ambiente();
    a.estado.remover = () => resposta(http);
    expect((await executarCicloPausa(a.c)).situacao).toBe('FALHOU');
    expect(a.escritas()).toEqual(['POST /interruptions', 'DELETE /interruptions/interrupt-001']);
    expect(a.ordem.slice(-2)).toEqual(['GET /interruptions', 'GET /status']);
  });

  it('não encerra o ciclo se ainda há pausa após 204', async () => {
    const a = ambiente();
    a.estado.remover = () => { a.estado.lista = [outra]; return resposta(204); };
    expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
  });

  it.each([2, 3, 4])('interrompe ao divergir a lista na leitura %s', async leitura => {
    const a = ambiente();
    a.c.conflito = true;
    a.estado.consultar = (lista, n) => resposta(200, n === leitura ? [...lista, outra] : lista);
    expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
    expect(a.escritas()).toHaveLength(leitura === 4 ? 2 : 1);
    expect(a.escritas().every(v => v.startsWith('POST'))).toBe(true);
  });
});

describe('M2 · recuperação sem nova criação', () => {
  it.each([true, false])('reconhece o marcador e o intervalo em GET novo com ID gravado = %s', async idSalvo => {
    const a = ambiente();
    a.c.backup = idSalvo ? backup : { tipo: 'PAUSA', proposta };
    a.estado.lista = [ativa];
    expect((await executarCicloPausa(a.c)).situacao).toBe('CONFERIDO');
    expect(a.gravacoes).toEqual(idSalvo ? [] : [backup]);
    expect(a.escritas()).toEqual(['DELETE /interruptions/interrupt-001']);
    expect(a.ordem[0]).toBe('GET /interruptions');
  });

  it.each([
    [outra], [{ ...ativa, description: outra.description }], [{ ...ativa, id: 'outro' }],
    [{ ...ativa, id: '../alvo' }], [{ ...ativa, end: '2026-01-09T10:07:00Z' }],
    [{ ...ativa, merchantId: 'ae0f840c-62e7-4ec6-aeaa-fd4bdddd350c' }], [ativa, outra], [ativa, ativa],
  ])('não remove se o alvo for ambíguo ou divergente (%#)', async (...lista) => {
    const a = ambiente();
    a.c.backup = backup;
    a.estado.lista = lista;
    expect(await executarCicloPausa(a.c)).toEqual({ situacao: 'RECUPERAR', motivo: 'pausa-divergente' });
    expect(a.escritas()).toEqual([]);
  });

  it('só reconhece a expiração com GET vazio após o prazo', async () => {
    const a = ambiente();
    a.c.backup = { tipo: 'PAUSA', proposta };
    expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
    vi.mocked(Date.now).mockReturnValue(Date.parse(proposta.end));
    expect((await executarCicloPausa(a.c)).situacao).toBe('CONFERIDO');
    expect(a.ordem).toEqual(['GET /interruptions', 'GET /interruptions', 'GET /status']);
  });

  it.each([[-1, 1], [1, -1]])('uma leitura atravessando o fim (%i → %i ms) não solta a trava', async (antes, depois) => {
    const a = ambiente();
    a.c.backup = backup;
    const fim = Date.parse(proposta.end);
    vi.mocked(Date.now).mockReturnValue(fim + antes);
    a.estado.consultar = () => {
      vi.mocked(Date.now).mockReturnValue(fim + depois);
      return resposta(200, []);
    };
    expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
    expect(a.ordem).toEqual(['GET /interruptions']);
  });

  it.each([{}, { ...backup, idPausa: '../alvo' }, { ...backup, proposta: { ...proposta, description: 'qualquer' } },
    { ...backup, proposta: { ...proposta, end: '2026-01-09T10:09:00Z' } }])(
    'recusa backup inválido antes de qualquer chamada (%#)', async salvo => {
      const a = ambiente();
      a.c.backup = salvo;
      expect((await executarCicloPausa(a.c)).situacao).toBe('RECUPERAR');
      expect(a.ordem).toEqual([]);
    });
});
