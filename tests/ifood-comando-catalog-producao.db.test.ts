import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { executarComandoCatalogProducao } from '@/lib/integracoes/ifood/comando-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import type { PedidoHttp } from '@/lib/integracoes/ifood/transporte';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

const url = process.env.ERP_DB_TESTE;
const token = { status: 200, cabecalhos: {}, corpo: JSON.stringify({ accessToken: 'token-sintetico', expiresIn: 3600 }) };

describe.skipIf(!url)('Comando Catalog com PostgreSQL descartável e transporte sintético', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    app = await criarAppCatalog(db);
  });
  afterAll(async () => {
    if (!db) return;
    try {
      await limparCenarioCatalog(db, perfil, parceiros, app?.id);
    } finally {
      await db.$disconnect();
    }
  }, 60_000);

  async function preparar(loja: Awaited<ReturnType<typeof criarLojaCatalog>>, nomeMarca?: string) {
    const { alvo, modulo } = await criarVinculoCatalog(loja, app, { nomeMarca });
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem) throw new Error('Ausência de vínculo sintético.');
    const autorizacaoId = randomUUID();
    const origemSha256 = identificarLeituraCatalog({ autorizacaoId, operacao: 'LISTAR_CATALOGOS', origem });
    const expiraEm = Date.now() + 120_000;
    const decisoes = loja.cliente.autorizacaoLeituraCatalog;
    await decisoes.create({ data: {
      id: autorizacaoId, parceiroId: alvo.parceiroId, moduloId: modulo.id, origemSha256,
      autorId: 'autor-sintetico', expiraEm: new Date(expiraEm),
    } });
    const args = ['--parceiro', alvo.parceiroId, '--autorizacao', autorizacaoId];
    const env = {
      DATABASE_URL: url, SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
      INTEGRACAO_CHAVE_CIFRAGEM: 'f'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'segredo-sintetico',
    };
    const lista = { status: 200, cabecalhos: {}, corpo: JSON.stringify([{
      merchantId: alvo.merchantId, catalogId: 'menu-sintetico', context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 1,
    }]) };
    const transporte = vi.fn(async (p: PedidoHttp) => p.metodo === 'POST' ? token : lista);
    const controle = new AbortController();
    const deps = { env, transporte, signal: controle.signal, relogio: vi.fn(() => Date.now()) };
    const executar = () => executarComandoCatalogProducao(args, deps);
    const decisao = () => decisoes.findUniqueOrThrow({ where: { id: autorizacaoId } });
    return { alvo, modulo, args, deps, controle, executar, decisao, expiraEm, lista };
  }

  it('deriva a vitrine de cada decisão, faz um OAuth novo e um GET por leitura, sem revelar dados', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const direta = await preparar(loja);
    const comMarca = await preparar(loja, 'Marca secundária');
    for (const c of [direta, comMarca]) {
      const resultado = await c.executar();
      expect(resultado).toMatchObject({ codigo: 0, recibo: { http: 200, catalogos: 1 } });
      expect((await c.decisao()).consumidaEm).not.toBeNull();
      expect((await c.executar()).codigo).toBe(2);
      const chamadas = c.deps.transporte.mock.calls.map(([p]) => p);
      expect(chamadas.map(p => p.metodo)).toEqual(['POST', 'GET']);
      expect(new URL(chamadas[1].url).pathname).toBe('/catalog/v2.0/merchants/' + c.alvo.merchantId + '/catalogs');
      const texto = JSON.stringify(resultado);
      for (const valor of [c.alvo.merchantId, app.clientId, c.args[3], 'menu-sintetico', 'token-sintetico', 'segredo-sintetico']) {
        expect(texto).not.toContain(valor);
      }
    }
  }, 30_000);

  it('a posse cobre autorizações distintas do mesmo app e deixa a segunda intacta', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const a = await preparar(loja);
    const b = await preparar(loja);
    let concorrente;
    a.deps.transporte.mockImplementationOnce(async () => {
      concorrente = await b.executar();
      return token;
    });
    expect((await a.executar()).codigo).toBe(0);
    expect(concorrente).toMatchObject({ codigo: 2, recibo: { motivo: 'em-execucao' } });
    expect(b.deps.transporte).not.toHaveBeenCalled();
    expect((await b.decisao()).consumidaEm).toBeNull();
    expect((await b.executar()).codigo).toBe(0);
  }, 30_000);

  it('recusa outro parceiro e alteração da revisão sem gastar a decisão', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const outra = await criarLojaCatalog(db, parceiros);
    const c = await preparar(loja);
    expect((await executarComandoCatalogProducao(['--parceiro', outra.parceiroId, ...c.args.slice(2)], c.deps)).codigo).toBe(2);
    await loja.cliente.integracaoConexao.update({ where: { id: c.alvo.conexaoId }, data: {
      atualizadoEm: new Date(Date.now() - 60_000),
    } });
    expect((await c.executar()).codigo).toBe(2);
    expect((await c.decisao()).consumidaEm).toBeNull();
    expect(c.deps.transporte).not.toHaveBeenCalled();
  }, 30_000);

  it('limita os dois timeouts ao saldo da autorização', async () => {
    const c = await preparar(await criarLojaCatalog(db, parceiros));
    c.deps.relogio.mockReturnValue(c.expiraEm - 2000);
    c.deps.transporte.mockImplementationOnce(async () => {
      c.deps.relogio.mockReturnValue(c.expiraEm - 1250);
      return token;
    });
    expect((await c.executar()).codigo).toBe(0);
    expect(c.deps.transporte.mock.calls.map(([p]) => p.tempoMaximoMs)).toEqual([2000, 1250]);
  }, 30_000);

  it.each(['desligamento', 'encerramento', 'expiração'])('para após OAuth em caso de %s', async motivo => {
    const c = await preparar(await criarLojaCatalog(db, parceiros));
    c.deps.transporte.mockImplementationOnce(async () => {
      if (motivo === 'desligamento') c.deps.env.INTEGRACAO_IFOOD_ATIVA = 'false';
      if (motivo === 'encerramento') c.controle.abort();
      if (motivo === 'expiração') c.deps.relogio.mockReturnValue(c.expiraEm);
      return token;
    });
    expect((await c.executar()).codigo).toBe(1);
    expect((await c.decisao()).consumidaEm).not.toBeNull();
    expect(c.deps.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST']);
  }, 30_000);

  it('403 na listagem bloqueia somente o módulo consultado, com histórico sem conteúdo do provedor', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const direta = await preparar(loja);
    const vizinha = await preparar(loja, 'Marca independente');
    direta.deps.transporte.mockResolvedValueOnce(token).mockResolvedValueOnce({
      ...direta.lista, status: 403, corpo: 'conteúdo reservado',
    });
    expect(await direta.executar()).toMatchObject({ codigo: 1, recibo: { http: 403, catalogos: null } });
    expect((await direta.executar()).codigo).toBe(2);
    expect(direta.deps.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET']);
    const id = direta.modulo.id;
    const m = await loja.cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id } });
    expect(m).toMatchObject({ estado: 'ERRO_PERMISSAO', ultimoErro: expect.stringContaining('403') });
    const historico = await loja.cliente.historicoAlteracao.findMany({
      where: { entidade: 'IntegracaoConexaoModulo', entidadeId: id },
    });
    expect(historico).toHaveLength(1);
    expect(JSON.stringify([m, historico])).not.toContain('conteúdo reservado');
    expect(await buscarOrigemCatalogProducao(direta.alvo, db)).toBeNull();
    expect((await vizinha.executar()).codigo).toBe(0);
  }, 30_000);

  it('403 tardio não derruba uma revisão nova da conexão', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const c = await preparar(loja, 'Outra marca');
    c.deps.transporte.mockResolvedValueOnce(token).mockImplementationOnce(async () => {
      await loja.cliente.integracaoConexao.update({
        where: { id: c.alvo.conexaoId }, data: { nomeExterno: 'Vitrine revisada' },
      });
      return { ...c.lista, status: 403 };
    });
    expect((await c.executar()).recibo.http).toBe(403);
    expect(await buscarOrigemCatalogProducao(c.alvo, db)).toMatchObject({ estado: 'AUTORIZADO' });
  }, 30_000);

  it('403 no OAuth não indica recusa de acesso à loja', async () => {
    const c = await preparar(await criarLojaCatalog(db, parceiros));
    c.deps.transporte.mockResolvedValueOnce({ ...token, status: 403 });
    expect((await c.executar()).recibo.http).toBeNull();
    expect(c.deps.transporte).toHaveBeenCalledTimes(1);
    expect(await buscarOrigemCatalogProducao(c.alvo, db)).toMatchObject({ estado: 'AUTORIZADO' });
  }, 30_000);

  it('não refaz OAuth nem o GET após 401 e não reaproveita a autorização', async () => {
    const c = await preparar(await criarLojaCatalog(db, parceiros));
    c.deps.transporte.mockResolvedValueOnce(token).mockResolvedValueOnce({ ...c.lista, status: 401 });
    expect(await c.executar()).toMatchObject({ codigo: 1, recibo: { http: 401, catalogos: null } });
    expect((await c.executar()).codigo).toBe(2);
    expect(c.deps.transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET']);
  }, 30_000);
});
