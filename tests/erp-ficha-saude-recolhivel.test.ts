/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo): fechada, uma linha com pratos prontos e o resumo por
 * canal, nas mesmas contas das barras; os detalhes (barras, "o que falta" e os atalhos) continuam lá, iguais; a memória
 * do aparelho é por pessoa e as duas entradas (ERP e Barney) usam chaves distintas.
 */

import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FILTROS_DE_FICHA_PADRAO, queryDosFiltrosDeFicha } from '@/lib/erp/ficha-campos';
import type { SaudeDoCardapio } from '@/lib/erp/saude-do-cardapio';
import { PainelDeSaude } from '@/components/erp/telas/fichas/saude';
import { chaveDaSaude } from '@/components/erp/telas/fichas/saude-recolhivel';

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
const html = (s: SaudeDoCardapio = saude, pessoa = 'erp:pessoa-a') =>
  renderToStaticMarkup(createElement(PainelDeSaude, { saude: s, base: BASE, configuracaoHref: `${BASE}/canais`, pessoa }));
const amp = (u: string) => u.replace(/&/g, '&amp;');
const resumoDe = (h: string) => h.slice(h.indexOf('<summary'), h.indexOf('</summary>'));
const texto = (h: string) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

describe('Saúde do cardápio recolhível', () => {
  it('abre fechada: o resumo é uma linha com pratos prontos e cada canal, nas mesmas contas', () => {
    const h = html();
    expect(h).toMatch(/<details class="group">/);
    expect(h).not.toMatch(/<details[^>]*\sopen/);
    const resumo = texto(resumoDe(h));
    expect(resumo).toContain('Saúde do cardápio');
    expect(resumo).toContain('3 de 13 pratos prontos para decidir o preço');
    expect(resumo).toContain('Loja: 2 de 13 na meta, 1 acima');
    expect(resumo).toContain('Delivery: nenhum prato oferecido');
    // Sem dados não vira zero: sem nenhum prato na meta nem acima, o iFood diz quantos estão sem dados, não "0 de 5 na meta".
    expect(resumo).toContain('iFood: 5 sem dados');
    expect(resumo).not.toMatch(/\b0 (de \d+ na meta|acima|sem dados)/);
    expect(resumo).toContain('Ver detalhes');
    expect(resumo).toContain('Ocultar detalhes');
    // O título continua um h2, nomeando a região.
    expect(h).toMatch(/<section aria-labelledby="([^"]+)"[^>]*>[\s\S]*<h2 id="\1"/);
  });

  it('o resumo por canal aparece a partir de 1440 px (cabe numa linha); antes disso, o número principal com a frase inteira', () => {
    const resumo = resumoDe(html());
    expect(resumo).toMatch(/<span class="font-semibold tabular-nums text-texto">3 de 13<\/span> pratos prontos<span class="min-\[1440px\]:hidden"> para decidir o preço<\/span><span class="hidden min-\[1440px\]:inline">[\s\S]*Loja: 2 de 13 na meta/);
    // No celular, o resumo desce para a linha de baixo, inteiro (não espreme entre o título e o botão).
    expect(resumo).toMatch(/<div class="order-last min-w-0 basis-full[^"]*sm:order-none sm:flex-1 sm:basis-auto/);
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

  it('singular e cardápio vazio', () => {
    const um = { ...saude, pratos: 1, prontos: 0, custoIncompleto: 1, canais: [{ canal: 'LOJA' as const, ofertados: 1, dentro: 0, acima: 0, semCusto: 1, semMeta: 0, semPreco: 0 }] };
    expect(texto(resumoDe(html(um)))).toContain('0 de 1 prato pronto para decidir o preço');
    expect(html({ ...saude, pratos: 0, prontos: 0 })).toBe('');
  });

  it('memória do aparelho: uma chave por pessoa e por entrada', () => {
    expect(chaveDaSaude('erp:a')).not.toBe(chaveDaSaude('erp:b'));
    expect(chaveDaSaude('erp:a')).not.toBe(chaveDaSaude('barney:a'));
    const erp = readFileSync('src/app/erp/fichas/page.tsx', 'utf8');
    const barney = readFileSync('src/app/rodolfo/(painel)/erp/[slug]/fichas/page.tsx', 'utf8');
    expect(erp).toContain('pessoa={`erp:${ctx.sessao.userId}`}');
    expect(barney).toContain('pessoa={`barney:${ctx.sessao.userId}`}');
  });
});
