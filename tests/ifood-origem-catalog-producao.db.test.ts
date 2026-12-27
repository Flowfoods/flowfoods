import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { desligarConexao } from '@/lib/integracoes/core/conexoes';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

const url = process.env.ERP_DB_TESTE;
const autor = 'QA sintético da origem Catalog';

describe.skipIf(!url)('origem de Catalog no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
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

  it.each([false, true])('confirma o cadastro e as revisões exatas sem exigir Merchant (com marca: %s)', async comMarca => {
    const loja = await criarLojaCatalog(db, parceiros);
    const { alvo, conexao, modulo } = await criarVinculoCatalog(loja, app, comMarca ? { nomeMarca: 'Marca A' } : {});
    expect(alvo.marcaId !== null).toBe(comMarca);
    await expect(buscarOrigemCatalogProducao(alvo, db)).resolves.toEqual({
      alvo, provedor: 'IFOOD', ambiente: 'PRODUCAO', conexao: 'ATIVA',
      parceiroAtivo: true, lojaAtiva: true, marcaAtiva: comMarca ? true : null,
      homologacao: 'HOMOLOGADO', modulos: ['CATALOG'], nomeDoSegredo: 'IFOOD_CATALOG_CLIENT_SECRET',
      moduloId: modulo.id, modulo: 'CATALOG', estado: 'AUTORIZADO', autorizadoEm: modulo.autorizadoEm!.getTime(),
      revisaoApp: app.atualizadoEm.getTime(), revisaoModulo: modulo.atualizadoEm.getTime(),
      revisaoConexao: conexao.atualizadoEm.getTime(),
    });
  });

  it('isola duas vitrines diretas e uma marca da mesma unidade, mesmo com nomes externos iguais', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const { alvo: a } = await criarVinculoCatalog(loja, app);
    const { alvo: b } = await criarVinculoCatalog(loja, app);
    const { alvo: c } = await criarVinculoCatalog(loja, app, { nomeMarca: 'Marca C' });
    for (const alvo of [a, b, c]) {
      await expect(buscarOrigemCatalogProducao(alvo, db)).resolves.toMatchObject({ alvo });
    }
    const incompleto = { ...a };
    Reflect.deleteProperty(incompleto, 'marcaId');
    for (const trocado of [
      incompleto, { ...a, merchantId: b.merchantId }, { ...a, conexaoId: b.conexaoId },
      { ...a, merchantId: a.merchantId.slice(-4) }, { ...a, marcaId: c.marcaId }, { ...c, marcaId: null },
    ]) {
      await expect(buscarOrigemCatalogProducao(trocado, db)).resolves.toBeNull();
    }
  }, 30_000);

  it('recusa outro parceiro, unidade, app ou Client ID e uma autorização ainda solicitada', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const outra = await criarLojaCatalog(db, parceiros);
    const { alvo } = await criarVinculoCatalog(loja, app);
    const pendente = await criarVinculoCatalog(loja, app, { estado: 'SOLICITADO' });
    for (const trocado of [
      { ...alvo, parceiroId: outra.parceiroId }, { ...alvo, lojaId: outra.lojaId },
      { ...alvo, appId: randomUUID() }, { ...alvo, clientId: randomUUID() }, pendente.alvo,
    ]) {
      await expect(buscarOrigemCatalogProducao(trocado, db)).resolves.toBeNull();
    }
  }, 30_000);

  it.each(['parceiro', 'ambiente', 'liberação', 'loja', 'marca', 'conexão', 'permissão'] as const)(
    'recusa um vínculo antes válido após bloqueio de %s', async bloqueio => {
      const loja = await criarLojaCatalog(db, parceiros);
      const { cliente, parceiroId, lojaId } = loja;
      const { alvo, modulo } = await criarVinculoCatalog(loja, app, { nomeMarca: 'Marca sintética' });
      await expect(buscarOrigemCatalogProducao(alvo, db)).resolves.toMatchObject({ alvo });
      switch (bloqueio) {
        case 'parceiro':
          await db.parceiroFlow.update({ where: { id: parceiroId }, data: { status: 'SUSPENSO' } });
          break;
        case 'ambiente':
          await db.parceiroFlow.update({ where: { id: parceiroId }, data: { homologacaoDeIntegracao: true } });
          break;
        case 'liberação':
          expect(await mudarLiberacao(cliente, 'integracao', false, autor)).toMatchObject({ ok: true });
          break;
        case 'loja':
          await cliente.loja.update({ where: { id: lojaId }, data: { ativa: false } });
          break;
        case 'marca':
          await cliente.marca.update({ where: { id: alvo.marcaId! }, data: { ativa: false } });
          break;
        case 'conexão':
          expect(await desligarConexao(cliente, alvo.conexaoId, autor)).toMatchObject({ ok: true });
          break;
        case 'permissão':
          await cliente.integracaoConexaoModulo.update({ where: { id: modulo.id }, data: {
            estado: 'ERRO_PERMISSAO', ultimoErro: 'Recusa sintética', ultimoErroEm: new Date(),
          } });
          break;
      }
      await expect(buscarOrigemCatalogProducao(alvo, db)).resolves.toBeNull();
    },
  );

  it('bloqueia a origem se o aplicativo perder a homologação', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const { alvo } = await criarVinculoCatalog(loja, app);
    await expect(buscarOrigemCatalogProducao(alvo, db)).resolves.toMatchObject({ alvo });
    await db.integracaoApp.update({ where: { id: app.id }, data: { estadoHomologacao: 'RECUSADO' } });
    try {
      await expect(buscarOrigemCatalogProducao(alvo, db)).resolves.toBeNull();
    } finally {
      app = await db.integracaoApp.update({ where: { id: app.id }, data: { estadoHomologacao: 'HOMOLOGADO' } });
    }
  });
});
