/** Mesa de fechamento: contrato puro e tela. Dados sintéticos; sem banco nem rede. */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MesaDeFechamentoDoDia, vitrinesDaMesaNaUrl } from '@/components/erp/telas/consultoria-mesa';
import {
  contribuicoesForaDaSelecao, montarMesaDeFechamento, selecaoDaMesa, somarVendas, type VitrineDaMesa,
} from '@/lib/integracoes/core/consultoria-mesa';

const vitrine = (chave: string, o: Partial<VitrineDaMesa> = {}): VitrineDaMesa => ({
  chave, nome: `Vitrine ${chave}`, marca: `Marca ${chave}`, incluida: true, leitura: 'publicado', explicacao: null,
  publicadaEm: '2026-12-02T12:30:00.000Z', revisaoPendente: false, falhaDaTentativa: null,
  vendas: { concluidos: '10', gmvConcluido: '100000', cancelados: '1' }, releitura: null, ...o,
});
const recorte = { base: '/erp/consultoria-delivery', loja: { id: 'loja-1', nome: 'Loja Delivery' }, fonte: 'a', dia: '2026-12-01', ambiente: 'PRODUCAO' as const };
const tela = (vitrines: VitrineDaMesa[]) => renderToStaticMarkup(
  MesaDeFechamentoDoDia({ ...recorte, resultado: { ok: true, mesa: montarMesaDeFechamento(vitrines) } }));

describe('seleção da URL', () => {
  const liberadas = ['a', 'b', 'c'];
  it('ausente inclui todas e a ordem segue o recorte, não a URL', () => {
    expect(selecaoDaMesa(undefined, liberadas)).toEqual(['a', 'b', 'c']);
    expect(selecaoDaMesa('', liberadas)).toEqual(['a', 'b', 'c']);
    expect(selecaoDaMesa(['c', 'a', 'c'], liberadas)).toEqual(['a', 'c']);
    expect(selecaoDaMesa('b', liberadas)).toEqual(['b']);
  });
  it('recusa chave fora do recorte, tipo inválido e lista vazia ou excessiva', () => {
    for (const valor of [['a', 'outra-loja'], 'outra', [1], [], {}, Array(7).fill('a')]) {
      expect(selecaoDaMesa(valor, liberadas)).toBeNull();
    }
  });
});

describe('soma exata', () => {
  it('soma inteiros grandes em BigInt e GMV sem dado contamina só o GMV', () => {
    expect(somarVendas([
      { concluidos: '9007199254740993', gmvConcluido: '10500000000002101', cancelados: '0' },
      { concluidos: '2', gmvConcluido: '1', cancelados: '3' },
    ])).toEqual({ concluidos: '9007199254740995', gmvConcluido: '10500000000002102', cancelados: '3' });
    expect(somarVendas([{ concluidos: '1', gmvConcluido: null, cancelados: '0' }, { concluidos: '1', gmvConcluido: '5', cancelados: '0' }]))
      .toEqual({ concluidos: '2', gmvConcluido: null, cancelados: '0' });
    expect(() => somarVendas([{ concluidos: '1.5', gmvConcluido: '0', cancelados: '0' }])).toThrow(RangeError);
  });
});

describe('situação da mesa', () => {
  it('pronto: todas as incluídas lidas; vazio oficial entra como zero confirmado', () => {
    const mesa = montarMesaDeFechamento([
      vitrine('a'), vitrine('b', { leitura: 'vazio-oficial', vendas: { concluidos: '0', gmvConcluido: '0', cancelados: '0' }, publicadaEm: '2026-12-02T12:31:00.000Z' }),
    ]);
    expect(mesa).toMatchObject({ situacao: 'pronto', cobertura: { esperadas: 2, incluidas: 2, lidas: 2 },
      totais: { concluidos: '10', gmvConcluido: '100000', cancelados: '1' }, ultimaPublicacao: '2026-12-02T12:31:00.000Z' });
  });
  it('parcial: ausência não vira zero e o total fica sem dado', () => {
    const mesa = montarMesaDeFechamento([vitrine('a'), vitrine('b', { leitura: 'ausente', vendas: null, publicadaEm: null })]);
    expect(mesa).toMatchObject({ situacao: 'parcial', totais: null, cobertura: { incluidas: 2, lidas: 1 } });
    const semLiberacao = montarMesaDeFechamento([vitrine('a', { leitura: 'sem-autorizacao', vendas: null })]);
    expect(semLiberacao).toMatchObject({ situacao: 'parcial', totais: null, ultimaPublicacao: null });
  });
  it('diferença: vínculo ou identidade a conferir e revisão pendente', () => {
    expect(montarMesaDeFechamento([vitrine('a'), vitrine('b', { leitura: 'vinculo-ambiguo', vendas: null })]).situacao).toBe('diferenca');
    expect(montarMesaDeFechamento([vitrine('a', { revisaoPendente: true })])).toMatchObject({ situacao: 'diferenca', totais: { concluidos: '10' } });
    // Fora da seleção, uma pendência não bloqueia o fechamento do recorte escolhido.
    expect(montarMesaDeFechamento([vitrine('a'), vitrine('b', { incluida: false, leitura: 'identidade-incompativel', vendas: null })]).situacao).toBe('pronto');
  });
  it('fora da seleção: contribuição é mudança de recorte, com ou sem leitura', () => {
    const mesa = montarMesaDeFechamento([
      vitrine('a'), vitrine('e', { incluida: false, vendas: { concluidos: '24', gmvConcluido: '106795', cancelados: '3' } }),
      vitrine('f', { incluida: false, leitura: 'ausente', vendas: null }),
    ]);
    expect(mesa.totais).toEqual({ concluidos: '10', gmvConcluido: '100000', cancelados: '1' });
    expect(contribuicoesForaDaSelecao(mesa).map(c => [c.vitrine.chave, c.vendas])).toEqual([
      ['e', { concluidos: '24', gmvConcluido: '106795', cancelados: '3' }], ['f', null],
    ]);
    expect(vitrinesDaMesaNaUrl({ ok: true, mesa })).toEqual(['a']);
    expect(vitrinesDaMesaNaUrl({ ok: true, mesa: montarMesaDeFechamento([vitrine('a')]) })).toEqual([]);
    expect(vitrinesDaMesaNaUrl({ ok: false, mensagem: 'x' })).toEqual([]);
  });
});

describe('tela', () => {
  it('mostra situação, origem do número e composição com o total das incluídas', () => {
    const html = tela([vitrine('a'), vitrine('b', { vendas: { concluidos: '5', gmvConcluido: '50050', cancelados: '0' } })]);
    expect(html).toContain('Pronto para conferir');
    expect(html).toContain('O que posso conferir agora?');
    expect(html).toContain('Abrir origem do número');
    expect(html).toContain('GMV com entrega dos pedidos concluídos');
    expect(html).toContain('2 liberadas · 2 incluídas · 2 com leitura');
    expect(html).toContain('Total das vitrines incluídas');
    expect(html).toContain('R$ 1.500,50');
    expect(html).toContain('>15<');
    expect(html).not.toContain('O que muda no total?');
  });

  it('parcial oferece conferir só as lidas, preservando loja, marca e dia', () => {
    const html = tela([vitrine('a'), vitrine('b'), vitrine('c', { leitura: 'ausente', vendas: null, publicadaEm: null })]);
    expect(html).toContain('Cobertura parcial');
    expect(html).toContain('2 de 3 vitrines incluídas têm leitura');
    expect(html).toContain('Sem dado · cobertura parcial');
    expect(html).toContain('Marca c · Vitrine c</span>: Sem leitura publicada.');
    expect(html).toContain('href="/erp/consultoria-delivery?loja=loja-1&amp;fonte=a&amp;dia=2026-12-01&amp;vitrines=a&amp;vitrines=b"');
    expect(html).not.toMatch(/R\$ 0,00/);
  });

  it('explica a mudança de seleção, a releitura e a revisão pendente', () => {
    const html = tela([
      vitrine('a', { revisaoPendente: true, releitura: { geracaoAnterior: 1, geracaoAtual: 2, concluidosAnterior: '9', gmvConcluidoAnterior: '90000' } }),
      vitrine('e', { incluida: false, vendas: { concluidos: '24', gmvConcluido: '106795', cancelados: '3' } }),
    ]);
    expect(html).toContain('Diferença a explicar');
    expect(html).toContain('Há uma releitura em revisão');
    expect(html).toContain('A releitura (geração 2) substituiu a geração 1: 9 concluídos e R$ 900,00 antes.');
    expect(html).toContain('O que muda no total?');
    expect(html).toContain('+24 concluídos · +R$ 1.067,95 de GMV · +3 cancelados');
    expect(html).toContain('Fora da seleção');
    expect(html).toMatch(/name="vitrines" value="e"(?![^>]*checked)/);
  });

  it('indisponível mostra o motivo sem números', () => {
    const html = renderToStaticMarkup(MesaDeFechamentoDoDia({ ...recorte, resultado: { ok: false, mensagem: 'O módulo Integração não está liberado para este parceiro.' } }));
    expect(html).toContain('Indisponível');
    expect(html).toContain('O módulo Integração não está liberado');
    expect(html).not.toContain('Total das vitrines incluídas');
  });
});
