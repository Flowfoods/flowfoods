import { describe, expect, it } from 'vitest';
import { cortesClassicos, calcularMatriz, periodoAnterior, type LinhaEngenharia } from '@/lib/erp/cardapio-engenharia';

// Exemplo sintético em centavos, sem vínculo com o relatório operacional.
const cortes = { mixBp: 2500, contribuicao: 1000 };
const farol = { aBp: 2000, bBp: 2600, cBp: 3000, dBp: 3500 };
const linha = (id: string, unidades: number, margem: number, loja: string, setor: string): LinhaEngenharia => ({
  id, itemId: id, nome: 'Produto ' + id, rede: 'A', loja, vitrine: 'Principal', setor,
  subsetor: 'Casa', canal: 'IFOOD', dia: '2026-12-29', turno: 'Almoço', versaoFicha: 'v1', unidades,
  preco: margem + 600, custo: 500, taxa: 100, farol, base: 'ESTIMADA',
});
const linhas = [
  linha('a', 40, 1200, 'Norte', 'Lanches'), linha('b', 30, 700, 'Sul', 'Lanches'),
  linha('c', 20, 1600, 'Norte', 'Bebidas'), linha('d', 10, 500, 'Sul', 'Bebidas'),
];
const matriz = (dados = linhas) => calcularMatriz(dados, {}, cortes);

describe('Engenharia de cardápio · demonstração isolada', () => {
  it('quatro quadrantes com contribuição unitária, sem descontar a taxa duas vezes', () => {
    const m = matriz();
    expect(m.total).toBe(100);
    expect(m.pontos.map(p => [p.grupo, p.mixBp, p.contribuicao])).toEqual([
      ['Estrelas', 4000, 1200], ['Cavalos de batalha', 3000, 700],
      ['Quebra-cabeças', 2000, 1600], ['Abacaxis', 1000, 500],
    ]);
    expect(m.pontos[0].faixa).toBe('confortavel');
    expect(m.pontos[3].faixa).toBe('critico');
    expect(calcularMatriz(linhas, {}, { mixBp: 4000, contribuicao: 1200 }).pontos[0].grupo).toBe('Estrelas');
  });

  it('filtros combinados mudam o universo, destacar item preserva a régua', () => {
    const m = calcularMatriz(linhas, { loja: ['Norte', 'Sul'], setor: ['Bebidas'], canal: ['IFOOD'] }, cortes);
    expect(m.total).toBe(30);
    expect(m.pontos[0].mixBp).toBeCloseTo(20000 / 3);
    expect(calcularMatriz(linhas, { itemId: ['c'] }, cortes).pontos).toEqual(matriz().pontos);
    expect(calcularMatriz(linhas, { loja: ['Sul'], setor: ['Bebidas'], turno: ['Almoço'] }, cortes).total).toBe(10);
    expect(calcularMatriz(linhas, { canal: ['LOJA'] }, cortes).pontos).toEqual([]);
    expect(calcularMatriz(linhas, { ate: '2026-12-28' }, cortes).total).toBeNull();
  });

  it('mantém pendência por dado ausente, venda zero comprovada e contribuição negativa', () => {
    expect(matriz([]).total).toBeNull();
    const [a, b, c, d] = linhas;
    const m = matriz([{ ...a, custo: null }, { ...b, unidades: 0 }, { ...c, versaoFicha: null }, { ...d, preco: 0 }]);
    expect(m.pendentes).toHaveLength(3);
    expect(m.pontos[0]).toMatchObject({ contribuicao: -600, faixa: 'semDados', cmvBp: null });
    expect(matriz([{ ...a, unidades: 0 }]).total).toBe(0);
    expect(matriz([{ ...a, unidades: null }]).total).toBeNull();
    expect(matriz([{ ...a, taxa: null }]).total).toBeNull();
    expect(matriz([{ ...a, preco: null }]).total).toBeNull();
  });

  it('pondera versões diferentes sem confundir períodos ou duplicar uma venda', () => {
    const a = linhas[0];
    const outra = { ...a, id: 'outro-dia', dia: '2026-12-28', unidades: 10, versaoFicha: 'v2', custo: 1000 };
    expect(matriz([a, outra]).pontos[0]).toMatchObject({ unidades: 50, contribuicao: 1100 });
    expect(calcularMatriz([a, outra], { de: '2026-12-29' }, cortes).pontos[0].contribuicao).toBe(1200);
    expect(calcularMatriz([a, outra], { ate: '2026-12-28' }, cortes).pontos[0].contribuicao).toBe(700);
    expect(matriz([a, { ...outra, custo: null }]).pontos).toHaveLength(0);
    expect(matriz([a, { ...outra, base: 'REALIZADA' }]).pontos).toHaveLength(0);
    expect(() => matriz([a, a])).toThrow();
    expect(() => matriz([a, { ...outra, rede: 'B' }])).toThrow();
    expect(() => calcularMatriz(linhas, {}, { mixBp: 11000, contribuicao: 12 })).toThrow();
  });

  it('uma linha de quantidade zero não escolhe a base e o farol de uma venda', () => {
    const a = { ...linhas[0], base: 'REALIZADA' as const };
    const zero = { ...linhas[0], unidades: 0, id: 'vazio', farol: null };
    expect(matriz([zero, a])).toEqual(matriz([a, zero]));
    const b = { ...a, id: 'nova', farol: { dBp: 3500, cBp: 3000, bBp: 2600, aBp: 2000 } };
    expect(matriz([a, b]).pontos[0].faixa).toBe('confortavel');
  });

  it.each([
    ['futuro', ['2026-12-30']],
    ['igual', ['2026-12-29']],
    ['com um dia em comum', ['2026-12-29', '2026-12-28']],
    ['sobreposto mesmo sem venda no dia de início', ['2026-12-28', '2026-12-30']],
  ] as const)('recusa o período anterior %s antes de aplicar filtros', (_, dias) => {
    const anterior = dias.map((dia, i) => ({ ...linhas[i], dia }));
    const resultado = periodoAnterior(linhas, anterior, { de: '2026-12-29', ate: '2026-12-29' }, cortes);
    expect(resultado).toEqual({
      total: null, pontos: [], pendentes: [],
      aviso: 'O período anterior deve terminar antes do início do período atual.',
    });
  });

  it('compara períodos consecutivos fora de ordem na virada do ano e preserva a ausência de dados', () => {
    const atual = [{ ...linhas[0], dia: '2027-01-02' }, { ...linhas[1], dia: '2027-01-01' }];
    const anterior = [{ ...linhas[0], dia: '2026-12-31' }, { ...linhas[1], dia: '2026-12-30' }];
    const filtro = { dia: ['2027-01-01'], de: '2027-01-01', ate: '2027-01-02' };
    expect(periodoAnterior(atual, anterior, filtro, cortes).total).toBe(linhas[1].unidades);
    expect(periodoAnterior(atual, [], filtro, cortes)).toEqual({ total: null, pontos: [], pendentes: [] });
    expect(periodoAnterior([], anterior, filtro, cortes).total).toBeNull();
  });

  it('recusa comparar redes diferentes ou datas inválidas e conserva os dias equivalentes', () => {
    const passado = linhas.map(a => ({ ...a, dia: '2026-12-22' }));
    const recorte = { dia: ['2026-12-29'], de: '2026-12-29', ate: '2026-12-29' };
    expect(periodoAnterior(linhas, passado, recorte, cortes).total).toBe(100);
    expect(() => periodoAnterior(linhas, [{ ...passado[0], rede: 'B' }], recorte, cortes)).toThrow();
    expect(() => matriz([{ ...linhas[0], dia: '2026-02-31' }])).toThrow();
  });

  it('lacunas iguais nos dois períodos não comprovam vendas no dia ausente', () => {
    const atual = ['2026-12-29', '2026-12-31'].map((dia, i) => ({ ...linhas[i], dia }));
    const anterior = atual.map(l => ({ ...l, dia: l.dia.replace('-12-', '-10-') }));
    for (const filtro of [{}, { de: '2026-12-29', ate: '2026-12-31' }, { dia: ['2026-12-29', '2026-12-30'] }]) {
      expect(periodoAnterior(atual, anterior, filtro)).toEqual({
        pontos: [], pendentes: [], total: null, aviso: expect.stringMatching(/cobertura/i),
      });
    }
    // Selecionar expressamente dois dias avulsos dispensa o dia intermediário.
    expect(periodoAnterior(atual, anterior, { dia: atual.map(l => l.dia) }).total).toBe(70);
    const meio = { ...linhas[2], dia: '2026-12-30', unidades: 0 };
    const antes = { ...meio, dia: '2026-10-30' };
    expect(periodoAnterior([...atual, meio], [...anterior, antes], {}).total).toBe(70);
    expect(periodoAnterior([...atual, { ...meio, unidades: null }], [...anterior, antes], {}).total).toBeNull();
  });

  it('não encurta os limites do período quando as duas amostras têm as mesmas datas faltantes', () => {
    const anterior = linhas.map(l => ({ ...l, dia: '2026-12-22' }));
    for (const filtro of [{ de: '2026-12-28' }, { ate: '2026-12-30' }, { de: '2026-12-28', ate: '2026-12-30' }]) {
      expect(periodoAnterior(linhas, anterior, filtro)).toEqual({
        pontos: [], pendentes: [], total: null, aviso: expect.stringMatching(/cobertura/i),
      });
    }
  });
});

describe('Referências clássicas por população elegível', () => {
  it('pondera contribuição por unidade e recalcula só com filtros de população', () => {
    const pontos = calcularMatriz(linhas, {}).pontos;
    expect(cortesClassicos(pontos)).toEqual({ mixBp: 1750, contribuicao: 1060 });
    expect(calcularMatriz(linhas, { itemId: ['c'] }).pontos).toEqual(pontos);
    const norte = calcularMatriz(linhas, { loja: ['Norte'] }).pontos;
    expect(cortesClassicos(norte)).toEqual({ mixBp: 3500, contribuicao: 80000 / 60 });
    expect(cortesClassicos(calcularMatriz(linhas, { setor: ['Bebidas'] }).pontos)?.contribuicao).toBe(37000 / 30);
    expect(cortesClassicos([])).toBeNull();
    expect(cortesClassicos(calcularMatriz([...linhas, { ...linha('p', 999, 999, 'Norte', 'Bebidas'), taxa: null }], {}).pontos))
      .toEqual(cortesClassicos(pontos));
  });

  it('não arredonda a popularidade nem a contribuição para decidir o quadrante', () => {
    const amostra = [linha('a', 233, 1000, 'N', 'A'), linha('b', 766, 1000, 'N', 'A'), linha('c', 1, 1001, 'N', 'A')];
    const { pontos } = calcularMatriz(amostra, {});
    expect(pontos.map(p => p.grupo)).toEqual(['Abacaxis', 'Cavalos de batalha', 'Quebra-cabeças']);
    expect(cortesClassicos(pontos)).toEqual({ mixBp: 7000 / 3, contribuicao: 1000.001 });
    expect(calcularMatriz(amostra, {}, { mixBp: 2330, contribuicao: 1000 }).pontos[0].grupo).toBe('Estrelas');
  });

  it('reconcilia 1.000 unidades e 12 produtos da demonstração com taxa sintética', () => {
    const dados = [
      ['Cheddar Bacon', 128, 4088, 1480],
      ['X-Salada', 121, 4366, 1240],
      ['X-Bacon', 46, 4210, 1339],
      ['Duplo Smash', 93, 3797, 1150],
      ['Clássico', 106, 3690, 902],
      ['Frango crocante', 140, 3290, 1060],
      ['Veggie', 104, 2990, 1138],
      ['Especial', 34, 4000, 1060],
      ['Picanha', 68, 4980, 1590],
      ['Mini Burger', 31, 2390, 862],
      ['Suíno', 51, 2790, 878],
      ['Barbecue', 78, 3490, 1090],
    ] as const;
    const amostra = dados.map(([nome, n, preco, custo]) => ({
      ...linha(nome, n, 0, 'Norte', 'Lanches'), nome, preco, custo, taxa: Math.round(preco * 27 / 100),
    }));
    const { pontos, total } = calcularMatriz(amostra, {});
    expect(total).toBe(1000);
    expect(cortesClassicos(pontos)).toEqual({ mixBp: 7000 / 12, contribuicao: 1547.727 });
    expect(pontos[0]).toMatchObject({ grupo: 'Cavalos de batalha', contribuicao: 1504 });
    expect(pontos[1]).toMatchObject({ grupo: 'Estrelas', contribuicao: 1947, mixBp: 1210 });
  });

  it('recusa rastro com cobertura de dias, loja, vitrine, canal, turno ou base incompatível', () => {
    const atual = [linhas[0], { ...linhas[0], id: 'v2', dia: '2026-12-30' }];
    const anterior = atual.map((l, i) => ({ ...l, dia: '2026-11-' + (29 + i) }));
    for (const divergente of [
      anterior.slice(0, 1), ...[{ loja: 'Sul' }, { vitrine: 'Outra' }, { turno: 'Noite' },
        { canal: 'LOJA' as const }, { base: 'REALIZADA' as const },
      ].map(m => anterior.map(l => ({ ...l, ...m }))),
    ]) {
      const r = periodoAnterior(atual, divergente, {});
      expect(r.aviso).toBeTruthy();
      expect(r.pontos).toEqual([]);
    }
    expect(periodoAnterior(atual, anterior, {}).total).toBe(80);
    expect(periodoAnterior(atual, anterior, {
      dia: ['2026-12-29', '2026-12-30', '2026-12-31'], de: '2026-12-30', ate: '2026-12-30',
    }).total).toBe(40);
    const troca = linhas.map((l, i) => ({ ...l, dia: '2026-11-29', loja: linhas[3-i].loja }));
    expect(periodoAnterior(linhas, troca, {}).aviso).toBeTruthy();
    expect(periodoAnterior(linhas, troca, { itemId: ['a'] }).pontos).toEqual([]);
  });

  it('não deixa linhas sem venda esconderem diferenças de base nem dias trocados entre produtos', () => {
    const hoje = linhas[0], antes = { ...hoje, dia: '2026-11-29' };
    const complementar = { ...hoje, id: 'zero', base: 'REALIZADA' as const, unidades: 0 };
    const ontem = [{ ...antes, unidades: 0 }, { ...complementar, dia: antes.dia, unidades: 10 }];
    expect(periodoAnterior([hoje, complementar], ontem, {}).aviso).toBeTruthy();
    const outro = { ...hoje, id: 'b', itemId: 'b', dia: '2026-12-30' };
    expect(periodoAnterior([hoje, outro], [{ ...outro, dia: antes.dia }, { ...antes, dia: '2026-11-30' }], {}).aviso)
      .toBeTruthy();
    expect(periodoAnterior([hoje, complementar], [antes], {}).total).toBe(hoje.unidades);
  });
});
