import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DemonstracaoEngenharia } from '@/components/erp/telas/fichas/engenharia';
import type { LinhaEngenharia } from '@/lib/erp/cardapio-engenharia';

const linha: LinhaEngenharia = {
  id: '1', itemId: 'a', nome: 'Cheddar Bacon', rede: 'Teste', loja: 'Uma', vitrine: 'Principal',
  setor: 'Hambúrgueres', subsetor: 'Casa', canal: 'IFOOD', dia: '2026-12-29', turno: 'Almoço',
  versaoFicha: 'v2', unidades: 128, preco: 4500, custo: 1629, taxa: 121,
  farol: { aBp: 2000, bBp: 2600, cBp: 3000, dBp: 3500 }, base: 'ESTIMADA',
};
const dados = {
  atual: [linha, { ...linha, id: '2', nome: 'Especial', itemId: 'b', custo: null }],
  anterior: [{ ...linha, dia: '2026-11-29', custo: 1305 }],
  cortes: { mixBp: 2000, contribuicao: 1500 },
};
const render = (d: Parameters<typeof DemonstracaoEngenharia>[0]['dados']) =>
  renderToStaticMarkup(createElement(DemonstracaoEngenharia, { dados: d }));

describe('Leitura visual da engenharia', () => {
  it('mantém o aviso sem montar dados de demonstração automaticamente', () => {
    const h = render(null);
    expect(h.match(/Vendas por item sem cobertura comprovada/g)).toHaveLength(1);
    expect(h).toContain('iFood');
    expect(h).toContain('C10');
    expect(h.match(/class="eng-quadrante"/g)).toHaveLength(4);
    expect(h).not.toMatch(/eng-bolha|eng-tick|eng-rastros|0 itens|0 unidades/);
    expect(h).not.toContain('Dados ilustrativos');
  });
  it('usa as mesmas métricas e grupos na tabela, no gráfico e na legenda', () => {
    const h = render(dados);
    expect(h).not.toContain('data-neutro="true"');
    expect(h.match(/class="eng-quadrante"/g)).toHaveLength(4);
    for (const texto of ['Dados ilustrativos', '<table', 'Farol CMV', 'Itens sem dados', 'Quebra-cabeças',
      'Cavalos de batalha', 'Abacaxis', 'Estrelas', '36,2%', '27,50', 'Especial', 'Custo histórico pendente']) expect(h).toContain(texto);
    expect(h).not.toContain('NaN');
    expect(h).not.toContain('Infinity');
  });
  it('não aceita URL como foto e não inventa valor sem custo ou taxa', () => {
    const h = render({ ...dados, fotosJpeg: { a: 'https://invalid.example/x' } });
    expect(h).not.toContain('invalid.example');
    const sem = render({ ...dados, atual: [{ ...linha, taxa: null }] });
    expect(sem).toContain('Sem produtos elegíveis');
    expect(sem).not.toContain('27,50');
  });
  it('não confirma cobertura quando a amostra está vazia', () => {
    const h = render({ ...dados, atual: [], anterior: [] });
    expect(h).toContain('Cobertura pendente');
    expect(h).toContain('data-neutro="true"');
    expect(h.match(/class="eng-quadrante"/g)).toHaveLength(4);
    expect(h).not.toContain('Todos os produtos têm dados suficientes');
  });
  it('identifica a base atual na tabela e na bolha sem depender de abrir a ficha', () => {
    const h = render(dados);
    expect(h).toMatch(/aria-label="Cheddar Bacon · [^"]+estimada/i);
    expect(h).toMatch(/<small[^>]*>Estimada<\/small>/);
    const real = render({ ...dados, atual: [{ ...linha, base: 'REALIZADA' }] });
    expect(real).toMatch(/<small[^>]*>Realizada<\/small>/);
  });
  it('mantém a amostra atual disponível quando os períodos se sobrepõem', () => {
    const h = render({ ...dados, anterior: [linha] });
    expect(h).toContain('Comparação indisponível');
    expect(h).toContain('27,50');
  });
  it('oferece orientação nos quatro cartões inclusive sem apontador', () => {
    const h = render(dados);
    for (const acao of ['Manter e destacar', 'Revisar custo e preço', 'Testar destaque', 'Rever ou tirar']) expect(h).toContain(acao);
    expect(h.match(/aria-label="Entender [^"]+"/g)).toHaveLength(4);
  });
  it('desativa a comparação e explica a falta de uma base comparável', () => {
    for (const anterior of [[], [linha], [{ ...dados.anterior[0], custo: null }], [{ ...dados.anterior[0], itemId: 'outro' }]]) {
      const h = render({ ...dados, anterior });
      expect(h).toMatch(/role="switch"[^>]*disabled/);
      expect(h).toContain('Comparação indisponível');
      expect(h).not.toContain('contorno tracejado');
      expect(h).not.toContain('CMV anterior');
    }
    expect(render(dados)).not.toMatch(/role="switch"[^>]*disabled/);
  });
  it('reutiliza as cinco faixas das fichas e distingue o total da lista', () => {
    const atual = [1629, 639, 1339, 1148, 1060].map((custo, i) => ({
      ...linha, custo, preco: [4500, 2250, 4210, 3790, 4000][i], id: String(i), itemId: 'p' + i,
      nome: 'Produto ' + i, farol: { aBp: 2700, bBp: 2900, cBp: 3100, dBp: 3500 },
    }));
    const html = render({ ...dados, atual, anterior: [] });
    const tabela = html.slice(html.indexOf('<tbody'), html.indexOf('</tbody>'));
    const linhas = tabela.split('<tr ').slice(1);
    expect(html).toContain('Lista · 5 de 5 produtos');
    for (const [i, [cor, texto, cmv]] of [
      ['vermelho', 'Crítico', '36,2%'], ['verde', 'Favorável', '28,4%'], ['laranja', 'Atenção', '31,8%'],
      ['amarelo', 'Confortável', '30,3%'], ['azul', 'Muito favorável', '26,5%'],
    ].entries()) {
      expect(linhas[i]).toContain('bg-cmv-' + cor);
      expect(linhas[i]).toContain(texto);
      expect(linhas[i]).toContain(cmv);
    }
  });
  it('usa a busca e o botão de filtros da lista e identifica a demonstração', () => {
    const html = render(dados);
    expect(html).toContain('Buscar produto pelo nome');
    expect(html).toMatch(/>Filtro<\/button>/);
    expect(html).toContain('Dados ilustrativos');
    expect(html).not.toContain('Editar ficha');
  });
  it('mostra o método clássico por padrão e identifica os cortes alternativos', () => {
    const atual = render({ atual: [linha], anterior: [] });
    expect(atual).toContain('Método clássico');
    expect(atual).toContain('70,0%');
    expect(atual).toContain('Contribuição por unidade');
    expect(render(dados)).toContain('Cortes personalizados');
  });

  it('distingue a falta de integração, o zero confirmado e a cobertura incompleta', () => {
    const sem = render(null);
    expect(sem).toContain('Vendas por item sem cobertura comprovada');
    expect(sem).toContain('Engenharia de cardápio');
    const zero = render({ ...dados, atual: [{ ...linha, unidades: 0 }] });
    expect(zero).toContain('Nenhuma venda no período');
    expect(zero).toContain('Sem vendas · 1');
    expect(zero).not.toContain('Itens sem dados · 1');
    expect(zero).not.toContain('eng-bolha');
    const parcial = render({ ...dados, coberturaAnterior: 'PARCIAL' });
    expect(parcial).toContain('Cobertura incompleta no período anterior');
    expect(parcial).not.toContain('contorno tracejado');
    expect(parcial).toContain('O anel indica a faixa de CMV');
  });
});
