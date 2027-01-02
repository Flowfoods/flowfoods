import { createElement, type ComponentProps, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';
import type { Grade, LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { VincularOferta, type ControlesDaGrade } from '@/components/erp/telas/fichas/vincular-oferta';
import { WEBP_LIMPO } from './erp-fotos-teste';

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
  it('informa hora de Brasília, alcance da loja e conteúdo da captura antes da busca, mesmo sem ofertas', () => {
    const observadoEm = '2027-01-02T01:45:00.000Z';
    for (const linhas of [[item], []]) {
      const html = abrir({ ...grade, linhas, observadoEm, cobertura: 'itensEComplementos', totalVitrinesLoja: 4 });
      const topo = html.split('</header>')[0].split('id="gi-busca"')[0];
      expect(topo).toContain('Empresa: Exemplo');
      expect(topo).toContain('dateTime="' + observadoEm + '"');
      expect(topo).toMatch(/01\/01\/2027.*22:45.*Brasília/);
      expect(topo).toContain('1 de 4 vitrines da loja');
      expect(topo).toContain('Itens e complementos');
      expect(html.match(/01\/01\/2027/g)).toHaveLength(1);
    }
    const topo = abrir({ ...grade, totalVitrinesLoja: 1 }).split('id="gi-busca"')[0];
    expect(topo).toContain('1 de 1 vitrine');
    expect(topo).toContain('Os complementos não foram consultados.');
  });

  it('não inventa data nem quantidade de vitrines quando o alcance é desconhecido', () => {
    for (const observadoEm of [null, 'data inválida']) {
      const html = abrir({ ...grade, observadoEm, totalVitrinesLoja: 0 });
      expect(html).not.toMatch(/Invalid Date|1 de 0|<time\b|Brasília/);
      expect(html).toContain('Data da captura indisponível');
    }
    const semCaptura = abrir({ ...grade, observadoEm: null, cobertura: null, linhas: [] });
    expect(semCaptura).not.toMatch(/Data da captura|<time\b|Cobertura desta tela/);
  });

  it('separa o nome completo da categoria e a contagem, inclusive com três dígitos e ofertas homônimas', () => {
    const categoria = 'Combos de hambúrguer artesanal e acompanhamentos para compartilhar';
    const nome = 'Hambúrguer vegetariano com cebola caramelizada e queijo da Serra da Canastra';
    const linhas = Array.from({ length: 131 }, (_, i) => ({ ...item, chave: String(i), nome, categoria }));
    const [controles, ...cartoes] = abrir({ ...grade, linhas }).split('<article>');
    expect(controles).toContain('<span>' + categoria + '</span><b>131</b>');
    expect(controles).toContain('Todos <b>131</b>');
    expect(controles).toContain('Sem ficha <b>131</b>');
    expect(controles).toContain('131 de 131');
    expect(cartoes).toHaveLength(131);
    expect(cartoes[130]).toContain('<strong>' + nome + '</strong>');
    expect(cartoes[130]).toContain('Detalhes de ' + nome + ' · ' + categoria + ' · Oferta 131');
  });

  it('destaca o preço observado e a foto local, preservando a paleta dos anéis, o estado e as ausências', () => {
    const miniaturaComercial = 'data:image/webp;base64,' + Buffer.from(WEBP_LIMPO).toString('base64');
    const cores = { muitoFavoravel: 'azul', favoravel: 'verde', confortavel: 'amarelo', atencao: 'laranja', critico: 'vermelho' };
    const linhas: LinhaGrade[] = (Object.keys(cores) as (keyof typeof cores)[]).map((faixa, i) => ({
      ...item, chave: faixa, pausas: i ? [] : ['item'], miniaturaComercial,
      financeiro: { preco: 29.9, interno: 18, cmv: '25%', faixa },
    }));
    const cartoes = abrir({ ...grade, linhas }).split('<article>').slice(1);
    expect(cartoes).toHaveLength(5);
    for (const [i, cartao] of cartoes.entries()) {
      const trecho = cartao.split('</article>')[0];
      expect(trecho).toContain('var(--ff-cmv-' + Object.values(cores)[i] + ')');
      expect(trecho).toContain('src="' + miniaturaComercial + '"');
      expect(trecho).toContain('data-pausada="' + (i === 0) + '"');
      expect(trecho).toContain(i ? 'Ativo' : 'Pausado');
      expect(trecho).toMatch(/class="gi-preco">R\$\s29,90/);
      expect(trecho).not.toContain('18,00');
    }
    const parcial = { ...item, financeiro: { preco: null, cmv: null, faixa: 'semDados' } } as const;
    const cartao = abrir({ ...grade, linhas: [parcial] }).split('<article>')[1].split('</article>')[0];
    expect(cartao).toContain('class="gi-preco-pendente">Preço pendente');
    expect(cartao).toContain('var(--gi-neutro)');
    expect(cartao).toContain('aria-label="Sem foto"');
    expect(cartao).not.toMatch(/<img|R\$|0%/);
    const gratuito = { ...parcial, grupo: 'Extras', principal: 'Prato', financeiro: { ...parcial.financeiro, preco: 0 } };
    expect(abrir({ ...grade, cobertura: 'itensEComplementos', linhas: [gratuito] })).toMatch(/class="gi-preco">R\$\s0,00/);
    const semAcesso = abrir(grade);
    expect(semAcesso).not.toMatch(/gi-preco|Preço pendente|R\$/);
  });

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
