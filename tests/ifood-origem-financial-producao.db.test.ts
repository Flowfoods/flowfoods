import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { doParceiro } from '@/lib/erp/tenant';
import { mudarModulo } from '@/lib/integracoes/core/conexoes';
import { buscarOrigemFinancialProducao } from '@/lib/integracoes/ifood/origem-financial-producao';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const autor = 'QA sintético da origem Financial';

describe.skipIf(!url)('origem da leitura Financial no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appFinanceiro: string, appComSegredoIncorreto: string;
  const parceiros: string[] = [], apps: string[] = [];

  async function criarApp(nomeDoSegredo: string) {
    const app = await db.integracaoApp.create({ data: {
      nome: autor, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'FINANCAS', estadoHomologacao: 'HOMOLOGADO',
      clientId: randomUUID(), modulos: ['FINANCIAL', 'MERCHANT'], nomeDoSegredo, criadoPorNome: autor,
    } });
    apps.push(app.id);
    return app.id;
  }

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appFinanceiro = await criarApp('IFOOD_FIN_CLIENT_SECRET');
    appComSegredoIncorreto = await criarApp('IFOOD_BI_CLIENT_SECRET');
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      if (apps.length) await db.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"`;
        await tx.integracaoApp.deleteMany({ where: { id: { in: apps } } });
        await tx.$executeRaw`ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"`;
      });
    } finally {
      await db.$disconnect();
    }
  }, 60_000);

  async function criarOrigem(appId: string, estado: 'SOLICITADO' | 'AUTORIZADO') {
    const parceiro = await db.parceiroFlow.create({ data: { nome: autor, slug: randomUUID(), status: 'ATIVO' } });
    const parceiroId = parceiro.id;
    parceiros.push(parceiroId);
    const cliente = doParceiro(parceiroId, db);
    expect(await mudarLiberacao(cliente, 'integracao', true, autor)).toMatchObject({ ok: true });
    const loja = await cliente.loja.create({ data: { parceiroId, nome: 'Loja sintética', slug: randomUUID() } });
    const merchantId = randomUUID();
    const conexao = await cliente.integracaoConexao.create({ data: {
      parceiroId, lojaId: loja.id, provedor: 'IFOOD', ambiente: 'PRODUCAO', idExterno: merchantId,
      nomeExterno: 'Loja externa sintética', criadoPorNome: autor,
    } });
    const alvo = { parceiroId, conexaoId: conexao.id };
    const modulo = await cliente.integracaoConexaoModulo.create({ data: {
      ...alvo, appId, modulo: 'FINANCIAL', estado, autorizadoEm: estado === 'AUTORIZADO' ? new Date() : null, criadoPorNome: autor,
    } });
    return { alvo, cliente, merchantId, lojaId: loja.id, moduloId: modulo.id };
  }

  it('resolve a loja e o app do vínculo autorizado, e isola a conexão de outro parceiro também autorizado', async () => {
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const b = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toMatchObject({
      merchantId: a.merchantId, lojaId: a.lojaId, moduloId: a.moduloId, app: { id: appFinanceiro, ambiente: 'PRODUCAO' },
    });
    await expect(buscarOrigemFinancialProducao({ parceiroId: a.alvo.parceiroId, conexaoId: b.alvo.conexaoId }, db)).resolves.toBeNull();
  });

  it('só reconhece a autorização depois da transição e observa o bloqueio posterior do módulo do parceiro', async () => {
    const a = await criarOrigem(appFinanceiro, 'SOLICITADO');
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toBeNull();
    expect(await mudarModulo(a.cliente, a.moduloId, 'autorizar', autor)).toMatchObject({ ok: true });
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toMatchObject({ moduloId: a.moduloId });
    expect(await mudarLiberacao(a.cliente, 'integracao', false, autor)).toMatchObject({ ok: true });
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toBeNull();
  });

  it('recusa o vínculo com segredo de BI mesmo quando há outro app financeiro válido cadastrado', async () => {
    const a = await criarOrigem(appComSegredoIncorreto, 'AUTORIZADO');
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toBeNull();
  });
});
