import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import { PaginaEngenharia } from '@/components/erp/telas/fichas/engenharia-pagina';

const { custos, contas } = vi.hoisted(() => ({
  custos: vi.fn(async () => ({ custo: () => ({}) })),
  contas: vi.fn(async () => {
    const conta = (precoCentavos: number) => [{
      canal: 'IFOOD', ofertado: true, precoCentavos,
      fisico: { completo: true, valor: { num: 200n, den: 1n } },
      cmvBp: { num: 2500n, den: 1n }, farol: { faixa: 'confortavel' },
    }];
    // Mesmo um mapa que devolvesse o último produto não pode vazar a conta.
    return new Map([['uma', conta(800)], ['duas', conta(9999)]]);
  }),
}));
vi.mock('@/lib/erp/canais', () => ({ cmvDaLista: contas }));
vi.mock('@/lib/erp/ficha-custos', () => ({ custosEmCascata: custos }));

describe('C7 e V5 · custo físico por produto geral', () => {
  it.each([true, false])('mantém cadastro e suprime preço, custo e CMV ambíguos, ordem invertida = %s', async inverter => {
    const produtos = [{ fichaId: 'duas' }, { fichaId: 'uma' }, { fichaId: 'duas' }, { fichaId: 'duas' }];
    const produtoVenda = { findMany: vi.fn(async () => inverter ? produtos.reverse() : produtos) };
    const tx = {
      fichaTecnica: { findMany: async () => ['uma', 'duas'].map(id => ({ id, nome: id, fotoArquivo: null, secao: null, subsecao: null })) },
      produtoVenda,
    };
    const cliente = { parceiroId: 'teste', transacao: (f: (t: typeof tx) => unknown) => f(tx) } as unknown as ClienteDoParceiro;
    const tela = await PaginaEngenharia({ cliente, empresa: 'Teste', recorte: { tipo: 'rede' }, base: '/erp/fichas',
      consulta: inverter ? { analise: 'margem' } : {} });
    expect(produtoVenda.findMany).toHaveBeenCalledWith({
      where: { marcaId: null, fichaId: { in: ['uma', 'duas'] } }, select: { fichaId: true },
    });
    expect(custos).toHaveBeenLastCalledWith(tx, ['uma']);
    expect(contas).toHaveBeenLastCalledWith(tx, [{ id: 'uma', tipo: 'PRATO', custo: {} }]);
    expect(tela.props.fichas).toMatchObject([
      { id: 'uma', ambiguo: false, preco: expect.stringContaining('8,00'), custo: expect.stringContaining('2,00'), cmv: '25,0%' },
      { id: 'duas', ambiguo: true, preco: null, custo: null, cmv: null, faixa: 'semDados' },
    ]);
    const html = renderToStaticMarkup(tela);
    expect(html).toContain('Confira os produtos de venda desta ficha.');
    expect(html).toContain('Abrir ficha de duas');
    expect(html).not.toContain('99,99');
  });
});
