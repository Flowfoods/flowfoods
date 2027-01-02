import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SimuladorDisponibilidade } from '@/components/erp/telas/fichas/simulador-disponibilidade';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';

const dados: Grade = { vitrines: [{ chave: 'a', nome: 'Centro' }], selecionada: 'a',
  cobertura: 'itens', observadoEm: '2026-12-30T12:00:00.000Z', linhas: [
    { chave: 'i', nome: 'Batata', categoriaId: 'f', categoria: 'Fritas', grupo: null, contexto: 'Padrão',
      principal: null, ficha: null, pausas: ['categoria'], pendente: false, descricao: null, financeiro: null },
  ] };
const abrir = (grade = dados, base = '/erp') =>
  renderToStaticMarkup(createElement(Disponibilidade, { dados: grade, base, parceiro: 'Alfa Burger' }));

describe('Disponibilidade de cadastro em modo de consulta', () => {
  it('distingue restrição, cobertura e ausência de previsão, sem botões de comando', () => {
    const h = abrir();
    for (const trecho of ['>Disponibilidade<', 'Batata', 'categoria', 'Complementos não consultados', 'Filtro',
      'Consultar itens pausados', 'Somente leitura', 'Estoque', 'horários']) expect(h).toContain(trecho);
    expect(h).not.toMatch(/type="checkbox"|>Pausar<|>Reativar<|Sem previsão|0 min|R\$/);
    expect(abrir(dados, '/rodolfo/erp/x')).not.toContain('/erp/integracoes/itens-pausados');
  });
  it('separa o estado observado da venda atual em cada item e complemento, inclusive pausas e incertezas', () => {
    const l = dados.linhas[0];
    const h = abrir({ ...dados, cobertura: 'itensEComplementos', linhas: [
      { ...l, chave: 'ativo', pausas: [] },
      { ...l, chave: 'pendente', pausas: [], pendente: true },
      { ...l, chave: 'pausa', pausas: ['item'] },
      { ...l, chave: 'adicional', nome: 'Molho', grupo: 'Extras', pausas: ['categoria'] },
    ] });
    const linhas = h.match(/<li .*?<\/li>/gs) ?? [];
    expect(linhas).toHaveLength(4);
    for (const linha of linhas) {
      expect(linha).toContain('Estado no cadastro');
      expect(linha).toContain('Disponível para venda agora?');
      expect(linha).toContain('Sem confirmação');
      expect(linha).not.toMatch(/>Sim<|>Não<|>Pausar<|>Reativar</);
    }
    for (const estado of ['Ativo no cadastro', 'Pausado', 'Restrição observada', 'A confirmar']) {
      expect(linhas.filter(linha => linha.includes(estado))).toHaveLength(1);
    }
    expect(abrir({ ...dados, observadoEm: null })).not.toContain('Disponível para venda agora?');
  });
  it('só o ensaio separado oferece seleção manual e comandos de simulação', () => {
    const op = { parceiro: 'a', loja: 'l1', vitrine: 'a', usuario: 'dono', alcance: ALCANCE_FLOWFOODS };
    const h = renderToStaticMarkup(createElement(SimuladorDisponibilidade, {
      op, linhas: dados.linhas, inicio: Date.parse(dados.observadoEm!),
    }));
    expect(h).toContain('Simular pausa');
    expect(h).toContain('Simular reativação');
    expect(h).not.toContain('checked=""');
    expect(abrir()).not.toContain('Simular pausa');
    const observada = renderToStaticMarkup(createElement(SimuladorDisponibilidade, {
      op, linhas: [{ ...dados.linhas[0], pausas: ['item'] }], inicio: Date.parse(dados.observadoEm!),
    }));
    expect(observada).toContain('Retorno a confirmar');
    expect(observada).toContain('Duração a confirmar');
    expect(observada).not.toMatch(/0 min|0 inícios|Sem previsão|checked=""/);
  });
  it('mantém a vitrine ao consultar pausas e separa leitura vazia de restrições', () => {
    const h = abrir();
    expect(h).toContain('/erp/integracoes/itens-pausados?fonte=a');
    expect(h).toContain('Restrição observada');
    const vazio = abrir({ ...dados, linhas: [] });
    expect(vazio).toContain('Nenhum item nesta leitura.');
    expect(vazio).not.toContain('Aguardando leitura');
    const pausado = abrir({ ...dados, linhas: [{ ...dados.linhas[0], pausas: ['item'] }] });
    expect(pausado).toContain('Retorno a confirmar');
    expect(pausado).not.toContain('Restrição observada');
    const indefinido = abrir({ ...dados, linhas: [{ ...dados.linhas[0], pausas: ['item'], previsao: 'Sem previsão' }] });
    expect(indefinido).toContain('text-atencao');
    expect(indefinido).toContain('Sem previsão');
  });
  it('o atalho do resumo restringe à mesma vitrine, conta restrições e mostra a foto autorizada', () => {
    const l = dados.linhas[0];
    const h = renderToStaticMarkup(createElement(Disponibilidade, { base: '/erp', parceiro: 'Teste', restritas: true,
      dados: { ...dados, totalVitrinesLoja: 4, linhas: [{ ...l, ficha: { id: 'abc', nome: '', foto: 'hash' } },
        { ...l, nome: 'Pão ativo', chave: 'v', pausas: [] }] } }));
    expect(h).toContain('1 de 4 vitrines');
    expect(h).toContain('/erp/fichas/abc/foto?v=hash');
    expect(h).toContain('grayscale');
    expect(h).toContain('1 de 2 no recorte');
    expect(h).not.toContain('Pão ativo');
  });
  it('não transforma a falta de captura em zero', () => {
    const h = abrir({ ...dados, cobertura: null, linhas: [], observadoEm: null });
    expect(h).toContain('Aguardando leitura');
    expect(h).not.toContain('0 pausados');
  });
});
