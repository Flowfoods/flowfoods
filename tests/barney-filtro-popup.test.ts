/** Decisão 551 · links de Leads e Inbox da segunda frente, exercitados nos filtros da composição. */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/erp/contexto', () => ({ exigirNivel1: async () => ({}) }));
vi.mock('@/lib/db', () => ({
  prisma: {
    lead: { findMany: async () => [], count: async () => 0, groupBy: async () => [] },
    message: { findMany: async () => [], count: async () => 0 },
    inboundClassification: { groupBy: async () => [] },
    instanceState: { findUnique: async () => ({ estado: 'open' }) },
  },
}));

import { RodapeDoFiltro } from '@/components/erp/ui/filtros';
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

function filtroDa(arvore: ReactNode, nome: string) {
  const lista = elementos(arvore);
  const campos = lista.filter((e) => e.type === 'select' && (e.props as { name?: string }).name === nome);
  expect(campos).toHaveLength(1);
  const campo = campos[0]!.props as { defaultValue: string; children: ReactNode };
  const opcoes = elementos(campo.children).filter((e) => e.type === 'option').map((e) => {
    const o = e.props as { value: string; children: string };
    return { valor: o.value, rotulo: o.children };
  });
  const rodape = lista.filter((e) => e.type === RodapeDoFiltro);
  expect(rodape).toHaveLength(1);
  return { valor: campo.defaultValue, opcoes, limparHref: (rodape[0]!.props as { limparHref?: string }).limparHref };
}

describe('Leads', () => {
  it('a situação e o canal ficam escolhidos e Limpar mantém a busca', async () => {
    const tela = await LeadsPage({ searchParams: Promise.resolve({ status: 'NOVO', canal: 'INSTAGRAM', q: 'pizza' }) });
    const f = filtroDa(tela, 'status');
    expect(f).toMatchObject({ valor: 'NOVO', limparHref: '/rodolfo/leads?q=pizza' });
    expect(f.opcoes.map((o) => o.valor)).toEqual(['', 'NOVO', 'EM_CADENCIA', 'RESPONDEU', 'CONFLITO', 'OPT_OUT']);
    expect(filtroDa(tela, 'canal').valor).toBe('INSTAGRAM');
  });

  it('situação válida fora da lista continua escolhida com o nome dela e situação inventada vira Todos', async () => {
    const cliente = filtroDa(await LeadsPage({ searchParams: Promise.resolve({ status: 'CLIENTE' }) }), 'status');
    expect(cliente.valor).toBe('CLIENTE');
    expect(cliente.opcoes.at(-1)?.valor).toBe('CLIENTE');
    expect(cliente.opcoes.at(-1)?.rotulo).not.toBe('CLIENTE');
    expect(cliente.limparHref).toBe('/rodolfo/leads');
    const tela = await LeadsPage({ searchParams: Promise.resolve({ status: 'INVENTADO', canal: 'INVENTADO' }) });
    const inventado = filtroDa(tela, 'status');
    expect(inventado.valor).toBe('');
    expect(inventado.opcoes).toHaveLength(6);
    expect(inventado.limparHref).toBeUndefined();
    expect(filtroDa(tela, 'canal').valor).toBe('');
  });
});

describe('Inbox', () => {
  it('a intenção vai para o pop-up e valor desconhecido vira Todas', async () => {
    const f = filtroDa(await InboxPage({ searchParams: Promise.resolve({ intencao: 'SEM' }) }), 'intencao');
    expect(f).toMatchObject({ valor: 'SEM', limparHref: '/rodolfo/inbox' });
    expect(f.opcoes.map((o) => o.valor)).toEqual(['', 'SEM', 'INTERESSADO', 'PERGUNTA', 'DEPOIS', 'RECUSA', 'OPT_OUT']);
    expect(f.opcoes.slice(0, 2).map((o) => o.rotulo)).toEqual(['Todas', 'Sem classificar']);
    const invalido = filtroDa(await InboxPage({ searchParams: Promise.resolve({ intencao: 'XYZ' }) }), 'intencao');
    expect(invalido.valor).toBe('');
    expect(invalido.limparHref).toBeUndefined();
  });
});
