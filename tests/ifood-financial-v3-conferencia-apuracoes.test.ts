import { describe, expect, it } from 'vitest';
import { conferirApuracoesV3 } from '@/lib/integracoes/ifood/financial-v3-conferencia-apuracoes';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';

const merchantId = 'aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa';
const outraLoja = 'bbbbbbbb-2222-4444-8888-bbbbbbbbbbbb';
const competencia = '2024-02';
const periodo = { beginDate: '2024-02-05', endDate: '2024-02-11' };
const seguinte = { beginDate: '2024-02-12', endDate: '2024-02-18' };
const privado = 'conteudo-sintetico-descartavel';
const evento = (value = '15.30', period = periodo) => ({
  product: 'IFOOD', competence: competencia, period, receiver: { merchantId },
  amount: { value, currency: 'BRL' }, hasTransferImpact: true, reference: { id: privado },
});
const titulo = { type: 'REPASSE', product: 'IFOOD', amount: 9876.54, paymentDate: '2024-03-08',
  id: privado, accountDetails: { account: privado }, transactionId: privado };
const grupo = ({ beginDate, endDate } = periodo) => ({
  startDateCalculation: beginDate, endDateCalculation: endDate, closingItems: [titulo, titulo],
});

type Opcoes = {
  lotes?: unknown[][];
  pagina?: Record<string, unknown>;
  liquidacao?: Record<string, unknown>;
  falharEm?: 'financial-events' | 'settlements';
};

function cenario({ lotes = [[evento()]], pagina = {}, liquidacao = {}, falharEm }: Opcoes = {}) {
  const chamadas: URL[] = [];
  const transportar: Transporte = async pedido => {
    const url = new URL(pedido.url);
    const rota = url.pathname.split('/').at(-1);
    if (pedido.metodo !== 'GET' || !['settlements', 'financial-events'].includes(rota ?? '')
        || url.origin !== 'https://merchant-api.ifood.com.br'
        || url.pathname !== '/financial/v3.0/merchants/' + merchantId + '/' + rota) throw new Error('Chamada inesperada');
    chamadas.push(url);
    if (rota === falharEm) return { status: 503, cabecalhos: {}, corpo: privado };
    const page = Number(url.searchParams.get('page'));
    const datas = { beginDate: url.searchParams.get('beginCalculationDate')!, endDate: url.searchParams.get('endCalculationDate')! };
    const corpo = rota === 'financial-events'
      ? { merchantId, page, size: 100, hasNextPage: page < lotes.length, financialEvents: lotes[page - 1], ...pagina }
      : { merchantId, ...datas, consolidatedMerchants: [merchantId], currency: 'BRL', balance: 15.30,
        settlements: [grupo(datas)], ...liquidacao };
    return { status: 200, cabecalhos: {}, corpo: JSON.stringify(corpo) };
  };
  const conferir = (recibo: { paginas?: number; eventos?: number } = {}) => conferirApuracoesV3({
    merchantId, competencia, paginas: lotes.length, eventos: lotes.flat().length, ...recibo,
  }, transportar);
  return { conferir, chamadas };
}

async function exigirBloqueio(opcoes: Opcoes) {
  const resultado = await cenario(opcoes).conferir();
  expect(resultado.apuracoes).toHaveLength(1);
  expect(resultado.apuracoes[0].comparacao).toBe('BLOQUEADA');
  expect(resultado.apuracoes[0].pendencias.length).toBeGreaterThan(0);
  const texto = JSON.stringify(resultado);
  for (const dado of [merchantId, outraLoja, privado, '9876.54', '15.30', '15.3', '1530', 'Centavos']) expect(texto).not.toContain(dado);
}

describe('Financial v3 · confronto de eventos com liquidações por apuração', () => {
  it('interrompe antes de consultar liquidações se a última página repete um lançamento', async () => {
    const id = 'abcdefab-1111-3333-8888-cccccccccccc';
    const { conferir, chamadas } = cenario({ lotes: [
      [{ ...evento('15.30'), id }], [{ ...evento('0.00'), hasTransferImpact: false, id: id.toUpperCase() }],
    ] });
    await expect(conferir()).rejects.toMatchObject({ codigo: 'EVENTO_REPETIDO' });
    expect(chamadas.map(u => u.pathname.split('/').at(-1))).toEqual(['financial-events', 'financial-events']);
  });

  it('preserva ocorrências repetidas, soma somente impacto com sinal e compara o saldo uma vez por período', async () => {
    const repetido = evento('-2.35');
    const { conferir, chamadas } = cenario({
      lotes: [[evento('20.00'), repetido], [repetido, { ...evento('125.55'), hasTransferImpact: false }]],
    });
    const resultado = await conferir();
    expect(resultado).toEqual({
      competencia, paginas: 2, eventos: 4, comImpacto: 3, semImpacto: 1, impactoIndefinido: 0, semMoeda: 0,
      moedaSoNoEvento: 0, semPeriodo: 0, coberturaMensal: 'NAO_COMPROVADA', creditoBancario: 'NAO_VERIFICADO',
      apuracoes: [{ inicio: periodo.beginDate, fim: periodo.endDate, eventos: 4, comImpacto: 3, titulos: 2, comparacao: 'IGUAL', pendencias: [] }],
    });
    expect(chamadas.map(url => Object.fromEntries(url.searchParams))).toEqual([
      { beginDate: '2024-02-01', endDate: '2024-02-29', page: '1', size: '100' },
      { beginDate: '2024-02-01', endDate: '2024-02-29', page: '2', size: '100' },
      { beginCalculationDate: periodo.beginDate, endCalculationDate: periodo.endDate },
    ]);
    expect(await conferir()).toEqual(resultado);
    expect(chamadas.slice(3).map(String)).toEqual(chamadas.slice(0, 3).map(String));
  });

  it('separa apurações e detecta diferenças de um centavo mesmo quando o saldo mensal coincide', async () => {
    const { conferir, chamadas } = cenario({ lotes: [[evento('15.31'), evento('15.29', seguinte)]] });
    const resultado = await conferir();
    expect(resultado.apuracoes).toHaveLength(2);
    expect(resultado.apuracoes).toEqual(expect.arrayContaining([
      expect.objectContaining({ inicio: periodo.beginDate, fim: periodo.endDate, comparacao: 'EVENTOS_MAIOR' }),
      expect.objectContaining({ inicio: seguinte.beginDate, fim: seguinte.endDate, comparacao: 'SALDO_MAIOR' }),
    ]));
    expect(chamadas).toHaveLength(3);
  });

  it('compara saldos negativos com sinal e aceita BRL explícito na página', async () => {
    const resultado = await cenario({ lotes: [[{ ...evento(), amount: { value: '-15.31' } }]],
      pagina: { currency: 'BRL' }, liquidacao: { balance: -15.30 } }).conferir();
    expect(resultado).toMatchObject({ semMoeda: 0, apuracoes: [{ comparacao: 'SALDO_MAIOR' }] });
  });

  it('conserva a pendência de moeda da primeira página até o fim da apuração', async () => {
    const semMoeda = { ...evento(), amount: { value: '12.30' } };
    const resultado = await cenario({ lotes: [[semMoeda], [evento('3.00')]] }).conferir();
    expect(resultado).toMatchObject({ eventos: 2, semMoeda: 1, apuracoes: [{ comparacao: 'BLOQUEADA' }] });
  });

  it('distingue moeda só no evento, impacto desconhecido e evento sem impacto', async () => {
    const parcial = { ...evento(), amount: { value: '15.30' }, currency: 'BRL' };
    const resultado = await cenario({ lotes: [[parcial, { ...parcial, hasTransferImpact: false },
      { ...parcial, hasTransferImpact: null }]] }).conferir();
    expect(resultado).toMatchObject({ comImpacto: 1, semImpacto: 1, impactoIndefinido: 1, semMoeda: 1, moedaSoNoEvento: 1,
      apuracoes: [{ comparacao: 'BLOQUEADA', pendencias: expect.arrayContaining(['MOEDA_EVENTOS_NAO_COMPROVADA', 'IMPACTO_DESCONHECIDO']) }] });
  });

  it.each([
    { currency: undefined }, { currency: 'USD' },
    { consolidatedMerchants: undefined }, { consolidatedMerchants: [] }, { consolidatedMerchants: [merchantId, outraLoja] },
    { settlements: [] }, { settlements: [{ ...grupo(), closingItems: [] }] },
    { settlements: [{ ...grupo(), closingItems: [{ ...titulo, currency: 'USD' }] }] },
    { settlements: [grupo(seguinte)] }, { settlements: [titulo] }, { settlements: [grupo(), grupo()] },
    { settlements: [{ ...grupo(), closingItems: [{ ...titulo, product: 'OUTRO' }] }] },
  ])('bloqueia a comparação quando faltam garantias da liquidação %#', async liquidacao => {
    await exigirBloqueio({ liquidacao });
  });

  it.each([{ product: 'OUTRO' }, { receiver: undefined }, { amount: null }])('não compara quando o evento perde garantias %#', async falha => {
    await exigirBloqueio({ lotes: [[{ ...evento(), ...falha }]] });
  });

  it('uma ocorrência sem período impede atribuir o saldo integral a outro grupo', async () => {
    const { conferir } = cenario({ lotes: [[evento(), { ...evento(), period: null }]] });
    expect(await conferir()).toMatchObject({ semPeriodo: 1, apuracoes: [{ comparacao: 'BLOQUEADA' }] });
  });

  it('não consulta duas vezes o mesmo dia quando as apurações se sobrepõem', async () => {
    const { conferir, chamadas } = cenario({ lotes: [[evento(), evento('2.40', { ...seguinte, beginDate: periodo.endDate })]] });
    const resultado = await conferir();
    expect(resultado.apuracoes).toHaveLength(2);
    for (const grupo of resultado.apuracoes) {
      expect(grupo).toMatchObject({ comparacao: 'BLOQUEADA', titulos: null, pendencias: expect.arrayContaining(['APURACOES_SOBREPOSTAS']) });
    }
    expect(chamadas).toHaveLength(1);
  });

  it.each([
    { beginDate: '2024-01-29', endDate: '2024-02-04' },
    { beginDate: '2024-02-26', endDate: '2024-03-03' },
  ])('não consulta a liquidação de uma semana que cruza o mês %#', async periodoParcial => {
    const { conferir, chamadas } = cenario({ lotes: [[evento('15.30', periodoParcial)]] });
    expect(await conferir()).toMatchObject({ apuracoes: [{ comparacao: 'BLOQUEADA', titulos: null }] });
    expect(chamadas).toHaveLength(1);
  });

  it('conta eventos sem período sem inventar a apuração', async () => {
    const { conferir, chamadas } = cenario({ lotes: [[{ ...evento(), period: undefined }]] });
    expect(await conferir()).toMatchObject({ eventos: 1, semPeriodo: 1, apuracoes: [] });
    expect(chamadas).toHaveLength(1);
  });

  it.each([{ paginas: 2 }, { eventos: 2 }])('rejeita a divergência com o recibo antes de consultar liquidações %#', async recibo => {
    const { conferir, chamadas } = cenario();
    await expect(conferir(recibo)).rejects.toThrow();
    expect(chamadas.filter(url => url.pathname.endsWith('/settlements'))).toHaveLength(0);
  });

  it.each([
    { lotes: [[]] }, { lotes: [[evento()], []] },
    { lotes: [[evento()], [{ ...evento(), receiver: { merchantId: outraLoja } }]] },
    { lotes: [[evento()], [{ ...evento(), merchantId: outraLoja }]] },
    { lotes: [[{ ...evento(), amount: { value: '15.30', currency: 'USD' } }]] },
    { lotes: [[{ ...evento(), currency: 'USD' }]] },
    { lotes: [[{ ...evento(), competence: '2024-03' }]] },
  ])('rejeita uma sequência vazia ou de escopo divergente %#', async ({ lotes }) => {
    const { conferir, chamadas } = cenario({ lotes });
    await expect(conferir({ eventos: Math.max(1, lotes.flat().length) })).rejects.toThrow();
    expect(chamadas.filter(url => url.pathname.endsWith('/settlements'))).toHaveLength(0);
  });

  it.each(['financial-events', 'settlements'] as const)('não produz resultado parcial ou divulga o corpo em falha de %s', async falharEm => {
    const { conferir } = cenario({ falharEm });
    const resposta = conferir();
    await expect(resposta).rejects.toThrow();
    await expect(resposta).rejects.not.toThrow(privado);
    await expect(resposta).rejects.not.toThrow(merchantId);
  });
});
