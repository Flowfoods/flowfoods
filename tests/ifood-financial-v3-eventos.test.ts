import { describe, expect, it } from 'vitest';
import { ErroEventosV3, lerPaginaEventosV3 } from '@/lib/integracoes/ifood/financial-v3-eventos';

const pedido = { page: 1, size: 100 };
const pagina = (...eventos: unknown[]) => ({ ...pedido, hasNextPage: false, financialEvents: eventos });
const ler = (corpo: unknown) => lerPaginaEventosV3(JSON.stringify(corpo), pedido);

describe('leitura de uma página Financial Events v3', () => {
  it.each([null, false])('aceita error=%s sem transformar uma página válida em falha', error => {
    expect(ler([{ ...pagina(), error }])).toEqual(ler([pagina()]));
  });

  it.each([null, 7, true, {}, [], '', 'invalido', ' a0000000-0000-3000-8000-000000000001'])(
    'recusa id de lançamento presente fora do formato UUID (%j)', id => {
      expect(() => ler(pagina({ id }))).toThrow(expect.objectContaining({ codigo: 'ID_EVENTO_INVALIDO' }));
    },
  );

  it('distingue um campo inválido de um problema no identificador do lançamento', () => {
    expect(() => ler(pagina({ hasTransferImpact: 'sim' }))).toThrow(expect.objectContaining({ codigo: 'EVENTO_INVALIDO' }));
  });

  it('recusa o mesmo UUID na página e preserva outros lançamentos do mesmo pedido', () => {
    const id = 'abcdefab-1234-3234-8234-abcd01020304';
    const item = { reference: { id: 'mesmo-pedido' }, amount: { value: '1.00' } };
    expect(() => ler([pagina({ ...item, id }, { ...item, id: id.toUpperCase() })]))
      .toThrow(expect.objectContaining({ codigo: 'EVENTO_REPETIDO' }));
    const segunda = 'abcdefab-1234-3234-8234-abcd01020305';
    expect(ler(pagina({ ...item, id }, { ...item, id: segunda }, item))).toEqual(ler(pagina(item, item, item)));
  });

  it('normaliza o UUID da loja da consulta e recusa um escopo inválido', () => {
    const merchantId = 'abcdefab-1234-4234-8234-abcd01020304';
    const corpo = JSON.stringify(pagina({ receiver: { merchantId } }));
    const resultado = lerPaginaEventosV3(corpo, { ...pedido, merchantId: merchantId.toUpperCase() });
    expect(resultado.eventos[0].recebedorForaDaLoja).toBeUndefined();
    expect(() => lerPaginaEventosV3(corpo, { ...pedido, merchantId: 'invalido' }))
      .toThrow(expect.objectContaining({ codigo: 'PEDIDO_INVALIDO' }));
  });

  it('projeta só os campos financeiros necessários e mantém as ocorrências na ordem recebida', () => {
    const evento = {
      name: 'NOME_FUTURO', trigger: 'GATILHO_FUTURO', product: 'PRODUTO_NOVO', competence: '2024-02',
      period: { beginDate: '2024-02-01', endDate: '2024-02-29' }, hasTransferImpact: true,
      amount: { value: '-900719925474099312345.6700' }, description: 'texto descartado',
      receiver: { merchantId: 'RECEBEDOR_FICTICIO' }, reference: { id: 'REFERENCIA_FICTICIA' }, payment: { liability: 'futuro' },
    };
    const esperado = {
      nome: 'NOME_FUTURO', gatilho: 'GATILHO_FUTURO', produto: 'PRODUTO_NOVO', competencia: '2024-02',
      periodo: { inicio: '2024-02-01', fim: '2024-02-29' }, impactoNoRepasse: true, valorCentavos: -90071992547409931234567n,
    };
    expect(ler({ ...pagina(evento, evento), hasNextPage: true, metadataFutura: {} })).toEqual({
      formato: 'OBJETO', ...pedido, hasNextPage: true, eventos: [esperado, esperado],
    });
  });

  it('reconhece o array unitário do exemplo e conserva a diferença entre ausência, zero e sem impacto', () => {
    const lida = ler([pagina({}, { amount: { value: null }, hasTransferImpact: null, period: { beginDate: '2026-11-01' } },
      { amount: { value: '0' }, hasTransferImpact: false })]);
    expect(lida.formato).toBe('ARRAY_UNITARIO');
    expect(lida.hasNextPage).toBe(false);
    expect(lida.eventos[0]).toEqual({ nome: null, gatilho: null, produto: null, competencia: null, periodo: null, impactoNoRepasse: null, valorCentavos: null });
    expect(lida.eventos[1]).toMatchObject({ valorCentavos: null, impactoNoRepasse: null, periodo: { inicio: '2026-11-01', fim: null } });
    expect(lida.eventos[2]).toMatchObject({ valorCentavos: 0n, impactoNoRepasse: false });
  });

  it('expõe somente o instante da referência e o dia previsto de repasse, sem identificadores nem dados bancários', () => {
    const base = { name: 'ORDER_PAYMENT', hasTransferImpact: true, amount: { value: '30.00' } };
    const instante = '2024-02-29T23:59:59.123456-03:00';
    const privado = 'descartar-fixture';
    const evento = {
      ...base, reference: { id: privado, date: instante, document: privado },
      settlement: { transactionId: privado, expectedDate: '2024-03-04', accountDetails: { account: privado } },
    };
    expect(ler(pagina(evento)).eventos[0]).toEqual({
      ...ler(pagina(base)).eventos[0], referenciaEm: instante, repassePrevistoEm: '2024-03-04',
    });
  });

  it('mantém o valor quando os campos auxiliares faltam ou são inválidos e valida cada data separadamente', () => {
    const base = { hasTransferImpact: true, amount: { value: '-2.40' } };
    const semDatas = ler(pagina(base)).eventos[0];
    const datasInvalidas = [
      { reference: null, settlement: [] }, { reference: '2026-02-03', settlement: 3 },
      { reference: { date: '2026-02-29T14:00:00Z' }, settlement: { expectedDate: '2026-02-29' } },
      { reference: { date: '2026-02-03T14:00:00' }, settlement: { expectedDate: '2026-03-04T00:00:00Z' } },
      { reference: { date: '2026-02-03T14:00:00+24:00' }, settlement: { expectedDate: '04/03/2026' } },
      { reference: { date: '2026-02-03T14:00:00.' + '1'.repeat(256) + 'Z' }, settlement: { expectedDate: {} } },
    ];
    for (const datas of datasInvalidas) expect(ler(pagina({ ...base, ...datas })).eventos[0]).toEqual(semDatas);
    const instante = '2026-02-03T17:00:00Z';
    expect(ler(pagina({ ...base, reference: { date: instante }, settlement: {} })).eventos[0])
      .toEqual({ ...semDatas, referenciaEm: instante });
    expect(ler(pagina({ ...base, reference: {}, settlement: { expectedDate: '2026-03-04' } })).eventos[0])
      .toEqual({ ...semDatas, repassePrevistoEm: '2026-03-04' });
  });

  it('uma página vazia conserva os metadados recebidos sem concluir competência', () => {
    expect(ler(pagina())).toEqual({ formato: 'OBJETO', ...pedido, hasNextPage: false, eventos: [] });
  });

  it('conserva a base em centavos e o percentual decimal declarado, inclusive zero e frações de ponto-base', () => {
    const evento = (name: string, billing: unknown) => ({ name, billing });
    const eventos = ler(pagina(
      evento('ORDER_COMMISSION', { baseValue: '9007199254740993.57', feePercentage: '12.0010', description: 'descartar' }),
      evento('PAYMENT_TRANSACTION_FEE', { baseValue: '0.00', feePercentage: '0' }),
      evento('TAXA_FUTURA', { feePercentage: '1.5' }),
      evento('ORDER_PAYMENT', { baseValue: '50.00' }),
    )).eventos;
    expect(eventos.map(e => e.cobranca)).toEqual([
      { baseCentavos: 900719925474099357n, percentual: '12.0010' }, { baseCentavos: 0n, percentual: '0' },
      { baseCentavos: null, percentual: '1.5' }, undefined,
    ]);
  });

  it.each([[null, null], ['1.001', '1e1'], ['1,00', 12], [1, '-2'], ['1'.repeat(81), '1'.repeat(81)]])(
    'mantém o repasse legível com dados de cobrança incompatíveis', (baseValue, feePercentage) => {
      const [evento] = ler(pagina({ name: 'ORDER_COMMISSION', amount: { value: '-2' }, billing: { baseValue, feePercentage } })).eventos;
      expect(evento).toMatchObject({ valorCentavos: -200n, cobranca: { baseCentavos: null, percentual: null } });
    },
  );

  it.each(['name', 'trigger', 'product'])('limita a retenção do campo %s sem truncar o texto recebido', campo => {
    const limite = 'A'.repeat(256);
    expect(Object.values(ler(pagina({ [campo]: limite })).eventos[0])).toContain(limite);
    expect(() => ler(pagina({ [campo]: limite + 'B' }))).toThrow(expect.objectContaining({ codigo: 'LIMITE_LOCAL' }));
  });

  it.each([null, [], [pagina(), pagina()], [[pagina()]], [3], { financialEvents: [] }, { ...pagina(), page: '1' },
    { ...pagina(), size: 0 }, { ...pagina(), hasNextPage: 'false' }, { ...pagina(), financialEvents: {} },
    { ...pagina(), page: 2 }, { ...pagina(), size: 99 }])('recusa envelope ausente, ambíguo ou divergente', corpo => {
    expect(() => ler(corpo)).toThrow(ErroEventosV3);
  });

  it.each(['1.000000000000000000001', '0.9999999999999999999999', '-1', '0', '9007199254740993', '1e999'])('valida o token inteiro de paginação antes de aceitar %s', paginaRaw => {
    const raw = `{"page":${paginaRaw},"size":100,"hasNextPage":false,"financialEvents":[]}`;
    expect(() => lerPaginaEventosV3(raw, pedido)).toThrow(ErroEventosV3);
  });

  it('aceita a escrita decimal ou exponencial de inteiros matematicamente exatos', () => {
    expect(lerPaginaEventosV3('{"page":0.1e1,"size":1.00e2,"hasNextPage":true,"financialEvents":[]}', pedido)).toMatchObject({ ...pedido, hasNextPage: true });
  });

  it.each([null, { page: 0, size: 100 }, { page: 1, size: 1.5 }, { page: Number.MAX_SAFE_INTEGER + 1, size: 100 }])('recusa pedido inválido', p => {
    expect(() => lerPaginaEventosV3(JSON.stringify(pagina()), p as typeof pedido)).toThrow(ErroEventosV3);
  });

  it.each([1, null, [], { amount: 0 }, { amount: { value: 1.23 } }, { amount: { value: '1.001' } },
    { amount: { value: '1,10' } }, { hasTransferImpact: 1 }, { product: true }, { trigger: {} },
    { name: [] }, { competence: '2026-13' }, { period: 4 }, { period: { beginDate: '2026-02-29' } },
    { period: { endDate: '2026-04-31' } }, { period: { beginDate: '2026-11-02', endDate: '2026-11-01' } }])('recusa tipos e datas incompatíveis em campos projetados', evento => {
    expect(() => ler(pagina(evento))).toThrow(ErroEventosV3);
  });

  it('não perde subcentavos ou o valor ausente transformando-os em zero', () => {
    expect(() => ler(pagina({ amount: { value: '0.001' } }))).toThrow(expect.objectContaining({ codigo: 'SUBCENTAVO' }));
    expect(ler(pagina({ amount: null }, { amount: {} })).eventos.map(e => e.valorCentavos)).toEqual([null, null]);
  });

  it('recusa itens acima do tamanho da página e impõe teto local antes de projetar ocorrências', () => {
    expect(() => lerPaginaEventosV3(JSON.stringify({ ...pagina({}, {}), size: 1 }), { page: 1, size: 1 })).toThrow(ErroEventosV3);
    const texto = JSON.stringify({ ...pagina(), size: 10_001, financialEvents: Array(10_001).fill({}) });
    expect(() => lerPaginaEventosV3(texto, { page: 1, size: 10_001 })).toThrow(expect.objectContaining({ codigo: 'LIMITE_LOCAL' }));
  });

  it('recusa corpo além do limite, chaves JSON repetidas e JSON inválido sem ecoar sua entrada', () => {
    const marcador = 'CONTEUDO_SINTETICO_NUNCA_EXIBIR';
    for (const raw of [JSON.stringify({ ...pagina(), extra: 'A'.repeat(2 * 1024 * 1024) }),
      `{"page":1,"size":100,"hasNextPage":false,"financialEvents":[{"name":"${marcador}","na\\u006de":null}]}`,
      `{"${marcador}":`, JSON.stringify(pagina({ period: { beginDate: marcador } }))]) {
      try { lerPaginaEventosV3(raw, pedido); expect.unreachable(); }
      catch (erro) {
        expect(erro).toBeInstanceOf(ErroEventosV3);
        expect(String(erro)).not.toContain(marcador);
      }
    }
  });
});
