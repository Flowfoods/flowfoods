import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SimuladorDisponibilidade } from '@/components/erp/telas/fichas/simulador-disponibilidade';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import { ConferenciaDisponibilidade, conferirRecorte, semSelecao, type Selecao } from '@/components/erp/telas/fichas/conferencia-disponibilidade';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';
import { linhasDaProjecao } from '@/lib/integracoes/core/linhas-cardapio';

const dados: Grade = { vitrines: [{ chave: 'a', nome: 'Centro' }], selecionada: 'a',
  cobertura: 'itens', observadoEm: '2026-12-30T12:00:00.000Z', linhas: [
    { chave: 'i', nome: 'Batata', categoriaId: 'f', categoria: 'Fritas', grupo: null, contexto: 'Padrão',
      principal: null, ficha: null, pausas: ['categoria'], pendente: false, descricao: null, financeiro: null },
  ] };
const abrir = (grade = dados, base = '/erp') =>
  renderToStaticMarkup(createElement(Disponibilidade, { dados: grade, base, parceiro: 'Alfa Burger' }));

describe('Disponibilidade de cadastro em modo de consulta', () => {
  it('não identifica uma ocorrência pelo texto substituto de um nome ausente na V1', () => {
    for (const nomeProduto of [null, 'Item sem nome']) {
      const linhas = linhasDaProjecao({ versao: 1, inventario: {
        catalogoId: 'cardapio', grupoId: null, categorias: [
          { id: 'cat', nome: 'Pratos', status: 'AVAILABLE', itens: [
            { id: 'id', nome: null, nomeProduto, status: 'AVAILABLE', produtoId: 'p', itemContextoId: 'c', codigoExterno: null },
          ] },
        ],
      } }, 'vitrine', false);
      expect(linhas[0].nome).toBe('Item sem nome');
      const resumo = conferirRecorte(linhas, linhas, new Set([linhas[0].chave]));
      expect(resumo.selecionadas).toHaveLength(nomeProduto === null ? 0 : 1);
    }
  });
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
  it('só o ensaio separado oferece comandos de simulação', () => {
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

describe('Conferência em lote na captura salva', () => {
  const item = { ...dados.linhas[0], nome: 'Molho', chave: 'opaca-padrao', pausas: [] };
  const salao = { ...item, chave: 'opaca-salao', contexto: 'Salão', pausas: ['item'] };
  const extra = { ...item, chave: 'opaca-extra', grupo: 'Extras', principal: 'Sanduíche', pausas: ['grupo'] };
  const pendente = { ...item, chave: 'opaca-pendente', nome: 'Caldo', pendente: true };
  const todas = [item, salao, extra, pendente];
  function montar(selecao: Selecao, linhas = todas) {
    return renderToStaticMarkup(createElement(ConferenciaDisponibilidade, {
      todas, linhas, selecao, mudar: () => { throw Error('A montagem não altera a seleção.'); },
      renderizarLista: (exibir, marcar) => createElement('ul', null, exibir.map((l, i) =>
        createElement('li', { key: i }, l.nome, marcar?.(l)))),
    }));
  }

  it('oferece entrada explícita nos dois perfis sem selecionar nem expor chaves de ocorrência', () => {
    for (const base of ['/erp', '/rodolfo/erp/teste']) {
      const html = abrir({ ...dados, linhas: todas, cobertura: 'itensEComplementos' }, base);
      expect(html).toContain('Conferir em lote');
      expect(html).not.toMatch(/type="checkbox"|opaca-|Selecionados:|Revisar seleção|Impedidos no recorte/);
    }
    for (const alteracao of [{ linhas: [] }, { cobertura: null }, { observadoEm: 'inválido' },
      { selecionada: null }, { vitrines: [...dados.vitrines, ...dados.vitrines] }]) {
      expect(abrir({ ...dados, ...alteracao })).not.toMatch(/Conferir em lote|Selecionados:|Impedidos no recorte/);
    }
  });

  it('começa vazio e distingue o mesmo nome em dois contextos e em um complemento', () => {
    const html = montar(semSelecao());
    expect(html).toContain('Conferência em lote');
    expect(html).toContain('Selecionados: 0 de 4');
    expect(html).toContain('Impedidos no recorte: 1');
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(html).toContain('Selecionar Molho · Fritas · Padrão');
    expect(html).toContain('Selecionar Molho · Fritas · Salão');
    expect(html).toContain('Selecionar Molho · Fritas · Extras · Sanduíche · Padrão');
    expect(html).not.toMatch(/checked=|Selecionar Caldo|opaca-|<form|Pausar|Reativar|Simular|<a /);
    for (const controle of ['Selecionar recorte', 'Revisar seleção', 'Desfazer', 'Limpar seleção']) {
      expect(html).toContain(controle);
    }
  });

  it('revisa só as ocorrências válidas do recorte, separando restrições próprias e herdadas dos ativos', () => {
    const marcadas = new Set([...todas.map(l => l.chave), 'opaca-fora']);
    const html = montar({ ...semSelecao(), marcadas });
    expect(html.match(/checked=""/g)).toHaveLength(3);
    expect(html).toContain('Ativos no cadastro: 1');
    expect(html).toContain('Com restrição: 2');
    expect(html).toContain('Impedidos no recorte: 1');
    const revisao = montar({ ...semSelecao(), marcadas, revisando: true }, [item, extra, pendente]);
    expect(revisao).toContain('Selecionados: 2 de 3');
    expect(revisao).toContain('Com restrição: 1');
    expect(revisao).toContain('Voltar ao recorte');
    expect(revisao.match(/<li>/g)).toHaveLength(2);
    expect(revisao).not.toMatch(/Caldo|opaca-|type="checkbox"/);
  });

  it('não libera identidade ambígua ou repetida ao ocultar a outra linha pelo filtro', () => {
    const fora = { ...item, nome: 'Pão', pausas: ['categoria'] };
    const homonimo = { ...salao, chave: 'opaca-homonimo', nome: ' MOLHO ' };
    const duvidosas = [item, salao, { ...extra, principal: null }, pendente,
      { ...item, nome: 'Sem chave', chave: '' }, { ...item, nome: 'Outro', chave: 'opaca-2', contexto: 'Contexto ambíguo' }];
    const resumo = conferirRecorte([...duvidosas, fora, homonimo], duvidosas, new Set(duvidosas.map(l => l.chave)));
    expect(resumo.elegiveis).toEqual([]);
    expect(resumo.selecionadas).toEqual([]);
    for (const l of duvidosas) expect(resumo.impedimento(l)).toBeTruthy();
  });
});
