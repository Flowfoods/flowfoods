import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HistoricoDisponibilidade } from '@/lib/erp/grade-cardapio-campos';
import { HistoricoCapturas } from '@/components/erp/telas/fichas/historico-capturas';

const abrir = (historico?: HistoricoDisponibilidade) =>
  renderToStaticMarkup(createElement(HistoricoCapturas, { historico }));
const atual = { observadoEm: '2027-01-02T02:57:10.000Z', cobertura: 'itens' as const,
  total: 13, proprias: 2, herdadas: 3, pendentes: 1 };

describe('Histórico da vitrine em Disponibilidade', () => {
  it('não projeta períodos, zeros ou ranking com uma captura isolada', () => {
    for (const html of [abrir(), abrir({ capturas: [], limitado: false }), abrir({ capturas: [atual], limitado: false })]) {
      expect(html).toContain('Uma captura isolada');
      expect(html).not.toMatch(/<details|<dd|ranking|0 min/i);
    }
  });

  it('mostra hora de Brasília, fonte e cobertura por captura, mesmo com falha entre duas leituras', () => {
    const html = abrir({ limitado: true, capturas: [
      atual, { observadoEm: '2027-01-01T14:00:00.000Z', indisponivel: true },
      { ...atual, observadoEm: '2026-12-31T19:00:00.000Z', cobertura: 'itensEComplementos', proprias: 0 },
      { ...atual, observadoEm: '2026-12-30T19:00:00.000Z' },
      { ...atual, observadoEm: '2026-12-29T19:00:00.000Z' },
    ] });
    for (const texto of ['Histórico de capturas', 'iFood', 'Brasília', '01/01/2027, 23:57:10',
      'Somente itens', 'Itens e complementos', 'outras capturas', 'sem aplicar os filtros',
      'Pausa própria', 'Só restrição herdada', 'A confirmar']) expect(html).toContain(texto);
    expect(html.match(/<dd[^>]*>(\d+)/g)?.slice(0, 8).map(x => Number(x.split('>')[1]))).toEqual([13, 2, 3, 1, 13, 0, 3, 1]);
    const falha = html.split('2027-01-01T14:00:00.000Z')[1].split('</li>')[0];
    expect(falha).toContain('Dados indisponíveis');
    expect(falha).not.toContain('<dd');
    expect(html).not.toMatch(/<button|R\$|<a |0 min|reativar/i);
  });
});
