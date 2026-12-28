import { randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PAPEL_DE_TENANT } from '@/lib/erp/tenant';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

const url = process.env.ERP_DB_TESTE;
type App = Awaited<ReturnType<typeof criarAppCatalog>>;
type Loja = Awaited<ReturnType<typeof criarLojaCatalog>>;
type Vinculo = Awaited<ReturnType<typeof criarVinculoCatalog>>;

describe.skipIf(!url)('Sucessão do Catálogo de produção por SQL cru', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: App, loja: Loja, vinculo: Vinculo;
  const parceiros: string[] = [], apps: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
  });
  async function novoApp() {
    const criado = await criarAppCatalog(db);
    apps.push(criado.id);
    return criado;
  }
  beforeEach(async () => {
    app = await novoApp();
    loja = await criarLojaCatalog(db, parceiros);
    vinculo = await criarVinculoCatalog(loja, app);
  });
  afterEach(async () => {
    if (!db) return;
    await limparCenarioCatalog(db, perfil, parceiros.splice(0));
    for (const id of apps.splice(0)) await limparCenarioCatalog(db, perfil, [], id);
  }, 60_000);
  afterAll(async () => { await db?.$disconnect(); });

  async function contexto(tx: Prisma.TransactionClient) {
    await tx.$queryRaw`SELECT set_config('app.parceiro_id', ${loja.parceiroId}, true)`;
    if (perfil.rls) await tx.$queryRaw`SELECT set_config('role', ${PAPEL_DE_TENANT}, true)`;
  }

  const encerrar = () => db.$transaction(async tx => {
    expect(await tx.$executeRaw`UPDATE "IntegracaoApp" SET "encerradoEm"=clock_timestamp() WHERE id=${app.id}`).toBe(1);
    await contexto(tx);
    expect(await tx.$executeRaw`UPDATE "IntegracaoConexaoModulo" SET "encerradoEm"=clock_timestamp()
      WHERE id=${vinculo.modulo.id} AND "parceiroId"=${loja.parceiroId}`).toBe(1);
  });

  const autorizar = (id: string) => loja.cliente.sql`
    INSERT INTO "AutorizacaoLeituraCatalog"(id, "parceiroId", "moduloId", "origemSha256", "autorId", "expiraEm")
    VALUES (${id}, ${loja.parceiroId}, ${vinculo.modulo.id}, repeat('d',64), 'sintetico', now() + interval '1 minute')
    RETURNING id`;
  const gravarToken = () => db.$executeRaw`
    INSERT INTO "IntegracaoToken"(id,"appId","tokenCifrado","emitidoEm","expiraEm","atualizadoEm")
    VALUES (${randomUUID()},${app.id},repeat('x',32),now(),now()+interval '1 hour',now())`;
  const lerApp = () => db.integracaoApp.findUniqueOrThrow({ where: { id: app.id } });
  const lerModulo = () => loja.cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: vinculo.modulo.id } });
  const inserirModulo = (id: string, encerrado: boolean) => loja.cliente.sql`
    INSERT INTO "IntegracaoConexaoModulo"(id, "parceiroId", "conexaoId", "appId", modulo, "criadoPorNome", "atualizadoEm", "encerradoEm")
    VALUES (${randomUUID()}, ${loja.parceiroId}, ${vinculo.conexao.id}, ${id}, 'CATALOG', 'sintetico',now(),
      CASE WHEN ${encerrado} THEN now() ELSE NULL END) RETURNING id`;

  it('impede nascer encerrado, mudar os dados no encerramento ou encerrar o módulo isolado', async () => {
    await expect(db.$executeRaw`
      INSERT INTO "IntegracaoApp"(id, provedor, ambiente, nome, categoria, "clientId", "nomeDoSegredo", modulos,
        "estadoHomologacao", "criadoPorNome", "atualizadoEm", "encerradoEm")
      SELECT ${randomUUID()}, provedor, ambiente, nome, categoria, ${randomUUID()}, "nomeDoSegredo", modulos,
        "estadoHomologacao", "criadoPorNome", now(), now() FROM "IntegracaoApp" WHERE id=${app.id}`)
      .rejects.toThrow(/nascer vigente/);
    await expect(inserirModulo(app.id, true)).rejects.toThrow(/nascer vigente/);
    await expect(db.$executeRaw`UPDATE "IntegracaoApp" SET nome='outro', "encerradoEm"=now() WHERE id=${app.id}`)
      .rejects.toThrow(/sem alterar/);
    await expect(loja.cliente.sql`UPDATE "IntegracaoConexaoModulo" SET "encerradoEm"=now()
      WHERE id=${vinculo.modulo.id} AND "parceiroId"=${loja.parceiroId} RETURNING id`).rejects.toThrow(/vigência/);
    await expect(db.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "IntegracaoApp" SET "encerradoEm"=now() WHERE id=${app.id}`;
      await contexto(tx);
      await tx.$executeRaw`UPDATE "IntegracaoConexaoModulo" SET estado='SOLICITADO', "encerradoEm"=now()
        WHERE id=${vinculo.modulo.id} AND "parceiroId"=${loja.parceiroId}`;
    })).rejects.toThrow(/sem alterar/);
    expect(await lerApp()).toEqual(app);
    expect(await lerModulo()).toEqual(vinculo.modulo);
  });

  it('preserva as identidades, congela o histórico e permite somente um sucessor de cada vez', async () => {
    await encerrar();
    const antigo = await lerApp();
    expect(antigo).toEqual({ ...app, encerradoEm: expect.any(Date) });
    expect(await lerModulo()).toEqual({ ...vinculo.modulo, encerradoEm: antigo.encerradoEm });
    await expect(db.$executeRaw`UPDATE "IntegracaoApp" SET "encerradoEm"=NULL WHERE id=${app.id}`).rejects.toThrow(/imutável/);
    await expect(loja.cliente.sql`UPDATE "IntegracaoConexaoModulo" SET "encerradoEm"=NULL
      WHERE id=${vinculo.modulo.id} AND "parceiroId"=${loja.parceiroId} RETURNING id`).rejects.toThrow(/imutável/);
    await expect(autorizar(randomUUID())).rejects.toThrow(/vigente/);
    await expect(gravarToken()).rejects.toThrow();
    await expect(inserirModulo(app.id, false)).rejects.toThrow(/vigência/);
    const proximo = await novoApp();
    await expect(novoApp()).rejects.toThrow();
    expect(await inserirModulo(proximo.id, false)).toHaveLength(1);
    await expect(inserirModulo(proximo.id, false)).rejects.toThrow();
    const modulos = await loja.cliente.integracaoConexaoModulo.findMany({ where: { conexaoId: vinculo.conexao.id } });
    expect(modulos).toHaveLength(2);
    expect(modulos.find(m => m.encerradoEm === null)).toMatchObject({ appId: proximo.id, estado: 'NAO_SOLICITADO' });
  });

  it('o commit falha se restar vínculo de outro parceiro, inclusive com RLS forçada', async () => {
    await criarVinculoCatalog(await criarLojaCatalog(db, parceiros), app);
    await expect(encerrar()).rejects.toThrow();
    expect(await lerApp()).toEqual(app);
    expect(await lerModulo()).toEqual(vinculo.modulo);
  });

  it('não encerra com token existente', async () => {
    await gravarToken();
    await expect(encerrar()).rejects.toThrow(/sem token/);
    expect(await lerApp()).toEqual(app);
  });

  it.each(['TEST', 'PRODUCAO'] as const)('mantém as alterações normais e recusa encerrar outro app de %s', async ambiente => {
    await expect(db.$transaction(async tx => {
      const outro = await tx.integracaoApp.create({ data: {
        provedor: 'IFOOD', ambiente, nome: 'Outro app sintético', categoria: ambiente === 'TEST' ? 'TEST' : 'BI',
        clientId: randomUUID(), modulos: ['ANALYTICS'], criadoPorNome: 'sintetico',
        nomeDoSegredo: ambiente === 'TEST' ? 'IFOOD_TEST_CLIENT_SECRET' : 'IFOOD_BI_CLIENT_SECRET',
      } });
      expect(await tx.$executeRaw`UPDATE "IntegracaoApp" SET nome='Nome novo' WHERE id=${outro.id}`).toBe(1);
      await tx.$executeRaw`UPDATE "IntegracaoApp" SET "encerradoEm"=now() WHERE id=${outro.id}`;
      throw new Error('O banco aceitou encerrar um app fora do Catálogo.');
    })).rejects.toThrow(/apenas Catálogo de produção/);
  });

  it('uma autorização anterior barra a sucessão mesmo após ser revogada', async () => {
    const id = randomUUID();
    await autorizar(id);
    await expect(encerrar()).rejects.toThrow(/nenhuma autorização/);
    await loja.cliente.autorizacaoLeituraCatalog.update({ where: { id }, data: { revogadaEm: new Date() } });
    await expect(encerrar()).rejects.toThrow(/nenhuma autorização/);
    expect(await lerApp()).toEqual(app);
    expect(await lerModulo()).toEqual(vinculo.modulo);
  });

  it('em concorrência só um entre autorização e encerramento confirma', async () => {
    const id = randomUUID();
    const tentativas = await Promise.allSettled([encerrar(), autorizar(id)]);
    expect(tentativas.filter(t => t.status === 'fulfilled')).toHaveLength(1);
    const encerrado = (await lerApp()).encerradoEm;
    expect((await lerModulo()).encerradoEm).toEqual(encerrado);
    expect(await loja.cliente.autorizacaoLeituraCatalog.count({ where: { id } })).toBe(encerrado ? 0 : 1);
  });

  it('em concorrência o token nunca sobrevive ao encerramento do app', async () => {
    const tentativas = await Promise.allSettled([encerrar(), gravarToken()]);
    expect(tentativas.filter(t => t.status === 'fulfilled')).toHaveLength(1);
    const encerrado = (await lerApp()).encerradoEm;
    expect((await lerModulo()).encerradoEm).toEqual(encerrado);
    expect(await db.integracaoToken.count({ where: { appId: app.id } })).toBe(encerrado ? 0 : 1);
  });
});
