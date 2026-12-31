import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PreviaDePrecos } from '@/components/erp/telas/fichas/cardapio-preco';
import type { LinhaDePreco } from '@/lib/erp/cardapio-preco';

const oferta: LinhaDePreco = {
  id: 'a', nome: 'Sanduíche', loja: 'Loja A', vitrine: 'Vitrine 1', complemento: false,
  atual: 1800, sugerido: 1990, diferenca: 190, custo: 'R$ 5,90', meta: '30,0%',
  antes: { cmv: '32,8%', faixa: 'atencao', taxa: 'R$ 3,60', resultado: 'R$ 8,50' },
  depois: { cmv: '29,6%', faixa: 'confortavel', taxa: 'R$ 3,98', resultado: 'R$ 10,02' },
  pendencia: null, podeSimular: true,
};
const pendente: LinhaDePreco = {
  ...oferta, id: 'b', nome: 'Extra <molho>', complemento: true, vitrine: 'Vitrine 2',
  atual: null, sugerido: null, diferenca: null, custo: null, meta: null,
  antes: { cmv: null, faixa: 'semDados', taxa: null, resultado: null }, depois: null,
  pendencia: 'Confira a ficha.', podeSimular: false,
};
const abrir = (linhas: LinhaDePreco[], selecionadas: string[] = []) =>
  renderToStaticMarkup(createElement(PreviaDePrecos, {
    linhas, selecionadas, aoSelecionar: () => {}, aoSimular: () => {},
  })).replaceAll('\u00a0', ' ');
const simular = /<button\b[^>]*>Simular aprovação do rascunho<\/button>/;

describe('Prévia das ofertas por vitrine', () => {
  it('separa os dois preços, o farol, a taxa e o resultado por unidade sem ação de publicação', () => {
    const html = abrir([oferta, pendente], ['a']);
    for (const texto of [
      'Loja A', 'Vitrine 1', 'Vitrine 2', 'R$ 18,00', 'R$ 19,90', 'Aumento de R$ 1,90',
      'Custo físico R$ 5,90', 'Meta de CMV 30,0%', 'Atenção', 'Confortável', '32,8%', '29,6%',
      'Taxa do iFood', 'R$ 3,60', 'R$ 3,98', 'Resultado estimado', 'R$ 8,50', 'R$ 10,02',
      'Promoção não verificada', 'publicação no iFood está bloqueada', '1 oferta selecionada',
    ]) expect(html).toContain(texto);
    expect(html.match(simular)?.[0]).toMatch(/type="button"/);
    expect(html.match(simular)?.[0]).not.toMatch(/\sdisabled=/);
    expect(html).not.toMatch(/<form\b|type="submit"|href=/);
    expect(html).toMatch(/<input\b[^>]*\schecked=/);
  });

  it('não converte ausência de dados em zero nem oferece o complemento sem custo para aprovação', () => {
    const html = abrir([pendente]);
    expect(html).toContain('Complemento');
    expect(html).toContain('Extra &lt;molho&gt;');
    expect(html).toContain('Confira a ficha.');
    expect(html).toContain('Sem dados');
    expect(html).toContain('Sem sugestão');
    expect(html).not.toMatch(/R\$ 0,00|0,0%|Mesmo preço/);
    expect(html).toMatch(/<input\b[^>]*\sdisabled=/);
    expect(html.match(simular)?.[0]).toMatch(/\sdisabled=/);
  });

  it('exige seleção explícita e bloqueia o lote inteiro quando uma referência deixou de valer', () => {
    expect(abrir([oferta]).match(simular)?.[0]).toMatch(/\sdisabled=/);
    for (const selecionadas of [['a', 'fora'], ['a', 'a'], ['a', 'b']]) {
      const html = abrir([oferta, pendente], selecionadas);
      expect(html).toContain('Limpar seleção');
      expect(html.match(simular)?.[0]).toMatch(/\sdisabled=/);
    }
  });

  it('não monta controles para entrada vazia ou ambígua', () => {
    expect(abrir([])).toContain('Nenhuma oferta disponível');
    const repetidas = abrir([oferta, { ...oferta, loja: 'Loja B' }], ['a']);
    expect(repetidas).toContain('ofertas repetidas');
    expect(repetidas).not.toMatch(/<button\b|<input\b/);
  });

  it('mostra queda de preço, igualdade e taxa zero somente quando informadas', () => {
    const queda = abrir([{ ...oferta, atual: 2200, diferenca: -210 }]);
    expect(queda).toContain('Redução de R$ 2,10');
    const igual = abrir([{ ...oferta, atual: 1990, diferenca: 0, antes: { ...oferta.antes, taxa: 'R$ 0,00' } }]);
    expect(igual).toContain('Mesmo preço');
    expect(igual).toContain('R$ 0,00');
  });
});
