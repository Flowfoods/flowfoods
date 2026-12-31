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
  renderToStaticMarkup(createElement(GradeIntegrada, { base, dados, parceiro: base ? 'Exemplo' : 'Alfa Burger' }));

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

  it('distingue a restrição herdada da pausa própria em itens e complementos', () => {
    const extra = { ...item, chave: 'e', nome: 'Queijo', grupo: 'Extras', principal: item.nome };
    const html = abrir({ ...grade, cobertura: 'itensEComplementos', linhas: [
      { ...item, pausas: ['categoria'] },
      { ...extra, pausas: ['item', 'grupo'], duracao: '5 min', previsao: 'Sem previsão' },
      { ...extra, chave: 'p', pausas: ['categoria', 'opção'], duracao: '2 min', previsao: '15h' },
      { ...item, chave: 'a', pausas: ['categoria', 'item'] },
    ] });
    expect(html).toContain('value="pausado">Pausados ou com restrição');
    expect(html).toContain('Pausados ou com restrição <b>4</b>');
    expect(html.match(/Restrição observada/g)).toHaveLength(2);
    expect(html.match(/Retorno pendente/g)).toHaveLength(1);
    expect(html).toContain('Pausado há 2 min');
    expect(html).toContain('15h');
    expect(html).not.toContain('5 min');
    expect(html).not.toContain('Sem previsão');
  });

  it('preserva o cabeçalho de Fichas e a consulta sem operações remotas', () => {
    const html = abrir(grade);
    expect(html).toContain('font-display');
    expect(html).toContain('>Filtro</button>');
    expect(html).toContain('Somente leitura');
    expect(html).not.toContain('Pausar selecionados');
    expect(html).not.toContain('Reativar selecionados');
    expect(html).not.toContain('Dados ilustrativos');
    const demo = abrir({ ...grade, cobertura: 'itensEComplementos', linhas: [{
      ...item, pausas: ['item'], previsao: 'Sem previsão',
    }] }, null);
    expect(demo).toContain('Dados ilustrativos');
    for (const tela of [demo, html]) {
      expect(tela).not.toContain('type="checkbox"');
      expect(tela).not.toContain('selecionados');
      expect(tela).not.toContain('lucide-ellipsis');
      expect(tela).toContain('>Detalhes de Sanduíche');
      expect(tela).toContain('aria-label="Sem foto"');
      expect(tela).not.toContain('aria-label="Detalhes de');
    }
    expect(demo).toContain('Empresa: Alfa Burger');
    expect(html).not.toContain('Alfa Burger');
    expect(demo).toContain('gi-indefinida');
    expect(demo).toContain('Sem previsão');
  });
});
