import { createElement, type ComponentProps, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';
import type { Grade, LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { VincularOferta, type ControlesDaGrade } from '@/components/erp/telas/fichas/vincular-oferta';

// Abre o detalhe ou o formulário na renderização do servidor.
// O diálogo, a foto, os controles e as mensagens são os componentes da tela.
const estados = vi.hoisted(() => [] as unknown[]);
vi.mock('react', async importar => {
  const react = await importar<typeof import('react')>();
  return { ...react, useState: (inicial: unknown) =>
    react.useState(inicial === null && estados.length ? estados.shift() : inicial) };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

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

describe('Vínculo no detalhe da oferta', () => {
  const revisao = { revisao: 'r', vitrine: 'v',
    candidatas: [{ id: 'f', nome: 'Ficha', fichaRevisao: 'f1', incompleta: false, composicao: null, porcaoMg: null }],
    decisoes: [{ oferta: item.chave, chave: 'd', versao: 0, incompleta: false, revisar: false }] };
  const edicao = { revisao, salvar: vi.fn() };

  function renderizar(estado: unknown, componente: ReactNode) {
    estados.push(estado);
    try {
      return renderToStaticMarkup(componente);
    } finally {
      estados.length = 0;
    }
  }

  function detalhe(linha: LinhaGrade, controles: ControlesDaGrade = {}, cobertura: Grade['cobertura'] = 'itensEComplementos',
    base: string | null = '/rodolfo/erp/exemplo') {
    const dados = { ...grade, cobertura, linhas: [linha] };
    const tela = renderizar({ id: linha.chave, largo: false },
      createElement(GradeIntegrada, { base, dados, parceiro: 'Exemplo', ...controles }));
    expect(tela).toContain('gi-detalhe');
    return tela.split('gi-detalhe')[1];
  }

  it('explica a exigência de captura detalhada, preservando o acesso à ficha já existente', () => {
    const html = detalhe({ ...item, ficha: { id: 'f', nome: 'Ficha', foto: null } }, {}, 'itens');
    expect(html).toContain('captura detalhada');
    expect(html).toContain('Abrir ficha em nova aba');
    expect(html).not.toMatch(/Criar ficha|Vincular ficha|Desvincular|permissão/);
  });

  it('distingue consulta, condição de acesso, contexto e identidade sem atribuir uma causa desconhecida', () => {
    expect(detalhe(item, {}, 'itensEComplementos', '/erp')).toContain('apenas para consulta');
    expect(detalhe(item, { revisao: null })).toContain('permissão');
    expect(detalhe(item, { revisao: null })).not.toMatch(/sem permissão|captura detalhada/i);
    const fora = detalhe({ ...item, contexto: 'Salão' }, { ...edicao, revisao: { ...revisao, decisoes: [] } });
    expect(fora).toContain('contexto Padrão');
    expect(fora).not.toMatch(/Criar ficha|Vincular ficha|permissão/);
    const pendente = detalhe({ ...item, pendente: true }, {});
    expect(pendente.match(/identificação do produto/g)).toHaveLength(1);
    expect(pendente).not.toMatch(/permissão|Criar ficha/);
    const semDecisao = detalhe(item, { ...edicao, revisao: { ...revisao, decisoes: [] } });
    expect(semDecisao).toContain('indisponível para esta oferta');
    expect(semDecisao).not.toMatch(/permissão|Criar ficha/);
    expect(detalhe(item, {}, 'itens', null)).not.toContain('captura detalhada');
  });

  it('explica a foto pendente uma só vez e mantém os controles de uma oferta editável', () => {
    const html = detalhe({ ...item, fotoComercialPendente: true }, edicao);
    expect(html.match(/Foto comercial pendente/g)).toHaveLength(1);
    expect(html).toContain('não baixa a foto');
    expect(html).toContain('Criar ficha');
    expect(html).toContain('Vincular ficha');
    expect(html).not.toMatch(/captura detalhada|apenas para consulta|permissão/);
    expect(detalhe(item, edicao)).not.toMatch(/Foto comercial pendente|não baixa a foto/);
  });

  it('sinaliza o limite da descrição só na criação e conserva o texto inteiro da oferta', () => {
    const longa = { ...item, descricao: 'a'.repeat(281) };
    const formulario = (linha: LinhaGrade, modo: 'CRIAR' | 'VINCULAR') =>
      renderizar(modo, createElement(VincularOferta, { linha, ...edicao }));
    const html = formulario(longa, 'CRIAR');
    expect(detalhe(longa, edicao)).toContain(longa.descricao);
    expect(html.match(/280 caracteres/g)).toHaveLength(1);
    expect(html).toContain('Confirmar no ERP');
    expect(formulario({ ...item, descricao: 'a'.repeat(280) }, 'CRIAR')).not.toContain('280 caracteres');
    expect(formulario(longa, 'VINCULAR')).not.toContain('280 caracteres');
    expect(edicao.salvar).not.toHaveBeenCalled();
  });
});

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
