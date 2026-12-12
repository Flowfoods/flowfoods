/**
 * FILTRO-POPUP em Insumos (decisão 551; pedido INS-FILTROS-POPUP de Rodolfo em 12/12/2026).
 *
 * O botão Filtro é de cliente e só monta os campos com o pop-up aberto. Aqui o pop-up é trocado por uma caixa que mostra
 * os campos sempre, para conferir o formulário que o servidor manda para dentro dele; o botão de verdade é conferido à parte.
 */

import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { lerFiltros, type FiltrosDeInsumo } from '@/lib/erp/insumo-campos';
import { FiltrosDaLista } from '@/components/erp/telas/insumos/lista';

vi.mock('next/navigation', () => ({ usePathname: () => '/erp/insumos', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/components/erp/ui/filtro-popup', async (original) => ({
  ...(await original<typeof import('@/components/erp/ui/filtro-popup')>()),
  BotaoFiltro: ({ id, children }: { id: string; children: ReactNode }) => createElement('div', { 'data-pop-up': id }, children),
}));

const CATEGORIAS = [
  { id: 'cat-a', nome: 'Proteínas', ativa: true },
  { id: 'cat-b', nome: 'Antigas', ativa: false },
] as never;
const MARCAS = [{ marca: 'Ypê', n: 2 }];

const render = (sp: Record<string, string>, base = '/erp/insumos') =>
  renderToStaticMarkup(createElement(FiltrosDaLista, { base, filtros: lerFiltros(sp), categorias: CATEGORIAS, marcas: MARCAS }));

/** O trecho de um elemento pela abertura (`<form role="search"`), contando os aninhados de mesma tag até o fechamento. */
function blocoDe(h: string, abertura: string, tag = 'form'): string {
  const ini = h.indexOf(abertura);
  expect(ini, abertura).toBeGreaterThanOrEqual(0);
  const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'g');
  re.lastIndex = ini;
  let nivel = 0;
  for (let m = re.exec(h); m; m = re.exec(h)) {
    nivel += m[0].startsWith('</') ? -1 : 1;
    if (nivel === 0) return h.slice(ini, m.index + m[0].length);
  }
  throw new Error(`sem fechamento: ${abertura}`);
}

/** O que o navegador envia num GET: cada campo com nome, na ordem do formulário (select = a opção marcada; caixa só marcada). */
function envioDe(form: string, digitado: Record<string, string> = {}): URLSearchParams {
  const p = new URLSearchParams();
  for (const m of form.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>|<input\b([^>]*)>/g)) {
    const select = m[1] !== undefined;
    const attrs = select ? m[1] : m[3];
    const nome = /\bname="([^"]*)"/.exec(attrs)?.[1];
    if (!nome) continue;
    const tipo = /\btype="([^"]*)"/.exec(attrs)?.[1];
    if (select) {
      const marcada = /<option[^>]*selected=""[^>]*value="([^"]*)"|<option[^>]*value="([^"]*)"[^>]*selected=""/.exec(m[2]);
      const primeira = /<option[^>]*value="([^"]*)"/.exec(m[2]);
      p.append(nome, marcada?.[1] ?? marcada?.[2] ?? primeira?.[1] ?? '');
    } else if (tipo === 'checkbox') {
      if (/\bchecked=""/.test(attrs)) p.append(nome, /\bvalue="([^"]*)"/.exec(attrs)?.[1] ?? 'on');
    } else if (tipo !== 'submit') {
      p.append(nome, digitado[nome] ?? /\bvalue="([^"]*)"/.exec(attrs)?.[1] ?? '');
    }
  }
  return p;
}

const filtrosDe = (p: URLSearchParams): FiltrosDeInsumo => lerFiltros(Object.fromEntries(p));

const TODOS = { q: 'caixa', categoria: 'cat-a', conservacao: 'SECO', tipo: 'EMBALAGEM', situacao: 'todos', marca: 'Ypê', preco: 'sem', incompleto: '1', ordem: 'custo', dir: 'desc', por: '100', pagina: '3' };

describe('INS-FILTROS-POPUP: a página mostra só a busca e o botão; os filtros ficam no pop-up', () => {
  it('a busca fica à vista, sozinha: nenhum seletor nem caixa de marcar fora do pop-up', () => {
    const h = render(TODOS);
    const buscaForm = blocoDe(h, '<form role="search"');
    expect(buscaForm).toContain('action="/erp/insumos"');
    const campo = /<input\b([^>]*\bid="insumos-q"[^>]*)>/.exec(buscaForm)?.[1] ?? '';
    for (const a of ['name="q"', 'type="search"', 'value="caixa"']) expect(campo, a).toContain(a);
    expect(buscaForm).toMatch(/<button type="submit"[^>]*>Buscar<\/button>/);
    expect(buscaForm).not.toMatch(/<select|type="checkbox"/);
    // Fora do pop-up não sobra nenhum filtro nem o antigo "Filtros (n)".
    const foraDoPopup = h.replace(blocoDe(h, '<div data-pop-up="insumos-filtro"', 'div'), '');
    expect(foraDoPopup).not.toMatch(/<select|type="checkbox"|Filtros \(/);
  });

  it('buscar leva junto os filtros que estão valendo, a ordem e o tamanho da página; a página volta à primeira', () => {
    const buscaForm = blocoDe(render(TODOS), '<form role="search"');
    const depois = filtrosDe(envioDe(buscaForm, { q: 'guardanapo' }));
    expect(depois).toEqual({ ...lerFiltros(TODOS), q: 'guardanapo', pagina: 1 });
  });

  it('o pop-up traz, nesta ordem, os filtros pedidos com rótulo à vista e a ajuda do Cadastro incompleto', () => {
    const popup = blocoDe(render({}), '<div data-pop-up="insumos-filtro"', 'div');
    const ordem = ['categoria', 'conservacao', 'tipo', 'situacao', 'marca', 'preco', 'incompleto'].map((n) => popup.indexOf(`name="${n}"`));
    expect(ordem.every((i) => i > 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    for (const [id, rotulo] of [
      ['insumos-categoria', 'Categoria'],
      ['insumos-conservacao', 'Conservação'],
      ['insumos-tipo', 'Tipo'],
      ['insumos-situacao', 'Situação'],
      ['insumos-marca', 'Marca de referência'],
    ]) {
      const label = new RegExp(`<label for="${id}" class="([^"]*)">${rotulo}</label>`).exec(popup);
      expect(label, rotulo).not.toBeNull();
      expect(label![1], `${rotulo} à vista`).not.toContain('sr-only');
    }
    for (const padrao of ['Todas as categorias', 'Todas as conservações', 'Todos os tipos', 'Ativos', 'Todas as marcas', 'Só sem custo', 'Cadastro incompleto']) {
      expect(popup, padrao).toContain(`>${padrao}<`);
    }
    const incompleto = /<input\b([^>]*\bname="incompleto"[^>]*)>/.exec(popup)?.[1] ?? '';
    for (const attr of ['type="checkbox"', 'value="1"', 'aria-describedby="insumos-incompleto-ajuda"']) expect(incompleto, attr).toContain(attr);
    expect(popup).toMatch(/<p id="insumos-incompleto-ajuda"[^>]*>Cadastro incompleto: sem categoria/);
    expect(popup).not.toContain('role="search"');
  });

  it('aplicar no pop-up leva junto a busca, a ordem e o tamanho da página; a página volta à primeira', () => {
    const popupForm = blocoDe(blocoDe(render(TODOS), '<div data-pop-up="insumos-filtro"', 'div'), '<form');
    expect(popupForm).toContain('action="/erp/insumos"');
    expect(popupForm).toMatch(/<button type="submit"[^>]*>Aplicar filtros<\/button>/);
    // Do jeito que chegou (tudo marcado): o envio refaz exatamente o recorte, sem a página.
    expect(filtrosDe(envioDe(popupForm))).toEqual({ ...lerFiltros(TODOS), pagina: 1 });
  });

  it('ao reaplicar um link antigo, a marca continua selecionada mesmo com outra grafia de maiúsculas ou fora da lista', () => {
    for (const base of ['/erp/insumos', '/rodolfo/erp/casa-ficticia/insumos']) {
      for (const [marca, esperada] of [['ypê', 'Ypê'], ['Antiga', 'Antiga'], ['Ypê', 'Ypê']]) {
        const h = render({ marca, q: 'caixa' }, base);
        const popup = blocoDe(h, '<div data-pop-up="insumos-filtro"', 'div');
        const parametros = envioDe(blocoDe(popup, '<form'));
        expect(parametros.get('marca'), marca).toBe(esperada);
        expect(parametros.get('q')).toBe('caixa');
        expect(popup.match(/<option value="ypê"/gi)).toHaveLength(1);
      }
    }
  });

  it('Limpar só aparece com filtro do pop-up valendo e tira só os filtros dele: a busca, a ordem e o tamanho da página ficam', () => {
    for (const base of ['/erp/insumos', '/rodolfo/erp/casa-ficticia/insumos']) {
      const popup = blocoDe(render(TODOS, base), '<div data-pop-up="insumos-filtro"', 'div');
      expect(popup).toContain(`action="${base}"`);
      const link = /<a\b([^>]*)>Limpar<span class="sr-only"> os filtros<\/span><\/a>/.exec(popup)?.[1] ?? '';
      const href = /\bhref="([^"]*)"/.exec(link)?.[1];
      expect(href, base).toBeDefined();
      const url = new URL(href!.replaceAll('&amp;', '&'), 'http://local');
      expect(url.pathname).toBe(base);
      expect(url.searchParams.has('pagina')).toBe(false);
      expect(lerFiltros(Object.fromEntries(url.searchParams))).toEqual({
        ...lerFiltros({}),
        q: 'caixa',
        ordem: 'custo',
        direcao: 'desc',
        porPagina: 100,
      });
    }
    // Só a busca: nada do pop-up a limpar.
    expect(blocoDe(render({ q: 'caixa' }), '<div data-pop-up="insumos-filtro"', 'div')).not.toContain('Limpar');
    // A situação fora de "Ativos" já é filtro do pop-up.
    expect(blocoDe(render({ situacao: 'todos' }), '<div data-pop-up="insumos-filtro"', 'div')).toContain('Limpar');
  });
});

describe('INS-FILTROS-POPUP: o botão Filtro', () => {
  it('vermelho, escrito Filtro, abre um diálogo; fechado, os campos não estão na página', async () => {
    const { BotaoFiltro } = await vi.importActual<typeof import('@/components/erp/ui/filtro-popup')>('@/components/erp/ui/filtro-popup');
    const h = renderToStaticMarkup(createElement(BotaoFiltro, { id: 'x-filtro' } as { id: string; children: ReactNode }, createElement('select', { name: 'tipo' })));
    const botao = /<button([^>]*)>Filtro<\/button>/.exec(h);
    expect(botao).not.toBeNull();
    expect(botao![1]).toContain('type="button"');
    expect(botao![1]).toContain('aria-haspopup="dialog"');
    expect(botao![1]).toContain('aria-expanded="false"');
    expect(botao![1]).toContain('aria-controls="x-filtro"');
    // O vermelho do botão principal do ERP (variante primária), com a altura do kit (44 px no toque).
    expect(botao![1]).toContain('bg-acao');
    expect(botao![1]).toContain('min-h-11');
    expect(h).toMatch(/<dialog id="x-filtro"[^>]*><\/dialog>/);
    expect(h).not.toContain('<select');
  });
});
