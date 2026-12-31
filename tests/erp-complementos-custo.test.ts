import { describe, expect, it } from 'vitest';
import { custoComComplementos } from '@/lib/erp/custo-complementos';

// Ocorrências sintéticas. As duas vitrines oferecem o mesmo bacon, com a mesma porção.
const origem = 'rede-teste/loja-a/vitrine-a/catalogo-a/item-a/padrao';
const outraOrigem = 'rede-teste/loja-a/vitrine-b/catalogo-b/item-a/padrao';
const bacon = {
  chave: origem + '/extras/bacon', grupo: 'extras',
  minimo: 0, maximo: 3, custo: 175, montagem: false,
};
const baconOutraVitrine = { ...bacon, chave: outraOrigem + '/extras/bacon' };
// O nome comercial também é “Bacon”, mas a ocorrência e a porção são outras.
const baconDuplo = { ...bacon, chave: origem + '/extras/bacon-duplo', custo: 350 };
const semFicha = { ...bacon, chave: origem + '/extras/molho', custo: null };
const montagem = {
  chave: origem + '/montagem/separado', grupo: 'montagem',
  minimo: 1, maximo: 1, custo: null, montagem: true,
};
const escolher = (opcao: { chave: string }, quantidade = 1) => ({ chave: opcao.chave, quantidade });

describe('Custo da ficha principal e dos complementos selecionados em centavos', () => {
  it('soma a ficha principal uma vez e duas unidades do extra, sem exigir custo dos demais', () => {
    const opcoes = [bacon, baconDuplo, semFicha];
    expect(custoComComplementos(1200, opcoes, [escolher(bacon, 2)])).toBe(1550);
    expect(custoComComplementos(1200, opcoes, [])).toBe(1200);
    expect(custoComComplementos(1200, [], [])).toBe(1200);
  });

  it('mantém ocorrências equivalentes em vitrines distintas sem aceitar seleção cruzada', () => {
    expect(custoComComplementos(1200, [bacon], [escolher(bacon)])).toBe(1375);
    expect(custoComComplementos(1200, [baconOutraVitrine], [escolher(baconOutraVitrine)])).toBe(1375);
    expect(custoComComplementos(1200, [bacon], [escolher(baconOutraVitrine)])).toBeNull();
    expect(custoComComplementos(1200, [baconOutraVitrine], [escolher(bacon)])).toBeNull();
  });

  it('distingue porções homônimas e não busca pelo sufixo ou por outro contexto', () => {
    const opcoes = [bacon, baconDuplo];
    expect(custoComComplementos(1200, opcoes, [escolher(baconDuplo)])).toBe(1550);
    expect(custoComComplementos(1200, opcoes, [escolher(bacon), escolher(baconDuplo)])).toBe(1725);
    for (const chave of ['bacon', bacon.chave.replace('/padrao/', '/salao/'), origem + '/extras/ausente']) {
      expect(custoComComplementos(1200, opcoes, [escolher(bacon), { chave, quantidade: 1 }])).toBeNull();
    }
  });

  it.each([null, 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'mantém o custo pendente se a ficha principal ou o consumível selecionado custa %s',
    custo => {
      expect(custoComComplementos(custo, [bacon], [escolher(bacon)])).toBeNull();
      expect(custoComComplementos(1200, [{ ...bacon, custo }], [escolher(bacon)])).toBeNull();
    },
  );

  it('respeita a montagem obrigatória sem custo próprio e rejeita custo atribuído a ela', () => {
    expect(custoComComplementos(1200, [montagem], [escolher(montagem)])).toBe(1200);
    expect(custoComComplementos(1200, [montagem, bacon], [escolher(montagem), escolher(bacon)])).toBe(1375);
    expect(custoComComplementos(1200, [montagem, bacon], [escolher(bacon)])).toBeNull();
    for (const custo of [0, 90]) {
      expect(custoComComplementos(1200, [{ ...montagem, custo }], [escolher(montagem)])).toBeNull();
    }
  });

  it('rejeita chaves repetidas na projeção e na seleção, mesmo abaixo do máximo', () => {
    expect(custoComComplementos(1200, [bacon, { ...bacon }], [escolher(bacon)])).toBeNull();
    expect(custoComComplementos(1200, [bacon], [escolher(bacon), escolher(bacon)])).toBeNull();
  });

  it('aplica mínimo e máximo à soma de unidades de todo o grupo, com fronteiras inclusivas', () => {
    const opcoes = [bacon, baconDuplo].map(o => ({ ...o, minimo: 2, maximo: 3 }));
    expect(custoComComplementos(1200, opcoes, [])).toBeNull();
    expect(custoComComplementos(1200, opcoes, [escolher(bacon)])).toBeNull();
    expect(custoComComplementos(1200, opcoes, [escolher(bacon, 2)])).toBe(1550);
    expect(custoComComplementos(1200, opcoes, [escolher(bacon, 2), escolher(baconDuplo)])).toBe(1900);
    expect(custoComComplementos(1200, opcoes, [escolher(bacon, 2), escolher(baconDuplo, 2)])).toBeNull();
  });

  it('não aceita limites contraditórios na mesma ocorrência de grupo', () => {
    for (const divergente of [{ ...baconDuplo, minimo: 1 }, { ...baconDuplo, maximo: 2 }]) {
      expect(custoComComplementos(1200, [bacon, divergente], [escolher(bacon), escolher(divergente)])).toBeNull();
    }
    expect(custoComComplementos(1200, [{ ...bacon, minimo: 3, maximo: 2 }], [escolher(bacon, 2)])).toBeNull();
  });

  it.each([0, -1, 0.5, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejeita quantidade inválida de %s unidade(s)',
    quantidade => {
      expect(custoComComplementos(1200, [{ ...bacon, maximo: null }], [escolher(bacon, quantidade)])).toBeNull();
    },
  );

  it('não arredonda estouro de inteiro seguro na multiplicação nem no total', () => {
    const limite = Number.MAX_SAFE_INTEGER;
    const caro = { ...bacon, custo: Math.floor(limite / 2) + 1 };
    expect(custoComComplementos(1, [caro], [escolher(caro, 2)])).toBeNull();
    expect(custoComComplementos(limite - 175, [bacon], [escolher(bacon)])).toBe(limite);
    expect(custoComComplementos(limite - 174, [bacon], [escolher(bacon)])).toBeNull();
  });
});
