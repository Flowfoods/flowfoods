import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { rotulosDasFontes } from '@/components/erp/telas/integracoes/formato-analytics';
import { VendasPorFonteDoPeriodo } from '@/components/erp/telas/integracoes/painel-fontes-periodo';
import type { DiaDeCoberturaAnalytics, PainelAnalytics, VendasDaFonteAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { resumirPainelAnalytics } from '@/lib/integracoes/ifood/painel-resumo';

type Recorte = Pick<PainelAnalytics, 'loja' | 'ambiente' | 'periodo' | 'fontes' | 'cobertura' | 'serie' | 'vendasPorFonteEDia'>;
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const datas = ['2026-12-31', '2027-01-01', '2027-01-02'];
const vazio = { concluidos: '0', cancelados: '0', gmvConcluido: '0' };
const primeiro = { concluidos: '10', cancelados: '3', gmvConcluido: '9007199254740992' };
const segundo = { concluidos: '5', cancelados: '2', gmvConcluido: '9' };
const parcial = { concluidos: '42', cancelados: '12', gmvConcluido: '17009' };

function painel(dias: [VendasDaFonteAnalytics, VendasDaFonteAnalytics | null][]): Recorte {
  const vendasPorFonteEDia: NonNullable<Recorte['vendasPorFonteEDia']> = {};
  const leituras: DiaDeCoberturaAnalytics[] = dias.map(([a, b], i) => {
    const dia = datas[i];
    vendasPorFonteEDia[dia] = { [A]: a, ...(b && { [B]: b }) };
    return {
      dia, completo: b !== null,
      fontes: [a, b].map((v, j) => ({
        chave: j === 0 ? A : B, estado: v === null ? 'ausente' : v === vazio ? 'vazio-oficial' : 'publicado',
        publicadaEm: v ? dia + 'T15:00:00.000Z' : null, revisaoPendente: i === 0 && j === 0,
      })),
    };
  });
  const completos = leituras.filter(d => d.completo).length;
  return {
    ambiente: 'PRODUCAO', loja: { id: 'loja-centro', nome: 'Centro' },
    periodo: { inicio: datas[0], fim: datas[dias.length - 1], ateOntem: '2027-01-02', fuso: 'America/Sao_Paulo' },
    fontes: [A, B, C].map(chave => ({
      chave, nome: chave === C ? 'Outra vitrine' : 'Cozinha', marca: null, selecionada: chave !== C, ativa: true, ambigua: false,
    })),
    cobertura: {
      completa: completos === dias.length, diasEsperados: dias.length, diasCompletos: completos,
      fontesSelecionadas: 2, paresEsperados: dias.length * 2, paresCobertos: dias.length + completos, dias: leituras,
    },
    serie: leituras.map(({ dia, completo }) => {
      const origem = { dia, salesChannel: 'IFOOD', deliveredBy: 'MERCHANT_DELIVERY', gmvSemEntrega: null };
      const linhas = Object.values(vendasPorFonteEDia[dia]).flatMap(v => v === vazio ? [] : [
        { ...origem, orderStatus: 'CONCLUDED', pedidos: v.concluidos, gmv: v.gmvConcluido },
        { ...origem, orderStatus: 'CANCELLED', pedidos: v.cancelados, gmv: '0' },
      ]);
      return { dia, completo, indicadores: resumirPainelAnalytics(linhas, completo).indicadores };
    }),
    vendasPorFonteEDia,
  };
}

const html = (p: Recorte) => renderToStaticMarkup(createElement(VendasPorFonteDoPeriodo, {
  painel: p, rotulos: rotulosDasFontes(p.fontes),
}));

function linha(h: string, n: number) {
  const linhas = h.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) ?? [];
  const daFonte = linhas.filter(l => l.includes('Cozinha · fonte ' + n + ' de 2'));
  expect(daFonte).toHaveLength(1);
  return daFonte[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

describe('Vendas por vitrine no período do ERP', () => {
  it('mantém homônimas distintas, soma centavos exatos e não lista a fonte fora do recorte', () => {
    const h = html(painel([[primeiro, vazio], [segundo, vazio]]));
    const a = linha(h, 1);
    expect(a).toContain('R$ 90.071.992.547.410,01');
    expect(a).toMatch(/\b15\b/);
    expect(a).toMatch(/\b5\b/);
    expect(a).toMatch(/revisão pendente/i);
    expect(linha(h, 2)).toContain('R$ 0,00');
    expect(h).not.toContain('Outra vitrine');
    for (const chave of [A, B, C]) expect(h).not.toContain(chave);
  });

  it('omite o parcial de quem perdeu um dia, preservando a vitrine completa', () => {
    const h = html(painel([[primeiro, parcial], [segundo, null]]));
    expect(linha(h, 1)).toContain('R$ 90.071.992.547.410,01');
    const b = linha(h, 2);
    expect(b).toMatch(/1\s*(?:de|\/)\s*2/);
    expect(b).not.toMatch(/R\$|\b42\b|\b12\b/);
  });

  it('mantém as contagens com GMV ausente sem mostrar zero nem a soma parcial', () => {
    const h = html(painel([[primeiro, vazio], [{ ...segundo, gmvConcluido: null }, vazio]]));
    const a = linha(h, 1);
    expect(a).toMatch(/\b15\b/);
    expect(a).toMatch(/\b5\b/);
    expect(a).not.toContain('R$');
  });

  it('abre cada competência uma vez para a mesma loja, sem filtro de merchant, inclusive na virada do ano', () => {
    const h = html(painel([[primeiro, vazio], [segundo, vazio], [vazio, vazio]]));
    const links = [...h.matchAll(/href="(\/erp\/integracoes\/financial\?[^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'));
    expect(links.sort()).toEqual([
      '/erp/integracoes/financial?loja=loja-centro&competencia=2026-12',
      '/erp/integracoes/financial?loja=loja-centro&competencia=2027-01',
    ]);
    expect(h).toContain('D-1');
  });

  it('não oferece a conferência financeira de produção no ambiente TEST', () => {
    const p = painel([[primeiro, vazio], [segundo, vazio]]);
    const h = html({ ...p, ambiente: 'TEST' });
    expect(h).not.toContain('/erp/integracoes/financial');
    expect(linha(h, 1)).toContain('R$ 90.071.992.547.410,01');
  });

  it('preserva a leitura diária e o vazio oficial em um só dia', () => {
    const h = html(painel([[segundo, vazio]]));
    expect(linha(h, 1)).toContain('R$ 0,09');
    expect(linha(h, 2)).toContain('R$ 0,00');
    expect(h).toContain('Vazio oficial publicado');
    expect(h).toContain('competencia=2026-12');
    expect(h).not.toContain('competencia=2027-01');
  });
});
