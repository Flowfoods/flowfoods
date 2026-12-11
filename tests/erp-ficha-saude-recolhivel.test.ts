/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo; DECISOES 548): fechada, uma linha com pratos prontos e o
 * resumo de CADA canal com as mesmas três contas das barras (na meta, acima, sem dados), em qualquer largura; os detalhes
 * (barras, "o que falta" e os atalhos) continuam iguais; o aparelho lembra a escolha de cada pessoa num cookie que o
 * servidor lê, e ERP e Barney são pessoas distintas.
 */

import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FILTROS_DE_FICHA_PADRAO, queryDosFiltrosDeFicha } from '@/lib/erp/ficha-campos';
import type { SaudeDoCanal, SaudeDoCardapio } from '@/lib/erp/saude-do-cardapio';
import {
  COOKIE_SAUDE,
  PESSOAS_LEMBRADAS,
  lembrarSaude,
  pessoasComSaudeAberta,
  saudeAbertaPara,
} from '@/lib/erp/saude-preferencia';

const guardados: { nome: string; valor: string; opcoes: Record<string, unknown> }[] = [];
let cookieAtual: string | undefined;
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (nome: string) => (nome === COOKIE_SAUDE && cookieAtual !== undefined ? { name: nome, value: cookieAtual } : undefined),
    set: (nome: string, valor: string, opcoes: Record<string, unknown>) => {
      guardados.push({ nome, valor, opcoes });
    },
  }),
}));

const { PainelDeSaude, resumoDoCanal } = await import('@/components/erp/telas/fichas/saude');
const { acaoGuardarSaude } = await import('@/components/erp/telas/fichas/acoes-saude');

const BASE = '/erp/fichas';
const saude: SaudeDoCardapio = {
  pratos: 13,
  prontos: 3,
  custoIncompleto: 4,
  canais: [
    { canal: 'LOJA', ofertados: 13, dentro: 2, acima: 1, semCusto: 4, semMeta: 0, semPreco: 6 },
    { canal: 'DELIVERY_PROPRIO', ofertados: 0, dentro: 0, acima: 0, semCusto: 0, semMeta: 0, semPreco: 0 },
    { canal: 'IFOOD', ofertados: 5, dentro: 0, acima: 0, semCusto: 1, semMeta: 4, semPreco: 0 },
  ],
};
const html = (s: SaudeDoCardapio = saude, abertaInicial = false) =>
  renderToStaticMarkup(createElement(PainelDeSaude, { saude: s, base: BASE, configuracaoHref: `${BASE}/canais`, pessoa: 'erp:pessoa-a', abertaInicial }));
const amp = (u: string) => u.replace(/&/g, '&amp;');
const summaryDe = (h: string) => h.slice(h.indexOf('<summary'), h.indexOf('</summary>') + '</summary>'.length);
/** Texto como o leitor de tela junta: as tags somem SEM pôr espaço (espaço só o que está no próprio texto). */
const texto = (h: string) => h.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const canal = (c: Partial<SaudeDoCanal>): SaudeDoCanal => ({ canal: 'LOJA', ofertados: 0, dentro: 0, acima: 0, semCusto: 0, semMeta: 0, semPreco: 0, ...c });

describe('Saúde do cardápio recolhível', () => {
  it('abre fechada: a linha tem pratos prontos e cada canal com as três contas das barras', () => {
    const h = html();
    expect(h).toMatch(/<details class="group">/);
    expect(h).not.toMatch(/<details[^>]*\sopen/);
    const linha = texto(summaryDe(h));
    expect(linha).toBe(
      'Saúde do cardápio3 de 13 pratos prontos · Loja: 2 na meta, 1 acima, 10 sem dados · Delivery: nenhum prato oferecido · iFood: 5 sem dados' +
        'Ver detalhesOcultar detalhes',
    );
    // Sem dado não é zero: nenhuma conta zerada aparece, e os sem dados aparecem mesmo quando há prato na meta.
    expect(linha).not.toMatch(/(?<![\d.])0 (na meta|acima|sem dados)/);
  });

  it('o summary só tem título e texto, com estado e alvo para o leitor de tela', () => {
    const h = html();
    const summary = summaryDe(h);
    expect(summary).not.toMatch(/<(div|p|ul|ol|li|section)\b/);
    expect(summary).toMatch(/aria-expanded="false"/);
    const alvo = summary.match(/aria-controls="([^"]+)"/)?.[1];
    expect(alvo).toBeTruthy();
    expect(h).toContain(`id="${alvo}"`);
    // O título nomeia a região.
    const titulo = h.match(/<section aria-labelledby="([^"]+)"/)?.[1];
    expect(summary).toMatch(new RegExp(`<h2 id="${titulo}"[^>]*>Saúde do cardápio</h2>`));
    // Nenhum nó só de espaço entre o número e a frase (o Chromium o descarta do nome: "13pratos"). O HTML hidratável
    // separa nós de texto vizinhos com <!-- -->: o espaço tem de estar DENTRO do texto da frase.
    const hidratavel = summaryDe(renderToString(createElement(PainelDeSaude, { saude, base: BASE, configuracaoHref: `${BASE}/canais`, pessoa: 'erp:pessoa-a' })));
    expect(hidratavel).toMatch(/>3 de 13<\/span> pratos prontos</);
    expect(hidratavel).not.toMatch(/>\s+<!-- -->/);
  });

  it('chega aberta quando a pessoa deixou aberta neste aparelho', () => {
    const h = html(saude, true);
    expect(h).toMatch(/<details[^>]*\sopen=""/);
    expect(summaryDe(h)).toMatch(/aria-expanded="true"/);
  });

  it('o resumo do canal usa as três contas da barra, sem zeros, com milhar', () => {
    expect(resumoDoCanal(canal({ ofertados: 13, acima: 3, semPreco: 10 }))).toBe('Loja: 3 acima, 10 sem dados');
    expect(resumoDoCanal(canal({ ofertados: 13, dentro: 2, semCusto: 5, semMeta: 6 }))).toBe('Loja: 2 na meta, 11 sem dados');
    expect(resumoDoCanal(canal({ canal: 'DELIVERY_PROPRIO' }))).toBe('Delivery: nenhum prato oferecido');
    expect(resumoDoCanal(canal({ canal: 'IFOOD', ofertados: 1500, dentro: 1500 }))).toBe('iFood: 1.500 na meta');
    // As contas citadas somam os pratos oferecidos do canal: nada some do resumo.
    for (const [dentro, acima, semCusto, semMeta, semPreco] of [[0, 0, 1, 0, 0], [1, 0, 0, 0, 0], [0, 2, 0, 3, 4], [5, 6, 7, 8, 9]]) {
      const c = canal({ ofertados: dentro + acima + semCusto + semMeta + semPreco, dentro, acima, semCusto, semMeta, semPreco });
      const soma = [...resumoDoCanal(c).matchAll(/([\d.]+) (?:na meta|acima|sem dados)/g)].reduce((t, m) => t + Number(m[1].replace(/\./g, '')), 0);
      expect(soma).toBe(c.ofertados);
    }
  });

  it('os detalhes continuam iguais: barras, "o que falta" e os mesmos atalhos', () => {
    const h = html();
    const corpo = h.slice(h.indexOf('</summary>'));
    expect(texto(corpo)).toContain('13 pratos ativos · comparação do CMV com a meta, canal a canal');
    expect(corpo).toContain('role="img"');
    expect(texto(corpo)).toContain('Pratos prontos para decidir o preço');
    expect(texto(corpo)).toContain('Completar o custo de 4 pratos');
    expect(corpo).toContain(`href="${amp(`${BASE}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, incompleto: true })}`)}"`);
    expect(corpo).toContain(`href="${BASE}/canais"`);
    expect(corpo).toContain(`href="${amp(`${BASE}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, cmv: [{ canal: 'LOJA', status: 'semDados' }] })}`)}"`);
    expect(texto(corpo)).toContain('Ver os sem dados na Loja');
    expect(texto(corpo)).toContain('Ver os sem dados no iFood');
  });

  it('singular, milhar e cardápio vazio', () => {
    const um = { ...saude, pratos: 1, prontos: 0, custoIncompleto: 1, canais: [canal({ ofertados: 1, semCusto: 1 })] };
    expect(texto(summaryDe(html(um)))).toContain('0 de 1 prato pronto · Loja: 1 sem dados');
    const grande = { ...saude, pratos: 1234, prontos: 1200, canais: [canal({ ofertados: 1234, dentro: 1200, semPreco: 34 })] };
    expect(texto(summaryDe(html(grande)))).toContain('1.200 de 1.234 pratos prontos · Loja: 1.200 na meta, 34 sem dados');
    expect(html({ ...saude, pratos: 0, prontos: 0 })).toBe('');
  });
});

describe('Memória da Saúde no aparelho, por pessoa', () => {
  beforeEach(() => {
    guardados.length = 0;
    cookieAtual = undefined;
  });

  it('lê só quem deixou aberta, ignorando o que não é pessoa', () => {
    expect(pessoasComSaudeAberta(undefined)).toEqual([]);
    expect(pessoasComSaudeAberta('erp:a|lixo|barney:b|erp:a|erp:|x:y|erp:c;d')).toEqual(['erp:a', 'barney:b']);
    expect(saudeAbertaPara('erp:a|barney:b', 'erp:a')).toBe(true);
    // Mesmo id, outra entrada: outra pessoa.
    expect(saudeAbertaPara('erp:a', 'barney:a')).toBe(false);
    expect(saudeAbertaPara('erp:a', 'erp:b')).toBe(false);
  });

  it('abrir põe a pessoa na frente; fechar tira só ela; o aparelho lembra no máximo oito', () => {
    expect(lembrarSaude('erp:a|erp:b', 'erp:c', true)).toBe('erp:c|erp:a|erp:b');
    expect(lembrarSaude('erp:a|erp:b', 'erp:b', true)).toBe('erp:b|erp:a');
    expect(lembrarSaude('erp:a|erp:b', 'erp:a', false)).toBe('erp:b');
    expect(lembrarSaude('erp:a', 'erp:a', false)).toBe('');
    expect(lembrarSaude('erp:a', 'invalida', true)).toBe('erp:a');
    const cheio = Array.from({ length: PESSOAS_LEMBRADAS }, (_, i) => `erp:p${i}`).join('|');
    const depois = pessoasComSaudeAberta(lembrarSaude(cheio, 'barney:novo', true));
    expect(depois).toHaveLength(PESSOAS_LEMBRADAS);
    expect(depois[0]).toBe('barney:novo');
    expect(depois).not.toContain(`erp:p${PESSOAS_LEMBRADAS - 1}`);
  });

  it('a ação grava o cookie de preferência (um ano, só o servidor lê) e apaga quando ninguém deixou aberta', async () => {
    cookieAtual = 'barney:b';
    await acaoGuardarSaude('erp:a', true);
    expect(guardados).toHaveLength(1);
    expect(guardados[0]).toMatchObject({ nome: COOKIE_SAUDE, valor: 'erp:a|barney:b' });
    expect(guardados[0].opcoes).toMatchObject({ path: '/', sameSite: 'lax', httpOnly: true, maxAge: 60 * 60 * 24 * 365 });

    cookieAtual = 'erp:a';
    await acaoGuardarSaude('erp:a', false);
    expect(guardados[1]).toMatchObject({ nome: COOKIE_SAUDE, valor: '' });
    expect(guardados[1].opcoes).toMatchObject({ maxAge: 0 });

    // Pedido fora do formato não grava nada.
    await acaoGuardarSaude('qualquer coisa', true);
    await acaoGuardarSaude('erp:a', 'sim' as unknown as boolean);
    expect(guardados).toHaveLength(2);
  });
});
