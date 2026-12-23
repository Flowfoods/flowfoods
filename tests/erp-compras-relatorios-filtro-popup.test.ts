/** Os quatro relatórios compartilham a busca e o diálogo nas árvores do parceiro e da administração. */
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { lerFiltrosDoRelatorio, queryDoRelatorio, somarDias } from '@/lib/erp/compras-relatorio-campos';
import { lerFiltrosDeFornecedores, lerFiltrosDePeriodos, queryDosPeriodos } from '@/lib/erp/compras-comparacao-campos';
import { FormularioDoRelatorio } from '@/components/erp/telas/compras/relatorio-filtros';
import { FormularioDosFornecedores, FormularioDosPeriodos } from '@/components/erp/telas/compras/comparacao-filtros';
import { BarraDeSaida } from '@/components/erp/telas/compras/relatorio-partes';
import { BarraDeSaidaDaComparacao } from '@/components/erp/telas/compras/comparacao-fornecedores';

// O botão real nasce fechado. Renderizar também seus filhos em separado permite verificar os dois GETs sem abrir navegador.
vi.mock('@/components/erp/ui/filtro-popup', async original => {
  const real = await original<typeof import('@/components/erp/ui/filtro-popup')>();
  return {
    BotaoFiltro: (props: { id: string; children: ReactNode }) =>
      createElement(Fragment, null, createElement(real.BotaoFiltro, props), createElement('aside', null, props.children)),
  };
});

const hoje = '2026-10-22';
const lojas = [{ id: 'l1', nome: 'Loja A', ativa: true }, { id: 'l2', nome: 'Loja B', ativa: false }];
const opcoes = {
  lojas,
  listaDeInsumos: [{ id: 'i1', nome: 'Farinha' }, { id: 'i2', nome: 'Farinha integral' }],
  fornecedores: [{ id: 'f1', nome: 'Fornecedor A' }],
  categorias: [{ id: 'c1', nome: 'Secos' }],
  insumosTruncados: false,
};
const telas = ['insumo', 'periodo', 'comparar-periodos', 'comparar-fornecedores'] as const;
type Tela = typeof telas[number];
type Params = Record<string, string | string[]>;
const volta = '/erp/compras/relatorios/comparar-periodos?loja=l1&loja=l2';
const recorte = {
  q: 'farinha', insumo: 'i1', fornecedor: 'f1', categoria: 'c1', loja: ['l1', 'l2'], base: 'emissao',
  de: '2026-08-01', ate: '2026-08-31', de2: '2026-09-01', ate2: '2026-09-30', medida: 'item',
  agrupar: 'dia', situacao: 'canceladas', ver: 'linhas', por: '25', pagina: '3', volta,
};

function render(tela: Tela, sp: Params, base = '/erp/compras/relatorios', dados = opcoes) {
  const caminho = base + '/' + tela;
  const props = { caminho, hoje, opcoes: dados };
  const componente = tela === 'comparar-periodos'
    ? createElement(FormularioDosPeriodos, { ...props, f: lerFiltrosDePeriodos(sp, hoje) })
    : tela === 'comparar-fornecedores'
      ? createElement(FormularioDosFornecedores, { ...props, f: lerFiltrosDeFornecedores(sp, hoje) })
      : createElement(FormularioDoRelatorio, { ...props, modo: tela, f: lerFiltrosDoRelatorio(sp, hoje, tela === 'insumo' ? { de: somarDias(hoje, -89) } : {}) });
  const html = renderToStaticMarkup(componente).replaceAll('&amp;', '&');
  const popup = html.match(/<aside>([\s\S]*?)<\/aside>/)?.[1] ?? '';
  const fora = html.replace(/<aside>[\s\S]*?<\/aside>/, '');
  return { caminho, fora, popup };
}

/** Pares do GET, sem colapsar lojas repetidas. No select vale a opção marcada, ou a primeira. */
function envio(html: string) {
  const pares = new URLSearchParams();
  for (const [, entrada, select, itens] of html.matchAll(/<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const campo = entrada ?? select;
    const nome = campo.match(/\bname="([^"]+)"/)?.[1];
    if (!nome || (campo.includes('type="checkbox"') && !campo.includes('checked=""'))) continue;
    const opcoes = itens?.match(/<option\b[^>]*>/g) ?? [];
    const valor = entrada ?? opcoes.find(o => o.includes('selected=""')) ?? opcoes[0];
    pares.append(nome, valor?.match(/\bvalue="([^"]*)"/)?.[1] ?? '');
  }
  return pares;
}

const endereco = (html: string, texto: string) => {
  const link = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].find(m => m[2].startsWith(texto));
  expect(link, texto).toBeDefined();
  return new URL(link![1], 'https://erp.invalid');
};

it('a marcação da loja vem antes de cem lojas antigas fora do acesso', () => {
  const antigas = Array.from({ length: 100 }, (_, i) => 'antiga' + i);
  const { popup } = render('periodo', { loja: antigas });
  // Sem troca explícita o filtro inválido permanece restrito. Marcar uma loja precisa recuperá-lo mesmo no limite da URL.
  expect(envio(popup).getAll('loja')).toEqual(antigas);
  const selecionada = popup.replace(/<input\b(?=[^>]*type="checkbox")(?=[^>]*name="loja")(?=[^>]*value="l2")/, '<input checked=""');
  const loja = envio(selecionada).getAll('loja');
  expect(lerFiltrosDoRelatorio({ loja }, hoje).lojaIds.filter(id => lojas.some(l => l.id === id))).toEqual(['l2']);
});

describe.each(telas)('Compras · %s', tela => {
  it.each(['/erp/compras/relatorios', '/rodolfo/erp/redeqa/compras/relatorios'])('mantém só busca e Filtro em %s', base => {
    const { caminho, fora, popup } = render(tela, {}, base);
    expect(fora.match(/>Filtro<\/button>/g)).toHaveLength(1);
    expect(fora).toContain('aria-haspopup="dialog"');
    expect(fora).toContain('aria-expanded="false"');
    expect(fora).toContain('bg-acao');
    expect(fora).toContain('type="search"');
    expect(fora).toContain('>Buscar</button>');
    expect(fora).not.toMatch(/<select|type="checkbox"|Atalhos de|Aplicar filtros|Filtros \(/);
    for (const trecho of [fora, popup]) expect(trecho).toContain('action="' + caminho + '"');
    expect(popup).toContain('data-rodape-do-dialogo');
    expect(popup).toContain('>Aplicar filtros</button>');
    expect(popup).toContain('aria-label="Atalhos de');
    expect(popup).not.toMatch(/type="search"|>Limpar</);
  });

  it('trocar o nome substitui o insumo exato e conserva o restante da consulta', () => {
    const { fora, popup } = render(tela, recorte);
    const busca = envio(fora);
    expect(busca.getAll('q')).toEqual(['farinha']);
    expect(busca.has('insumo')).toBe(false);
    const aplicar = envio(popup);
    expect(aplicar.getAll('q')).toEqual(['farinha']);
    expect(aplicar.getAll('insumo')).toEqual(['i1']);
    for (const p of [aplicar, busca]) {
      expect(p.getAll('loja')).toEqual(['l1', 'l2']);
      expect(p.getAll('fornecedor')).toEqual(['f1']);
      expect(p.getAll('categoria')).toEqual(['c1']);
      expect(p.get('base')).toBe('emissao');
      expect(p.get('por')).toBe('25');
      expect(p.has('pagina')).toBe(false);
      expect(p.get('volta')).toBe(volta);
      const sp = Object.fromEntries(p);
      expect(lerFiltrosDoRelatorio(sp, hoje)).toMatchObject({ de: recorte.de, ate: recorte.ate });
      if (tela === 'comparar-periodos') {
        expect(lerFiltrosDePeriodos(sp, hoje)).toMatchObject({ deB: recorte.de2, ateB: recorte.ate2, medida: 'item' });
      } else if (tela !== 'comparar-fornecedores') {
        expect(sp).toMatchObject({ agrupar: 'dia', situacao: 'canceladas', ver: 'linhas' });
      }
    }
    const limpar = endereco(popup, 'Limpar');
    expect(limpar.pathname).toBe('/erp/compras/relatorios/' + tela);
    expect([...limpar.searchParams.keys()].sort()).toEqual(tela === 'periodo' || tela === 'insumo' ? ['por', 'q', 'ver', 'volta'] : ['por', 'q', 'volta']);
    expect(limpar.searchParams.get('q')).toBe('farinha');
    expect(limpar.searchParams.get('volta')).toBe(volta);
  });

  it('preserva a rede nos formulários e ao limpar, e uma loja específica mesmo sem seletor', () => {
    const rede = render(tela, { rede: '1', base: 'emissao' });
    for (const p of [envio(rede.fora), envio(rede.popup), endereco(rede.popup, 'Limpar').searchParams]) {
      expect(p.getAll('rede')).toEqual(['1']);
      expect(p.has('loja')).toBe(false);
    }
    const uma = render(tela, { loja: 'l1', insumo: 'ausente' }, undefined, { ...opcoes, lojas: lojas.slice(0, 1) });
    expect(envio(uma.popup).getAll('loja')).toEqual(['l1']);
    expect(envio(uma.popup).get('insumo')).toBe('ausente');
    expect(uma.popup).not.toContain('Loja B');
  });

  it('atalhos só editam o formulário e a saída mantém o recorte aplicado sem a página', () => {
    const { caminho, popup } = render(tela, recorte);
    const periodos = tela === 'comparar-periodos';
    const rotulo = periodos ? '7 dias × 7 dias antes' : 'Hoje';
    const atalhos = [...popup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].filter(m => m[2] === rotulo);
    expect(atalhos, rotulo).toHaveLength(1);
    expect(atalhos[0][1]).toContain('type="button"');
    expect(atalhos[0][1]).toContain('aria-pressed="false"');
    expect(atalhos[0][1]).not.toMatch(/\b(href|formaction)=/);
    expect([...popup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map(m => m[1])).not.toContain(rotulo);
    const formulario = envio(popup);
    expect(formulario.getAll('loja')).toEqual(recorte.loja);
    expect(formulario.get('volta')).toBe(volta);
    expect(formulario.has('pagina')).toBe(false);
    expect([formulario.get('de'), formulario.get('ate')]).toEqual(['01/08/2026', '31/08/2026']);
    if (periodos) expect([formulario.get('de2'), formulario.get('ate2')]).toEqual(['01/09/2026', '30/09/2026']);
    const exportar = '/erp/compras/relatorios/' + (tela.startsWith('comparar-') ? 'comparar' : 'periodo') + '/exportar';
    const saida = tela === 'insumo' || tela === 'periodo'
      ? createElement(BarraDeSaida, { exportar, imprimir: caminho, f: lerFiltrosDoRelatorio(recorte, hoje), modo: tela })
      : createElement(BarraDeSaidaDaComparacao, {
        exportar, imprimir: caminho, tela: periodos ? 'periodos' : 'fornecedores',
        query: periodos ? queryDosPeriodos(lerFiltrosDePeriodos(recorte, hoje), {}, { semPagina: true })
          : queryDoRelatorio(lerFiltrosDeFornecedores(recorte, hoje), {}, { semPagina: true }),
      });
    const html = renderToStaticMarkup(saida).replaceAll('&amp;', '&');
    const planilha = endereco(html, 'Planilha');
    const impressao = endereco(html, 'Imprimir');
    expect(planilha.pathname).toBe(exportar);
    expect(impressao.pathname).toBe(caminho);
    expect(impressao.searchParams.get('imprimir')).toBe('1');
    for (const p of [planilha.searchParams, impressao.searchParams]) {
      expect(p.getAll('loja')).toEqual(recorte.loja);
      expect(p.get('volta')).toBe(volta);
      expect(p.has('pagina')).toBe(false);
      expect(p.get('de')).toBe(recorte.de);
      expect(p.get('ate')).toBe(recorte.ate);
      if (periodos) expect([p.get('de2'), p.get('ate2')]).toEqual([recorte.de2, recorte.ate2]);
    }
  });
});
