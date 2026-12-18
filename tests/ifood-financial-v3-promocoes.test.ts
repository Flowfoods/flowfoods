import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { conferirConteudoArquivoV3 } from '@/lib/integracoes/ifood/financial-v3-arquivo';
import { consultarVendasFinancialV3 } from '@/lib/integracoes/ifood/financial-v3-consultas';
import { lerPaginaEventosV3 } from '@/lib/integracoes/ifood/financial-v3-eventos';
import { lerPaginaVendasV3 } from '@/lib/integracoes/ifood/financial-v3-vendas';

const merchantId = 'aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa';
const consulta = { merchantId, inicio: '2026-12-01', fim: '2026-12-31' };
const id = 'pedido-sintetico';
const privado = 'texto-privado-ficticio';
const item = 'Promoção custeada pelo iFood — no item';
const carrinho = 'Promoção custeada pelo iFood — no carrinho';

function arquivo(descricoes: string[], impacto = 'SIM') {
  const linhas = descricoes.map(d => [merchantId, '2026-12', id, impacto, '3.25', d].join(';'));
  const csv = ['loja_id;competencia;pedido_associado_ifood;impacto_no_repasse;valor;descricao_lancamento', ...linhas];
  return conferirConteudoArquivoV3({ merchantId, competencia: '2026-12' }, gzipSync(csv.join('\n')),
    { linhas: linhas.length, pedidos: 1 });
}

function evento(name: string, description: string | undefined, hasTransferImpact: boolean) {
  const financialEvents = [{ name, description, hasTransferImpact, amount: { value: '-3.25' } }];
  return lerPaginaEventosV3(JSON.stringify({ page: 1, size: 100, hasNextPage: false, financialEvents }),
    { merchantId, page: 1, size: 100 }).eventos[0];
}

function pagina(benefits: unknown, page = 1, total = 1, outros = {}) {
  return {
    page, size: 1, pageCount: total, total, beginSalesDate: consulta.inicio, endSalesDate: consulta.fim,
    sales: [{ id: id + page, merchant: { id: merchantId }, benefits, ...outros }],
  };
}

function venda(benefits: unknown, outros = {}) {
  return lerPaginaVendasV3(JSON.stringify(pagina(benefits, 1, 1, outros)), { ...consulta, page: 1 }).vendas[0];
}

describe('Promoções Financial v3 com dados sintéticos', () => {
  it('distingue rótulos mesmo com valores iguais, sem classificar texto livre nem mudar a soma', async () => {
    const a = await arquivo([item]), b = await arquivo([carrinho]);
    expect(a.valorComImpactoCentavos).toBe(325n);
    expect(b.valorComImpactoCentavos).toBe(325n);
    expect(a.promocoesIdentificadas).toEqual([{ custeador: 'IFOOD', destino: 'ITEM', linhas: 1 }]);
    expect(b.promocoesIdentificadas).toEqual([{ custeador: 'IFOOD', destino: 'CARRINHO', linhas: 1 }]);
    const misto = await arquivo([item, carrinho, item, item + privado, privado], 'NAO');
    expect(misto).toStrictEqual({
      integridade: 'VERIFICADA', linhas: 5, pedidosDistintos: 1, valorComImpactoCentavos: 0n,
      promocoesIdentificadas: [{ custeador: 'IFOOD', destino: 'ITEM', linhas: 2 }, { custeador: 'IFOOD', destino: 'CARRINHO', linhas: 1 }],
    });
    expect((await arquivo([item], '')).valorComImpactoCentavos).toBeNull();
    expect(await arquivo([privado, item + ' ', item.replace('iFood', 'marketplace')])).not.toHaveProperty('promocoesIdentificadas');
  });

  it.each([
    ['IFOOD_SUBSIDY', 'BENEFIT_OWN', 'IFOOD'],
    ['STORE_SUBSIDY', 'BENEFIT_PARTNER', 'STORE'],
    ['CHAIN_SUBSIDY', 'BENEFIT_CHAIN', 'CHAIN'],
    ['INDUSTRY_SUBSIDY', 'INDUSTRY_SUBSIDY', 'INDUSTRY'],
  ])('retém o par documentado de %s e respeita o impacto recebido', (nome, descricao, custeador) => {
    for (const impacto of [true, false]) {
      expect(evento(nome, descricao, impacto)).toMatchObject({
        nome, subsidio: { custeador, destino: null }, valorCentavos: -325n, impactoNoRepasse: impacto,
      });
    }
    for (const d of [undefined, privado, descricao + '_ITEM']) {
      expect(evento(nome, d, true)).toStrictEqual(evento(nome, undefined, true));
      expect(evento(nome, d, true)).not.toHaveProperty('subsidio');
    }
    expect(evento('ORDER_PAYMENT', descricao, true)).not.toHaveProperty('subsidio');
  });

  it('separa o rateio por benefício do total informado e do resumo de faturamento', () => {
    const resumo = { saleBalance: '26.25', billingEntries: [{ name: 'IFOOD_SUBSIDY', value: '4.25' }, { name: 'CHAIN_SUBSIDY', value: 2 }] };
    const lida = venda({ totalValue: '6.25', benefits: [
      { target: 'ITEM', value: 3.25, sponsorships: [{ name: 'IFOOD', value: '3.25' }] },
      { target: 'DELIVERY_FEE', value: '3.00', sponsorships: [{ name: 'IFOOD', value: 1 }, { name: 'CHAIN', value: '2.00' }] },
    ] }, { billingSummary: resumo });
    expect(lida.beneficios).toStrictEqual({ valorTotalCentavos: 625n, itens: [
      { destino: 'ITEM', valorCentavos: 325n, custeios: [{ custeador: 'IFOOD', valorCentavos: 325n }] },
      { destino: 'DELIVERY_FEE', valorCentavos: 300n, custeios: [
        { custeador: 'IFOOD', valorCentavos: 100n }, { custeador: 'CHAIN', valorCentavos: 200n },
      ] },
    ] });
    expect(lida.faturamento).toStrictEqual(venda(undefined, { billingSummary: resumo }).faturamento);
    expect(lida.faturamento?.saldoVendaCentavos).toBe(2625n);
  });

  it('distingue omissão, lista vazia, zero e dados ambíguos sem reter nomes livres ou inferir o destino', () => {
    expect(venda(undefined)).not.toHaveProperty('beneficios');
    expect(venda({}).beneficios).toStrictEqual({ valorTotalCentavos: null, itens: null });
    expect(venda({ totalValue: 0, benefits: [] }).beneficios).toStrictEqual({ valorTotalCentavos: 0n, itens: [] });
    expect(venda({ benefits: [
      { target: 'MERCHANT', value: 0, campaign: privado, sponsorships: [{ name: privado, value: '9007199254740993.01' }, {}] },
      { target: privado, sponsorships: [] }, {},
    ] }).beneficios).toStrictEqual({ valorTotalCentavos: null, itens: [
      { destino: null, valorCentavos: 0n, custeios: [{ custeador: null, valorCentavos: 900719925474099301n }, { custeador: null, valorCentavos: null }] },
      { destino: null, valorCentavos: null, custeios: [] }, { destino: null, valorCentavos: null, custeios: null },
    ] });
  });

  it('recusa formas inválidas e frações de centavo sem expor o conteúdo', () => {
    for (const benefits of [[], { benefits: {} }, { benefits: [{ sponsorships: [privado] }] }]) {
      expect(() => venda(benefits)).toThrow(expect.objectContaining({ codigo: 'ESTRUTURA' }));
      expect(() => venda(benefits)).not.toThrow(new RegExp(privado));
    }
    expect(() => venda({ benefits: [{ sponsorships: [{ value: 0.001 }] }] })).toThrow(expect.objectContaining({ codigo: 'SUBCENTAVO' }));
  });

  it('soma custeios e benefícios ao limite de itens por página e entre páginas', async () => {
    const grupo = (n: number) => ({ benefits: [{ sponsorships: Array(n).fill({}) }] });
    expect(venda(grupo(9998)).beneficios?.itens?.[0].custeios).toHaveLength(9998);
    expect(() => venda(grupo(9999))).toThrow(expect.objectContaining({ codigo: 'LIMITE_LOCAL' }));
    let page = 0;
    const consultar = () => consultarVendasFinancialV3(consulta, async () => ({
      status: 200, cabecalhos: {}, corpo: JSON.stringify(pagina(grupo(4999), ++page, 2)),
    }));
    await expect(consultar()).rejects.toMatchObject({ codigo: 'PAGINACAO' });
    expect(page).toBe(2);
  });
});
