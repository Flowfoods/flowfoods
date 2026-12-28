import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { appDoParecer, appPorId, listarApps, listarCatalogosArquivados, registrarApp } from '@/lib/integracoes/core/apps';
import { conexoesDoParceiro, prepararModulo, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { encerrarCatalogSemLeitura } from '@/lib/integracoes/core/encerrar-catalog-producao';
import { decidirLeituraCatalog, prepararDecisaoCatalog, resolverAlvoCatalogProducao } from '@/lib/integracoes/core/emissao-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

vi.mock('@/lib/erp/base', async () => {
  const { PrismaClient: Cliente } = await import('@prisma/client');
  const base = new Cliente({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://sem-banco/x' } } });
  return { baseDoErp: () => base };
});
vi.mock('@/lib/db', async () => {
  const { baseDoErp } = await import('@/lib/erp/base');
  const real = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { ...real, prisma: real.travarTenant(baseDoErp()) };
});

const url = process.env.ERP_DB_TESTE;
describe.skipIf(!url)('Sucessão de Catálogo da Central N1 sem reutilizar uma concessão', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, userId: string;
  const parceiros: string[] = [], apps: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    userId = (await db.user.create({ data: { email: `qa-${randomUUID()}@teste.local` } })).id;
  });
  beforeEach(() => { parceiros.length = apps.length = 0; });
  afterEach(async () => {
    await limparCenarioCatalog(db, perfil, parceiros);
    for (const id of apps) await limparCenarioCatalog(db, perfil, [], id);
    await db.auditLog.deleteMany({ where: { userId } });
  }, 60_000);
  afterAll(async () => {
    if (!db) return;
    await db.user.delete({ where: { id: userId } });
    await db.$disconnect();
    await (await import('@/lib/erp/base')).baseDoErp().$disconnect();
  });

  async function montar() {
    const app = await criarAppCatalog(db);
    apps.push(app.id);
    const loja = await criarLojaCatalog(db, parceiros);
    const { modulo, alvo, conexao } = await criarVinculoCatalog(loja, app);
    const parceiro = await db.parceiroFlow.findUniqueOrThrow({ where: { id: loja.parceiroId } });
    const ctx = { sessao: { userId, autorNome: app.criadoPorNome }, parceiro, cliente: loja.cliente,
      podeEscrever: true, bloqueio: null, alcance: ALCANCE_FLOWFOODS };
    const pedido = { appId: app.id, moduloId: modulo.id, versaoApp: app.atualizadoEm.toISOString() };
    const arquivar = () => encerrarCatalogSemLeitura(ctx, pedido, 'sim', app.clientId);
    return { ctx, app, modulo, alvo, conexao, pedido, arquivar };
  }

  it('duas confirmações encerram só uma vez e o substituto começa sem parecer, acesso ou leitura', async () => {
    const { ctx, app, modulo, alvo, conexao, arquivar } = await montar();
    const { cliente } = ctx;
    expect(await prepararDecisaoCatalog(ctx, modulo.id)).not.toBeNull();
    const resultados = await Promise.all([arquivar(), arquivar()]);
    expect(resultados.filter(r => r.ok)).toHaveLength(1);
    expect(await appPorId(app.id)).toBeNull();
    expect(await appDoParecer(app.id)).toMatchObject({ clientId: app.clientId, encerradoEm: expect.any(Date) });
    expect(await listarCatalogosArquivados()).toContainEqual(expect.objectContaining({ id: app.id }));
    expect((await listarApps()).some(a => a.id === app.id)).toBe(false);
    expect(await conexoesDoParceiro(cliente)).toMatchObject([{ id: conexao.id, estado: 'ATIVA', modulos: [] }]);
    expect(await cliente.integracaoConexaoModulo.findUnique({ where: { id: modulo.id } }))
      .toMatchObject({ encerradoEm: expect.any(Date), estado: 'AUTORIZADO', appId: app.id });
    expect(await cliente.historicoAlteracao.count({ where: { entidadeId: modulo.id, acao: 'ARQUIVOU' } })).toBe(1);
    expect(await db.auditLog.count({ where: { userId, evento: 'integracao.catalogo-arquivado' } })).toBe(1);
    expect(await resolverAlvoCatalogProducao(ctx.parceiro.id, modulo.id)).toBeNull();
    expect(await buscarOrigemCatalogProducao(alvo)).toBeNull();
    expect(await prepararDecisaoCatalog(ctx, modulo.id)).toBeNull();
    const novo = await registrarApp({ nome: 'Substituto sintético', provedor: 'IFOOD', ambiente: 'PRODUCAO',
      categoria: 'CATALOG', clientId: randomUUID(), nomeDoSegredo: app.nomeDoSegredo, modulos: ['CATALOG'] }, app.criadoPorNome);
    if (!novo.ok) throw new Error('Falha ao cadastrar o sucessor.');
    apps.push(novo.id);
    expect(await appPorId(novo.id)).toMatchObject({ estadoHomologacao: 'PENDENTE' });
    const criado = await prepararModulo(cliente, conexao.id, novo.id, 'CATALOG', 'teste');
    if (!criado.ok) throw new Error(criado.erro);
    expect(criado).toMatchObject({ mudou: true, estado: 'NAO_SOLICITADO' });
    expect(criado.id).not.toBe(modulo.id);
    expect((await prepararModulo(cliente, conexao.id, app.id, 'CATALOG', 'teste')).ok).toBe(false);
    expect((await mudarModulo(cliente, criado.id, 'solicitar', 'teste')).ok).toBe(true);
    expect((await mudarModulo(cliente, criado.id, 'autorizar', 'teste', { conferiuCatalog: true })).ok).toBe(false);
    expect(await cliente.autorizacaoLeituraCatalog.count()).toBe(0);
    expect(await conexoesDoParceiro(cliente)).toMatchObject([{ modulos: [{ appId: novo.id, _count: { autorizacoesCatalog: 0 } }] }]);
  });

  it('recusa confirmação incompleta, id errado, versão antiga, perfil da rede e contexto trocado', async () => {
    const { ctx, pedido, app } = await montar();
    const outro = await criarLojaCatalog(db, parceiros);
    const testar = encerrarCatalogSemLeitura;
    for (const r of [
      await testar(ctx, pedido, null, app.clientId),
      await testar(ctx, pedido, 'sim', randomUUID()),
      await testar(ctx, { ...pedido, versaoApp: new Date(0).toISOString() }, 'sim', app.clientId),
      await testar({ ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE' } }, pedido, 'sim', app.clientId),
      await testar({ ...ctx, cliente: outro.cliente }, pedido, 'sim', app.clientId),
      await testar({ ...ctx, podeEscrever: false }, pedido, 'sim', app.clientId),
    ]) expect(r.ok).toBe(false);
    expect(await appPorId(app.id)).not.toBeNull();
    expect(await db.auditLog.count({ where: { userId } })).toBe(0);
  });

  it('outro parceiro impede o commit e desfaz auditoria, estado do app e do vínculo', async () => {
    const { ctx, app, modulo, arquivar } = await montar();
    await criarVinculoCatalog(await criarLojaCatalog(db, parceiros), app);
    expect((await arquivar()).ok).toBe(false);
    expect(await appPorId(app.id)).not.toBeNull();
    expect(await ctx.cliente.historicoAlteracao.count({ where: { entidadeId: modulo.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { userId } })).toBe(0);
    expect(await prepararDecisaoCatalog(ctx, modulo.id)).not.toBeNull();
  });

  it('uma disputa com a emissão devolve uma única confirmação e preserva a outra decisão como recusa', async () => {
    const { ctx, modulo, arquivar, app } = await montar();
    const proposta = await prepararDecisaoCatalog(ctx, modulo.id);
    if (!proposta) throw new Error('Sem proposta de leitura.');
    const [fim, emissao] = await Promise.all([arquivar(), decidirLeituraCatalog(ctx, proposta.decisao, 'sim')]);
    expect([fim.ok, emissao.ok].filter(Boolean)).toHaveLength(1);
    expect(await ctx.cliente.autorizacaoLeituraCatalog.count()).toBe(emissao.ok ? 1 : 0);
    expect(!!await appPorId(app.id)).toBe(emissao.ok);
  });

  it('qualquer autorização de leitura emitida impede a operação, sem consumi-la', async () => {
    const { ctx, app, modulo, arquivar } = await montar();
    const proposta = await prepararDecisaoCatalog(ctx, modulo.id);
    if (!proposta) throw new Error('Sem proposta de leitura.');
    expect((await decidirLeituraCatalog(ctx, proposta.decisao, 'sim')).ok).toBe(true);
    expect((await arquivar()).ok).toBe(false);
    expect(await appPorId(app.id)).not.toBeNull();
    expect((await prepararDecisaoCatalog(ctx, modulo.id))?.anterior).toBe('pendente');
  });
});
