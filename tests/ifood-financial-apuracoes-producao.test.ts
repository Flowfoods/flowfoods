import { describe, expect, it, vi } from 'vitest';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { cifrar, chaveDeCifragem } from '@/lib/integracoes/core/cofre';
import { conferirApuracoesFinancialProducao } from '@/lib/integracoes/ifood/leitura-financial-producao';
import type { PedidoHttp } from '@/lib/integracoes/ifood/transporte';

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

const periodo = { beginDate: '2024-02-05', endDate: '2024-02-11' };

function verificar() {
  let ativa = true;
  const destinos: string[] = [];
  const recibo = vi.fn<() => Promise<{ paginas: number; eventos: number } | null>>(async () => ({ paginas: 1, eventos: 1 }));
  const lerOrigem = vi.fn(async () => ativa ? { ...origem, marcaId: origem.marcaId as string | null } : null);
  const transporte = vi.fn(async (pedido: PedidoHttp) => {
    const url = new URL(pedido.url);
    destinos.push(url.pathname.split('/').at(-1)!);
    if (url.pathname.endsWith('/oauth/token')) return resposta({ accessToken: 'token-sintetico', expiresIn: 3600 });
    if (pedido.metodo !== 'GET' || pedido.cabecalhos.Authorization !== 'Bearer token-sintetico') throw new Error('acesso indevido');
    if (url.pathname === '/merchant/v1.0/merchants/' + merchant) return resposta({ id: merchant });
    if (url.pathname.endsWith('/financial-events')) return resposta(pagina(1, [{ ...evento, period: periodo }]));
    if (url.pathname.endsWith('/settlements')) return resposta({ merchantId: merchant, ...periodo,
      currency: 'BRL', consolidatedMerchants: [merchant], balance: -3.05, settlements: [{
        startDateCalculation: periodo.beginDate, endDateCalculation: periodo.endDate,
        closingItems: [{ product: 'IFOOD', type: 'REPASSE', status: 'SUCCEED', transactionId: 'privado' }],
      }] });
    throw new Error('rota imprevista');
  });
  const registrar = vi.fn();
  const d = { registrar, transporte, recibo, origem: lerOrigem, armazem: armazemEmMemoria(), env: { ...env } };
  return { d, destinos, executar: () => conferirApuracoesFinancialProducao(entrada, d), desativar: () => { ativa = false; } };
}

describe('conferência avulsa da apuração sobre um recibo do coletor', () => {
  it('não confirma o saldo quando a liquidação em lista unitária também traz erro', async () => {
    const c = verificar();
    const ler = c.d.transporte.getMockImplementation()!;
    c.d.transporte.mockImplementation(async req => {
      const r = await ler(req);
      if (!new URL(req.url).pathname.endsWith('/settlements')) return r;
      return resposta([{ ...JSON.parse(r.corpo), error: { message: 'erro-privado' } }]);
    });
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 1, recibo: { motivo: 'CONSULTA_LIQUIDACOES_INCONCLUSIVA' } });
    expect(r).not.toHaveProperty('resumo');
    expect(JSON.stringify(r)).not.toContain('erro-privado');
    expect(c.d.registrar).not.toHaveBeenCalled();
  });

  it('reutiliza a mesma credencial e termina sem emitir outro recibo ou expor dados da loja', async () => {
    const c = verificar();
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 0, resumo: { eventos: 1, apuracoes: [{ comparacao: 'IGUAL' }] } });
    expect(c.destinos).toEqual(['token', merchant, 'financial-events', 'settlements']);
    expect(c.d.registrar).not.toHaveBeenCalled();
    for (const privado of [merchant, evento.reference.id, 'token-sintetico', 'privado', '-3.05', '-305']) {
      expect(JSON.stringify(r)).not.toContain(privado);
    }
  });

  it('sem recibo, fora do worker ou com vínculo revogado não usa a API', async () => {
    for (const alterar of [
      (c: ReturnType<typeof verificar>) => c.d.recibo.mockResolvedValue(null),
      (c: ReturnType<typeof verificar>) => { c.d.env.SERVICO_DA_INTEGRACAO = '0'; },
      (c: ReturnType<typeof verificar>) => c.desativar(),
      (c: ReturnType<typeof verificar>) => c.d.origem.mockResolvedValueOnce(origem).mockResolvedValue({ ...origem, merchantId: outro }),
    ]) {
      const c = verificar();
      alterar(c);
      expect(await c.executar()).toMatchObject({ codigo: 2 });
      expect(c.destinos).toHaveLength(0);
      expect(c.d.registrar).not.toHaveBeenCalled();
    }
  });

  it('confere a conexão da loja sem marca interna e exige o mesmo vínculo em toda a leitura', async () => {
    const loja = { ...origem, marcaId: null };
    const c = verificar();
    c.d.origem.mockResolvedValue(loja);
    expect(await c.executar()).toMatchObject({ codigo: 0, resumo: { apuracoes: [{ comparacao: 'IGUAL' }] } });
    expect(c.d.recibo).toHaveBeenCalledWith(entrada, loja);
    expect(c.destinos).toEqual(['token', merchant, 'financial-events', 'settlements']);
    expect(c.d.registrar).not.toHaveBeenCalled();

    const alterada = verificar();
    alterada.d.origem.mockResolvedValueOnce(loja).mockResolvedValue(origem);
    expect(await alterada.executar()).toMatchObject({ codigo: 2, recibo: { motivo: 'origem-nao-autorizada' } });
    expect(alterada.destinos).toHaveLength(0);
  });

  it.each([403, 503])('identifica falha de Settlements HTTP %i sem publicar o corpo', async status => {
    const c = verificar();
    const ler = c.d.transporte.getMockImplementation()!;
    c.d.transporte.mockImplementation(req => new URL(req.url).pathname.endsWith('/settlements')
      ? Promise.resolve(resposta({ message: 'privado' }, status)) : ler(req));
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 1, recibo: { motivo: 'CONSULTA_LIQUIDACOES_INCONCLUSIVA', http: status } });
    expect(JSON.stringify(r)).not.toContain('privado');
    expect(r).not.toHaveProperty('resumo');
    expect(c.d.registrar).not.toHaveBeenCalled();
  });

  it.each(['financial-events', 'settlements'])('descarta a leitura se a origem mudar depois de %s', async rota => {
    const c = verificar();
    const ler = c.d.transporte.getMockImplementation()!;
    c.d.transporte.mockImplementation(async req => {
      const r = await ler(req);
      if (new URL(req.url).pathname.endsWith(rota)) c.desativar();
      return r;
    });
    const r = await c.executar();
    expect(r).toMatchObject({ codigo: 1, recibo: { motivo: 'origem-alterada' } });
    expect(r).not.toHaveProperty('resumo');
    expect(c.destinos.at(-1)).toBe(rota);
    expect(c.d.registrar).not.toHaveBeenCalled();
  });
});
