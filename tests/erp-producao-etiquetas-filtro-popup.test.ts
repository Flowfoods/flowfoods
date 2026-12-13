/**
 * FILTRO-POPUP (decisão 551) em Produção e Etiquetas: histórico da produção, indicadores e histórico de impressões. O diálogo
 * é montado aberto para conferir o GET sem navegador nem banco, no ERP e na operação aberta pelo Barney.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { atalhosDoHistorico, lerPeriodoDoHistorico } from '@/lib/erp/producao-equipe-campos';
import { FiltroDoPeriodo, resumoDosFiltrosDaProducao } from '@/components/erp/telas/producao/periodo';
import { TelaHistoricoDeImpressoes } from '@/components/erp/telas/etiquetas/historico';
import type { HistoricoDeImpressoes } from '@/lib/erp/etiquetas';

vi.mock('next/navigation', () => ({ usePathname: () => '/erp/producao', useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));
vi.mock('@/components/erp/ui/filtro-popup', () => ({
  BotaoFiltro: ({ id, children }: { id: string; children: ReactNode }) => createElement('dialog', { id, open: true }, children),
}));

const HOJE = '2026-12-12';

function separar(html: string, caminho: string) {
  const janelas = html.match(/<dialog\b[\s\S]*?<\/dialog>/g) ?? [];
  expect(janelas).toHaveLength(1);
  const popup = janelas[0]!;
  const fora = html.replace(popup, '');
  expect(popup).toContain('<form action="' + caminho + '"');
  expect(popup).toContain('data-rodape-do-dialogo');
  expect(popup).toContain('Aplicar filtros');
  expect(popup).not.toContain('type="date"');
  // Nada de filtro solto na página: nem select, nem data, nem o antigo "Filtrar".
  expect(fora).not.toMatch(/<select|<input|Aplicar filtros|>Filtrar</);
  return { popup, fora };
}

const valor = (popup: string, id: string) => new RegExp(`id="${id}"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*id="${id}"`).exec(popup)?.slice(1).find(Boolean);

describe('leitura do período: dd/mm/aaaa do pop-up e os links antigos', () => {
  it('aceita a data do campo do pop-up e marca o atalho quando as datas coincidem', () => {
    expect(lerPeriodoDoHistorico({ de: '06/12/2026', ate: '12/12/2026' }, HOJE)).toEqual({ de: '2026-12-06', ate: HOJE, atalho: '7', dias: 7, aviso: null });
    expect(lerPeriodoDoHistorico({ de: '01/12/2026', ate: '05/12/2026' }, HOJE)).toMatchObject({ de: '2026-12-01', ate: '2026-12-05', atalho: null, dias: 5 });
    expect(lerPeriodoDoHistorico({ de: '10/12/2026' }, HOJE)).toMatchObject({ de: '2026-12-10', ate: '2026-12-10', dias: 1 });
  });

  it('mantém o que os links antigos pediam: ?periodo= e aaaa-mm-dd', () => {
    expect(lerPeriodoDoHistorico({ periodo: '30' }, HOJE)).toMatchObject({ de: '2026-11-13', ate: HOJE, atalho: '30' });
    expect(lerPeriodoDoHistorico({ de: '2026-12-01', ate: '2026-12-05' }, HOJE)).toMatchObject({ de: '2026-12-01', ate: '2026-12-05', atalho: null });
  });

  it('data impossível ou vazia volta ao padrão; datas trocadas e futuro seguem as regras de antes', () => {
    expect(lerPeriodoDoHistorico({ de: '31/02/2026', ate: '05/03/2026' }, HOJE)).toMatchObject({ atalho: '7' });
    expect(lerPeriodoDoHistorico({ de: '', ate: '' }, HOJE)).toMatchObject({ atalho: '7' });
    expect(lerPeriodoDoHistorico({ de: '12/12/2026', ate: '01/12/2026' }, HOJE)).toMatchObject({ de: '2026-12-01', ate: HOJE, aviso: null });
    expect(lerPeriodoDoHistorico({ de: '10/12/2026', ate: '20/12/2026' }, HOJE)).toMatchObject({ ate: HOJE, aviso: 'Não há produção no futuro: o período vai até hoje.' });
  });

  it('os atalhos do pop-up preenchem as mesmas datas que ?periodo= daria', () => {
    for (const a of atalhosDoHistorico(HOJE)) {
      const p = lerPeriodoDoHistorico({ periodo: a.chave }, HOJE);
      expect([a.de, a.ate]).toEqual([p.de, p.ate]);
    }
    expect(atalhosDoHistorico(HOJE).map((a) => a.rotulo)).toEqual(['Hoje', '7 dias', '30 dias']);
  });
});

const pessoas = [
  { id: 'u-caio', nome: 'Caio' },
  { id: 'u-bia', nome: 'Bia' },
];
const fichas = [{ id: 'f-molho', nome: 'Molho da casa' }];

describe.each(['/erp/producao', '/rodolfo/erp/teste/producao'])('Produção em %s', (base) => {
  const historico = `${base}/historico/loja-1`;
  const indicadores = `${base}/indicadores/loja-1`;

  it('histórico: período, quem fez e pré-preparo no pop-up; fora, só o resumo', () => {
    const periodo = lerPeriodoDoHistorico({ periodo: '30' }, HOJE);
    const html = renderToStaticMarkup(createElement(FiltroDoPeriodo, { aqui: historico, periodo, hoje: HOJE, pessoa: 'u-bia', ficha: null, pessoas, fichas }));
    const { popup, fora } = separar(html, historico);
    expect(valor(popup, 'producao-historico-filtro-de')).toBe('13/11/2026');
    expect(valor(popup, 'producao-historico-filtro-ate')).toBe('12/12/2026');
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Bia<\/option>/);
    expect(popup).toContain('Molho da casa');
    expect(popup).toMatch(/aria-pressed="true"[^>]*>30 dias</);
    expect(popup).toContain(`href="${historico}"`);
    expect(fora).toContain('Quem fez: Bia · Pré-preparo: Todos');
  });

  it('histórico: a pessoa do link sem lote no período continua escolhida', () => {
    const periodo = lerPeriodoDoHistorico({}, HOJE);
    const html = renderToStaticMarkup(createElement(FiltroDoPeriodo, { aqui: historico, periodo, hoje: HOJE, pessoa: 'u-ana', ficha: 'f-velha', pessoas, fichas }));
    const { popup, fora } = separar(html, historico);
    expect(popup).toMatch(/<option value="u-ana" selected="">A pessoa escolhida<\/option>/);
    expect(popup).toMatch(/<option value="f-velha" selected="">O pré-preparo escolhido<\/option>/);
    expect(fora).toContain('Quem fez: a pessoa escolhida · Pré-preparo: o pré-preparo escolhido');
  });

  it('padrão de 7 dias sem pessoa nem ficha: sem Limpar', () => {
    const periodo = lerPeriodoDoHistorico({}, HOJE);
    const { popup } = separar(renderToStaticMarkup(createElement(FiltroDoPeriodo, { aqui: historico, periodo, hoje: HOJE, pessoas, fichas })), historico);
    expect(popup).not.toContain('>Limpar<');
    expect(popup).toMatch(/aria-pressed="true"[^>]*>7 dias</);
  });

  it('indicadores: só o período, sem pessoa e ficha, e o aviso fica fora do pop-up', () => {
    const periodo = lerPeriodoDoHistorico({ de: '2026-12-10', ate: '2026-12-20' }, HOJE);
    const html = renderToStaticMarkup(createElement(FiltroDoPeriodo, { aqui: indicadores, periodo, hoje: HOJE }));
    const { popup, fora } = separar(html, indicadores);
    expect(popup).not.toMatch(/name="pessoa"|name="ficha"/);
    expect(valor(popup, 'producao-indicadores-filtro-de')).toBe('10/12/2026');
    expect(popup).toContain(`href="${indicadores}"`);
    expect(fora).toContain('Não há produção no futuro');
    expect(fora).not.toContain('Quem fez:');
  });
});

function historicoDeImpressoes(mudar: Partial<HistoricoDeImpressoes> = {}): HistoricoDeImpressoes {
  const periodo = lerPeriodoDoHistorico({}, HOJE);
  return {
    loja: { id: 'loja-1', nome: 'Loja Centro' },
    hoje: HOJE,
    periodo,
    rotuloDoPeriodo: 'de 06/12 a 12/12/2026 (7 dias)',
    origem: null,
    pagina: 1,
    total: 0,
    linhas: [],
    totais: { pedidos: 0, etiquetas: 0, enviadas: 0, confirmadas: 0, esperandoConfirmacao: 0, falharam: 0, semResultado: 0 },
    ...mudar,
  } as unknown as HistoricoDeImpressoes;
}

describe.each(['/erp/etiquetas', '/rodolfo/erp/teste/etiquetas'])('Histórico de impressões em %s', (base) => {
  const aqui = `${base}/historico/loja-1`;

  it('período e origem no pop-up; a origem escolhida aparece fora dele', () => {
    const h = historicoDeImpressoes({ origem: 'aberta', periodo: lerPeriodoDoHistorico({ periodo: 'hoje' }, HOJE) });
    const { popup, fora } = separar(renderToStaticMarkup(createElement(TelaHistoricoDeImpressoes, { h, base })), aqui);
    expect(popup).toMatch(/<option value="aberta" selected="">Embalagens abertas<\/option>/);
    expect(valor(popup, 'impressoes-de')).toBe('12/12/2026');
    expect(popup).toMatch(/aria-pressed="true"[^>]*>Hoje</);
    expect(popup).toContain(`href="${aqui}"`);
    expect(fora).toContain('Origem: Embalagens abertas');
  });

  it('sem filtro: Tudo, sem Limpar, e o vazio explica sem pedir para tirar filtro', () => {
    const { popup, fora } = separar(renderToStaticMarkup(createElement(TelaHistoricoDeImpressoes, { h: historicoDeImpressoes(), base })), aqui);
    expect(popup).toMatch(/<option value="" selected="">Tudo<\/option>/);
    expect(popup).not.toContain('>Limpar<');
    expect(fora).toContain('Origem: Tudo');
    expect(fora).toContain('As impressões aparecem aqui a partir do primeiro pedido.');
  });

  it('a paginação leva o período digitado em dd/mm (já em aaaa-mm-dd) e a origem', () => {
    const periodo = lerPeriodoDoHistorico({ de: '01/12/2026', ate: '05/12/2026' }, HOJE);
    const linha = {
      id: 'imp-1',
      solicitadaEm: new Date('2026-12-02T13:00:00Z'),
      solicitadaPorNome: 'Ana',
      transporte: 'PAPEL',
      situacao: 'PREPARADA',
      copias: 1,
      resolucao: 203,
      confirmadaEm: null,
      confirmadaPorNome: null,
      erro: null,
      etiqueta: { id: 'et-1', nome: 'Molho da casa', codigo: 'A1B2', formato: '60x40', origem: 'LOTE', lote: 'L-1', quemFez: 'Ana' },
    };
    const h = historicoDeImpressoes({ periodo, origem: 'lote', total: 60, paginas: 3, pagina: 1, linhas: [linha] } as unknown as Partial<HistoricoDeImpressoes>);
    const { fora } = separar(renderToStaticMarkup(createElement(TelaHistoricoDeImpressoes, { h, base })), aqui);
    const links = [...fora.matchAll(/href="([^"]*pagina=2[^"]*)"/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));
    expect(links.length).toBeGreaterThan(0);
    const url = new URL(links[0]!, 'http://x');
    expect(url.pathname).toBe(aqui);
    expect(url.searchParams.get('de')).toBe('2026-12-01');
    expect(url.searchParams.get('ate')).toBe('2026-12-05');
    expect(url.searchParams.get('origem')).toBe('lote');
  });
});

describe('resumo dos filtros da produção', () => {
  it('nomeia o que vale e não inventa nome para id fora das opções', () => {
    expect(resumoDosFiltrosDaProducao({ pessoas, fichas })).toBe('Quem fez: Todas · Pré-preparo: Todos');
    expect(resumoDosFiltrosDaProducao({ pessoa: 'u-caio', ficha: 'f-molho', pessoas, fichas })).toBe('Quem fez: Caio · Pré-preparo: Molho da casa');
  });
});
