import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OfertaPreco } from '@/components/erp/telas/fichas/oferta-preco';
import type { DadosPrecoOferta } from '@/lib/erp/oferta-preco';
import { precoEmCentavos, simularPrecoOferta, transicaoRascunho, type BaseOfertaPreco, type PedidoRascunho } from '@/lib/erp/oferta-preco-campos';

function base(i = 0): BaseOfertaPreco {
  return { metaBp: 3000, atual: 2000, interno: 2450, cortes: { aBp: 2000, bBp: 2500, cBp: 3000, dBp: 3500 },
    entrada: { canal: 'IFOOD', taxa: { comissaoBp: 1200, pagamentoBp: 200 },
      custoDaFicha: { porRendimento: { num: String(5000 + i * 1000), den: '10' }, faltaPreco: [] },
      embalagens: [{ nome: 'Caixa', insumoId: 'caixa', unidade: 'UN', quantidadeMilesimos: 1000,
        insumo: { precoEmbalagemCentavos: 100, taxaEntregaCentavos: 0, conteudoMilesimos: 1000, ultimaCompra: null } }],
    } };
}

describe('C5 · simulador por oferta', () => {
  it('recalcula seis receitas e taxas sem alterar a origem e conserva o arredondamento ,90', () => {
    for (let i = 0; i < 6; i++) {
      const b = base(i), original = structuredClone(b);
      const conta = simularPrecoOferta(b, '25,00');
      expect(conta.simulado?.cmv).toEqual((24 + 4 * i) + ',0%');
      expect(conta.simulado?.taxa).toEqual('R$ 3,50');
      expect(conta.simulado?.contribuicao).toContain((15 - i) + ',50');
      expect(conta.sugerido).toBe([2090, 2390, 2690, 3090, 3390, 3690][i]);
      expect(conta.variacao).toMatchObject({ percentual: '25,0%', seta: '↑' });
      expect(b).toEqual(original);
    }
    const outro = base();
    outro.entrada.canal = 'LOJA';
    outro.entrada.taxa = null;
    expect(simularPrecoOferta(outro, '25,00').simulado).toMatchObject({ cmv: '20,0%', taxa: 'R$ 0,00' });
  });

  it('mantém custo e sugestão sem preço iFood, taxa ausente e custo parcial não fabricam margem', () => {
    const b = { ...base(), atual: null };
    expect(simularPrecoOferta(b, '25')).toMatchObject({ variacao: null, atual: null, sugerido: 2090, simulado: { cmv: '24,0%' } });
    b.entrada.taxa = null;
    expect(simularPrecoOferta(b, '25').simulado?.contribuicao).toBeNull();
    b.entrada.custoDaFicha.faltaPreco.push('Ingrediente');
    expect(simularPrecoOferta(b, '25')).toMatchObject({ custo: null, simulado: null, sugerido: null });
    expect(precoEmCentavos(0)).toBe(0);
    expect(precoEmCentavos(null)).toBeNull();
    expect(precoEmCentavos(12.999)).toBeNull();
  });

  it('recusa preço inválido, aprovação sem rascunho, versão antiga e repetição de reversão', () => {
    const p: PedidoRascunho = { acao: 'SALVAR', oferta: 'a', vitrine: 'v', revisao: 'b', anterior: null, preco: '19,90' };
    for (const preco of ['-2', '0', '1,012', 'NaN', '100001', '20', '']) expect(transicaoRascunho(base(), { ...p, preco })).toBeNull();
    expect(transicaoRascunho(base(), p)).toEqual({ acao: 'SALVAR', preco: 1990 });
    expect(transicaoRascunho(base(), { ...p, acao: 'APROVAR' })).toBeNull();
    const ultimo = { id: 'evento', acao: 'SALVAR' as const, preco: 1990, quando: '2026-01-30T00:00:00Z' };
    expect(transicaoRascunho(base(), { ...p, acao: 'APROVAR' }, ultimo)).toBeNull();
    const aprovar = { ...p, anterior: ultimo.id, acao: 'APROVAR' as const };
    expect(transicaoRascunho(base(), aprovar, ultimo)).toEqual({ acao: 'APROVAR', preco: 1990 });
    expect(transicaoRascunho(base(), { ...aprovar, acao: 'REVERTER' }, { ...ultimo, acao: 'APROVAR' })?.acao).toBe('REVERTER');
    expect(transicaoRascunho(base(), { ...aprovar, acao: 'REVERTER' }, { ...ultimo, acao: 'REVERTER' })).toBeNull();
  });

  it('separa captura, ficha e simulação no HTML sem disponibilizar gravação fora do laboratório', () => {
    const linha = { chave: 'a', categoriaId: 'c', categoria: 'Pratos', nome: 'Teste', contexto: 'Padrão', pausas: [],
      grupo: null, principal: null, descricao: null, pendente: false, ficha: { id: 'f', nome: 'Ficha', foto: null },
      financeiro: { preco: null, interno: 24.5, cmv: null, faixa: 'semDados' as const } };
    const dados: DadosPrecoOferta = { grade: { vitrines: [{ chave: 'v', nome: 'Loja' }], selecionada: 'v', observadoEm: '2026-01-30T00:00:00Z',
      cobertura: 'itens', totalVitrinesLoja: 4, linhas: [linha] }, linha, pendencia: null, simulacao: {
        base: { ...base(), atual: null }, revisao: 'r', laboratorio: false, historico: [] } };
    const html = renderToStaticMarkup(createElement(OfertaPreco, { dados, base: '/erp/fichas' }));
    expect(html).toContain('1 de 4 vitrines');
    const semLeitura = { ...dados, grade: { ...dados.grade, observadoEm: null, cobertura: null, linhas: [] }, linha: null, simulacao: null };
    expect(renderToStaticMarkup(createElement(OfertaPreco, { dados: semLeitura, base: '/erp/fichas' }))).not.toContain('1 de 4 vitrines');
    for (const trecho of ['Preço da captura pendente', 'Preço interno da ficha', 'Preço simulado', 'Usar sugestão',
      'Sem complementos consultados', 'Publicação bloqueada']) expect(html).toContain(trecho);
    expect(html).not.toContain('Salvar rascunho');
  });
});
