import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calcularMargem, compararMargem, type FonteMargem, type VendaMargem } from '@/lib/erp/cardapio-margem';
import { calcularMatriz, cortesClassicos, periodoAnterior, type LinhaEngenharia } from '@/lib/erp/cardapio-engenharia';
import { ContaMargem, DemonstracaoMargem } from '@/components/erp/telas/fichas/margem';
import { CadastroEngenharia, recortarFichasEngenharia } from '@/components/erp/telas/fichas/engenharia-cadastro';
import { ROTULO_REDE } from '@/lib/erp/visao';
import Parceiro from '@/app/erp/fichas/engenharia/page';
import Suporte from '@/app/rodolfo/(painel)/erp/[slug]/fichas/engenharia/page';

const acesso = vi.hoisted(() => ({
  negado: '', liberado: true, lerVisao: vi.fn(async () => ({ visao: { tipo: 'rede' } })),
}));
vi.mock('@/lib/erp/contexto', () => {
  const obter = async () => ({ cliente: {}, parceiro: { nome: 'Rede', slug: 'teste' } });
  const verificar = (_: unknown, permissao: string) => {
    if (acesso.negado === permissao) throw new Error('Negado ' + permissao);
  };
  return { exigirParceiroDaSessao: obter, exigirParceiro: obter, exigirPermissaoNaPagina: verificar,
    exigirPermissao: verificar, visaoDaRequisicao: acesso.lerVisao };
});
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: async () => acesso.liberado }));
vi.mock('@/components/erp/telas/fichas/engenharia-pagina', () => ({ PaginaEngenharia: vi.fn() }));

describe('C7 e V5 · proteção das duas rotas', () => {
  const props = { params: Promise.resolve({ slug: 'teste' }), searchParams: Promise.resolve({ analise: 'margem' }) };
  it.each(['fichas.ver', 'integracao.ver', 'precos.ver'])('impede consulta sem %s', async negado => {
    acesso.lerVisao.mockClear();
    acesso.negado = negado;
    await expect(Parceiro(props)).rejects.toThrow('Negado ' + negado);
    await expect(Suporte(props)).rejects.toThrow('Negado ' + negado);
    expect(acesso.lerVisao).not.toHaveBeenCalled();
  });
  it('preserva bloqueio por módulo e navegação do parceiro e suporte quando liberados', async () => {
    acesso.negado = '';
    acesso.liberado = false;
    acesso.lerVisao.mockClear();
    await expect(Parceiro(props)).rejects.toThrow('NEXT_REDIRECT');
    expect(acesso.lerVisao).not.toHaveBeenCalled();
    acesso.liberado = true;
    expect((await Parceiro(props)).props).toMatchObject({ base: '/erp/fichas', consulta: { analise: 'margem' } });
    expect((await Suporte(props)).props).toMatchObject({ base: '/rodolfo/erp/teste/fichas', consulta: { analise: 'margem' } });
  });
});

const periodo = { de: '2026-12-01', ate: '2026-12-30' };
const escopo = { parceiroId: 'teste', vitrines: ['A', 'B'], periodo };
const meta = { metaBp: 3200, atencaoBp: 3000, dependenciaBp: 6000 };
const item: VendaMargem = {
  nome: 'Produto A', produtoId: 'a', pedido: 'p', linha: 'a', dia: periodo.de, vitrine: 'A', situacao: 'CONCLUIDA',
  unidades: 3, bruto: 12000, loja: 1200, subsidio: 600, custo: 4500, taxas: 2700, taxasSemPromocao: 3000,
  campanha: { id: '1', nome: 'Campanha de laboratório' }, versaoFicha: 'v1',
};
const outra = { ...item, vitrine: 'B', campanha: { id: '2', nome: 'Fim de semana' }, loja: 1800, subsidio: 300, taxas: 2550 };
const sem = { ...item, linha: 'b', campanha: null, loja: 0, subsidio: 0, taxas: 3000 };
const fonte: FonteMargem = {
  ...escopo, origem: 'IFOOD_ORDER_EVENTS_FINANCIAL', cobertura: 'COMPLETA', conciliada: true, cupomCarrinho: 120, entrega: 450,
  vendas: [item, outra, sem, { ...item, linha: 'c', situacao: 'CANCELADA' }],
};
const resultado = () => calcularMargem(escopo, fonte, meta)!;

describe('V5 · mercadoria conciliada de laboratório', () => {
  it('não mistura meses com limites ou dias fora do formato ISO', () => {
    const br = { de: '01/12/2026', ate: '30/12/2026' };
    const venda = { ...item, dia: '2026-11-15' };
    expect(calcularMargem({ ...escopo, periodo: br }, { ...fonte, periodo: br, vendas: [venda] }, meta)).toBeNull();
    for (const dia of ['15/12/2026', '2026-12-15 ', '2026-11-30', '2026-12-31', '2026-12-00']) {
      expect(calcularMargem(escopo, { ...fonte, vendas: [{ ...item, dia }] }, meta)).toBeNull();
    }
    for (const dia of [periodo.de, periodo.ate]) {
      expect(calcularMargem(escopo, { ...fonte, vendas: [{ ...item, dia }] }, meta)?.unidades).toBe(3);
    }
  });

  it('recusa períodos de comparação não canônicos mesmo com a mesma duração', () => {
    const antes = { de: '2026-11-01', ate: '2026-11-30' };
    const anterior = { ...fonte, periodo: antes, vendas: [] };
    const comEspaco = { ...antes, ate: antes.ate + ' ' };
    expect(compararMargem(escopo, { ...anterior, periodo: comEspaco }, meta)).toBeNull();
    const atual = { ...periodo, ate: periodo.ate + ' ' };
    expect(compararMargem({ ...escopo, periodo: atual }, anterior, meta)).toBeNull();
  });

  it.each([[3500, 2], [3000, 3], [1000, 4], [6000, 0], [5000, 1]])(
    'mostra o mínimo real quando a referência já foi atingida, com taxas sem promoção de %i',
    (taxasSemPromocao, minimo) => {
      const venda = { ...item, unidades: 4, bruto: 10000, loja: 0, subsidio: 1000, custo: 4000, taxas: 1000, taxasSemPromocao };
      const produto = calcularMargem(escopo, { ...fonte, vendas: [venda] }, meta)!.produtos[0];
      expect(produto).toMatchObject({ contribuicao: 5000, minimo, extras: 0 });
      const detalhe = renderToStaticMarkup(createElement(ContaMargem, { produto }));
      expect(detalhe).toContain(minimo === 1 ? '1 unidade promocional' : minimo + ' unidades promocionais');
      expect(detalhe).toContain('Nenhuma unidade adicional');
    },
  );

  it('mostra deduções zeradas sem sinal negativo e preserva o sinal das demais', () => {
    const venda = { ...item, loja: 0, custo: 0, taxas: 0 };
    const produto = calcularMargem(escopo, { ...fonte, vendas: [outra] }, meta)!.produtos[0];
    expect(renderToStaticMarkup(createElement(ContaMargem, { produto }))).toMatch(/-R\$\s*18,00/);
    const semDeducoes = calcularMargem(escopo, { ...fonte, vendas: [venda] }, meta)!.produtos[0];
    const detalhe = renderToStaticMarkup(createElement(ContaMargem, { produto: semDeducoes }));
    expect(detalhe).not.toMatch(/-R\$\s*0,00/);
    expect(detalhe.match(/<dd>R\$\s*0,00<\/dd>/g)).toHaveLength(3);
  });

  it('reconcilia as parcelas sem duplicar o desconto ou abater subsídio, cupom geral ou frete', () => {
    const r = resultado();
    expect(r).toMatchObject({ receita: 33000, receitaCom: 21000, receitaSem: 12000, unidades: 9, unidadesCom: 6, unidadesSem: 3,
      bruto: 24000, loja: 3000, subsidio: 900, parteLoja: 12.5, parteIfood: 3.75, custo: 9000, taxas: 5250,
      contribuicao: 6750, referencia: 9000, extras: 2, faixa: 'Na meta', cupomCarrinho: 120, entrega: 450 });
    expect(r.participacaoCom).toBeCloseTo(63.63636);
    expect(r.dependencia).toBeCloseTo(66.66667);
    expect(r.altaDependencia).toBe(true);
    expect(r.parteDescontoLoja).toBeCloseTo(76.92308);
    expect(r.parteDescontoIfood).toBeCloseTo(23.07692);
    expect(r.margem).toBeCloseTo(32.142857);
    expect(r.cmvAntes).toBe(37.5);
    expect(r.cmvDepois).toBeCloseTo(42.857);
    expect(r.produtos[0].campanhas.map(c => [c.contribuicao, c.faixa])).toEqual([[3600, 'Na meta'], [3150, 'Atenção']]);
    expect(r.produtos[0].campanhas[1].extras).toBe(2);
  });
  it.each([null, { ...fonte, conciliada: false }, { ...fonte, cobertura: 'PARCIAL' as const },
    { ...fonte, vitrines: ['A'] }, { ...fonte, parceiroId: 'outra' }, { ...fonte, vendas: [item, item] },
    { ...fonte, vendas: [{ ...item, dia: '2026-12-31' }] }, { ...fonte, vendas: [{ ...item, subsidio: null }] },
    { ...fonte, vendas: [{ ...item, bruto: 100 }] }, { ...fonte, vendas: [{ ...item, campanha: null }] },
  ])('não aceita origem incompleta, identidade duplicada ou parcelas sem atribuição %#', f => {
    expect(calcularMargem(escopo, f, meta)).toBeNull();
  });
  it.each([{ taxas: null }, { custo: null }, { versaoFicha: null }])('mantém receita e suspende margem sem base %#', campo => {
    expect(calcularMargem(escopo, { ...fonte, vendas: [{ ...item, ...campo }] }, meta))
      .toMatchObject({ receita: 10800, contribuicao: null, margem: null, extras: null, faixa: 'Sem dados' });
  });
  it.each([8100, 9000])('não inventa equilíbrio com margem não positiva, custo %i', custo => {
    expect(calcularMargem(escopo, { ...fonte, vendas: [{ ...item, custo }] }, meta))
      .toMatchObject({ minimo: null, extras: null, faixa: 'Crítico' });
  });
  it('separa ausência, venda sem promoção e período completo sem vendas', () => {
    expect(calcularMargem(escopo, { ...fonte, vendas: [sem] }, meta)).toMatchObject({
      receita: 12000, receitaCom: 0, margem: null, extras: null, dependencia: 0,
    });
    expect(calcularMargem(escopo, { ...fonte, vendas: [] }, meta)).toMatchObject({
      unidades: 0, receita: 0, dependencia: null, margem: null, participacaoSem: null,
    });
    expect(calcularMargem(escopo, fonte, null)?.faixa).toBe('Sem dados');
    expect(() => calcularMargem(escopo, fonte, { metaBp: 3000, atencaoBp: 3000 })).toThrow();
  });
  it('exige mesma duração e recorte sem sobreposição', () => {
    const anterior = { ...fonte, periodo: { de: '2026-11-01', ate: '2026-11-30' }, vendas: [{ ...item, dia: '2026-11-02' }] };
    expect(compararMargem(escopo, anterior, meta)?.receita).toBe(10800);
    expect(compararMargem(escopo, fonte, meta)).toBeNull();
    expect(compararMargem(escopo, { ...anterior, vitrines: ['B'] }, meta)).toBeNull();
    expect(compararMargem(escopo, { ...anterior, periodo: { ...anterior.periodo, de: '2026-11-02' } }, meta)).toBeNull();
  });
  it('mantém a conta por produto coerente com cartões e campanhas', () => {
    const atual = resultado();
    const cards = renderToStaticMarkup(createElement(DemonstracaoMargem, { atual, anterior: null }));
    const detalhe = renderToStaticMarkup(createElement(ContaMargem, { produto: atual.produtos[0] }));
    for (const s of ['67,50', '32,1%', '30,00', '9,00', 'Na meta']) {
      expect(cards).toContain(s);
      expect(detalhe).toContain(s);
    }
    expect(cards).toContain('Alta dependência');
    expect(detalhe).toContain('Mantida a contribuição média por unidade em promoção');
    expect(detalhe).toContain('8 unidades promocionais, 2 a mais');
    expect(detalhe).toContain('Fim de semana');
    expect(detalhe).toContain('Campanha de laboratório');
  });
});

describe('C7 · cadastro da rede e simulação desacoplada', () => {
  const ficha = { id: 'f1', nome: 'Pão', foto: null, preco: 'R$ 4,00', custo: 'R$ 1,20', cmv: '30,0%',
    faixa: 'confortavel' as const, setor: { id: '1', nome: 'Alimentos' }, subsetor: { id: '2', nome: 'Assados' } };
  const fichas = [ficha, { ...ficha, id: 'f2', nome: 'Suco', setor: null, subsetor: null, cmv: null, faixa: 'semDados' as const }];
  it.each([true, false])('não cria classificação, faturamento ou margem na rota sem C10, margem = %s', margem => {
    const html = renderToStaticMarkup(createElement(CadastroEngenharia, { base: '/erp/fichas', fichas, margem,
      empresa: 'Loja de teste', recorte: { tipo: 'rede' }, periodo, parcial: false }));
    expect(html).toContain('Visão da rede');
    expect(html).toContain('Fichas internas da rede');
    expect(html).toContain('Período de vendas');
    expect(html).not.toMatch(/Rede Completa|Aguardando dados do iFood|Sem comparação confiável/);
    expect(html.match(/Vendas por item sem cobertura comprovada/g)).toHaveLength(1);
    expect(html.match(/C10/g)).toHaveLength(1);
    expect(html).toContain('iFood');
    expect(html).toContain('comparar períodos');
    expect(html.match(/role="note"/g)).toHaveLength(1);
    expect(html.match(/aria-hidden="true">—<\/(?:b|span)>/g)?.length).toBe(html.split('—').length - 1);
    expect(html).toContain('30,0%');
    expect(html).toContain('href="/erp/fichas/f1"');
    expect(html).toContain('Abrir ficha de Pão');
    expect(html).toContain('>Filtro</button>');
    expect(html).not.toMatch(/Dados ilustrativos|R\$\s?0,00|NaN|Infinity|eng-bolha/);
    if (margem) {
      expect(html.match(/<h3 /g)).toHaveLength(7);
      expect(html.match(/class="sr-only">Sem dados para comparar/g)).toHaveLength(7);
      expect(html).toContain('promoções');
      expect(html).not.toContain('eng-quadrante');
    } else {
      expect(html.match(/aria-label="Entender /g)).toHaveLength(4);
      expect(html).toContain('data-neutro="true"');
      expect(html.match(/class="eng-quadrante"/g)).toHaveLength(4);
      expect(html).toContain('Matriz de popularidade e contribuição sem produtos classificados');
      expect(html).not.toMatch(/eng-tick|eng-rastros|0 itens/);
    }
  });
  it('diferencia a visão selecionada da cobertura do cadastro e das vendas', () => {
    const html = renderToStaticMarkup(createElement(CadastroEngenharia, { base: '/erp/fichas', fichas: [], margem: false,
      empresa: 'Empresa de teste', recorte: { tipo: 'loja', lojaId: 'l1', nome: 'Unidade Centro' }, periodo, parcial: true }));
    expect(html).toContain('Unidade Centro');
    expect(html).toContain('Fichas internas da rede');
    expect(html).toContain('Consulta parcial dos primeiros 5.000 pratos');
    expect(html).toContain('Vendas por item sem cobertura comprovada');
    expect(html).not.toMatch(/1 de 4 vitrines|Rede Completa/);
    const homonima = renderToStaticMarkup(createElement(CadastroEngenharia, { base: '/erp/fichas', fichas: [], margem: true,
      empresa: 'Empresa de teste', recorte: { tipo: 'loja', lojaId: 'l2', nome: ROTULO_REDE }, periodo, parcial: false }));
    expect(homonima).toContain('Visão selecionada · Rede Completa');
    expect(homonima).not.toContain('Visão da rede');
  });
  it('filtra por termo, setor, subsetor e CMV da ficha', () => {
    const filtro = { periodo, setor: '1', subsetor: '2', faixa: 'confortavel' };
    expect(recortarFichasEngenharia(fichas, 'pao', filtro)).toEqual([ficha]);
    expect(recortarFichasEngenharia(fichas, 'Suco', filtro)).toEqual([]);
    expect(recortarFichasEngenharia(fichas, '', { ...filtro, faixa: 'semDados' })).toEqual([]);
  });
  it('ajusta a participação média sem mover a régua por item, ignora cancelamentos e isola custo incompleto', () => {
    const linhas: LinhaEngenharia[] = [[40, 1200], [30, 700], [20, 1600], [10, 500]].map(([unidades, contribuicao], i) => ({
      id: String(i), itemId: String(i), nome: 'Produto ' + i, rede: 'Rede', vitrine: i % 2 ? 'A' : 'B', loja: 'L',
      setor: i < 2 ? 'Bebidas' : 'Pratos', subsetor: 'Dia', turno: 'Almoço', dia: periodo.de, canal: 'IFOOD',
      versaoFicha: 'v1', unidades, preco: contribuicao + 500, custo: 400, taxa: 100, farol: null, base: 'REALIZADA',
    }));
    const vendas: LinhaEngenharia[] = [...linhas, { ...linhas[1], id: 'x', situacao: 'CANCELADA' },
      { ...linhas[0], id: 'y', itemId: 'y', fichaIncompleta: true }];
    const filtro = { popularidadeBp: 9000, itemId: ['0'] };
    const m = calcularMatriz(vendas, filtro);
    expect(m.total).toBe(100);
    expect(m.pendentes.map(p => p.itemId)).toEqual(['y']);
    expect(m.pontos.map(p => p.grupo)).toEqual(['Estrelas', 'Cavalos de batalha', 'Quebra-cabeças', 'Abacaxis']);
    expect(cortesClassicos(m.pontos, filtro.popularidadeBp)).toEqual({ mixBp: 2250, contribuicao: 1060 });
    expect(calcularMatriz(vendas, { setor: ['Bebidas'], vitrine: ['B'] }).total).toBe(40);
    expect(periodoAnterior(vendas, vendas.map(l => ({ ...l, dia: '2026-11-01' })), filtro).total).toBe(100);
    expect(() => calcularMatriz(vendas, { popularidadeBp: -1 })).toThrow();
  });
});
