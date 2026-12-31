import { describe, expect, it } from 'vitest';
import {
  previaDePrecos, simularAprovacao, type AcessoDePreco, type FonteDePreco,
} from '@/lib/erp/cardapio-preco';
import type { Permissao } from '@/lib/erp/permissoes';
import { impressaoDosCustos, type EntradaDoCanal } from '@/lib/erp/preco-campos';

const quando = new Date('2026-12-30T13:00:00Z');
const direitos: Permissao[] = ['integracao.ver', 'fichas.ver', 'precos.ver', 'precos.editar'];

function exemplo(n = 1): FonteDePreco {
  const origem = {
    parceiroId: 'rede', lojaId: 'loja-' + n, marcaId: null, merchantId: 'vitrine-' + n,
    moduloId: 'modulo-' + n, autorizacaoId: 'leitura-' + n, catalogoId: 'catalogo-' + n, grupoCatalogoId: null,
  };
  const candidatas = Array.from({ length: 6 }, (_, i) => ({
    id: 'ficha-' + i, nome: 'Ficha ' + i, fichaRevisao: 'receita-' + i, incompleta: false, porcaoMg: null, composicao: null,
  }));
  const linhas = candidatas.map(({ id, nome }, i) => ({
    chave: 'chave-' + n + '-' + i, categoriaId: 'categoria', itemId: 'item-' + (i === 5 ? 0 : i),
    itemContextoId: 'contexto-' + (i === 5 ? 0 : i), contexto: 'DEFAULT' as const,
    principal: i === 5 ? 'Ficha 0' : null, grupo: i === 5 ? 'Extras' : null,
    grupoId: i === 5 ? 'grupo' : null, opcaoId: i === 5 ? 'extra' : null, opcaoContextoId: null,
    nome, preco: 20 + n + i, versao: 1, montagem: false, complemento: i === 5, fichaId: id, incompleta: false, revisar: false,
  }));
  const custos = candidatas.map((f, i) => {
    const entrada: EntradaDoCanal = {
      canal: 'IFOOD', custoDaFicha: { porRendimento: { num: BigInt(520 + i * 100), den: 1n }, faltaPreco: [] },
      embalagens: [{ nome: 'Caixa', insumoId: 'caixa', unidade: 'UN', quantidadeMilesimos: 1000,
        insumo: { precoEmbalagemCentavos: 80, taxaEntregaCentavos: 0, conteudoMilesimos: 1000, ultimaCompra: null } }],
      taxa: { comissaoBp: 1800, pagamentoBp: 200 },
    };
    return { parceiroId: origem.parceiroId, fichaId: f.id, fichaRevisao: f.fichaRevisao, entrada,
      metaBp: 3000, ofertado: true, cortes: { aBp: 2000, bBp: 2500, cBp: 3000, dBp: 3500 },
      impressaoDosCustos: impressaoDosCustos([entrada]), impressaoDosPrecos: 'preco-manual' };
  });
  return { origem, loja: 'Loja ' + n, vitrine: 'Vitrine ' + n, leitura: { revisao: 'leitura' + n, linhas, candidatas }, custos };
}

function acesso(...fontes: FonteDePreco[]): AcessoDePreco {
  return { pessoaId: 'autor', parceiroId: 'rede', podeEscrever: true,
    alcance: { nivel: 'REDE', permissoes: new Set(direitos), lojas: 'todas' },
    vitrines: fontes.map(f => ({ ...f.origem, revisao: f.leitura.revisao })) };
}

describe('Prévia do preço unitário do catálogo', () => {
  it('seis fichas, uma opção separada, embalagem física, taxa e arredondamento da meta', () => {
    const f = exemplo(), copia = structuredClone(f);
    const linhas = previaDePrecos(acesso(f), [f]);
    expect(linhas).toHaveLength(6);
    expect(linhas.map(l => l.sugerido)).toEqual([2090, 2390, 2690, 3090, 3390, 3690]);
    expect(linhas[5].complemento).toBe(true);
    expect(linhas[0]).toMatchObject({
      custo: 'R$\u00a06,00', atual: 2100, diferenca: -10, podeSimular: true,
      antes: { taxa: 'R$\u00a04,20', resultado: 'R$\u00a010,80', cmv: '28,6%', faixa: 'confortavel' },
      depois: { taxa: 'R$\u00a04,18', resultado: 'R$\u00a010,72', cmv: '28,7%' },
    });
    expect(f).toEqual(copia);
    expect(JSON.stringify(linhas)).not.toMatch(/preco-manual|receita-0|modulo-1|chave-1/);
  });

  it('separa duas vitrines com a mesma ficha e registra apenas os destinos escolhidos', () => {
    const a = exemplo(), b = exemplo(2), ctx = acesso(a, b);
    const linhas = previaDePrecos(ctx, [a, b]);
    expect(linhas.map(l => l.diferenca).filter((_, i) => i % 6 === 0)).toEqual([-10, -110]);
    const ids = [linhas[6].id, linhas[5].id];
    const h = simularAprovacao(ctx, [a, b], ids, quando);
    expect(h).toMatchObject({ tipo: 'SIMULACAO', publicacao: false, promocao: 'NAO_VERIFICADA',
      pessoaId: 'autor', instante: quando.toISOString() });
    expect(h?.decisoes.map(d => d.chave)).toEqual(['chave-2-0', 'chave-1-5']);
    a.leitura.linhas[5].preco = 99;
    b.origem.lojaId = 'outra';
    expect(h?.decisoes[0].origem.lojaId).toBe('loja-2');
    expect(h?.decisoes[1].linha.atual).toBe(2600);
    expect(simularAprovacao(ctx, [a, b], ids, quando)).toBeNull();
  });

  it('não exibe dados financeiros sem as permissões ou com origem diferente', () => {
    const f = exemplo(), ctx = acesso(f);
    for (const p of direitos.slice(0, 3)) {
      const negado = acesso(f);
      negado.alcance.permissoes = new Set(direitos.filter(d => d !== p));
      expect(previaDePrecos(negado, [f])).toEqual([]);
    }
    for (const campo of Object.keys(f.origem)) {
      const trocada = { ...f, origem: { ...f.origem, [campo]: 'outro' } };
      expect(previaDePrecos(ctx, [trocada])).toEqual([]);
    }
    ctx.alcance.lojas = ['outra'];
    expect(previaDePrecos(ctx, [f])).toEqual([]);
    expect(previaDePrecos({ ...acesso(f), parceiroId: 'outro' }, [f])).toEqual([]);
    expect(previaDePrecos(acesso(f), [f, f])).toEqual([]);
  });

  it('distingue o complemento pelo prato e grupo e bloqueia homônimos ainda ambíguos', () => {
    const f = exemplo(), ctx = acesso(f), original = f.leitura.linhas[5];
    f.leitura.linhas.push({ ...original, chave: 'outra', itemId: 'outro-item', principal: 'Outro prato' });
    const linhas = previaDePrecos(ctx, [f]);
    expect(linhas[5].nome).toBe('Ficha 5 · Ficha 0 · Extras');
    expect(linhas[6].nome).toBe('Ficha 5 · Outro prato · Extras');
    expect(linhas[5].podeSimular && linhas[6].podeSimular).toBe(true);
    f.leitura.linhas[6].principal = 'ficha  0';
    expect(previaDePrecos(ctx, [f]).slice(5).every(l => !l.podeSimular)).toBe(true);
    expect(simularAprovacao(ctx, [f], [linhas[5].id], quando)).toBeNull();
  });

  it('retém a consulta sem permissão de editar e não aceita seleção parcial ou manipulada', () => {
    const f = exemplo(), ctx = acesso(f), id = previaDePrecos(ctx, [f])[0].id;
    for (const ids of [[], [id, id], [id, 'estranho'], [{ id, sugerido: 1 }], id, null]) {
      expect(simularAprovacao(ctx, [f], ids, quando)).toBeNull();
    }
    expect(simularAprovacao({ ...ctx, podeEscrever: false }, [f], [id], quando)).toBeNull();
    ctx.alcance.permissoes = new Set(direitos.slice(0, 3));
    expect(previaDePrecos(ctx, [f])[0]).toMatchObject({ atual: 2100, podeSimular: false });
    expect(simularAprovacao(ctx, [f], [id], quando)).toBeNull();
  });

  it('sem vínculo, receita, custo ou embalagem confiáveis, preserva a oferta e o farol neutro', () => {
    const f = exemplo();
    f.leitura.linhas[0].fichaId = null;
    f.leitura.linhas[1].revisar = true;
    f.leitura.linhas[2].incompleta = true;
    f.custos[3].entrada.custoDaFicha.faltaPreco = ['Ingrediente'];
    f.custos[4].entrada.embalagens[0].insumo.precoEmbalagemCentavos = 0;
    f.leitura.linhas[5].montagem = true;
    const linhas = previaDePrecos(acesso(f), [f]);
    expect(linhas).toHaveLength(6);
    for (const l of linhas) expect(l).toMatchObject({ custo: null, sugerido: null, podeSimular: false,
      antes: { cmv: null, faixa: 'semDados', resultado: null }, depois: null });
  });

  it('preserva lacunas e distingue preço zero de preço desconhecido', () => {
    const f = exemplo();
    f.custos[0].entrada.taxa = null;
    f.custos[1].metaBp = null;
    f.leitura.linhas[2].preco = 0;
    f.leitura.linhas[3].preco = null;
    f.custos[4].ofertado = false;
    f.custos[5].parceiroId = 'outro';
    const linhas = previaDePrecos(acesso(f), [f]);
    expect(linhas.every(l => !l.podeSimular)).toBe(true);
    expect(linhas[0]).toMatchObject({ sugerido: 2090, antes: { taxa: null, resultado: null } });
    expect(linhas[1].sugerido).toBeNull();
    expect(linhas[2]).toMatchObject({ atual: 0, antes: { cmv: null } });
    expect(linhas[3]).toMatchObject({ atual: null, diferenca: null });
    expect(linhas[4].sugerido).toBeNull();
    expect(linhas[5].custo).toBeNull();
  });

  it('invalida decisões antigas após revisão de origem, ficha, preço, taxa, meta ou alcance', () => {
    const f = exemplo(), id = previaDePrecos(acesso(f), [f])[0].id;
    const mudancas: ((x: FonteDePreco) => void)[] = [
      x => x.leitura.revisao += 'outra', x => x.leitura.linhas[0].versao++,
      x => x.leitura.candidatas[0].fichaRevisao += 'outra', x => x.custos[0].impressaoDosPrecos += 'outra',
      x => x.custos[0].entrada.custoDaFicha.porRendimento.num++, x => x.custos[0].metaBp = 3001,
      x => x.custos[0].entrada.taxa = { comissaoBp: 1999, pagamentoBp: 1 }, x => x.custos[0].cortes = null,
    ];
    for (const mudar of mudancas) {
      const x = exemplo();
      mudar(x);
      expect(simularAprovacao(acesso(x), [x], [id], quando)).toBeNull();
    }
    expect(simularAprovacao({ ...acesso(f), pessoaId: 'outro' }, [f], [id], quando)).toBeNull();
  });
});
