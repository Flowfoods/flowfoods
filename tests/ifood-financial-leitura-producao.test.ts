import { describe, expect, it, vi } from 'vitest';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { cifrar, chaveDeCifragem } from '@/lib/integracoes/core/cofre';
import { conferirFinancialProducao } from '@/lib/integracoes/ifood/leitura-financial-producao';
import type { PedidoHttp, RespostaHttp } from '@/lib/integracoes/ifood/transporte';

const entrada = { parceiroId: 'parceiro-sintetico', conexaoId: 'conexao-sintetica', competencia: '2024-02' };
const merchant = 'fa000000-0000-4000-8000-000000000001';
const outro = 'fa000000-0000-4000-8000-000000000002';
const origem = { merchantId: merchant, lojaId: 'loja', marcaId: 'marca', moduloId: 'modulo', revisaoModulo: 1,
  revisaoApp: 1, tokenDesde: 1, app: { id: 'fin', clientId: 'cliente-sintetico', nomeDoSegredo: 'IFOOD_FIN_CLIENT_SECRET',
    ambiente: 'PRODUCAO' as const, homologacao: 'HOMOLOGADO' as const } };
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
  IFOOD_FIN_CLIENT_SECRET: 'credencial-de-exemplo', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64) };
const evento = { hasTransferImpact: true, product: 'IFOOD', competence: '2024-02', amount: { value: '-3.05', currency: 'BRL' },
  receiver: { merchantId: merchant }, settlement: { expectedDate: '2024-03-05' }, reference: { id: 'cliente-fixture-privado' } };
const resposta = (valor: unknown, status = 200) => ({ corpo: JSON.stringify(valor), status, cabecalhos: {} });
const pagina = (n: number, eventos: unknown[] = [evento], mais = false) => ({
  page: n, size: 100, hasNextPage: mais, merchantId: merchant, beginDate: '2024-02-01', endDate: '2024-02-29', financialEvents: eventos,
});

function cenario(lerPagina: (n: number) => RespostaHttp = n => resposta(pagina(n)), loja: unknown = { id: merchant }) {
  const requisicoes: PedidoHttp[] = [];
  const buscar = vi.fn<() => Promise<typeof origem | null>>(async () => origem);
  const transporte = async (p: PedidoHttp) => {
    requisicoes.push(p);
    const url = new URL(p.url);
    if (url.pathname === '/authentication/v1.0/oauth/token') return resposta({ accessToken: 'token-da-fixture', expiresIn: 3600 });
    if (url.pathname === '/merchant/v1.0/merchants/' + merchant) return resposta(loja);
    if (url.pathname !== '/financial/v3.0/merchants/' + merchant + '/financial-events') throw new Error('Rota inesperada.');
    return lerPagina(Number(url.searchParams.get('page')));
  };
  const registrar = vi.fn<() => Promise<'gravada' | 'repetida' | 'recusada'>>(async () => 'gravada');
  const d = { env, armazem: armazemEmMemoria(), origem: buscar, transporte, registrar };
  return { d, buscar, registrar, requisicoes, executar: () => conferirFinancialProducao(entrada, d) };
}

describe('Financial Events em produção com transporte inteiramente sintético', () => {
  it('descarta a soma e o recibo se a última página unitária informa erro junto com dados válidos', async () => {
    const c = cenario(n => resposta(n === 1 ? pagina(1, [evento], true)
      : [{ ...pagina(n), error: { code: 'erro-privado' } }]));
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA',
      motivo: 'consulta-eventos-inconclusiva', impactoCentavos: null } });
    expect(c.requisicoes).toHaveLength(4);
    expect(c.registrar).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toContain('erro-privado');
  });

  it('confirma a credencial no Merchant e preserva a soma observada sem IDs de lançamento', async () => {
    const c = cenario(n => resposta(pagina(n, [n === 1 ? evento : { ...evento, amount: { value: '0.08', currency: 'BRL' } }], n === 1)));
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 0, recibo: { competencia: '2024-02', fim: '2024-02-29', paginas: 2, eventos: 2,
      eventosComId: 0, impactoCentavos: '-297', coberturaMensal: 'NAO_COMPROVADA', pendencias: [], registroERP: 'CONFIRMADO' } });
    expect(c.registrar).toHaveBeenCalledWith(entrada, origem, expect.objectContaining({
      fonte: 'FINANCIAL_EVENTS_V3', estado: 'EVENTOS_OBSERVADOS', impactoCentavos: '-297', eventos: 2, eventosComId: 0,
    }));
    expect(c.requisicoes.map(p => p.metodo)).toEqual(['POST', 'GET', 'GET', 'GET']);
    for (const p of c.requisicoes.slice(1)) {
      expect(p.cabecalhos.Authorization).toBe('Bearer token-da-fixture');
      expect(p.cabecalhos).not.toHaveProperty('x-request-homologation');
    }
    expect(new URL(c.requisicoes[3].url).searchParams.get('beginDate')).toBe('2024-02-01');
    for (const privado of [merchant, evento.reference.id, origem.app.clientId, env.IFOOD_FIN_CLIENT_SECRET, 'token-da-fixture']) {
      expect(JSON.stringify(r)).not.toContain(privado);
    }
  });

  it('conta só IDs próprios em páginas mistas, inclusive nos lançamentos sem impacto, sem expor os IDs', async () => {
    const primeiro = 'fb000000-0000-4000-8000-000000000001';
    const segundo = 'fb000000-0000-4000-8000-000000000002';
    const pedido = 'fc000000-0000-4000-8000-000000000003';
    const item = { ...evento, reference: { id: pedido } };
    const c = cenario(n => resposta(n === 1
      ? pagina(n, [{ ...item, id: primeiro }, item], true)
      : [pagina(n, [{ ...item, id: segundo, hasTransferImpact: false }])]));
    const r = await c.executar();
    const esperado = { paginas: 2, eventos: 3, eventosComId: 2, impactoCentavos: '-610', pendencias: [], coberturaMensal: 'NAO_COMPROVADA' };
    expect(r).toMatchObject({ codigo: 0, recibo: { ...esperado, registroERP: 'CONFIRMADO' } });
    expect(c.registrar).toHaveBeenCalledTimes(1);
    expect(c.registrar).toHaveBeenCalledWith(entrada, origem, expect.objectContaining(esperado));
    expect(c.requisicoes).toHaveLength(4);
    const saida = JSON.stringify([r, c.registrar.mock.calls]).toLowerCase();
    for (const valor of [primeiro, segundo, pedido]) expect(saida).not.toContain(valor);
  });

  it('confere 10.001 eventos em 101 páginas e registra só o total da mesma origem após a última', async () => {
    const cheia = Array.from({ length: 100 }, () => evento);
    const ajuste = { ...evento, amount: { value: '0.08', currency: 'BRL' } };
    const c = cenario(n => resposta(pagina(n, n === 101 ? [ajuste] : cheia, n < 101)));
    const paginasAoRegistrar: number[] = [];
    c.registrar.mockImplementation(async () => {
      paginasAoRegistrar.push(c.requisicoes.filter(p => new URL(p.url).pathname.endsWith('/financial-events')).length);
      return 'gravada';
    });

    const r = await c.executar();
    const total = {
      estado: 'EVENTOS_OBSERVADOS', competencia: '2024-02', inicio: '2024-02-01', fim: '2024-02-29',
      paginacao: 'CONCLUIDA', paginas: 101, eventos: 10_001, impactoCentavos: '-3049992', pendencias: [],
      coberturaMensal: 'NAO_COMPROVADA',
    };
    expect(r).toMatchObject({ codigo: 0, recibo: { ...total, registroERP: 'CONFIRMADO' } });
    expect(paginasAoRegistrar).toEqual([101]);
    expect(c.registrar).toHaveBeenCalledWith(entrada, origem, expect.objectContaining(total));
    const pedidos = c.requisicoes.slice(2);
    expect(pedidos.map(p => new URL(p.url).searchParams.get('page'))).toEqual(Array.from({ length: 101 }, (_, i) => String(i + 1)));
    expect(pedidos.every(p => p.cabecalhos.Authorization === 'Bearer token-da-fixture')).toBe(true);
    expect(JSON.stringify(r)).not.toContain(evento.reference.id);
  });

  it('preserva a pendência da primeira página e a da última sem divulgar uma soma parcial', async () => {
    const semMoeda = { ...evento, id: 'fb000000-0000-4000-8000-000000000001', amount: { value: '0.01' } };
    const semImpacto = { ...evento, hasTransferImpact: null };
    const c = cenario(n => resposta(pagina(n, [n === 1 ? semMoeda : n === 101 ? semImpacto : evento], n < 101)));
    const recibo = { paginas: 101, eventos: 101, eventosComId: 1, impactoCentavos: null,
      pendencias: expect.arrayContaining(['MOEDA_NAO_COMPROVADA', 'IMPACTO_EVENTO_DESCONHECIDO']) };
    expect(await c.executar()).toMatchObject({ codigo: 0, recibo: { ...recibo, registroERP: 'CONFIRMADO' } });
    expect(c.registrar).toHaveBeenCalledTimes(1);
    expect(c.registrar).toHaveBeenCalledWith(entrada, origem, expect.objectContaining(recibo));
  });

  it.each([
    { falha: 'página vazia', motivo: 'paginacao-inconclusiva' },
    { falha: 'recebedor divergente', motivo: 'recebedor-fora-da-loja' },
    { falha: 'autorização alterada', motivo: 'origem-alterada' },
  ])('descarta todas as páginas se houver $falha na página 101', async ({ falha, motivo }) => {
    const c = cenario(n => {
      if (n < 101) return resposta(pagina(n, [evento], true));
      if (falha === 'página vazia') return resposta(pagina(n, []));
      if (falha === 'recebedor divergente') return resposta(pagina(n, [{ ...evento, receiver: { merchantId: outro } }]));
      c.buscar.mockResolvedValue({ ...origem, revisaoModulo: origem.revisaoModulo + 1 });
      return resposta(pagina(n));
    });
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo, impactoCentavos: null } });
    expect(c.requisicoes).toHaveLength(103);
    expect(c.registrar).not.toHaveBeenCalled();
  });

  it.each([outro, null, 'inválido'])('descarta a leitura se a loja do lançamento for incompatível na última página (%#)', async merchantId => {
    const c = cenario(n => resposta(pagina(n, n === 1 ? [evento] : [evento, { ...evento, merchantId, hasTransferImpact: false }], n === 1)));
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 1, recibo: {
      estado: 'INCONCLUSIVA', motivo: 'escopo-ou-moeda-divergente', impactoCentavos: null,
    } });
    expect(c.registrar).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toContain(outro);
  });

  it('interrompe a leitura em ID inválido sem divulgar o conteúdo ou a contagem parcial', async () => {
    const id = 'identificador-invalido-privado';
    const c = cenario(n => resposta(n === 1 ? pagina(n, [{ ...evento, id: outro }], true)
      : pagina(n, [{ ...evento, id, hasTransferImpact: false }], true)));
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', motivo: 'id-evento-invalido', impactoCentavos: null } });
    expect(r.recibo).not.toHaveProperty('eventosComId');
    expect(c.requisicoes).toHaveLength(4);
    expect(c.registrar).not.toHaveBeenCalled();
    for (const valor of [id, outro]) expect(JSON.stringify(r)).not.toContain(valor);
  });

  it('descarta a coleta se o UUID da primeira página reaparece com outro valor no último lote', async () => {
    const id = 'fb000000-0000-4000-8000-000000000001';
    const c = cenario(n => {
      if (n === 1) return resposta(pagina(n, [{ ...evento, id }], true));
      if (n < 101) return resposta(pagina(n, [evento], true));
      return resposta(pagina(n, [evento, { ...evento, id: id.toUpperCase(), amount: { value: '0.08', currency: 'BRL' } }]));
    });
    const r = await c.executar();
    expect(c.requisicoes).toHaveLength(103);
    expect(r).toMatchObject({ codigo: 1, recibo: {
      estado: 'INCONCLUSIVA', motivo: 'id-evento-repetido', impactoCentavos: null,
    } });
    expect(r.recibo).not.toHaveProperty('eventosComId');
    expect(c.registrar).not.toHaveBeenCalled();
    expect(JSON.stringify(r).toLowerCase()).not.toContain(id);
  });

  it('preserva os dois lançamentos do mesmo pedido com ou sem loja explícita equivalente', async () => {
    const c = cenario(n => resposta(pagina(n, [{
      ...evento, id: 'fb000000-0000-4000-8000-00000000000' + n, merchantId: n === 1 ? undefined : merchant.toUpperCase(),
    }], n === 1)));
    expect(await c.executar()).toMatchObject({ codigo: 0, recibo: { eventos: 2, eventosComId: 2, impactoCentavos: '-610', registroERP: 'CONFIRMADO' } });
    expect(c.registrar).toHaveBeenCalledWith(entrada, origem, expect.objectContaining({ eventos: 2, eventosComId: 2 }));
    expect(c.registrar).toHaveBeenCalledTimes(1);
  });

  it('exige confirmação do ERP, inclusive em reenvio e mudança de autorização durante o registro', async () => {
    const c = cenario();
    c.registrar.mockResolvedValueOnce('repetida').mockResolvedValueOnce('recusada').mockRejectedValueOnce(new Error('fixture'));
    expect(await c.executar()).toMatchObject({ codigo: 0, recibo: { registroERP: 'CONFIRMADO' } });
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { motivo: 'registro-erp-recusado', impactoCentavos: null } });
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { motivo: 'registro-erp-nao-confirmado', impactoCentavos: null } });
  });

  it('impede a chamada sem origem autorizada, configuração, competência ou ambiente do worker', async () => {
    const c = cenario();
    c.buscar.mockResolvedValue(null);
    expect(await c.executar()).toMatchObject({ codigo: 2, recibo: { motivo: 'origem-nao-autorizada' } });
    expect((await conferirFinancialProducao({ ...entrada, competencia: '2024-13' }, c.d)).codigo).toBe(2);
    expect(await conferirFinancialProducao(entrada, { ...c.d, env: {} })).toMatchObject({ recibo: { motivo: 'fora-do-worker' } });
    c.buscar.mockResolvedValue(origem);
    expect((await conferirFinancialProducao(entrada, { ...c.d, env: { ...env, IFOOD_FIN_CLIENT_SECRET: '' } })).codigo).toBe(2);
    expect(c.requisicoes).toHaveLength(0);
  });

  it.each([
    { motivo: 'configuracao-referencia-invalida', nome: 'referencia-privada', alterar: {} },
    { motivo: 'configuracao-credencial-ausente', alterar: { IFOOD_FIN_CLIENT_SECRET: ' ' } },
    { motivo: 'configuracao-chave-ausente', alterar: { INTEGRACAO_CHAVE_CIFRAGEM: '' } },
    { motivo: 'configuracao-chave-invalida', alterar: { INTEGRACAO_CHAVE_CIFRAGEM: 'chave-privada' } },
    { motivo: 'configuracao-base-invalida', alterar: { IFOOD_API_BASE: 'https://invalida.invalid' } },
    { motivo: 'configuracao-chave-ausente', alterar: { INTEGRACAO_CHAVE_CIFRAGEM: '', IFOOD_FIN_CLIENT_SECRET: '' } },
  ])('identifica $motivo antes da saída e não inclui o conteúdo da configuração', async ({ motivo, nome, alterar }) => {
    const c = cenario();
    if (nome) c.buscar.mockResolvedValue({ ...origem, app: { ...origem.app, nomeDoSegredo: nome } });
    const resultado = await conferirFinancialProducao(entrada, { ...c.d, env: { ...env, ...alterar } });
    expect(resultado).toEqual({ codigo: 2, recibo: { fonte: 'FINANCIAL_EVENTS_V3', estado: 'RECUSADA',
      coberturaMensal: 'NAO_COMPROVADA', motivo, http: null, impactoCentavos: null } });
    expect(c.requisicoes).toHaveLength(0);
    expect(c.registrar).not.toHaveBeenCalled();
  });

  it('separa falha de consulta do vínculo de falha inesperada de preparo sem repassar exceções', async () => {
    const c = cenario();
    const erro = new Error('detalhe-privado');
    c.buscar.mockRejectedValueOnce(erro);
    const consulta = await c.executar();
    expect(consulta).toMatchObject({ codigo: 2, recibo: { motivo: 'consulta-origem-indisponivel', http: null } });
    const preparo = await conferirFinancialProducao(entrada, {
      ...c.d, env: { ...env, get IFOOD_FIN_CLIENT_SECRET(): string { throw erro; } },
    });
    expect(preparo).toMatchObject({ codigo: 2, recibo: { motivo: 'preparo-indisponivel', http: null } });
    expect(JSON.stringify([consulta, preparo])).not.toContain(erro.message);
    expect(c.requisicoes).toHaveLength(0);
    expect(c.registrar).not.toHaveBeenCalled();
  });

  it.each([{ loja: [] }, { loja: { id: outro } }, { loja: { nome: 'sintético' } }])('verifica o ID do merchant antes de Events', async ({ loja }) => {
    const c = cenario(undefined, loja);
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { motivo: 'merchant-nao-confirmado' } });
    expect(c.requisicoes).toHaveLength(2);
  });

  it.each([
    { paginas: [pagina(1, [], true)], motivo: 'paginacao-inconclusiva' },
    { paginas: [{ ...pagina(1), merchantId: outro }], motivo: 'escopo-ou-moeda-divergente' },
    { paginas: [{ ...pagina(1), endDate: '2024-02-28' }], motivo: 'escopo-ou-moeda-divergente' },
    { paginas: [pagina(1, [{ ...evento, amount: { value: '1.00', currency: 'USD' } }])], motivo: 'escopo-ou-moeda-divergente' },
    { paginas: [pagina(1, [evento], true), pagina(2, [{ ...evento, receiver: { merchantId: outro } }])], motivo: 'recebedor-fora-da-loja' },
    { paginas: [pagina(1, [evento], true), pagina(1)], motivo: 'paginacao-inconclusiva' },
    { paginas: [pagina(1, [evento], true), { ...pagina(2), size: 50 }], motivo: 'paginacao-inconclusiva' },
    { paginas: [pagina(1, [{ ...evento, amount: { value: '-1.001', currency: 'BRL' } }])], motivo: 'consulta-eventos-inconclusiva' },
  ])('retém a soma em $motivo, inclusive após uma página válida', async ({ paginas, motivo }) => {
    const c = cenario(n => resposta(paginas[n - 1]));
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { impactoCentavos: null, motivo } });
    expect(c.registrar).not.toHaveBeenCalled();
  });

  it.each([
    { eventos: [], codigo: 1, pendencia: 'SEM_EVENTOS' },
    { eventos: [{ ...evento, amount: { value: '91' } }], codigo: 0, pendencia: 'MOEDA_NAO_COMPROVADA' },
    { eventos: [{ ...evento, currency: 'BRL', amount: { value: '0' } }], codigo: 0, pendencia: 'MOEDA_NAO_COMPROVADA' },
    { eventos: [{ ...evento, competence: '2024-03' }], codigo: 1, pendencia: 'COMPETENCIA_EVENTO_INCOMPATIVEL' },
    { eventos: [{ ...evento, hasTransferImpact: null }], codigo: 0, pendencia: 'IMPACTO_EVENTO_DESCONHECIDO' },
    { eventos: [{ ...evento, amount: null }], codigo: 0, pendencia: 'VALOR_EVENTO_DESCONHECIDO' },
  ])('explica $pendencia e preserva a ausência de soma', async ({ eventos, codigo, pendencia }) => {
    const c = cenario(n => resposta(pagina(n, eventos)));
    expect(await c.executar()).toMatchObject({ codigo, recibo: {
      estado: codigo === 0 ? 'EVENTOS_OBSERVADOS' : 'INCONCLUSIVA', eventos: eventos.length, eventosComId: 0,
      impactoCentavos: null, pendencias: [pendencia],
    } });
    expect(c.registrar).toHaveBeenCalledTimes(codigo === 0 ? 1 : 0);
  });

  it('recusa moeda divergente no evento tardio mesmo com BRL na página e no valor', async () => {
    const c = cenario(n => resposta(n === 1 ? pagina(1, [evento], true)
      : { ...pagina(2, [{ ...evento, currency: 'EUR' }]), currency: 'BRL' }));
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { motivo: 'escopo-ou-moeda-divergente', impactoCentavos: null } });
    expect(c.registrar).not.toHaveBeenCalled();
  });

  it('soma com moeda da página e dispensa a prova para eventos sem impacto das páginas seguintes', async () => {
    const semMoeda = { ...evento, amount: { value: '1.29' } };
    const c = cenario(n => resposta(n === 1 ? { ...pagina(1, [semMoeda], true), currency: 'BRL' }
      : pagina(2, [{ ...semMoeda, hasTransferImpact: false }])));
    expect(await c.executar()).toMatchObject({ codigo: 0, recibo: { paginas: 2, eventos: 2, impactoCentavos: '129', pendencias: [] } });
  });

  it.each([true, false])('interrompe a continuação vazia sem publicar o subtotal, próxima página=%s', async mais => {
    const c = cenario(n => resposta(n === 1 ? pagina(1, [evento], true) : pagina(n, [], mais)));
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: {
      estado: 'INCONCLUSIVA', motivo: 'paginacao-inconclusiva', impactoCentavos: null,
    } });
    expect(c.registrar).not.toHaveBeenCalled();
    expect(c.requisicoes).toHaveLength(4);
  });

  it.each([204, 403, 429, 503])('interrompe no HTTP %i da segunda página sem devolver subtotal', async status => {
    const c = cenario(n => n === 1 ? resposta(pagina(1, [evento], true)) : resposta(null, status));
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { impactoCentavos: null, http: status } });
    expect(c.requisicoes).toHaveLength(4);
  });

  it.each([true, false])('descarta a leitura quando o grant muda durante a página, mesmo se for a final, página seguinte=%s', async segue => {
    const c = cenario(n => { c.buscar.mockResolvedValue(null); return resposta(pagina(n, [evento], segue)); });
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { motivo: 'origem-alterada', impactoCentavos: null } });
    expect(c.requisicoes).toHaveLength(3);
  });

  it.each([true, false])('renova no preflight um token anterior ao grant ou recusado pelo Merchant (anterior=%s)', async anterior => {
    const c = cenario();
    const agora = Date.now();
    c.buscar.mockResolvedValue({ ...origem, tokenDesde: agora - (anterior ? 1000 : 3000) });
    await c.d.armazem.gravar(origem.app.id, {
      tokenCifrado: cifrar('token-do-cache', 'integracao-token:' + origem.app.id, chaveDeCifragem(env)),
      emitidoEm: new Date(agora - 2000), expiraEm: new Date(agora + 3600000),
    });
    const transporte = vi.fn(async (p: PedidoHttp) => p.cabecalhos.Authorization === 'Bearer token-do-cache'
      ? resposta(null, 401) : c.d.transporte(p));
    expect(await conferirFinancialProducao(entrada, { ...c.d, transporte })).toMatchObject({ codigo: 0 });
    const pedidos = transporte.mock.calls.map(([p]) => p);
    expect(pedidos.filter(p => p.metodo === 'POST')).toHaveLength(1);
    expect(pedidos.filter(p => p.cabecalhos.Authorization === 'Bearer token-do-cache')).toHaveLength(anterior ? 0 : 1);
    expect(pedidos.at(-1)?.cabecalhos.Authorization).toBe('Bearer token-da-fixture');
  });

  it('exige novo preflight se Events recusar a credencial já verificada', async () => {
    const c = cenario(() => resposta(null, 401));
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { motivo: 'credencial-alterada', impactoCentavos: null } });
    expect(c.requisicoes.map(p => p.metodo)).toEqual(['POST', 'GET', 'GET']);
  });
});
