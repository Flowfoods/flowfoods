import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TelaDeDespesas } from '@/components/erp/telas/dre/despesas';
import { TelaDasMetasPorCategoria } from '@/components/erp/telas/dre/metas-categorias';

// O HTML estático não recebe cliques. Montamos o conteúdo do diálogo real para conferir os campos do GET.
const estado = vi.hoisted(() => ({ aberto: false }));
vi.mock('@/components/erp/ui/Dialogo', async original => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) => createElement(Dialogo, { ...props, aberto: estado.aberto || props.aberto }) };
});
vi.mock('next/navigation', () => ({ usePathname: () => '/erp/dre/despesas', useSearchParams: () => new URLSearchParams() }));
beforeEach(() => { estado.aberto = false; });

const lojas = [{ id: 'l1', nome: 'Loja Norte' }, { id: 'l2', nome: 'Loja Sul' }];
const hoje = '2026-10-22';
const data = new Date('2026-01-10T12:00:00Z');

function despesas(raiz: string, opcoes: Partial<ComponentProps<typeof TelaDeDespesas>> = {}) {
  const paga = opcoes.situacao === 'pagas';
  return renderToStaticMarkup(createElement(TelaDeDespesas, {
    raiz, base: raiz + '/dre/despesas', hoje, mes: '2026-10', situacao: 'todas', lojas, abrangencia: 'Rede completa',
    podeLancar: true, podeVerDre: true, faltaLancar: [], bloqueio: null,
    lista: {
      itens: [{
        id: 'd1', lojaId: 'l1', lojaNome: 'Loja Norte', linhaId: 'al', linhaNome: 'Aluguel', linhaChave: 'aluguel',
        linhaOculta: false, descricao: 'Aluguel da loja', valorCentavos: 100, competencia: { inicio: '2026-01-01', fim: '2026-01-31' },
        recorrente: false, repeteDeId: null, vencimento: '2026-01-29', pagaEm: paga ? '2026-01-29' : null,
        atualizadoPorNome: 'Teste', versao: '1', atualizadoEm: data, criadoEm: data, pagamento: paga ? 'paga' : 'vencida',
      }],
      total: 101, pagina: 2, porPagina: 50, aPagar: { vencidas: 1, venceLogo: 0, total: 1, totalCentavos: 100 },
    },
    ...opcoes,
  })).replaceAll('&amp;', '&');
}

function metas(raiz: string, porLoja = false) {
  return renderToStaticMarkup(createElement(TelaDasMetasPorCategoria, {
    raiz, base: raiz + '/dre/metas-categorias', contexto: 'Rede completa', bloqueio: null, acao: async () => null,
    s: {
      hoje, periodoAtual: { nome: 'Outubro', inicio: '2026-10-01', fim: '2026-10-31' }, lojas,
      escopo: porLoja ? { tipo: 'loja', lojaId: 'l1', nome: 'Loja Norte' } : { tipo: 'rede' },
      categorias: [{ id: 'c1', nome: 'Secos', chave: null, ativa: true, sistema: false, ordem: 1, usa: true, campo: '10', campoDaRede: '10' }],
      totalCampo: '10', totalBp: 1000, totalDesde: null, totalDaRedeBp: 1000, comTotalProprio: [],
      segueARede: false, valeDesde: null, seguem: [], personalizadas: [], modeloAplicado: false, versao: 'versaoQA', historico: [],
    },
  }));
}

function formulario(html: string, base: string) {
  const popup = html.match(/<dialog\b[^>]*>([\s\S]*?)<\/dialog>/)?.[1] ?? '';
  expect(popup.match(/<form\b/g)).toHaveLength(1);
  expect(popup).toContain('method="get"');
  expect(popup).toContain('action="' + base + '"');
  expect(popup).not.toMatch(/name="pagina"|data-barra-fixa/);
  expect(popup).toContain('data-rodape-do-dialogo');
  expect(popup.match(/type="submit"/g)).toHaveLength(1);
  expect(popup).toContain('>Aplicar filtros</button>');
  return popup;
}

describe.each(['/erp', '/rodolfo/erp/redeqa'])('DRE em %s', raiz => {
  const base = raiz + '/dre/despesas';
  const baseMetas = raiz + '/dre/metas-categorias';

  it('exibe um único Filtro por tela e mantém as ações e o escopo fora do diálogo', () => {
    const lista = despesas(raiz, { situacao: 'pagas', mes: '2026-01' });
    const tela = metas(raiz, true);
    for (const html of [lista, tela]) {
      expect(html.match(/>Filtro<\/button>/g)).toHaveLength(1);
      expect(html).toMatch(/<button\b[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"[^>]*bg-acao[^>]*>Filtro<\/button>/);
      expect(html).not.toMatch(/<select\b|Trocar de mês|Aplicar filtros|Filtrar por loja|Filtrar por situação/);
    }
    expect(lista).toContain('Rede completa · janeiro de 2026 · Pagas');
    expect(lista).toContain('href="' + base + '/nova"');
    expect(lista).toContain('href="' + raiz + '/dre"');
    expect(tela).toContain('Metas de Loja Norte');
    expect(tela).toContain('Salvar as metas');
  });

  it('conserva mês, situação e loja nas páginas e separa os atalhos de mês da navegação', () => {
    estado.aberto = true;
    const html = despesas(raiz, { situacao: 'pagas', mes: '2026-01', lojaId: 'l1' });
    const popup = formulario(html, base);
    expect(popup).toContain('name="mes" value="2026-01"');
    expect(popup).toContain('value="pagas" selected="">Pagas');
    expect(popup).toContain('value="l1" selected="">Loja Norte');
    expect(popup).toContain('href="' + base + '"');
    expect(popup).toMatch(/<button type="button"[^>]*aria-label="Mês anterior: dezembro de 2025"/);
    expect(popup).toMatch(/<button type="button"[^>]*aria-label="Mês seguinte: fevereiro de 2026"/);
    expect(popup).toMatch(/<button type="button"[^>]*>Voltar para este mês<\/button>/);
    expect(html).toContain('href="' + base + '?mes=2026-01&situacao=pagas&loja=l1&pagina=3"');
    expect(html).toContain('href="' + base + '?situacao=a-pagar&loja=l1"');
    expect(html).toContain('href="' + base + '/d1"');
  });

  it('A pagar omite mês e setas, respeitando uma loja única e acesso sem DRE', () => {
    estado.aberto = true;
    const html = despesas(raiz, { situacao: 'a-pagar', mes: '2026-01', lojaId: 'l1', lojas: [lojas[0]], podeVerDre: false });
    const popup = formulario(html, base);
    expect(popup).toContain('value="a-pagar" selected="">A pagar');
    expect(popup).toContain('type="hidden" name="loja" value="l1"');
    expect(popup).not.toMatch(/Trocar de mês|name="mes"|Voltar para este mês|Todas as lojas|Loja Sul/);
    expect(html).toContain('href="' + base + '?situacao=a-pagar&loja=l1&pagina=3"');
    expect(html).not.toMatch(/mes=|Ver o DRE|Voltar para o DRE/);
    expect(html).toContain('Voltar para as áreas da rede');
    expect(html).toContain('Total a pagar');
  });

  it('mantém o formulário de edição de metas isolado do GET da loja e permite voltar à rede', () => {
    estado.aberto = true;
    const html = metas(raiz, true);
    const popup = formulario(html, baseMetas);
    expect(popup).toContain('value="">Rede');
    expect(popup).toContain('value="l1" selected="">Loja Norte');
    expect(popup).toContain('value="l2">Loja Sul');
    expect(popup).toContain('href="' + baseMetas + '"');
    expect(popup).not.toMatch(/versaoQA|Salvar as metas|name="cat_c1"/);
    expect(html).toContain('name="versao" value="versaoQA"');
    expect(html).toContain('name="cat_c1"');
    expect(html).toContain('Salvar as metas');
  });

  it('não oferece limpar no escopo padrão de cada tela', () => {
    estado.aberto = true;
    const lista = formulario(despesas(raiz), base);
    expect(lista).toContain('value="todas" selected="">Do mês');
    expect(lista).toContain('value="" selected="">Todas as lojas');
    expect(lista).not.toMatch(/>Limpar|Voltar para este mês/);
    const rede = formulario(metas(raiz), baseMetas);
    expect(rede).toContain('value="" selected="">Rede');
    expect(rede).not.toContain('>Limpar');
  });
});

it.each([['2020-01', 'anterior'], ['2027-10', 'seguinte']])('desativa só a seta fora do intervalo em %s', (mes, seta) => {
  estado.aberto = true;
  const html = formulario(despesas('/erp', { mes }), '/erp/dre/despesas');
  const setas = html.match(/<button\b[^>]*aria-label="Mês [^>]+>/g) ?? [];
  expect(setas).toHaveLength(2);
  expect(setas.filter(b => b.includes('disabled=""'))).toEqual([expect.stringContaining('Mês ' + seta + ':')]);
});
