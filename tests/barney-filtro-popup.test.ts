/**
 * FILTRO-POPUP (decisão 551) no Barney: Leads (situação), Inbox (intenção) e itens do Portal do Cliente. O diálogo é montado
 * aberto para conferir o GET sem navegador nem banco; as páginas rodam com um banco de mentira.
 */
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/erp/ui/filtro-popup', () => ({
  BotaoFiltro: ({ id, children }: { id: string; children: ReactNode }) => createElement('dialog', { id, open: true }, children),
}));
vi.mock('@/lib/erp/contexto', () => ({ exigirNivel1: async () => ({}) }));
vi.mock('@/lib/db', () => ({
  prisma: {
    lead: { findMany: async () => [], count: async () => 0, groupBy: async () => [] },
    message: { findMany: async () => [], count: async () => 0 },
    inboundClassification: { groupBy: async () => [] },
    instanceState: { findUnique: async () => ({ estado: 'open' }) },
  },
}));

import { FiltroDeUmaEscolha } from '@/components/erp/telas/barney/filtro-de-uma-escolha';
import LeadsPage from '@/app/rodolfo/(painel)/leads/page';
import InboxPage from '@/app/rodolfo/(painel)/inbox/page';

function elementos(n: ReactNode, saida: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(n)) n.forEach((x) => elementos(x, saida));
  else if (isValidElement(n)) {
    saida.push(n);
    for (const v of Object.values(n.props as Record<string, unknown>)) if (v && typeof v === 'object') elementos(v as ReactNode, saida);
  }
  return saida;
}
type Props = React.ComponentProps<typeof FiltroDeUmaEscolha>;
const filtroDa = (arvore: ReactNode) => {
  const achados = elementos(arvore).filter((e) => e.type === FiltroDeUmaEscolha);
  expect(achados).toHaveLength(1);
  return achados[0]!.props as Props;
};

function separar(props: Props) {
  const html = renderToStaticMarkup(createElement(FiltroDeUmaEscolha, props));
  const popup = /<dialog\b[\s\S]*?<\/dialog>/.exec(html)?.[0] ?? '';
  return { popup, fora: html.replace(popup, '') };
}

describe('o filtro de uma escolha', () => {
  const base: Props = {
    id: 'x-filtro',
    acao: '/rodolfo/portal/c1#itens',
    nome: 'estado',
    rotulo: 'Situação do item',
    opcoes: [
      { valor: '', rotulo: 'Todos (3)' },
      { valor: 'PENDENTE', rotulo: 'Pendentes (2)' },
    ],
    valor: 'PENDENTE',
    ocultos: { q: 'pizza', vazio: undefined },
    limparHref: '/rodolfo/portal/c1#itens',
  };

  it('GET para a mesma lista (com a âncora), a escolha marcada, a busca junto e o Limpar', () => {
    const { popup, fora } = separar(base);
    expect(popup).toContain('<form action="/rodolfo/portal/c1#itens"');
    expect(popup).toContain('<input type="hidden" name="q" value="pizza"/>');
    expect(popup).not.toContain('name="vazio"');
    expect(popup).toMatch(/<label for="x-filtro-estado"[^>]*>Situação do item<\/label>/);
    expect(popup).toMatch(/<option value="PENDENTE" selected="">Pendentes \(2\)<\/option>/);
    expect(popup).toContain('href="/rodolfo/portal/c1#itens"');
    expect(popup).toContain('Aplicar filtros');
    expect(fora).toContain('Situação do item: Pendentes (2)');
    expect(fora).not.toMatch(/<select|<a /);
  });

  it('sem filtro valendo: a primeira opção, sem Limpar', () => {
    const { popup, fora } = separar({ ...base, valor: '' });
    expect(popup).toMatch(/<option value="" selected="">Todos \(3\)<\/option>/);
    expect(popup).not.toContain('>Limpar<');
    expect(fora).toContain('Situação do item: Todos (3)');
  });
});

describe('Leads', () => {
  it('a situação vai para o pop-up com a busca junto; Limpar mantém a busca', async () => {
    const f = filtroDa(await LeadsPage({ searchParams: Promise.resolve({ status: 'NOVO', q: 'pizza' }) }));
    expect(f).toMatchObject({ acao: '/rodolfo/leads', nome: 'status', valor: 'NOVO', ocultos: { q: 'pizza' }, limparHref: '/rodolfo/leads?q=pizza' });
    expect(f.opcoes.map((o) => o.valor)).toEqual(['', 'NOVO', 'EM_CADENCIA', 'RESPONDEU', 'CONFLITO', 'OPT_OUT']);
  });

  it('situação válida fora da lista (de um card ou link) continua escolhida, com o nome dela; inventada vira Todos', async () => {
    const cliente = filtroDa(await LeadsPage({ searchParams: Promise.resolve({ status: 'CLIENTE' }) }));
    expect(cliente.valor).toBe('CLIENTE');
    expect(cliente.opcoes.at(-1)?.valor).toBe('CLIENTE');
    expect(cliente.opcoes.at(-1)?.rotulo).not.toBe('CLIENTE');
    expect(cliente.limparHref).toBe('/rodolfo/leads');
    const inventado = filtroDa(await LeadsPage({ searchParams: Promise.resolve({ status: 'INVENTADO' }) }));
    expect(inventado.valor).toBe('');
    expect(inventado.opcoes).toHaveLength(6);
  });
});

describe('Inbox', () => {
  it('a intenção vai para o pop-up; valor desconhecido vira Todas', async () => {
    const f = filtroDa(await InboxPage({ searchParams: Promise.resolve({ intencao: 'SEM' }) }));
    expect(f).toMatchObject({ acao: '/rodolfo/inbox', nome: 'intencao', valor: 'SEM', limparHref: '/rodolfo/inbox' });
    expect(f.opcoes.map((o) => o.valor)).toEqual(['', 'SEM', 'INTERESSADO', 'PERGUNTA', 'DEPOIS', 'RECUSA', 'OPT_OUT']);
    expect(f.opcoes.slice(0, 2).map((o) => o.rotulo)).toEqual(['Todas', 'Sem classificar']);
    expect(filtroDa(await InboxPage({ searchParams: Promise.resolve({ intencao: 'XYZ' }) })).valor).toBe('');
  });
});
