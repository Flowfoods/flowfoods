import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { rotularOrigensDaConsultoria } from '@/lib/erp/consultoria-rotulos';
import { mudarLiberacao, opcoesDeRecorteDaConsultoria, recorteDaConsultoria } from '@/lib/erp/liberacao';
import { desligarConexao, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { massaFinanceira, type MassaFinanceira } from './integracao-faturamento-apoio';

const url = process.env.ERP_DB_TESTE;
vi.mock('@/lib/db', async () => {
  const { PrismaClient: Cliente } = await import('@prisma/client');
  const real = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { prisma: real.travarTenant(new Cliente({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://sem-banco/x' } } })) };
});

describe.skipIf(!url)('Consultoria · marcas liberadas no recorte', { timeout: 90_000 }, () => {
  let db: PrismaClient, perfil: PerfilDoBanco;
  const inventario = { parceiros: [] as string[], apps: [] as string[], autor: 'QA marcas ' + randomUUID() };
  const modulo = 'consultoria-de-delivery';
  const massa = (m?: MassaFinanceira) => massaFinanceira(db, inventario, { ambiente: 'TEST', cliente: m?.cliente, lojaId: m?.lojaId });
  const mudar = (m: MassaFinanceira, versaoEsperada: string, ...adicionais: MassaFinanceira[]) =>
    mudarLiberacao(m.cliente, modulo, true, inventario.autor, {
      conexaoId: m.conexaoId, ambiente: m.ambiente, conexoesAdicionais: adicionais.map(a => a.conexaoId), versaoEsperada,
    });
  const legado = (m: MassaFinanceira) => mudarLiberacao(m.cliente, modulo, true, inventario.autor, { conexaoId: m.conexaoId, ambiente: m.ambiente });
  const estado = (m: MassaFinanceira) => recorteDaConsultoria(m.cliente);
  const historico = async (m: MassaFinanceira) => {
    const l = await m.cliente.liberacaoDeModulo.findFirstOrThrow({ where: { modulo }, select: { id: true } });
    return m.cliente.historicoAlteracao.findMany({ where: { entidade: 'LiberacaoDeModulo', entidadeId: l.id }, orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }] });
  };
  beforeAll(async () => {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Somente PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
  });
  afterAll(async () => {
    if (!db) return;
    try {
      await limparParceiros(db, perfil, inventario.parceiros);
      await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.$executeRawUnsafe('DELETE FROM "IntegracaoApp" WHERE id=ANY($1::text[])', inventario.apps);
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); await prisma.$disconnect(); }
  });

  it('preserva a principal legada, edita a seleção com histórico e pausa e reabre pela versão', async () => {
    const a = await massa(), b = await massa(a), c = await massa(a);
    expect(await estado(a)).toMatchObject({ liberado: false, consultoriaConexaoId: null, conexoesAdicionais: [] });
    expect(await legado(a)).toMatchObject({ ok: true, mudou: true });
    const unica = await estado(a);
    expect(unica).toMatchObject({ liberado: true, consultoriaConexaoId: a.conexaoId, conexoesAdicionais: [] });
    expect(await mudar(a, unica.versaoRecorte, c, b)).toMatchObject({ ok: true, mudou: true });
    expect(await mudar(a, unica.versaoRecorte, b, c)).toMatchObject({ ok: true, mudou: false });
    expect(await legado(a)).toMatchObject({ ok: true, mudou: false });
    expect(await legado(b)).toMatchObject({ ok: false });
    const varias = await estado(a);
    expect(varias.conexoesAdicionais).toEqual([b.conexaoId, c.conexaoId].sort());
    expect(await mudarLiberacao(a.cliente, modulo, false, inventario.autor, { versaoEsperada: unica.versaoRecorte })).toMatchObject({ ok: false });
    expect(await mudarLiberacao(a.cliente, modulo, false, inventario.autor, { versaoEsperada: varias.versaoRecorte })).toMatchObject({ ok: true, mudou: true });
    const pausada = await estado(a);
    expect(pausada).toMatchObject({ liberado: false, conexoesAdicionais: varias.conexoesAdicionais });
    expect(await legado(a)).toMatchObject({ ok: false });
    expect(await mudar(b, pausada.versaoRecorte, a)).toMatchObject({ ok: true, mudou: true });
    expect(await estado(a)).toMatchObject({ liberado: true, consultoriaConexaoId: b.conexaoId, conexoesAdicionais: [a.conexaoId] });
    const h = await historico(a);
    expect(h.map(l => l.acao)).toEqual(['LIBEROU', 'ALTEROU', 'BLOQUEOU', 'LIBEROU']);
    expect(h[1]).toMatchObject({ autorNome: inventario.autor, antes: { conexoesAdicionais: [] }, depois: { conexoesAdicionais: varias.conexoesAdicionais } });
  });

  it('só habilita as origens Analytics ativas do parceiro e ambiente selecionados', async () => {
    const a = await massa(), b = await massa(a), outra = await massa();
    const outraLoja = await massaFinanceira(db, inventario, { cliente: a.cliente, ambiente: 'TEST' });
    const inicial = await estado(a);
    const opcoes = await opcoesDeRecorteDaConsultoria(a.cliente, 'TEST');
    expect(opcoes.map(o => [o.id, o.lojaId])).toEqual(expect.arrayContaining([[a.conexaoId, a.lojaId], [b.conexaoId, a.lojaId], [outraLoja.conexaoId, outraLoja.lojaId]]));
    const homonimas = opcoes.filter(o => o.lojaId === a.lojaId);
    expect(new Set(homonimas.map(o => o.rotulo)).size).toBe(2);
    for (const o of homonimas) expect(o.rotulo).toContain(o.id.slice(-8));
    expect(opcoes.find(o => o.id === outraLoja.conexaoId)?.rotulo).not.toContain('origem final');
    const colisao = rotularOrigensDaConsultoria([{ id: 'QA-A-12345678', rotulo: 'Marca' }, { id: 'QA-B-12345678', rotulo: 'Marca' }]);
    expect(colisao.map(o => o.rotulo)).toEqual(['Marca · origem QA-A-12345678', 'Marca · origem QA-B-12345678']);
    expect(opcoes.map(o => o.id)).not.toContain(outra.conexaoId);
    expect(await opcoesDeRecorteDaConsultoria(a.cliente, 'PRODUCAO')).toEqual([]);
    for (const negado of [[outra], [b, b], [a]]) {
      expect(await mudar(a, inicial.versaoRecorte, ...negado)).toMatchObject({ ok: false });
    }
    expect(await mudarLiberacao(a.cliente, modulo, true, inventario.autor,
      { ambiente: 'PRODUCAO', conexaoId: a.conexaoId, conexoesAdicionais: [b.conexaoId], versaoEsperada: inicial.versaoRecorte })).toMatchObject({ ok: false });
    expect(await mudarLiberacao(a.cliente, modulo, true, inventario.autor,
      { ambiente: 'TEST', conexaoId: a.conexaoId, conexoesAdicionais: [b.conexaoId] })).toMatchObject({ ok: false });
    expect(await mudarModulo(b.cliente, b.moduloId, 'pausar', inventario.autor)).toMatchObject({ ok: true });
    expect(await mudar(a, inicial.versaoRecorte, b)).toMatchObject({ ok: false });
    await desligarConexao(b.cliente, b.conexaoId, inventario.autor);
    const religada = await massaFinanceira(db, inventario, { cliente: a.cliente, ambiente: 'TEST', lojaId: a.lojaId, merchantId: b.merchantId });
    expect(await mudar(a, inicial.versaoRecorte, b, religada)).toMatchObject({ ok: false });
    expect(await estado(a)).toEqual(inicial);
    await mudarLiberacao(a.cliente, 'integracao', false, inventario.autor);
    expect(await mudar(a, inicial.versaoRecorte, religada)).toMatchObject({ ok: false });
    expect(await estado(a)).toEqual(inicial);
  });

  it('aceita marcas de outra loja do parceiro, agrupa por loja e registra as outras lojas no histórico', async () => {
    const a = await massa(), b = await massa(a);
    const loja2 = await massaFinanceira(db, inventario, { cliente: a.cliente, ambiente: 'TEST' });
    const loja2b = await massaFinanceira(db, inventario, { cliente: a.cliente, ambiente: 'TEST', lojaId: loja2.lojaId });
    await legado(a);
    const inicial = await estado(a);
    expect(inicial.lojas).toEqual([{ lojaId: a.lojaId, conexoes: [a.conexaoId] }]);
    expect(await mudar(a, inicial.versaoRecorte, loja2b, b, loja2)).toMatchObject({ ok: true, mudou: true });
    const varias = await estado(a);
    expect(varias).toMatchObject({ liberado: true, consultoriaLojaId: a.lojaId, consultoriaConexaoId: a.conexaoId });
    expect(varias.conexoesAdicionais).toEqual([b.conexaoId, loja2.conexaoId, loja2b.conexaoId].sort());
    expect(varias.lojas).toEqual([
      { lojaId: a.lojaId, conexoes: [a.conexaoId, b.conexaoId] },
      { lojaId: loja2.lojaId, conexoes: [loja2.conexaoId, loja2b.conexaoId].sort() },
    ]);
    expect(await mudar(a, varias.versaoRecorte, b, loja2, loja2b)).toMatchObject({ ok: true, mudou: false });
    const gravadas = await a.cliente.consultoriaFonteAdicional.findMany({ select: { conexaoId: true, lojaId: true, principalLojaId: true }, orderBy: { conexaoId: 'asc' } });
    expect(gravadas).toEqual([
      { conexaoId: b.conexaoId, lojaId: a.lojaId, principalLojaId: a.lojaId },
      { conexaoId: loja2.conexaoId, lojaId: loja2.lojaId, principalLojaId: a.lojaId },
      { conexaoId: loja2b.conexaoId, lojaId: loja2.lojaId, principalLojaId: a.lojaId },
    ].sort((x, y) => x.conexaoId < y.conexaoId ? -1 : 1));
    const h = await historico(a);
    expect(h.at(-1)).toMatchObject({ acao: 'ALTEROU', antes: { lojaId: a.lojaId, conexoesAdicionais: [] }, depois: { lojaId: a.lojaId, outrasLojas: [loja2.lojaId] } });
    expect(h.at(-1)?.antes).not.toHaveProperty('outrasLojas');

    // Loja inativa e Analytics pausado em outra loja não entram (a repetição do merchant segue no teste das origens).
    const inativa = await massaFinanceira(db, inventario, { cliente: a.cliente, ambiente: 'TEST' });
    await a.cliente.loja.update({ where: { id: inativa.lojaId }, data: { ativa: false } });
    expect(await mudar(a, varias.versaoRecorte, b, loja2, loja2b, inativa)).toMatchObject({ ok: false });
    expect(await mudarModulo(loja2b.cliente, loja2b.moduloId, 'pausar', inventario.autor)).toMatchObject({ ok: true });
    expect(await mudar(a, varias.versaoRecorte, b, loja2)).toMatchObject({ ok: true, mudou: true });
    expect((await estado(a)).lojas).toEqual([
      { lojaId: a.lojaId, conexoes: [a.conexaoId, b.conexaoId] }, { lojaId: loja2.lojaId, conexoes: [loja2.conexaoId] },
    ]);
    // A principal pode passar para a outra loja; as marcas da loja antiga continuam como adicionais.
    const atual = await estado(a);
    expect(await mudar(loja2, atual.versaoRecorte, a, b)).toMatchObject({ ok: true, mudou: true });
    expect((await estado(a)).lojas).toEqual([
      { lojaId: loja2.lojaId, conexoes: [loja2.conexaoId] }, { lojaId: a.lojaId, conexoes: [a.conexaoId, b.conexaoId].sort() },
    ]);
  });

  it('serializa duas escolhas do mesmo formulário e impede reuso da versão após A→B→A', async () => {
    const a = await massa(), b = await massa(a), c = await massa(a);
    await legado(a);
    const inicial = await estado(a);
    const resultados = await Promise.all([mudar(a, inicial.versaoRecorte, b), mudar(a, inicial.versaoRecorte, c)]);
    expect(resultados.filter(r => r.ok && r.mudou)).toHaveLength(1);
    expect(resultados.filter(r => !r.ok)).toHaveLength(1);
    const vencedora = await estado(a);
    expect(vencedora.conexoesAdicionais).toHaveLength(1);
    expect(await mudar(a, vencedora.versaoRecorte)).toMatchObject({ ok: true, mudou: true });
    expect(await mudar(a, inicial.versaoRecorte, b)).toMatchObject({ ok: false });
    expect(await historico(a)).toHaveLength(3);
    expect(await estado(a)).toMatchObject({ conexoesAdicionais: [] });
  });

  it('isola os vínculos por FK e portão e mantém o conjunto com o histórico quando há rollback', async () => {
    const a = await massa(), b = await massa(a), outra = await massa();
    const outraLoja = await massaFinanceira(db, inventario, { cliente: a.cliente, ambiente: 'TEST' });
    const inicial = await estado(a);
    expect(await mudar(a, inicial.versaoRecorte, b)).toMatchObject({ ok: true });
    const atual = await estado(a);
    const tentar = (conexaoId: string, lojaId = a.lojaId, principalLojaId = a.lojaId) => a.cliente.consultoriaFonteAdicional.create({
      data: { parceiroId: a.cliente.parceiroId, lojaId, principalLojaId, principalId: a.conexaoId, conexaoId },
    });
    for (const proibida of [a, b, outra, outraLoja]) await expect(tentar(proibida.conexaoId)).rejects.toThrow();
    // A conexão de outra loja só entra apontando o recorte pela loja da principal.
    await expect(tentar(outraLoja.conexaoId, outraLoja.lojaId, outraLoja.lojaId)).rejects.toThrow();
    expect(await outra.cliente.consultoriaFonteAdicional.count()).toBe(0);
    expect(await a.cliente.consultoriaFonteAdicional.count()).toBe(1);
    await expect(a.cliente.transacao(async tx => {
      const r = await mudarLiberacao(tx, modulo, true, inventario.autor, { ambiente: 'TEST', conexaoId: b.conexaoId, conexoesAdicionais: [], versaoEsperada: atual.versaoRecorte });
      expect(r).toMatchObject({ ok: true, mudou: true });
      throw new Error('rollback sintético');
    })).rejects.toThrow('rollback sintético');
    expect(await estado(a)).toEqual(atual);
    expect(await historico(a)).toHaveLength(1);
    const [politica] = await db.$queryRaw<{ rls: boolean; forcada: boolean }[]>`
      SELECT relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE oid=to_regclass('"ConsultoriaFonteAdicional"')`;
    expect(politica).toEqual({ rls: perfil.rls, forcada: perfil.rls });
    if (perfil.rls) {
      expect(await outra.cliente.sql`SELECT "conexaoId" FROM "ConsultoriaFonteAdicional" WHERE "parceiroId"=${a.cliente.parceiroId}`).toEqual([]);
      const [acl] = await a.cliente.sql<{ mudar: boolean; truncar: boolean }>`
        SELECT has_table_privilege(current_user,'"ConsultoriaFonteAdicional"','UPDATE') AS mudar,
          has_table_privilege(current_user,'"ConsultoriaFonteAdicional"','TRUNCATE') AS truncar`;
      expect(acl).toEqual({ mudar: false, truncar: false });
    }
  });
});
