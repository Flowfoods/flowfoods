/** Mesa de fechamento · do pedido ao dinheiro em PostgreSQL descartável. Coletas Financial sintéticas; nenhum transporte. */
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
const URL_TESTE = process.env.ERP_DB_TESTE;
vi.mock('@/lib/db', async () => {
  const { PrismaClient: P } = await import('@prisma/client');
  const real = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { ...real, prisma: real.travarTenant(new P({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://sem-banco/x' } } })) };
});
import { prisma } from '@/lib/db';
import { mudarLiberacao, recorteDaConsultoria } from '@/lib/erp/liberacao';
import { resolverAlcance, type Alcance, type Permissao } from '@/lib/erp/permissoes';
import { lerConsultoriaDelivery } from '@/lib/integracoes/core/consultoria-delivery';
import { lerDoPedidoAoDinheiro } from '@/lib/integracoes/core/consultoria-financeiro';
import { registrarEvidenciaEventosFinancial } from '@/lib/integracoes/core/evidencias-eventos-financial';
import { buscarOrigemFinancialProducao } from '@/lib/integracoes/ifood/origem-financial-producao';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { DIA_FINANCEIRO, massaFinanceira, type MassaFinanceira } from './integracao-faturamento-apoio';

const inventario = { parceiros: [] as string[], apps: [] as string[], autor: `QA Dinheiro da mesa ${randomUUID()}` };
const DIA = DIA_FINANCEIRO, COMPETENCIA = DIA.slice(0, 7);
const IMPACTO = '-98765';
const todas = resolverAlcance({ perfilBase: 'DONO', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [], redeInteira: true, lojaIds: [] });
const al = (lojaId: string, permissoes: Permissao[]): Alcance => ({ nivel: 'LOJA', lojas: [lojaId], permissoes: new Set(permissoes) });
const contexto = (m: MassaFinanceira) => ({ parceiroId: m.cliente.parceiroId, homologacaoDeIntegracao: m.ambiente === 'TEST' });

describe.skipIf(!URL_TESTE)('Consultoria · do pedido ao dinheiro com coletas Financial reais no banco', { timeout: 120_000 }, () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appFinanceiro: string;
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(URL_TESTE!).hostname)) throw new Error('Somente banco local descartável.');
    db = new PrismaClient({ datasources: { db: { url: URL_TESTE! } } });
    perfil = await perfilDoBanco(db);
    const app = await db.integracaoApp.create({ data: {
      nome: inventario.autor, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'FINANCAS', estadoHomologacao: 'HOMOLOGADO',
      clientId: randomUUID(), modulos: ['FINANCIAL', 'MERCHANT'], nomeDoSegredo: 'IFOOD_FIN_CLIENT_SECRET', criadoPorNome: inventario.autor,
    } });
    inventario.apps.push(app.id);
    appFinanceiro = app.id;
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
    } finally { await Promise.all([db.$disconnect(), prisma.$disconnect()]); }
  }, 360_000);

  /** Autoriza o Financial da vitrine, sem coletar. */
  async function autorizar(m: MassaFinanceira) {
    if (!await m.cliente.integracaoConexaoModulo.findFirst({ where: { conexaoId: m.conexaoId, modulo: 'FINANCIAL' } })) {
      await m.cliente.integracaoConexaoModulo.create({ data: {
        parceiroId: m.cliente.parceiroId, conexaoId: m.conexaoId, appId: appFinanceiro, modulo: 'FINANCIAL',
        estado: 'AUTORIZADO', autorizadoEm: new Date(), criadoPorNome: inventario.autor,
      } });
    }
  }

  /** Autoriza o Financial da vitrine e grava uma coleta pelo mesmo caminho do worker (recibo validado e gatilho de origem). */
  async function coletar(m: MassaFinanceira, recibo: Record<string, unknown> = {}, competencia = COMPETENCIA) {
    const entrada = { parceiroId: m.cliente.parceiroId, conexaoId: m.conexaoId, competencia };
    await autorizar(m);
    const origem = await buscarOrigemFinancialProducao(entrada, db);
    if (!origem) throw new Error('Falta o vínculo Financial sintético.');
    const origemSha256 = createHash('sha256').update(JSON.stringify([entrada.parceiroId, m.conexaoId, origem.app.id, origem.merchantId])).digest('hex');
    expect(await registrarEvidenciaEventosFinancial(entrada, origem, {
      fonte: 'FINANCIAL_EVENTS_V3', coberturaMensal: 'NAO_COMPROVADA', estado: 'EVENTOS_OBSERVADOS', paginacao: 'CONCLUIDA',
      origemSha256, competencia, inicio: `${competencia}-01`, fim: `${competencia}-${competencia === COMPETENCIA ? 31 : 30}`,
      observadoEm: '2026-11-03T12:00:00.000Z', paginas: 2, eventos: 150, impactoCentavos: IMPACTO, pendencias: [], ...recibo,
    }, db)).toBe('gravada');
  }

  it('sem coleta, com coleta da vitrine incluída, isolamento de loja e parceiro e sem acesso ao Financeiro', async () => {
    const principal = await massaFinanceira(db, inventario);
    const mesmaLoja = { cliente: principal.cliente, lojaId: principal.lojaId };
    const segunda = await massaFinanceira(db, inventario, mesmaLoja);
    const naoLiberada = await massaFinanceira(db, inventario, mesmaLoja);
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor,
      { conexaoId: principal.conexaoId, ambiente: principal.ambiente })).toMatchObject({ ok: true });
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      ambiente: principal.ambiente, conexaoId: principal.conexaoId, conexoesAdicionais: [segunda.conexaoId],
      versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
    })).toMatchObject({ ok: true, mudou: true });
    const lerDinheiro = async (vitrines?: unknown) => {
      const r = await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { dia: DIA, vitrines });
      if (!r.ok || !r.mesa?.ok || !r.mesa.dinheiro) throw new Error(`Mesa com o pedido ao dinheiro esperada: ${JSON.stringify(r)}`);
      return r.mesa.dinheiro;
    };

    // (a) Sem Financeiro autorizado, cada vitrine incluída fica sem origem; com autorização e nenhuma coleta, sem leitura.
    // Repasse e crédito nunca são calculados.
    expect(await lerDinheiro()).toEqual({
      competencia: COMPETENCIA, repasse: 'nao-verificado', credito: 'sem-extrato',
      coleta: { estado: 'leitura', vitrines: [{ chave: principal.conexaoId, estado: 'sem-origem' }, { chave: segunda.conexaoId, estado: 'sem-origem' }] },
      conferencia: { loja: principal.lojaId, competencia: COMPETENCIA, conexao: null },
    });
    await autorizar(segunda);
    expect((await lerDinheiro()).coleta).toEqual({ estado: 'leitura', vitrines: [
      { chave: principal.conexaoId, estado: 'sem-origem' }, { chave: segunda.conexaoId, estado: 'sem-leitura' },
    ] });
    // Coleta de outra competência (o mês anterior) não conta para o mês do dia.
    const anterior = `${COMPETENCIA.slice(0, 5)}${String(Number(COMPETENCIA.slice(5)) - 1).padStart(2, '0')}`;
    await coletar(segunda, {}, anterior);
    expect((await lerDinheiro()).coleta).toMatchObject({ vitrines: [{ estado: 'sem-origem' }, { chave: segunda.conexaoId, estado: 'sem-leitura' }] });

    // (b) Coleta da principal: instante, páginas e eventos; o impacto somado não sai do Financeiro.
    await coletar(principal);
    const recebida = await lerDinheiro();
    expect(recebida.coleta).toEqual({ estado: 'leitura', vitrines: [
      { chave: principal.conexaoId, estado: 'observada', observadoEm: '2026-11-03T12:00:00.000Z', antesDoFimDoDia: false, paginas: 2, eventos: 150, pendencias: [] },
      { chave: segunda.conexaoId, estado: 'sem-leitura' },
    ] });
    expect(JSON.stringify(recebida)).not.toMatch(new RegExp(`${IMPACTO}|impacto`, 'i'));
    // A coleta mais recente prevalece e traz as pendências da leitura.
    await coletar(principal, { observadoEm: '2026-11-04T12:00:00.000Z', paginas: 1, eventos: 3, impactoCentavos: null, pendencias: ['MOEDA_NAO_COMPROVADA'] });
    expect((await lerDinheiro()).coleta).toMatchObject({ vitrines: [
      { chave: principal.conexaoId, estado: 'observada', observadoEm: '2026-11-04T12:00:00.000Z', paginas: 1, eventos: 3, pendencias: ['MOEDA_NAO_COMPROVADA'] },
      { chave: segunda.conexaoId, estado: 'sem-leitura' },
    ] });

    // (c) Coletas de vitrine não liberada, de outra loja do parceiro e de outro parceiro não aparecem;
    // vitrine liberada fora da seleção também não.
    const outraLoja = await massaFinanceira(db, inventario, { cliente: principal.cliente });
    const outroParceiro = await massaFinanceira(db, inventario);
    for (const m of [naoLiberada, outraLoja, outroParceiro]) await coletar(m);
    const isolada = await lerDinheiro();
    expect(isolada.coleta.estado === 'leitura' && isolada.coleta.vitrines.map(v => [v.chave, v.estado]))
      .toEqual([[principal.conexaoId, 'observada'], [segunda.conexaoId, 'sem-leitura']]);
    for (const m of [naoLiberada, outraLoja, outroParceiro]) expect(JSON.stringify(isolada)).not.toContain(m.conexaoId);
    for (const m of [outraLoja, outroParceiro]) expect(JSON.stringify(isolada)).not.toContain(m.lojaId);
    expect(await lerDinheiro([segunda.conexaoId])).toMatchObject({
      coleta: { estado: 'leitura', vitrines: [{ chave: segunda.conexaoId, estado: 'sem-leitura' }] },
      conferencia: { loja: principal.lojaId, competencia: COMPETENCIA, conexao: segunda.conexaoId },
    });
    expect(JSON.stringify(await lerDinheiro([segunda.conexaoId]))).not.toContain(principal.conexaoId);

    // (d) Sem faturamento.ver: a Consultoria inteira recusa e, na leitura direta, a coleta fica sem acesso e sem link.
    const semFaturamento = al(principal.lojaId, ['consultoria.ver', 'integracao.ver']);
    expect(await lerConsultoriaDelivery(principal.cliente, semFaturamento, contexto(principal), { dia: DIA })).toMatchObject({ ok: false });
    const ler = (alcance: Alcance) => principal.cliente.transacao(tx => lerDoPedidoAoDinheiro(tx, alcance,
      { lojaId: principal.lojaId, dia: DIA, ambiente: 'PRODUCAO', incluidas: [principal.conexaoId] }), { repetivel: true, relatorio: {} });
    expect(await ler(semFaturamento)).toEqual({
      competencia: COMPETENCIA, coleta: { estado: 'sem-acesso' }, repasse: 'nao-verificado', credito: 'sem-extrato', conferencia: null,
    });
    expect(await ler(al(principal.lojaId, ['consultoria.ver', 'faturamento.ver']))).toMatchObject({ coleta: { estado: 'sem-acesso' }, conferencia: null });
    expect(await ler(al(outraLoja.lojaId, ['integracao.ver', 'faturamento.ver']))).toMatchObject({ coleta: { estado: 'sem-acesso' } });
    expect(await ler(al(principal.lojaId, ['integracao.ver', 'faturamento.ver']))).toMatchObject({
      coleta: { estado: 'leitura', vitrines: [{ chave: principal.conexaoId, estado: 'observada' }] },
      conferencia: { conexao: principal.conexaoId },
    });
    // Integração bloqueada para o parceiro: mesmo com as permissões, nada do Financeiro aparece.
    expect(await mudarLiberacao(principal.cliente, 'integracao', false, inventario.autor)).toMatchObject({ ok: true });
    expect(await ler(todas)).toMatchObject({ coleta: { estado: 'sem-acesso' }, conferencia: null });
  });
});
