/** O diálogo é montado aberto para conferir os dois GETs sem navegador nem banco. */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { lerFiltrosDoConsumo } from '@/lib/erp/consumo-estoque-campos';
import { FiltrosDoSaldo, lerFiltrosDoSaldo } from '@/components/erp/telas/estoque/loja';
import { FiltrosDoPlanejamento, lerFiltroDoPlanejamento, TelaPlanejarCiclo } from '@/components/erp/telas/estoque/planejar';
import { FormularioDoConsumo } from '@/components/erp/telas/estoque/consumo-filtros';

vi.mock('next/navigation', () => ({ usePathname: () => '/erp/estoque', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/components/erp/ui/filtro-popup', () => ({
  BotaoFiltro: ({ id, children }: { id: string; children: ReactNode }) => createElement('dialog', { id, open: true }, children),
}));

function separar(html: string, caminho: string) {
  const janelas = html.match(/<dialog\b[\s\S]*?<\/dialog>/g) ?? [];
  expect(janelas).toHaveLength(1);
  const popup = janelas[0];
  if (!popup) throw new Error('A tela deve montar o diálogo de filtros.');
  const fora = html.replace(popup, '');
  expect(popup).toContain('<form action="' + caminho + '"');
  expect(popup).toContain('data-rodape-do-dialogo');
  expect(popup).toContain('Aplicar filtros');
  expect(popup).not.toMatch(/type="search"|data-barra-fixa/);
  expect(fora).not.toMatch(/<select|Aplicar filtros/);
  return { popup, fora };
}

function ocultos(formulario: string) {
  const params = new URLSearchParams();
  for (const [tag] of formulario.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    params.append(/name="([^"]+)"/.exec(tag)![1], /value="([^"]*)"/.exec(tag)![1].replaceAll('&amp;', '&'));
  }
  return params;
}

const hoje = '2026-12-12';
const opcoes = {
  lojas: ['a', 'b', 'c'].map(id => ({ id, nome: 'Loja ' + id, ativa: true })),
  categorias: [{ id: 'c1', nome: 'Frutas' }],
  listaDeInsumos: [{ id: 'i1', nome: 'Maçã' }], insumosTruncados: false,
};

describe.each(['/erp/estoque', '/rodolfo/erp/teste/estoque'])('Filtros do estoque em %s', base => {
  const aqui = base + '/abc';
  const caminho = aqui + '/contagens/nova';
  const consumo = base + '/relatorios/consumo';

  it('saldo separa a busca da seleção de lugar e saldo. Limpar conserva o texto', () => {
    const filtros = lerFiltrosDoSaldo({ q: 'leite', conservacao: 'REFRIGERADO', saldo: 'todos' });
    const { popup, fora } = separar(renderToStaticMarkup(createElement(FiltrosDoSaldo, { aqui, filtros })), aqui);
    expect(fora).toContain('Buscar insumo no estoque');
    expect(fora).toContain('Refrigerado · Todos, com zero');
    expect(Object.fromEntries(ocultos(fora))).toEqual({ conservacao: 'REFRIGERADO', saldo: 'todos' });
    expect(Object.fromEntries(ocultos(popup))).toEqual({ q: 'leite' });
    expect(popup).toContain('Onde fica');
    expect(popup).toContain('Quais insumos');
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Refrigerado<\/option>/);
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Todos, com zero<\/option>/);
    expect(popup).toContain('href="' + aqui + '?q=leite"');
  });

  it('planejamento usa o filtro efetivo do domínio. Um link com A não concede acesso à classe nem aos vencidos', () => {
    const filtro = lerFiltroDoPlanejamento({ lugar: 'SECO', quais: 'A' });
    const p = {
      loja: { id: 'abc', nome: 'Loja', ativa: true }, regras: null, verValores: false, filtro: { ...filtro, quais: 'manual' as const },
      linhas: [], fechamentoAberto: null, hoje, abertoEm: new Date('2026-01-01T12:00:00Z'),
    };
    const html = renderToStaticMarkup(createElement(TelaPlanejarCiclo, {
      p, base, filtro, acao: async () => null, podePlanejar: true, bloqueio: null,
    }));
    const { popup, fora } = separar(html, caminho);
    expect(html).not.toMatch(/vencidos|Mais caros|value="A"/i);
    expect(fora).toContain('Seco · Escolher manualmente');
    expect(popup).toContain('Onde contar');
    expect(popup).toContain('Quais insumos vêm marcados');
    expect(popup).toContain('Todos daqui');
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Escolher manualmente<\/option>/);
  });

  it('recontagem conserva o insumo no diálogo. Quem vê valores também pode escolher a curva A', () => {
    const filtro = lerFiltroDoPlanejamento({ insumo: 'i1' });
    const { popup, fora } = separar(renderToStaticMarkup(createElement(FiltrosDoPlanejamento, { caminho, filtro, verValores: true })), caminho);
    expect(fora).toContain('Insumo da recontagem');
    expect(ocultos(popup).get('insumo')).toBe('i1');
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Insumo da recontagem<\/option>/);
    expect(popup).toContain('Mais caros (A)');
    expect(popup).toContain('Vencidos');
    expect(popup).toContain('href="' + caminho + '"');
  });

  it('consumo guarda lojas, período, categoria, atenção, tamanho e volta. Buscar substitui o insumo exato', () => {
    const f = lerFiltrosDoConsumo({
      loja: ['a', 'c'], insumo: 'i1', q: 'maçã', categoria: 'c1', so: 'atencao', de: '2026-11-01', ate: '2026-11-28',
      col: 'uso', bucket: 'uso_setor', pagina: '3', por: '25', volta: aqui,
    }, hoje);
    const { popup, fora } = separar(renderToStaticMarkup(createElement(FormularioDoConsumo, { caminho: consumo, f, opcoes, hoje })), consumo);
    expect(fora).toContain('Nome do insumo');
    expect(fora).not.toContain('Atalhos de período');
    expect(ocultos(fora).getAll('loja')).toEqual(['a', 'c']);
    expect(Object.fromEntries(ocultos(fora))).toEqual({
      loja: 'c', categoria: 'c1', so: 'atencao', de: '2026-11-01', ate: '2026-11-28', por: '25', volta: aqui,
    });
    expect(Object.fromEntries(ocultos(popup))).toEqual({ por: '25', volta: aqui, q: 'maçã' });
    expect(popup).toContain('Atalhos de período');
    expect(popup).toContain('01/11/2026');
    expect(popup).toContain('28/11/2026');
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Maçã<\/option>/);
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Frutas<\/option>/);
    expect(popup).toMatch(/<option[^>]*selected=""[^>]*>Só o que pede atenção<\/option>/);
    const marcadas = [...popup.matchAll(/<input[^>]+name="loja"[^>]*>/g)].filter(([tag]) => tag.includes('checked=""'));
    expect(marcadas.map(([tag]) => /value="([^"]*)"/.exec(tag)![1])).toEqual(['a', 'c']);
    const limpar = popup.match(/href="([^"]+)"[^>]*>Limpar</)![1].replaceAll('&amp;', '&');
    const url = new URL(limpar, 'https://teste.invalid');
    expect(url.pathname).toBe(consumo);
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'maçã', de: '2026-12-01', ate: hoje, por: '25', volta: aqui });
  });

  it('uma seleção que saiu da lista curta continua selecionada, sem inferir nomes ou abrir o recorte', () => {
    const f = lerFiltrosDoConsumo({ insumo: 'i2', categoria: 'c2', q: 'maçã' }, hoje);
    const { popup } = separar(renderToStaticMarkup(createElement(FormularioDoConsumo, { caminho: consumo, f, opcoes, hoje })), consumo);
    expect(popup).toMatch(/<option[^>]*value="i2"[^>]*selected=""[^>]*>Insumo selecionado/);
    expect(popup).toMatch(/<option[^>]*value="c2"[^>]*selected=""[^>]*>Categoria selecionada/);
  });
});
