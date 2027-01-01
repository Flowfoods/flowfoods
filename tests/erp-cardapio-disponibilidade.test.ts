import { describe, expect, it } from 'vitest';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { recortarGrade, semFiltros, type LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import {
  iniciarAgenda, simular, ranking, avisoAntes, instanteBrasilia, type Operador, type Acao, type Agenda,
} from '@/lib/erp/cardapio-disponibilidade';

const ctx: Operador = { parceiro: 'a', loja: 'l1', vitrine: 'v1', usuario: 'dono', alcance: ALCANCE_FLOWFOODS };
const inicio = Date.parse('2026-12-30T15:00:00-03:00');
const minuto = 60000, prazo = inicio + 60 * minuto, aviso = prazo - 10 * minuto;
const programar = (retorno = prazo) => ({ retorno, fuso: 'America/Sao_Paulo' as const, consentiu: true as const });
const amostra: LinhaGrade[] = ['Batata frita', 'Purê', 'Sanduíche', 'Batata extra'].map((nome, i) => ({
  chave: String(i), nome, categoriaId: '1', categoria: 'Pratos', contexto: 'Padrão',
  grupo: i === 3 ? 'Extras' : null, principal: i === 3 ? 'Sanduíche' : null,
  ficha: null, financeiro: null, pausas: [], pendente: false, descricao: null,
}));
const nova = (op = ctx) => iniciarAgenda(op, amostra, inicio);
const passo = (a: Agenda, agora: number, acao: Acao, op = ctx) => simular(a, op, agora, acao);
const pausar = (chaves = ['0'], agendar: ReturnType<typeof programar> | null = programar()) =>
  ({ tipo: 'PAUSAR' as const, pedido: agendar ? 'p1' : 'p2', motivo: 'Reposição', chaves, agendar });
const relogio = { tipo: 'RELOGIO' as const };
const pendente = () => passo(nova(), inicio, pausar());
const avisada = () => passo(pendente(), aviso, relogio);
const retorno = (a: Agenda, hora = prazo) => passo(a, hora, {
  ...relogio, provas: [{ avisoId: a.avisos.at(-1)?.id ?? '', chave: '0', ciclo: a.itens[0].ciclo, em: hora, continuaPausado: true, livre: true }],
});
const receber = (a: Agenda, resultado: 'ENTREGUE' | 'ACEITO' | 'EXPIRADO' | 'FALHA' | 'SEM_PERMISSAO') =>
  passo(a, aviso, { tipo: 'RECIBO', id: a.avisos[0].id, resultado });
const confirmarEntrega = (a: Agenda) =>
  passo(receber(a, 'ENTREGUE'), aviso + minuto, { tipo: 'CONFIRMAR', id: a.avisos[0].id });

describe('Disponibilidade em simulação sem transporte', () => {
  const bacon = ['Clássico', 'Duplo'].map((principal, i) => ({
    ...amostra[3], nome: 'Bacon', principal, chave: String(i),
  }));
  const agendarBacon = () => passo(iniciarAgenda(ctx, bacon, inicio), inicio, pausar(['0', '1']));

  it('distingue duas opções iguais ao avisar, confirmar, manter e consultar o histórico', () => {
    const a = passo(agendarBacon(), aviso, relogio);
    const [classico, duplo] = a.avisos;
    expect(classico.notificacao.titulo).toContain('Bacon · Clássico · Extras · Padrão · Pratos · Vitrine v1');
    expect(duplo.notificacao.titulo).toContain('Bacon · Duplo · Extras');
    expect(classico.push.title).not.toBe(duplo.push.title);
    for (const v of a.avisos) {
      expect(v.notificacao.titulo).toContain(v.push.title);
      expect(v.push.title + v.push.body).not.toMatch(/Bacon|Clássico|Duplo|Extras|dono/);
    }
    const b = confirmarEntrega(a);
    const c = passo(b, aviso + minuto, { tipo: 'MANTER', id: duplo.id });
    const d = passo(c, prazo, { ...relogio, provas: [{
      avisoId: classico.id, ciclo: classico.ciclo, chave: '0', em: prazo, continuaPausado: true, livre: true,
    }] });
    expect(d.itens.map(i => i.pausado)).toEqual([false, true]);
    expect(d.eventos.map(e => e.destino)).toEqual([
      a.itens[0].destino, a.itens[1].destino, a.itens[1].destino, a.itens[0].destino,
    ]);
    expect(new Set(ranking(d, prazo).map(i => i.destino)).size).toBe(2);
  });

  it('recusa o lote inteiro quando a identificação visível é ambígua ou incompleta', () => {
    const iguais = iniciarAgenda(ctx, [bacon[0], { ...bacon[1], principal: ' CLÁSSICO  ' }], inicio);
    expect(iguais.itens.every(i => i.impedimentos.includes('identificação insuficiente'))).toBe(true);
    expect(() => passo(iguais, inicio, pausar())).toThrow();
    const parcial = iniciarAgenda(ctx, [bacon[0], { ...bacon[1], principal: null }], inicio);
    expect(() => passo(parcial, inicio, pausar(['0', '1']))).toThrow();
    expect(parcial.eventos).toEqual([]);
  });

  it('preserva as duas pausas se só uma opção mudar de prato e os nomes coincidirem', () => {
    const a = passo(agendarBacon(), aviso, relogio);
    const b = passo(a, aviso + 1, { tipo: 'OBSERVAR', origem: ctx, capturadaEm: aviso + 1,
      linhas: [bacon[0], { ...bacon[1], principal: ' CLÁSSICO ' }] });
    for (const i of b.itens) {
      expect(i).toMatchObject({ pausado: true, revisar: true, retorno: prazo });
      expect(i.impedimentos).toContain('identificação insuficiente');
    }
    expect(() => passo(b, aviso + 2, { tipo: 'CONFIRMAR', id: a.avisos[0].id })).toThrow();
    expect(retorno(b).eventos).toEqual(a.eventos);
  });

  it('mantém o endereço da vitrine apenas na caixa interna', () => {
    const op = { ...ctx, vitrine: 'Praia Norte' };
    const a = passo(nova(op), inicio, pausar(), op);
    const [v] = passo(a, aviso, relogio, op).avisos;
    expect(v.notificacao.href).toBe('/erp/fichas/disponibilidade?vitrine=Praia%20Norte');
    expect(v.push.url).toBe('/erp/fichas/disponibilidade');
    expect(JSON.stringify(v.push)).not.toMatch(/Praia|Norte|Batata|dono/);
  });

  it('uma observação que troca o prato preserva o histórico e impede a decisão anterior', () => {
    const a = passo(agendarBacon(), aviso, relogio);
    const b = passo(a, aviso + 1, { tipo: 'OBSERVAR', origem: ctx, capturadaEm: aviso + 1,
      linhas: bacon.map(l => ({ ...l, pausas: ['opção'], principal: 'Outro prato' })) });
    expect(b.itens.every(i => i.pausado && i.revisar)).toBe(true);
    expect(() => passo(b, aviso + 2, { tipo: 'CONFIRMAR', id: a.avisos[0].id })).toThrow();
    expect(retorno(b).itens.every(i => i.pausado)).toBe(true);
    expect(b.eventos[0].destino).toContain('Clássico');
  });

  it('filtrar não seleciona e só as ocorrências pedidas mudam na vitrine autorizada', () => {
    const outra = nova({ ...ctx, vitrine: 'v2' }), original = nova();
    const busca = recortarGrade(amostra, { ...semFiltros, busca: 'batata' });
    expect(busca.linhas.map(l => l.chave)).toEqual(['0', '3']);
    const a = passo(original, inicio, pausar(['0', '3'], null));
    expect(a.itens.map(i => i.pausado)).toEqual([true, false, false, true]);
    expect(outra.itens.every(i => !i.pausado)).toBe(true);
    expect(original.eventos).toEqual([]);
    expect(a.eventos.map(e => e.motivo)).toEqual(['Reposição', 'Reposição']);
    const b = passo(a, prazo, { tipo: 'REATIVAR', pedido: 'v1', chaves: ['3'], motivo: 'Reposição concluída' });
    expect(b.itens.filter(i => i.pausado).map(i => i.chave)).toEqual(['0']);
    expect(b.avisos).toEqual([]);
    expect(b.remoto).toBe(false);
  });

  it('recusa lote vazio, misto, repetido, perda de permissão, fuso ou opt-in incorreto', () => {
    for (const chaves of [[], ['0', 'fora'], ['0', '0']]) expect(() => passo(nova(), inicio, pausar(chaves))).toThrow();
    for (const falha of [{ consentiu: false }, { fuso: '' }, { retorno: avisoAntes + inicio - 1 }, { retorno: NaN }]) {
      expect(() => passo(nova(), inicio, { ...pausar(), agendar: { ...programar(), ...falha } } as Acao)).toThrow();
    }
    for (const perda of [{ parceiro: 'b' }, { loja: 'l2' }, { vitrine: 'v2' }, { usuario: '' },
      { alcance: { ...ctx.alcance, nivel: 'PROPRIO', lojas: [] } }]) {
      expect(() => passo(pendente(), aviso, relogio, { ...ctx, ...perda } as Operador)).toThrow();
    }
    expect(() => passo(nova(), inicio, { ...pausar(), motivo: '  ' })).toThrow();
  });

  it('avisa em T−10 uma vez e só volta em T com entrega, confirmação e reconciliação', () => {
    expect(passo(pendente(), aviso - 1, relogio).avisos).toHaveLength(0);
    const a = avisada();
    expect(a.avisos).toHaveLength(1);
    expect(a.avisos[0]).toMatchObject({ destinatario: 'dono', criadoEm: aviso, caixa: true });
    expect(passo(a, aviso, relogio)).toEqual(a);
    const b = confirmarEntrega(a);
    expect(retorno(b, prazo - 1).itens[0].pausado).toBe(true);
    const final = retorno(b);
    expect(final.itens[0].pausado).toBe(false);
    expect(retorno(final)).toEqual(final);
    expect(final.eventos.map(e => e.tipo)).toEqual(['PAUSAR', 'REATIVAR']);
    expect(final.eventos[1].em - final.eventos[0].em).toBe(60 * minuto);
  });

  it.each(['SEM_PERMISSAO','ACEITO','EXPIRADO','FALHA'] as const)('mantém pausa e revisão sem prova de entrega · %s', resultado => {
    const semEntrega = receber(avisada(), resultado);
    expect(() => passo(semEntrega, aviso, { tipo: 'CONFIRMAR', id: semEntrega.avisos[0].id })).toThrow();
    const a = retorno(semEntrega);
    expect(a.itens[0]).toMatchObject({ pausado: true, revisar: true });
    expect(retorno(a)).toEqual(a);
  });

  it('estado incerto, impedimento, atraso, vínculo errado ou evidência vencida mantêm pausa', () => {
    const a = confirmarEntrega(avisada());
    expect(passo(a, prazo, relogio).itens[0].revisar).toBe(true);
    for (const x of [{ livre: false }, { ciclo: 999 }, { em: prazo - 1 }, { continuaPausado: false }]) {
      const provas = [{ avisoId: a.avisos[0].id, chave: '0', ciclo: a.itens[0].ciclo, em: prazo, continuaPausado: true, livre: true, ...x }];
      expect(passo(a, prazo, { ...relogio, provas }).itens[0].revisar).toBe(true);
    }
    expect(retorno(pendente()).itens[0].revisar).toBe(true);
    expect(retorno(a, prazo + minuto).itens[0].revisar).toBe(true);
    expect(() => passo(avisada(), prazo, { tipo: 'RECIBO', id: a.avisos[0].id, resultado: 'ENTREGUE' })).toThrow();
  });

  it('só o destinatário autorizado pode confirmar, adiar ou cancelar o retorno', () => {
    const a = receber(avisada(), 'ENTREGUE'), id = a.avisos[0].id;
    const confirmar = { tipo: 'CONFIRMAR' as const, id };
    expect(() => passo(a, aviso, confirmar, { ...ctx, usuario: 'outro' })).toThrow();
    const b = passo(a, aviso, confirmar);
    expect(b.itens[0].pausado).toBe(true);
    expect(retorno(b).itens[0].pausado).toBe(false);
    expect(passo(b, prazo, relogio).itens[0].revisar).toBe(true);
    const c = passo(a, aviso, { tipo: 'PRORROGAR', id, agendar: programar(prazo + 60 * minuto) });
    expect(retorno(c).itens[0].pausado).toBe(true);
    expect(passo(c, aviso + 60 * minuto, relogio).avisos).toHaveLength(2);
    expect(() => passo(c, aviso, confirmar)).toThrow();
    const d = passo(a, aviso, { tipo: 'MANTER', id });
    expect(retorno(d).itens[0]).toMatchObject({ pausado: true, retorno: null });
    expect(() => passo(d, aviso, confirmar)).toThrow();
  });

  it('nova pausa invalida o aviso anterior mesmo sem troca do produto', () => {
    const a = receber(avisada(), 'ENTREGUE');
    const b = passo(a, prazo - minuto, pausar(['0'], null));
    expect(() => passo(b, prazo - 1, { tipo: 'CONFIRMAR', id: a.avisos[0].id })).toThrow();
    expect(retorno(b).itens[0].pausado).toBe(true);
    expect(ranking(b, prazo)[0].frequencia).toBe(1);
  });

  it('não inventa início de pausa observada, não duplica observações nem altera bloqueios de grupo', () => {
    const linhas = structuredClone(amostra);
    linhas[0].pausas = ['item']; linhas[3].pausas = ['grupo'];
    const a = iniciarAgenda(ctx, linhas, inicio);
    const observar = { tipo: 'OBSERVAR' as const, origem: ctx, capturadaEm: inicio + minuto, linhas };
    const b = passo(a, inicio + minuto, observar);
    expect(b.eventos).toEqual(a.eventos);
    expect(ranking(b, prazo)).toEqual([expect.objectContaining({ chave: '0', parcial: true, minutos: 60, frequencia: 0 })]);
    expect(() => passo(b, aviso, { tipo: 'REATIVAR', pedido: 'v1', motivo: 'Tentar', chaves: ['3'] })).toThrow();
    const c = passo(b, aviso, { ...observar, capturadaEm: aviso, linhas: amostra });
    const d = passo(c, aviso + 1, { ...observar, capturadaEm: aviso + 1 });
    expect(ranking(d, prazo)[0].frequencia).toBe(1);
    expect(() => passo(d, inicio, observar)).toThrow();
  });

  it('não transfere a prova de outra vitrine', () => {
    const op = { ...ctx, vitrine: 'v2' };
    const b = passo(passo(nova(op), inicio, pausar(), op), aviso, relogio, op);
    const entregue = passo(b, aviso, { tipo: 'RECIBO', id: b.avisos[0].id, resultado: 'ENTREGUE' }, op);
    const c = passo(entregue, aviso, { tipo: 'CONFIRMAR', id: b.avisos[0].id }, op);
    const provas = [{ avisoId: avisada().avisos[0].id, chave: '0', em: prazo,
      ciclo: c.itens[0].ciclo, continuaPausado: true, livre: true }];
    expect(passo(c, prazo, { ...relogio, provas }, op).itens[0].revisar).toBe(true);
  });
  it('repetir a mesma ordem mantém o ciclo e o aviso', () => {
    const a = avisada();
    expect(passo(passo(a, aviso, pausar()), aviso, relogio)).toEqual(a);
    expect(() => passo(a, aviso, pausar(['1']))).toThrow();
  });
  it('uma captura tardia, incerta ou de outra loja não desfaz a pausa', () => {
    const a = avisada();
    const obs = { tipo: 'OBSERVAR' as const, origem: ctx, capturadaEm: aviso + 1, linhas: amostra };
    expect(() => passo(a, aviso + 1, { ...obs, origem: { ...ctx, loja: 'l2' } })).toThrow();
    expect(() => passo(a, aviso + 1, { ...obs, capturadaEm: inicio - 1 })).toThrow();
    const linhas = structuredClone(amostra);
    linhas[0].pendente = true;
    const b = passo(a, aviso + 1, { ...obs, linhas });
    expect(b.itens[0]).toMatchObject({ pausado: true, retorno: prazo, revisar: true });
    expect(b.eventos).toEqual(a.eventos);
  });
  it('entrega tardia não autoriza retorno automático', () => {
    const a = passo(pendente(), prazo - 1, relogio);
    const b = passo(a, prazo - 1, { tipo: 'RECIBO', id: a.avisos[0].id, resultado: 'ENTREGUE' });
    expect(() => passo(b, prazo - 1, { tipo: 'CONFIRMAR', id: a.avisos[0].id })).toThrow();
    expect(retorno(b).itens[0]).toMatchObject({ pausado: true, revisar: true });
  });

  it('aviso criado no horário também exige que a entrega preserve os dez minutos', () => {
    const a = avisada();
    const b = passo(a, prazo - 1, { tipo: 'RECIBO', id: a.avisos[0].id, resultado: 'ENTREGUE' });
    expect(() => passo(b, prazo - 1, { tipo: 'CONFIRMAR', id: a.avisos[0].id })).toThrow();
    expect(retorno(b).itens[0].revisar).toBe(true);
  });
  it('não aceita provas contraditórias com o mesmo id de aviso', () => {
    const a = confirmarEntrega(avisada());
    const provas = ['0', '3'].map(chave => ({ avisoId: a.avisos[0].id, chave, em: prazo,
      ciclo: a.itens[0].ciclo, continuaPausado: true, livre: true }));
    expect(passo(a, prazo, { ...relogio, provas }).itens[0].revisar).toBe(true);
  });
  it('duração acumulada conserva a lacuna da primeira observação', () => {
    const linhas = structuredClone(amostra);
    linhas[0].pausas = ['item'];
    const a = iniciarAgenda(ctx, linhas, inicio);
    const b = passo(a, inicio + minuto, { tipo: 'OBSERVAR', capturadaEm: inicio + minuto, origem: ctx, linhas: amostra });
    const c = passo(b, inicio + 2 * minuto, pausar());
    expect(ranking(c, prazo)[0].parcial).toBe(true);
  });
  it('reordenação do opt-in conserva o mesmo recibo', () => {
    const a = pendente();
    expect(passo(a, inicio, { ...pausar(), agendar: { fuso: 'America/Sao_Paulo', retorno: prazo, consentiu: true } })).toEqual(a);
  });

  it('silêncio mantém a pausa mesmo com entrega e prova de leitura válidas', () => {
    const a = avisada();
    expect(() => passo(a, aviso, { tipo: 'CONFIRMAR', id: a.avisos[0].id })).toThrow();
    expect(retorno(receber(a, 'ENTREGUE')).itens[0]).toMatchObject({ pausado: true, revisar: true });
    const falhou = receber(receber(a, 'ACEITO'), 'FALHA');
    expect(() => receber(falhou, 'ENTREGUE')).toThrow();
    expect(retorno(falhou).itens[0]).toMatchObject({ pausado: true, revisar: true });
  });

  it('limita o lote aos alvos e registra falha, preservação de prazo e sucesso sem cascata', () => {
    const a = pendente();
    const lote = { ...pausar(['0', '1', '3'], null), tipo: 'LOTE' as const, operacao: 'PAUSAR' as const, falhas: ['1'] };
    const b = passo(a, inicio + minuto, lote);
    expect(b.pedidos.at(-1)?.resultados.map(r => r.estado)).toEqual(['INALTERADO', 'FALHA', 'APLICADO']);
    expect(b.itens[0]).toEqual(a.itens[0]);
    expect(b.itens[1]).toEqual(a.itens[1]);
    expect(b.itens[2]).toEqual(a.itens[2]);
    expect(b.itens[3]).toMatchObject({ pausado: true, retorno: null, frequencia: 1 });
    expect(passo(b, b.relogio, { ...lote, chaves: ['1', '3', '0'] })).toEqual(b);
    expect(() => passo(b, b.relogio, { ...lote, falhas: [] })).toThrow();
    const c = passo(b, prazo, { ...lote, pedido: 'liberar', operacao: 'REATIVAR', falhas: ['0'] });
    expect(c.pedidos.at(-1)?.resultados.map(r => r.estado)).toEqual(['FALHA', 'INALTERADO', 'APLICADO']);
    expect(c.itens.map(i => i.pausado)).toEqual([true, false, false, false]);
    expect(ranking(c, prazo).map(r => [r.chave, r.minutos])).toEqual([['0', 60], ['3', 59]]);
    expect(c.eventos.map(e => [e.chave, e.tipo])).toEqual([['0', 'PAUSAR'], ['3', 'PAUSAR'], ['3', 'REATIVAR']]);
  });

  it('rejeita lote sem escopo inequívoco, com dependência, motivo vazio ou prazo impróprio', () => {
    const lote = { ...pausar(['0', '3']), tipo: 'LOTE' as const, operacao: 'PAUSAR' as const, falhas: [] as string[] };
    for (const pausas of [['grupo'], ['estoque'], ['item'], ['horário']]) {
      const a = iniciarAgenda(ctx, amostra.map(l => l.grupo ? { ...l, pausas } : l), inicio);
      expect(() => passo(a, inicio, lote)).toThrow();
      expect(a.pedidos).toEqual([]);
    }
    for (const invalido of [{ chaves: [] }, { chaves: ['0', '0'] }, { chaves: ['0', 'fora'] }, { falhas: ['1'] },
      { falhas: ['0', '0'] }, { motivo: '\u200b' }, { motivo: 'a'.repeat(201) }, { agendar: programar(inicio - 1) },
      { operacao: 'REATIVAR' as const }]) expect(() => passo(nova(), inicio, { ...lote, ...invalido })).toThrow();
  });

  it('interpreta data em Brasília, conserva UTC na virada e recusa datas inexistentes', () => {
    expect(instanteBrasilia('2026-12-31T23:52')).toBe(Date.parse('2027-01-01T02:52:00Z'));
    for (const data of ['', '2026-02-29T12:00', '2026-12-30T24:00', '2026-12-31T17:00Z']) {
      expect(() => instanteBrasilia(data)).toThrow();
    }
  });
});
