import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DadosDaFicha, ResultadosDasFichas } from '@/components/erp/telas/fichas/resultados';
import { PrecoEMargemPorCanal } from '@/components/erp/telas/fichas/custo-por-canal';
import { TelaListaFichas, type LinhaNaTela } from '@/components/erp/telas/fichas/lista';
import { ORDEM_DOS_CANAIS } from '@/lib/erp/canal-campos';
import { entradaParaTela } from '@/lib/erp/preco-campos';
import { cmvDoCanal } from '@/lib/erp/cmv-produto-campos';
import { contaDaFicha, deSeguroDaFicha, lerFiltrosDeFicha, queryDosFiltrosDeFicha, type CustoDaFicha } from '@/lib/erp/ficha-campos';
import { apurarVendasPorFicha, filtrarClasse, ultimosTrintaDiasFechados, type VendasPorFicha } from '@/lib/erp/ficha-vendas';
import { resumirSaude } from '@/lib/erp/saude-do-cardapio';

const periodo = { de: '2026-12-01', ate: '2026-12-30' };
const recorte = { parceiroId: 'grupo', vitrines: ['v1', 'v2'], periodo };
type Item = VendasPorFicha['itens'][number];
const item = (fichaId: string, receitaCentavos: number, custoCentavos: number | null, opcoes: Partial<Item> = {}): Item => ({
  fichaId, receitaCentavos, custoCentavos, pedidoId: 'pedido', linhaId: fichaId, vitrineId: 'v1',
  dia: periodo.ate, unidades: 1, situacao: 'CONCLUIDA', ...opcoes,
});
const fonte: VendasPorFicha = {
  ...recorte, origem: 'IFOOD_ORDER_EVENTS_FINANCIAL', conciliada: true, coberturaCompleta: true,
  itens: [
    item('a', 5000, 1000, { unidades: 2 }), item('a', 3000, 1500, { vitrineId: 'v2', dia: periodo.de }),
    item('b', 1500, 400), item('c', 500, 100), item('d', 0, 0),
    item('e', 10000, 5000, { situacao: 'CANCELADA' }),
  ],
};
const vendas = apurarVendasPorFicha(recorte, fonte)!;
const fichas = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
const conta = (custo: number, precoCentavos: number | null = 10000) => cmvDoCanal({
  canal: 'IFOOD', custoDaFicha: { porRendimento: { num: BigInt(custo), den: 1n }, faltaPreco: [] }, embalagens: [], taxa: null,
}, { metaBp: 3000, precoCentavos, cortesDoFarol: { aBp: 2500, bBp: 3000, cBp: 3500, dBp: 4000 } });
const contas = new Map([
  ['a', [conta(2500)]], ['b', [conta(2800)]], ['c', [conta(3500)]], ['d', [conta(5000)]], ['e', [conta(2200, null)]],
]);
const saude = resumirSaude(fichas.map(f => ({ ...f, custoCompleto: true })), contas);
const filtros = lerFiltrosDeFicha({ vendasDe: periodo.de, vendasAte: periodo.ate, q: 'Torta' });
const render = (resultado: typeof vendas | null, resumo = saude) => renderToStaticMarkup(createElement(ResultadosDasFichas, {
  saude: resumo, base: '/erp/fichas', filtros, vendas: resultado,
}));

describe('C1 · receita reconciliada da ficha e classificação acumulada', () => {
  it('normaliza as datas no filtro e exige período ISO na apuração da curva', () => {
    const br = { de: '01/12/2026', ate: '30/12/2026' };
    expect(lerFiltrosDeFicha({ vendasDe: br.de, vendasAte: br.ate }).periodoVendas).toEqual(periodo);
    const itens = [item('a', 5000, 1000, { dia: '2026-11-15' })];
    expect(apurarVendasPorFicha({ ...recorte, periodo: br }, { ...fonte, periodo: br, itens })).toBeNull();
    expect(apurarVendasPorFicha(recorte, { ...fonte, itens })).toBeNull();
    expect(apurarVendasPorFicha({ ...recorte, periodo: br }, { ...fonte, periodo: br, itens: [] })).toBeNull();
  });

  it('une duas vitrines, exclui cancelamentos e não recalcula a curva ao filtrar a tabela', () => {
    expect(vendas).toMatchObject({ unidades: 6, receitaCentavos: 10000, custoCentavos: 3000 });
    expect(vendas.porFicha.get('a')).toEqual({ unidades: 3, receitaCentavos: 8000, classe: 'A' });
    expect(vendas.abc).toEqual({
      A: { fichas: 1, receitaCentavos: 8000 }, B: { fichas: 1, receitaCentavos: 1500 }, C: { fichas: 1, receitaCentavos: 500 },
    });
    expect(filtrarClasse(fichas, vendas, 'B')).toEqual([{ id: 'b' }]);
    expect(filtrarClasse(fichas, vendas, 'sem')).toEqual([{ id: 'd' }, { id: 'e' }]);
    expect(vendas.porFicha.has('e')).toBe(false);
    expect(vendas.porFicha.get('d')?.classe).toBeNull();
  });

  it('resolve empate por ID, preserva a classe do item que cruza o limite e aceita cortes em pontos-base', () => {
    const itens = ['d', 'a', 'c', 'b'].map(id => item(id, 2500, 1000));
    for (const ordem of [itens, [...itens].reverse()]) {
      const r = apurarVendasPorFicha(recorte, { ...fonte, itens: ordem }, { aBp: 4000, bBp: 7500 })!;
      expect(filtrarClasse(fichas, r, 'A')).toEqual([{ id: 'a' }, { id: 'b' }]);
      expect(filtrarClasse(fichas, r, 'B')).toEqual([{ id: 'c' }]);
      expect(filtrarClasse(fichas, r, 'C')).toEqual([{ id: 'd' }]);
    }
    expect(() => apurarVendasPorFicha(recorte, fonte, { aBp: 9000, bBp: 8000 })).toThrow(RangeError);
  });

  it('rejeita outra conta, janela, vitrine, repetição, receita ausente e cobertura parcial', () => {
    const recusas: Partial<VendasPorFicha>[] = [
      { parceiroId: 'outra' }, { vitrines: ['v1'] }, { vitrines: ['v1', 'v1'] },
      { conciliada: false }, { coberturaCompleta: false }, { periodo: { ...periodo, de: '2026-12-02' } },
      { itens: [fonte.itens[0], fonte.itens[0]] },
      ...[{ receitaCentavos: null }, { fichaId: null }, { unidades: -1 }, { vitrineId: 'v3' }, { dia: '2026-12-31' }]
        .map(mudanca => ({ itens: [item('x', 1200, 200, mudanca)] })),
    ];
    for (const mudanca of recusas) expect(apurarVendasPorFicha(recorte, { ...fonte, ...mudanca })).toBeNull();
  });

  it('expõe o texto da pendência sem depender de aria-label em um elemento genérico', () => {
    const linha = renderToStaticMarkup(createElement(DadosDaFicha, { preco: null }));
    for (const html of [render(null), linha]) {
      expect(html).not.toContain('aria-label="Aguardando dados"');
      expect(html).toContain('<span class="sr-only">Aguardando dados</span>');
      expect(html.match(/aria-hidden="true">—<\/span>/g)?.length).toBe(html.split('—').length - 1);
    }
    expect(linha.match(/Aguardando dados/g)).toHaveLength(4);
  });

  it('mantém receita sem CMV quando falta custo histórico. Distingue ausência de venda zero confirmada', () => {
    expect(apurarVendasPorFicha(recorte, null)).toBeNull();
    const semCustos = apurarVendasPorFicha(recorte, { ...fonte, itens: [item('a', 800, null)] });
    expect(semCustos).toMatchObject({ custoCentavos: null, receitaCentavos: 800 });
    expect(render(semCustos).split('Distribuição dos faróis')[0]).toContain('Aguardando dados');
    const vazia = apurarVendasPorFicha(recorte, { ...fonte, itens: [] });
    expect(vazia).toMatchObject({ unidades: 0, receitaCentavos: 0 });
    expect(render(vazia)).toContain('Sem faturamento para classificar');
    const semReceita = render(vazia);
    expect(semReceita.replace(/<[^>]+>/g, ' ')).toMatch(/Vendas no período\s+0\s+R\$\s*0,00/);
    expect(semReceita).toContain('Sem faturamento para calcular o CMV');
    expect(semReceita.split('Curva ABC · faturamento')[1]).not.toContain('Aguardando dados');
    const semClasse = renderToStaticMarkup(createElement(DadosDaFicha, {
      preco: 0, venda: vendas.porFicha.get('d'),
    }));
    expect(semClasse).toContain('Sem classificação');
    expect(semClasse).not.toContain('Aguardando dados');
  });
});

describe('C1 · período, cards e leitura restrita das vendas', () => {
  it('lista, conta do detalhe e canais não tratam composição ou preço ausentes como custo zero', () => {
    const exibir = (custo: CustoDaFicha) => {
      const linha: LinhaNaTela = { id: 'p', nome: 'Prato', tipo: 'PRATO', descricao: null, rendimentoMilesimos: 1000,
        unidadeRendimento: 'UN', ativa: true, foto: null, itens: custo.itens.length, preparos: 0, validades: null,
        consumoImediato: true, classificacao: { secao: null, subsecao: null }, custo };
      const lista = renderToStaticMarkup(createElement(TelaListaFichas, {
        base: '/erp/fichas', filtros, linhas: [linha], total: 1, pagina: 1, paginas: 1, cmv: new Map(),
      }));
      expect(lista.match(/Dados indisponíveis · confira os produtos de venda/g)).toHaveLength(3);
      expect(lista).not.toContain('não se vende');
      const vazio = { LOJA: null, DELIVERY_PROPRIO: null, IFOOD: null };
      const canais = renderToStaticMarkup(createElement(PrecoEMargemPorCanal, {
        aqui: '/erp/fichas/p', podeConfigurar: false, dados: {
          entradas: ORDEM_DOS_CANAIS.map(canal => entradaParaTela({ canal, custoDaFicha: custo, embalagens: [], taxa: null })),
          precosProprios: vazio, metasDeCmv: vazio, faixas: vazio, ofertados: { LOJA: true, DELIVERY_PROPRIO: true, IFOOD: true },
          impressaoDosCustos: 'teste', impressaoDosPrecos: 'teste',
        },
      }));
      return [lista, contaDaFicha(custo, 1000, 'UN', 'PRATO'), canais];
    };
    const zero = { num: 0n, den: 1n }, conhecido = { num: 150n, den: 1n };
    const pendente = { total: zero, porRendimento: zero, itens: [], semPreco: [], preparosIncompletos: [], faltaPreco: ['composição pendente'] };
    const semPreco = { ...pendente, itens: [null], semPreco: ['Pão'], faltaPreco: ['Pão'] };
    for (const custo of [pendente, semPreco]) for (const texto of exibir(custo)) {
      expect(texto).toContain(custo === pendente ? 'Composição pendente' : 'Custo não informado');
      expect(texto).not.toMatch(/R\$\s*0,00/);
    }
    for (const texto of exibir({ ...semPreco, itens: [conhecido, null], porRendimento: conhecido, total: conhecido })) {
      expect(texto).toMatch(/R\$\s*1,50/);
    }
  });
  it('respeita o dia de São Paulo e mantém as datas no retorno autorizado', () => {
    expect(ultimosTrintaDiasFechados(new Date('2027-01-01T01:30:00.000Z'))).toEqual(periodo);
    const url = queryDosFiltrosDeFicha(filtros);
    expect(deSeguroDaFicha(url)).toBe(url);
    expect(deSeguroDaFicha(url, false)).toBe('q=Torta');
    expect(lerFiltrosDeFicha({ vendasDe: periodo.ate, vendasAte: periodo.de }).periodoVendas).toBeUndefined();
    expect(lerFiltrosDeFicha({ vendasDe: '2026-02-30', vendasAte: periodo.ate }).periodoVendas).toBeUndefined();
  });

  it('sem C10 mantém a ordem e um único traço acessível em cada indicador que depende de vendas', () => {
    const titulos = ['CMV Teórico · iFood', 'Distribuição dos faróis', 'Saúde das fichas', 'Vendas no período', 'Curva ABC · faturamento'];
    const separador = new RegExp(titulos.join('|'), 'g');
    for (const resumo of [saude, resumirSaude([], new Map())]) {
      const html = render(null, resumo);
      expect(html.match(separador)).toEqual(titulos);
      const [aviso, cmv, , , unidades, abc] = html.split(separador);
      expect(aviso).toContain('Aguardando dados de vendas por item do iFood (C10)');
      for (const cartao of [cmv, unidades, abc]) {
        expect(cartao.match(/—/g)).toHaveLength(1);
        expect(cartao.match(/Aguardando dados/g)).toHaveLength(1);
      }
      expect(html).not.toContain('R$');
      expect(html).not.toContain('Fichas por classe');
      expect(html).not.toContain('Sem classificação');
      if (resumo.ifood?.metaBp != null) expect(cmv).toContain('Meta iFood 30%');
      else expect(cmv).not.toContain('Meta iFood');
    }
  });

  it('mostra uma só contagem de prontas mesmo quando os faróis têm os mesmos totais', () => {
    const quatro = fichas.filter(f => f.id !== 'd').map(f => ({ ...f, custoCompleto: true }));
    const html = render(null, resumirSaude(quatro, contas));
    const texto = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(texto.match(/3 de 4/g)).toHaveLength(1);
    expect(texto).toContain('Saúde das fichas 3 de 4');
    expect(texto).not.toMatch(/3 prontos?|3 prontas?|3\s*\/\s*4/);
    expect(texto).toContain('1 pendente');
    expect(texto).toContain('3 calculadas');
    expect(texto).toContain('4 ofertadas no iFood');
  });

  it('preserva os atalhos e a legenda dos faróis mesmo sem C10', () => {
    const html = render(null);
    const legenda = html.split('aria-label="Legenda dos faróis"')[1];
    for (const rotulo of ['Muito favorável', 'Favorável', 'Confortável', 'Atenção', 'Crítico']) {
      expect(legenda).toContain(rotulo);
    }
    expect(html).toContain('q=Torta&amp;tipo=PRATO&amp;faixaCmv=IFOOD-critico&amp;vendasDe=2026-12-01');
    expect(saude.ifood).toEqual({ metaBp: 3000, farois: { muitoFavoravel: 0, favoravel: 2, confortavel: 1, atencao: 0, critico: 1 } });
    expect(saude.prontos).toBe(4);
  });

  it('usa custo vendido de 30 sobre receita 100, separando venda do preço da ficha', () => {
    const html = render(vendas);
    expect(html).toContain('Fichas por classe');
    expect(html).not.toContain('Aguardando dados');
    for (const valor of ['30,0%', '80,0%', '15,0%', '5,0%', '100,00']) expect(html).toContain(valor);
    const linha = renderToStaticMarkup(createElement(DadosDaFicha, { venda: vendas.porFicha.get('a'), preco: 2190 }));
    expect(linha).toContain('Preço interno iFood');
    expect(linha).toContain('21,90');
    expect(linha).toContain('80,00');
    expect(linha).not.toContain('65,70');
  });
});
