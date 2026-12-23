/** Somente dados fictícios. Força a montagem do conteúdo do diálogo no HTML estático. */
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FiltrosPainelAnalytics, hrefDoPainelAnalytics } from '@/components/erp/telas/integracoes/painel-filtros';
import { PainelReviewFila } from '@/components/erp/telas/integracoes/painel-review-fila';
import { lerFiltrosDoPainelAnalytics } from '@/lib/integracoes/ifood/painel-campos';

vi.mock('next/navigation', () => ({ usePathname: () => '/rodolfo/integracoes/exemplo/review', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/db', () => { throw new Error('O filtro de tela não consulta banco.'); });
const janela = vi.hoisted(() => ({ aberta: false }));
vi.mock('@/components/erp/ui/Dialogo', async original => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) => createElement(Dialogo, { ...props, aberto: janela.aberta || props.aberto }) };
});
beforeEach(() => { janela.aberta = false; });

const lojas = [{ id: 'norte', nome: 'Loja Norte' }, { id: 'sul', nome: 'Loja Sul' }];
const a = '00000000-0000-4000-8000-000000000001', b = '00000000-0000-4000-8000-000000000002';
const ontem = '2026-12-07';
const filtros = { lojaId: 'sul', inicio: '2026-12-01', fim: ontem, merchants: [a, b] };
const fontes = [a, b].map(chave => ({ chave, nome: 'Cozinha', marca: null, ativa: chave === a, ambigua: chave === b, selecionada: true }));

function conferirFechado(html: string, id: string) {
  const botoes = html.match(/<button\b[^>]*>Filtro<\/button>/g) ?? [];
  expect(botoes).toHaveLength(1);
  expect(botoes[0]).toContain('bg-acao ');
  expect(botoes[0]).toContain('aria-haspopup="dialog"');
  expect(botoes[0]).toContain('aria-expanded="false"');
  expect(botoes[0]).toContain('aria-controls="' + id + '"');
  expect(html).toContain('<dialog id="' + id + '"');
  expect(html).not.toMatch(/<select|<input|<form|Aplicar filtros|Últimos 7 dias/);
}

function formulario(html: string, base: string) {
  const janela = html.match(/<dialog\b[\s\S]*?<\/dialog>/g) ?? [];
  expect(janela).toHaveLength(1);
  if (!janela[0]) throw new Error('Falta o diálogo de filtros.');
  expect(html.replace(janela[0], '')).not.toMatch(/<select|<input|<form/);
  const form = janela[0].match(/<form\b[\s\S]*?<\/form>/g) ?? [];
  expect(form).toHaveLength(1);
  if (!form[0]) throw new Error('Falta o formulário do diálogo.');
  expect(form[0]).toContain('action="' + base + '"');
  expect(form[0]).toContain('method="get"');
  expect(form[0]).toContain('data-rodape-do-dialogo');
  expect(form[0]).toMatch(/<button\b[^>]*type="submit"[^>]*>Aplicar filtros<\/button>/);
  return form[0].replaceAll('&amp;', '&');
}

describe.each(['/erp/integracoes/analytics', '/rodolfo/integracoes/exemplo/analytics'])('Filtro do painel em %s', base => {
  const montar = (selecao = filtros) => renderToStaticMarkup(createElement(FiltrosPainelAnalytics, { base, filtros: selecao, ontem, lojas, fontes }));

  it('deixa só o botão à vista e conserva fontes homônimas por ID no GET', () => {
    conferirFechado(montar(), 'analytics-filtro');
    janela.aberta = true;
    const form = formulario(montar(), base);
    expect(form).toContain('value="sul" selected=""');
    expect(form.match(/type="date"/g)).toHaveLength(2);
    expect(form.match(/max="2026-12-07"/g)).toHaveLength(2);
    expect(form).toMatch(/name="inicio"[^>]*value="2026-12-01"/);
    expect(form).toMatch(/name="fim"[^>]*value="2026-12-07"/);
    const marcadas = [...form.matchAll(/<input\b[^>]*name="merchant"[^>]*>/g)].filter(([tag]) => tag.includes('checked=""'));
    expect(marcadas.map(([tag]) => /value="([^"]+)"/.exec(tag)![1])).toEqual([a, b]);
    expect(form).toContain('Cozinha · fonte 1 de 2');
    expect(form).toContain('Cozinha · fonte 2 de 2');
    expect(form).toContain('vínculo desligado');
    expect(form).toContain('vínculo a conferir');
    expect(form.replace(/<[^>]*>/g, '')).not.toContain(a);
  });

  it('os três atalhos só editam datas e não navegam. Limpar volta a 30 dias da mesma loja', () => {
    janela.aberta = true;
    const form = formulario(montar(), base);
    const atalhos = form.split('aria-label="Atalhos de período do Analytics"')[1].split('</div>')[0];
    expect(atalhos.match(/type="button"/g)).toHaveLength(3);
    expect(atalhos).not.toMatch(/href=|submit/);
    for (const nome of ['Últimos 7 dias', 'Últimos 30 dias', 'Mês até ontem']) expect(atalhos).toContain(nome);
    expect(atalhos.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(form).toContain('href="' + base + '?loja=sul&inicio=2026-11-08&fim=2026-12-07"');
    const padrao = lerFiltrosDoPainelAnalytics({ lojaId: 'sul' }, ontem)!;
    expect(formulario(montar(padrao), base)).not.toContain('Limpar');
  });

  it('mudar só as datas conserva os IDs repetidos, trocar a loja não leva nenhuma fonte antiga', () => {
    const data = new URL(hrefDoPainelAnalytics(base, filtros, { inicio: '2026-12-02' }), 'https://teste.invalid');
    expect(data.searchParams.getAll('merchant')).toEqual([a, b]);
    const loja = new URL(hrefDoPainelAnalytics(base, filtros, { lojaId: 'norte' }), 'https://teste.invalid');
    expect([...loja.searchParams]).toEqual([['loja', 'norte'], ['inicio', filtros.inicio], ['fim', filtros.fim]]);
  });
});

describe('Fila de avaliações demonstrativas', () => {
  const central = '/rodolfo/integracoes/exemplo', base = central + '/review';
  const criadoEm = '2026-12-04T15:30:00Z';
  const consulta = {
    lojaId: 'sul', estado: 'RASCUNHO' as const, depoisId: 'anterior', proximoId: 'seguinte', selecionouSugestao: true,
    itens: [{ avaliacaoLocalId: 'item1', estado: 'RASCUNHO', revisaoAtual: 2, criadoEm }],
    detalhe: { avaliacaoLocalId: 'item1', texto: 'Exemplo editorial', numero: 2, criadoEm },
  };
  function montar(fila: ComponentProps<typeof PainelReviewFila>['consulta'] = consulta) {
    const props = {
      central, parceiroNome: 'Rede', vozDoCliente: '/rodolfo/erp/exemplo/crm-clube/voz-do-cliente',
      lojas: fila ? lojas : [], consulta: fila, children: null,
    };
    return renderToStaticMarkup(createElement(PainelReviewFila, props));
  }

  it('mantém loja, estado, quantidade da página, demonstração, revisão e paginação à vista', () => {
    const html = montar().replaceAll('&amp;', '&');
    conferirFechado(html, 'review-fila-filtro');
    expect(html).toContain('Demonstração · dados simulados');
    expect(html).toContain('Loja Sul · Rascunhos · 1 sugestão nesta página');
    expect(html).toContain('Exemplo editorial');
    const inicio = base + '?loja=sul&estado=RASCUNHO';
    for (const fim of ['', '&depois=seguinte', '&depois=anterior', '&depois=anterior&avaliacao=item1#review-fila-revisao']) {
      expect(html).toContain('href="' + inicio + fim + '"');
    }
  });

  it.each(['RASCUNHO', 'APROVADA'] as const)('o GET de %s só envia loja e estado. Limpar conserva a loja', estado => {
    janela.aberta = true;
    const form = formulario(montar({ ...consulta, estado }), base);
    expect([...form.matchAll(/\bname="([^"]+)"/g)].map(m => m[1])).toEqual(['loja', 'estado']);
    expect(form).toContain('value="sul" selected=""');
    expect(form).toContain('value="' + estado + '" selected=""');
    expect(form).toContain('href="' + base + '?loja=sul"');
    expect(form).not.toMatch(/depois=|avaliacao=|method="post"|Enviar|Solicitar/);
  });

  it('não oferece um filtro sem lojas, nem Limpar com todos os estados', () => {
    janela.aberta = true;
    expect(montar(null)).not.toMatch(/>Filtro<|<form|<select/);
    expect(formulario(montar({ ...consulta, estado: undefined }), base)).not.toContain('Limpar');
  });
});
