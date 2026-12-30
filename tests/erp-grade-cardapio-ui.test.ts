import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';
import type { Grade, LinhaGrade } from '@/lib/erp/grade-cardapio-campos';

// Monta também o formulário que fica dentro do diálogo fechado na renderização inicial.
vi.mock('@/components/erp/ui/Dialogo', async original => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) =>
    createElement(Dialogo, { ...props, aberto: props.id === 'gi-filtros' || props.aberto }) };
});

const item: LinhaGrade = {
  chave: 'i', categoriaId: 'a', categoria: 'Lanches', nome: 'Sanduíche',
  grupo: null, principal: null, contexto: 'Padrão', pausas: [], pendente: false,
  descricao: null, ficha: null, financeiro: null,
};
const grade: Grade = {
  vitrines: [{ chave: 'v', nome: 'Vitrine de teste' }], selecionada: 'v',
  observadoEm: '2026-12-30T08:00:00.000Z', cobertura: 'itens', linhas: [item],
};
const abrir = (dados: Grade, base: string | null = '/erp') =>
  renderToStaticMarkup(createElement(GradeIntegrada, { base, dados, parceiro: 'Exemplo' }));

describe('Cobertura do cardápio integrado', () => {
  for (const base of ['/erp', '/rodolfo/erp/exemplo']) {
    it('limita o recorte de itens à cobertura da captura em ' + base, () => {
      const html = abrir(grade, base);
      expect(html).toContain('>Filtro</button>');
      expect(html).toContain('aria-label="Buscar produto"');
      expect(html).toContain('Os complementos não foram consultados.');
      expect(html).toContain('Estado observado');
      expect(html).not.toContain('value="opcao"');
      expect(html).not.toContain('CMV da ficha');
      expect(html).not.toContain('Nenhum resultado');
    });
  }
  it('mantém o filtro de complementos com cobertura explícita, mesmo sem opções na amostra', () => {
    const html = abrir({ ...grade, cobertura: 'itensEComplementos' }, null);
    expect(html).toContain('aria-label="Buscar produto ou complemento"');
    expect(html).toContain('value="opcao">Complementos');
    expect(html).not.toContain('apenas itens');
  });
  it('distingue uma captura vazia da falta de captura', () => {
    const sem = abrir({ ...grade, linhas: [], observadoEm: null, cobertura: null });
    expect(sem).toContain('Ainda não há uma captura válida');
    expect(sem).not.toContain('apenas itens');
    const vazia = abrir({ ...grade, linhas: [] });
    expect(vazia).toContain('Nenhum item nesta captura.');
    expect(vazia).toContain('Os complementos não foram consultados.');
  });
});
