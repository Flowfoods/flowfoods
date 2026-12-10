/** Indicadores Analytics em PostgreSQL descartável. Todas as respostas são sintéticas; nenhum transporte. */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
const URL_TESTE = process.env.ERP_DB_TESTE;
vi.mock('@/lib/db', async () => {
  const { PrismaClient: P } = await import('@prisma/client');
  const real = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { prisma: real.travarTenant(new P({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://sem-banco/x' } } })) };
});
// O teto de lojas da rede delega ao real; um teste força a recusa sem criar onze lojas.
vi.mock('@/lib/integracoes/core/consultoria-rede', async () => {
  const real = await vi.importActual<typeof import('@/lib/integracoes/core/consultoria-rede')>('@/lib/integracoes/core/consultoria-rede');
  return { ...real, recusaDaRede: vi.fn(real.recusaDaRede) };
});
// A leitura da situação de cada loja também delega ao real; o teste do teto confere que nenhuma loja da rede foi lida.
vi.mock('@/lib/integracoes/core/situacao-analytics', async () => {
  const real = await vi.importActual<typeof import('@/lib/integracoes/core/situacao-analytics')>('@/lib/integracoes/core/situacao-analytics');
  return { ...real, lerSituacaoAnalyticsDaLoja: vi.fn(real.lerSituacaoAnalyticsDaLoja) };
});
import { prisma } from '@/lib/db';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { resolverAlcance, type Alcance, type Permissao } from '@/lib/erp/permissoes';
import { modulosLiberados, mudarLiberacao, recorteDaConsultoria } from '@/lib/erp/liberacao';
import { registrarApp } from '@/lib/integracoes/core/apps';
import { desligarConexao, mudarModulo, prepararModulo } from '@/lib/integracoes/core/conexoes';
import { pausarAnalytics } from '@/lib/integracoes/core/controle-analytics';
import { lerConsultoriaDelivery } from '@/lib/integracoes/core/consultoria-delivery';
import { somarVendas } from '@/lib/integracoes/core/consultoria-mesa';
import { MARCA_FORA_DO_RECORTE, recusaDaRede } from '@/lib/integracoes/core/consultoria-rede';
import { lerSituacaoAnalyticsDaLoja } from '@/lib/integracoes/core/situacao-analytics';
import { lerPainelAnalytics } from '@/lib/integracoes/core/painel-analytics';
import { deslocarDiaDoPainel } from '@/lib/integracoes/ifood/painel-campos';
import { agendarJanela, criarRepositorioAnalytics } from '@/lib/integracoes/ifood/pipeline-repositorio';
import { criarPeriodoFechadoDeTeste, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { assumirPosseFinanceira, bucketFinanceiro, DIA_FINANCEIRO, massaFinanceira, publicarFinanceiro, type MassaFinanceira } from './integracao-faturamento-apoio';

const inventario = { parceiros: [] as string[], apps: [] as string[], autor: `QA Indicadores ${randomUUID()}` };
const DIA = DIA_FINANCEIRO;
const todas = resolverAlcance({ perfilBase: 'DONO', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [], redeInteira: true, lojaIds: [] });
const al = (lojaId: string, permissoes: Permissao[] = ['integracao.ver', 'faturamento.ver']): Alcance => ({ nivel: 'LOJA', lojas: [lojaId], permissoes: new Set(permissoes) });
const contexto = (m: MassaFinanceira) => ({ parceiroId: m.cliente.parceiroId, homologacaoDeIntegracao: m.ambiente === 'TEST' });
const d = (valor: string) => ({ estado: 'disponivel', valor });

describe.skipIf(!URL_TESTE)('INT-1.8B · indicadores persistidos e fotografia real', { timeout: 120_000 }, () => {
  let db: PrismaClient, concorrente: PrismaClient, perfil: PerfilDoBanco;
  let lider: Awaited<ReturnType<typeof assumirPosseFinanceira>>;
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(URL_TESTE!).hostname)) throw new Error('Somente banco local descartável.');
    db = new PrismaClient({ datasources: { db: { url: URL_TESTE! } } });
    concorrente = new PrismaClient({ datasources: { db: { url: URL_TESTE! } } }); perfil = await perfilDoBanco(db);
  });
  beforeEach(async () => {
    await prisma.integracaoControle.update({ where: { id: 'IFOOD_ANALYTICS' }, data: { bloqueadaAte: null, proximaChamadaEm: null } });
    await pausarAnalytics(false, inventario.autor); lider = await assumirPosseFinanceira(URL_TESTE!);
  });
  afterEach(async () => { if (lider) { lider.liberar(); await lider.encerrada; } });
  afterAll(async () => {
    if (!db) return;
    try {
      await prisma.integracaoControle.update({ where: { id: 'IFOOD_ANALYTICS' }, data: { pausada: false, bloqueadaAte: null, proximaChamadaEm: null, donoAtual: null } });
      await limparParceiros(db, perfil, inventario.parceiros);
      await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.$executeRawUnsafe('DELETE FROM "IntegracaoApp" WHERE id=ANY($1::text[])', inventario.apps);
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
      await prisma.auditLog.deleteMany({ where: { evento: 'integracao.analytics-pausa', dados: { path: ['autor'], equals: inventario.autor } } });
    } finally { await Promise.all([db.$disconnect(), concorrente.$disconnect(), prisma.$disconnect()]); }
  }, 360_000);
  const massa = () => massaFinanceira(db, inventario);
  const ler = (m: MassaFinanceira, c = m.cliente, a = al(m.lojaId), extra = {}) => lerPainelAnalytics(c, a, contexto(m), { lojaId: m.lojaId, inicio: DIA, fim: DIA, ...extra }, 'fontes-do-dia');

  function consultoria(m: MassaFinanceira, origem?: string, acesso = al(m.lojaId, ['consultoria.ver', 'integracao.ver', 'faturamento.ver'])) {
    return lerConsultoriaDelivery(m.cliente, acesso, contexto(m), { lojaId: m.lojaId, fonteId: origem });
  }

  const liberarRecorte = (m: MassaFinanceira) => mudarLiberacao(m.cliente, 'consultoria-de-delivery', true, inventario.autor,
    { conexaoId: m.conexaoId, ambiente: m.ambiente });

  it('Consultoria: liberação e alcance por loja, seleção de uma marca e pausa com histórico', async () => {
    const m = await massa(), outraLoja = await massaFinanceira(db, inventario, { cliente: m.cliente });
    const outraMarca = await massaFinanceira(db, inventario, { cliente: m.cliente, lojaId: m.lojaId });
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 2)]);
    await publicarFinanceiro(outraMarca, lider.posse, [bucketFinanceiro(90, 20)]);
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      expect(await consultoria(m, m.conexaoId)).toMatchObject({ ok: false, motivo: 'bloqueada' });
      expect(await mudarLiberacao(m.cliente, 'consultoria-de-delivery', true, inventario.autor)).toMatchObject({ ok: false });
      expect(await liberarRecorte(m)).toMatchObject({ ok: true, mudou: true });
      expect(await liberarRecorte(m)).toMatchObject({ ok: true, mudou: false });
      expect(await modulosLiberados(m.cliente, al(m.lojaId))).toContain('consultoria-de-delivery');
      expect(await modulosLiberados(m.cliente, al(outraLoja.lojaId))).not.toContain('consultoria-de-delivery');
      expect(await consultoria(m, m.conexaoId, al(m.lojaId))).toMatchObject({ ok: false });
      expect(await consultoria(m, m.conexaoId, al(outraLoja.lojaId, ['consultoria.ver', 'integracao.ver', 'faturamento.ver']))).toMatchObject({ ok: false });
      expect(await consultoria(m, outraMarca.conexaoId, todas)).toMatchObject({ ok: false });
      expect(await lerConsultoriaDelivery(m.cliente, todas, contexto(m), { lojaId: outraLoja.lojaId })).toMatchObject({ ok: false });
      const r = await consultoria(m);
      expect(r).toMatchObject({
        ok: true, dia: DIA, fonte: { chave: m.conexaoId }, visaoGeral: {
          estado: 'disponivel', cobertura: { fontesCobertas: 1, fontesEsperadas: 1 },
          indicadores: { gmvConcluido: d('1500'), pedidos: d('2'), concluidos: d('2') },
        },
      });
      expect(JSON.stringify(r)).not.toContain(m.merchantId);
      expect(JSON.stringify(r)).not.toContain(outraLoja.lojaId);
      expect(JSON.stringify(r)).not.toContain(outraMarca.conexaoId);
      await expect(m.cliente.liberacaoDeModulo.update({
        where: { parceiroId_modulo: { parceiroId: m.cliente.parceiroId, modulo: 'consultoria-de-delivery' } },
        data: { consultoriaLojaId: outraLoja.lojaId },
      })).rejects.toMatchObject({ code: 'P2003' });
      await desligarConexao(m.cliente, m.conexaoId, inventario.autor);
      expect(await consultoria(m, m.conexaoId)).toMatchObject({
        vozDoCliente: 'origem-indisponivel',
        visaoGeral: { estado: 'pausado', publicadaEm: expect.any(String), indicadores: null, historicoPublicacoes: null },
      });
      expect(await liberarRecorte(outraMarca)).toMatchObject({ ok: true, mudou: true });
      expect(await consultoria(m, m.conexaoId)).toMatchObject({ ok: false });
      const hist = await m.cliente.historicoAlteracao.findMany({ where: { entidade: 'LiberacaoDeModulo', acao: 'ALTEROU' } });
      expect(hist).toContainEqual(expect.objectContaining({
        antes: expect.objectContaining({ lojaId: m.lojaId, conexaoId: m.conexaoId }),
        depois: expect.objectContaining({ lojaId: outraMarca.lojaId, conexaoId: outraMarca.conexaoId }),
      }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('Consultoria: recorte com duas lojas abre cada loja só para quem a alcança, com marcas e seleção da própria loja', async () => {
    const principal = await massa(), segunda = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: principal.lojaId });
    const loja2 = await massaFinanceira(db, inventario, { cliente: principal.cliente });
    const loja2b = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: loja2.lojaId });
    const foraDoRecorte = await massaFinanceira(db, inventario, { cliente: principal.cliente });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 2)]);
    await publicarFinanceiro(loja2, lider.posse, [bucketFinanceiro(30, 3)]);
    await publicarFinanceiro(loja2b, lider.posse, [bucketFinanceiro(40, 4)]);
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      const inicial = await recorteDaConsultoria(principal.cliente);
      expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
        conexaoId: principal.conexaoId, ambiente: principal.ambiente, versaoEsperada: inicial.versaoRecorte,
        conexoesAdicionais: [segunda.conexaoId, loja2.conexaoId, loja2b.conexaoId],
      })).toMatchObject({ ok: true, mudou: true });
      const leitura = ['consultoria.ver', 'integracao.ver', 'faturamento.ver'] as Permissao[];
      const ler = (acesso: Alcance, filtros: Parameters<typeof lerConsultoriaDelivery>[3] = {}) =>
        lerConsultoriaDelivery(principal.cliente, acesso, contexto(principal), filtros);
      const nomes = await principal.cliente.loja.findMany({ where: { id: { in: [principal.lojaId, loja2.lojaId] } }, select: { id: true, nome: true } });
      const nome = (id: string) => nomes.find(l => l.id === id)!.nome;

      // Rede inteira: sem loja na URL abre a da principal, com a principal; a segunda loja aparece para troca.
      const rede = await ler(todas);
      expect(rede).toMatchObject({
        ok: true, loja: { id: principal.lojaId }, fonte: { chave: principal.conexaoId },
        lojasDoRecorte: [{ id: principal.lojaId, nome: nome(principal.lojaId) }, { id: loja2.lojaId, nome: nome(loja2.lojaId) }],
      });
      expect(rede.ok && rede.fontesLiberadas.map(f => f.chave).sort()).toEqual([principal.conexaoId, segunda.conexaoId].sort());
      expect(JSON.stringify(rede)).not.toContain(foraDoRecorte.lojaId);

      // A segunda loja abre com as próprias marcas; a primeira criada vem por padrão e os números são dela.
      const daLoja2 = await ler(todas, { lojaId: loja2.lojaId });
      expect(daLoja2).toMatchObject({
        ok: true, loja: { id: loja2.lojaId }, fonte: { chave: loja2.conexaoId },
        lojasDoRecorte: [{ id: loja2.lojaId }, { id: principal.lojaId }],
        visaoGeral: { estado: 'disponivel', indicadores: { pedidos: d('3'), concluidos: d('3') } },
      });
      expect(daLoja2.ok && daLoja2.fontesLiberadas.map(f => f.chave).sort()).toEqual([loja2.conexaoId, loja2b.conexaoId].sort());
      expect(daLoja2.ok && daLoja2.mesa?.ok && daLoja2.mesa.mesa.vitrines.map(v => v.chave).sort()).toEqual([loja2.conexaoId, loja2b.conexaoId].sort());
      expect(JSON.stringify(daLoja2)).not.toContain(segunda.conexaoId);
      expect(await ler(todas, { lojaId: loja2.lojaId, fonteId: loja2b.conexaoId })).toMatchObject({ ok: true, fonte: { chave: loja2b.conexaoId } });

      // URL direta: marca ou vitrine de outra loja do recorte, loja fora do recorte e fonte sem loja recusam a consulta.
      for (const filtros of [
        { lojaId: loja2.lojaId, fonteId: principal.conexaoId },
        { lojaId: principal.lojaId, fonteId: loja2.conexaoId },
        { lojaId: loja2.lojaId, vitrines: [loja2.conexaoId, segunda.conexaoId] },
        { lojaId: foraDoRecorte.lojaId },
        { fonteId: loja2.conexaoId },
      ]) {
        expect(await ler(todas, filtros), JSON.stringify(filtros)).toMatchObject({
          ok: false, motivo: 'consulta', mensagem: 'Esta loja ou marca não está incluída no recorte liberado para o seu acesso.',
        });
      }

      // Gerente só da segunda loja: o menu mostra a Consultoria, abre a própria loja e não vê o nome da principal.
      const gerente2 = al(loja2.lojaId, leitura);
      expect(await modulosLiberados(principal.cliente, gerente2)).toContain('consultoria-de-delivery');
      expect(await modulosLiberados(principal.cliente, al(foraDoRecorte.lojaId, leitura))).not.toContain('consultoria-de-delivery');
      const doGerente = await ler(gerente2);
      expect(doGerente).toMatchObject({ ok: true, loja: { id: loja2.lojaId }, fonte: { chave: loja2.conexaoId }, lojasDoRecorte: [{ id: loja2.lojaId }] });
      expect(JSON.stringify(doGerente)).not.toContain(principal.lojaId);
      expect(JSON.stringify(doGerente)).not.toContain(nome(principal.lojaId));
      expect(await ler(gerente2, { lojaId: principal.lojaId })).toMatchObject({ ok: false });
      // Gerente só da loja da principal: no dia e no período, nada da segunda loja (id, nome e conexões).
      const daSegunda = [loja2.lojaId, nome(loja2.lojaId), loja2.conexaoId, loja2b.conexaoId];
      const gerente1 = al(principal.lojaId, leitura);
      for (const filtros of [{}, { inicio: deslocarDiaDoPainel(DIA, -1), fim: DIA }]) {
        const doGerente1 = await ler(gerente1, filtros);
        expect(doGerente1).toMatchObject({ ok: true, loja: { id: principal.lojaId }, lojasDoRecorte: [{ id: principal.lojaId }] });
        for (const segredo of daSegunda) expect(JSON.stringify(doGerente1), segredo).not.toContain(segredo);
      }
      // Quem alcança as duas lojas troca entre elas; sem Faturamento, nenhuma abre.
      expect(await ler({ nivel: 'LOJA', lojas: [loja2.lojaId, principal.lojaId], permissoes: new Set(leitura) }))
        .toMatchObject({ ok: true, loja: { id: principal.lojaId }, lojasDoRecorte: [{ id: principal.lojaId }, { id: loja2.lojaId }] });
      expect(await ler(al(loja2.lojaId, ['consultoria.ver', 'integracao.ver']))).toMatchObject({ ok: false });
    } finally { vi.useRealTimers(); }
  });

  it('Consultoria: rede no período soma as lojas do recorte por dia, só para a rede inteira e sem tratar falta como zero', async () => {
    const principal = await massa(), segunda = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: principal.lojaId });
    const loja2 = await massaFinanceira(db, inventario, { cliente: principal.cliente });
    const loja2b = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: loja2.lojaId });
    const fora = await massaFinanceira(db, inventario, { cliente: principal.cliente });
    await principal.cliente.loja.update({ where: { id: principal.lojaId }, data: { nome: `Unidade Centro ${randomUUID()}` } });
    await principal.cliente.loja.update({ where: { id: loja2.lojaId }, data: { nome: `Unidade Barra ${randomUUID()}` } });
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      conexaoId: principal.conexaoId, ambiente: principal.ambiente, versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
      conexoesAdicionais: [segunda.conexaoId, loja2.conexaoId, loja2b.conexaoId],
    })).toMatchObject({ ok: true, mudou: true });
    const ontem = deslocarDiaDoPainel(DIA, -1);
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 1)], { dia: ontem });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 2)]);
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20)], { dia: ontem });
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20)]);
    await publicarFinanceiro(loja2, lider.posse, [bucketFinanceiro(30, 3)], { dia: ontem });
    await publicarFinanceiro(loja2, lider.posse, [bucketFinanceiro(30, 3), bucketFinanceiro(5, 1, { orderStatus: 'CANCELLED' })]);
    await publicarFinanceiro(loja2b, lider.posse, [], { dia: ontem });
    await publicarFinanceiro(fora, lider.posse, [bucketFinanceiro(999, 99)], { dia: ontem });
    await publicarFinanceiro(fora, lider.posse, [bucketFinanceiro(999, 99)]);
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      const leitura = ['consultoria.ver', 'integracao.ver', 'faturamento.ver'] as Permissao[];
      const comparar = async (filtros: Parameters<typeof lerConsultoriaDelivery>[3] = {}, acesso: Alcance = todas) => {
        const r = await lerConsultoriaDelivery(principal.cliente, acesso, contexto(principal), { inicio: ontem, fim: DIA, ...filtros });
        if (!r.ok || !r.comparacao) throw new Error(`Comparação esperada: ${JSON.stringify(r)}`);
        return r;
      };
      const vendas = (concluidos: number, gmv: number, cancelados = 0) => ({ concluidos: String(concluidos), gmvConcluido: String(gmv), cancelados: String(cancelados) });

      // Em DIA a segunda vitrine da Barra não tem leitura: a Barra e a rede ficam sem número no dia e no período.
      const parcial = await comparar();
      if (!parcial.comparacaoDaRede?.ok) throw new Error(`Rede esperada: ${JSON.stringify(parcial.comparacaoDaRede)}`);
      const rede = parcial.comparacaoDaRede;
      expect(rede.lojas.map(l => [l.id, l.vitrines, l.indisponivel])).toEqual([[loja2.lojaId, 2, null], [principal.lojaId, 2, null]]);
      expect(rede.foraDoRecorte.map(l => l.id)).toEqual([fora.lojaId]);
      expect(rede.selecionado).toMatchObject({ inicio: ontem, fim: DIA, diasEsperados: 2, diasCompletos: 1, totais: null, dias: [
        { dia: ontem, lojasComNumero: 2, semNumero: [], vendas: vendas(24, 14500) },
        { dia: DIA, lojasComNumero: 1, semNumero: [loja2.lojaId], vendas: null },
      ] });
      expect(rede.selecionado.porLoja).toEqual([
        { lojaId: loja2.lojaId, diasCompletos: 1, revisaoPendente: false, totais: null },
        { lojaId: principal.lojaId, diasCompletos: 2, revisaoPendente: false, totais: vendas(43, 22000) },
      ]);
      expect(rede.anterior).toMatchObject({ diasCompletos: 0, totais: null });
      for (const segredo of [principal.merchantId, loja2.merchantId, loja2b.merchantId, fora.merchantId, fora.conexaoId]) {
        expect(JSON.stringify(parcial)).not.toContain(segredo);
      }

      // Zero confirmado completa a Barra: a rede passa a ter total, igual à soma das lojas.
      await publicarFinanceiro(loja2b, lider.posse, []);
      const completa = await comparar();
      if (!completa.comparacaoDaRede?.ok) throw new Error('Rede esperada.');
      expect(completa.comparacaoDaRede.selecionado).toMatchObject({ diasCompletos: 2, totais: vendas(49, 29000, 1) });
      expect(somarVendas(completa.comparacaoDaRede.selecionado.porLoja.map(l => l.totais!))).toEqual(completa.comparacaoDaRede.selecionado.totais);

      // A rede soma todas as vitrines de cada loja, mesmo com a mesa da loja aberta restrita a uma vitrine.
      const soPrincipal = await comparar({ vitrines: [principal.conexaoId] });
      expect(soPrincipal.comparacaoDaLoja).toMatchObject({ ok: true, selecionado: { totais: vendas(3, 3000) } });
      expect(soPrincipal.comparacaoDaRede).toMatchObject({ ok: true, selecionado: { totais: vendas(49, 29000, 1) } });
      // Abrir a Barra mostra a mesma rede.
      expect((await comparar({ lojaId: loja2.lojaId })).comparacaoDaRede).toMatchObject({ ok: true, selecionado: { totais: vendas(49, 29000, 1) } });

      // Sem a rede inteira, não há soma da rede, nem para quem alcança as duas lojas.
      expect(await comparar({}, al(principal.lojaId, leitura))).not.toHaveProperty('comparacaoDaRede');
      expect(await comparar({}, { nivel: 'LOJA', lojas: [principal.lojaId, loja2.lojaId], permissoes: new Set(leitura) })).not.toHaveProperty('comparacaoDaRede');
      // No modo dia não há rede.
      expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), {})).not.toHaveProperty('comparacaoDaRede');

      // Analytics pausado numa vitrine da Barra: a Barra fica sem número, sem virar zero.
      expect(await mudarModulo(loja2b.cliente, loja2b.moduloId, 'pausar', inventario.autor)).toMatchObject({ ok: true });
      const pausada = await comparar();
      expect(pausada.comparacaoDaRede).toMatchObject({ ok: true, selecionado: { diasCompletos: 0, totais: null,
        porLoja: [{ lojaId: loja2.lojaId, diasCompletos: 0, totais: null }, { lojaId: principal.lojaId, totais: vendas(43, 22000) }] } });
      // A vitrine pausada é contada como sem coleta na própria loja, para a rede dizer por que a Barra está sem número,
      // também quando a Barra é a loja aberta e a rede reaproveita a leitura dela.
      for (const aberta of [pausada, await comparar({ lojaId: loja2.lojaId, fonteId: loja2.conexaoId })]) {
        expect(aberta.comparacaoDaRede?.ok && aberta.comparacaoDaRede.lojas.map(l => [l.id, l.indisponivel, l.semColeta]))
          .toEqual([[loja2.lojaId, null, 1], [principal.lojaId, null, 0]]);
      }
      expect(await mudarModulo(loja2b.cliente, loja2b.moduloId, 'retomar', inventario.autor)).toMatchObject({ ok: true });
      expect((await comparar()).comparacaoDaRede).toMatchObject({ ok: true, selecionado: { totais: vendas(49, 29000, 1) } });

      // Teto de lojas: acima dele a rede recusa sem ler nenhuma loja; a loja e a marca abertas continuam.
      vi.mocked(recusaDaRede).mockReturnValueOnce('Teto de lojas da rede (teste).');
      vi.mocked(lerSituacaoAnalyticsDaLoja).mockClear();
      const acimaDoTeto = await comparar();
      // As marcas continuam para escolher: nenhuma vitrine desta rede tem marca vinculada.
      expect(acimaDoTeto.comparacaoDaRede).toEqual({ ok: false, mensagem: 'Teto de lojas da rede (teste).',
        marcas: { opcoes: [], escolhida: null, semAMarca: [], vitrinesSemMarca: 4 } });
      expect(acimaDoTeto.comparacaoDaLoja).toMatchObject({ ok: true, selecionado: { totais: vendas(43, 22000) } });
      expect(vi.mocked(recusaDaRede)).toHaveBeenLastCalledWith(2);
      // O teto vem antes das leituras: só a loja aberta foi lida, nenhuma outra loja da rede.
      expect(vi.mocked(lerSituacaoAnalyticsDaLoja).mock.calls.map(([, , , filtros]) => filtros?.lojaId)).toEqual([principal.lojaId]);

      // Loja do recorte desativada depois da liberação, com todas as vitrines coletando: sem número, com a explicação; nunca zero.
      // Loja desativada fora do recorte sai de "Fora da Consultoria", que lista só lojas ativas.
      await principal.cliente.loja.update({ where: { id: loja2.lojaId }, data: { ativa: false } });
      await principal.cliente.loja.update({ where: { id: fora.lojaId }, data: { ativa: false } });
      const inativa = await comparar();
      if (!inativa.comparacaoDaRede?.ok) throw new Error(`Rede esperada: ${JSON.stringify(inativa.comparacaoDaRede)}`);
      expect(inativa.comparacaoDaRede.lojas.map(l => [l.id, l.indisponivel])).toEqual([[loja2.lojaId, 'A loja está inativa.'], [principal.lojaId, null]]);
      expect(inativa.comparacaoDaRede.foraDoRecorte).toEqual([]);
      // O seletor de loja avisa que a loja do recorte está inativa antes de abri-la.
      expect(inativa).toMatchObject({ ok: true, lojasDoRecorte: [{ id: principal.lojaId }, { id: loja2.lojaId, inativa: true }] });
      expect(inativa.ok && inativa.lojasDoRecorte[0]).not.toHaveProperty('inativa');
      for (const qual of ['selecionado', 'anterior'] as const) {
        expect(inativa.comparacaoDaRede[qual]).toMatchObject({ totais: null, porLoja: [{ lojaId: loja2.lojaId, diasCompletos: 0, totais: null }, { lojaId: principal.lojaId }] });
      }
      // Aberta, a loja inativa vem marcada no seletor. No dia, mostra só a explicação, sem números nem mesa; no período, recusa.
      const lojaInativaNoDia = await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { lojaId: loja2.lojaId, dia: DIA });
      expect(lojaInativaNoDia).toMatchObject({
        ok: true, loja: { id: loja2.lojaId }, lojasDoRecorte: [{ id: loja2.lojaId, inativa: true }, { id: principal.lojaId }],
        visaoGeral: { mensagem: 'A loja deste recorte está inativa.', cobertura: null, indicadores: null, canalSituacao: null, historicoPublicacoes: null },
      });
      expect(lojaInativaNoDia.ok && lojaInativaNoDia.lojasDoRecorte[1]).not.toHaveProperty('inativa');
      expect(lojaInativaNoDia).not.toHaveProperty('mesa');
      expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { lojaId: loja2.lojaId, inicio: ontem, fim: DIA }))
        .toEqual({ ok: false, motivo: 'consulta', mensagem: 'A loja deste recorte está inativa.' });
      await principal.cliente.loja.update({ where: { id: loja2.lojaId }, data: { ativa: true } });

      // Recorte de volta a uma loja só: a loja já é o total, sem soma da rede.
      expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
        conexaoId: principal.conexaoId, ambiente: principal.ambiente, versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
        conexoesAdicionais: [segunda.conexaoId],
      })).toMatchObject({ ok: true, mudou: true });
      const umaLoja = await comparar();
      expect(umaLoja.comparacaoDaLoja).toMatchObject({ ok: true });
      expect(umaLoja).not.toHaveProperty('comparacaoDaRede');
    } finally {
      vi.useRealTimers();
      // Um valor pendente do teto não passa para o teste seguinte; a simulação volta a delegar ao real.
      vi.mocked(recusaDaRede).mockReset();
      vi.mocked(lerSituacaoAnalyticsDaLoja).mockClear();
    }
  });

  it('Consultoria: marca na rede soma só as vitrines da marca em cada loja, pelo vínculo da conexão, nunca pelo nome', async () => {
    const principal = await massa(), segunda = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: principal.lojaId });
    const loja2 = await massaFinanceira(db, inventario, { cliente: principal.cliente });
    const loja2b = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: loja2.lojaId });
    const centro = `Unidade Centro ${randomUUID()}`, barra = `Unidade Barra ${randomUUID()}`;
    await principal.cliente.loja.update({ where: { id: principal.lojaId }, data: { nome: centro } });
    await principal.cliente.loja.update({ where: { id: loja2.lojaId }, data: { nome: barra } });
    // Burger tem uma vitrine em cada loja; Gourmet (inativa) só na Centro; a segunda vitrine da Barra não tem marca.
    const parceiroId = principal.cliente.parceiroId;
    const burger = await db.marca.create({ data: { parceiroId, nome: `Burger ${randomUUID()}` } });
    const gourmet = await db.marca.create({ data: { parceiroId, nome: `Gourmet ${randomUUID()}`, ativa: false } });
    for (const [conexao, marca] of [[principal, burger], [loja2, burger], [segunda, gourmet]] as const) {
      await db.integracaoConexao.update({ where: { id: conexao.conexaoId }, data: { marcaId: marca.id } });
    }
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      conexaoId: principal.conexaoId, ambiente: principal.ambiente, versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
      conexoesAdicionais: [segunda.conexaoId, loja2.conexaoId, loja2b.conexaoId],
    })).toMatchObject({ ok: true, mudou: true });
    const ontem = deslocarDiaDoPainel(DIA, -1);
    for (const dia of [ontem, DIA]) {
      await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 1)], { dia });
      await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20)], { dia });
      await publicarFinanceiro(loja2, lider.posse, [bucketFinanceiro(30, 3)], { dia });
      await publicarFinanceiro(loja2b, lider.posse, [bucketFinanceiro(7, 7)], { dia });
    }
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      const comparar = async (filtros: Parameters<typeof lerConsultoriaDelivery>[3] = {}, acesso: Alcance = todas) => {
        const r = await lerConsultoriaDelivery(principal.cliente, acesso, contexto(principal), { inicio: ontem, fim: DIA, ...filtros });
        if (!r.ok || !r.comparacao) throw new Error(`Comparação esperada: ${JSON.stringify(r)}`);
        return r;
      };
      const vendas = (concluidos: number, gmv: number, cancelados = 0) => ({ concluidos: String(concluidos), gmvConcluido: String(gmv), cancelados: String(cancelados) });
      const opcoes = [
        { id: burger.id, nome: burger.nome, lojas: 2 },
        { id: gourmet.id, nome: gourmet.nome, inativa: true, lojas: 1 },
      ];

      // Sem marca: a rede de antes, com as marcas para escolher e a vitrine sem marca contada.
      const todasAsVitrines = await comparar();
      expect(todasAsVitrines.comparacaoDaRede).toMatchObject({ ok: true,
        marcas: { opcoes, escolhida: null, semAMarca: [], vitrinesSemMarca: 1 }, selecionado: { totais: vendas(62, 31400) } });
      expect(todasAsVitrines.comparacaoDaRede?.ok && todasAsVitrines.comparacaoDaRede.lojas.map(l => [l.id, l.vitrines, 'vitrinesDaMarca' in l]))
        .toEqual([[loja2.lojaId, 2, false], [principal.lojaId, 2, false]]);

      // Burger: cada loja soma só a sua vitrine da marca; a soma da marca é a soma dessas vitrines.
      vi.mocked(lerSituacaoAnalyticsDaLoja).mockClear();
      const soBurger = await comparar({ marca: burger.id });
      if (!soBurger.comparacaoDaRede?.ok) throw new Error(`Rede esperada: ${JSON.stringify(soBurger.comparacaoDaRede)}`);
      expect(soBurger.comparacaoDaRede.marcas).toEqual({ opcoes, escolhida: opcoes[0], semAMarca: [], vitrinesSemMarca: 1 });
      expect(soBurger.comparacaoDaRede.lojas).toEqual([
        { id: loja2.lojaId, nome: barra, vitrines: 1, indisponivel: null, semColeta: 0,
          vitrinesDaMarca: [{ chave: loja2.conexaoId, nome: 'Merchant sintético', comColeta: true }] },
        { id: principal.lojaId, nome: centro, vitrines: 1, indisponivel: null, semColeta: 0,
          vitrinesDaMarca: [{ chave: principal.conexaoId, nome: 'Merchant sintético', comColeta: true }] },
      ]);
      expect(soBurger.comparacaoDaRede.selecionado).toMatchObject({ diasCompletos: 2, totais: vendas(8, 10000), porLoja: [
        { lojaId: loja2.lojaId, totais: vendas(6, 7000) }, { lojaId: principal.lojaId, totais: vendas(2, 3000) },
      ] });
      // A loja aberta soma as suas duas vitrines: a rede da marca lê de novo só a vitrine Burger dela, e a loja aberta segue igual.
      expect(soBurger.comparacaoDaLoja).toMatchObject({ ok: true, selecionado: { totais: vendas(42, 22000) } });
      expect(vi.mocked(lerSituacaoAnalyticsDaLoja).mock.calls.map(([, , , filtros]) => filtros?.lojaId))
        .toEqual([principal.lojaId, principal.lojaId, loja2.lojaId]);
      // Com a seleção da loja aberta igual à vitrine da marca, a rede reaproveita a leitura dela.
      vi.mocked(lerSituacaoAnalyticsDaLoja).mockClear();
      const burgerSelecionada = await comparar({ marca: burger.id, vitrines: [principal.conexaoId] });
      expect(burgerSelecionada.comparacaoDaRede).toMatchObject({ ok: true, selecionado: { totais: vendas(8, 10000) } });
      expect(vi.mocked(lerSituacaoAnalyticsDaLoja).mock.calls.map(([, , , filtros]) => filtros?.lojaId)).toEqual([principal.lojaId, loja2.lojaId]);
      // Mesmo tamanho, outro conjunto: com a loja aberta só na Gourmet, a rede da Burger não reaproveita a leitura dela.
      vi.mocked(lerSituacaoAnalyticsDaLoja).mockClear();
      const gourmetAberta = await comparar({ marca: burger.id, vitrines: [segunda.conexaoId] });
      expect(gourmetAberta.comparacaoDaLoja).toMatchObject({ ok: true, selecionado: { totais: vendas(40, 19000) } });
      expect(gourmetAberta.comparacaoDaRede).toMatchObject({ ok: true, selecionado: { totais: vendas(8, 10000), porLoja: [
        { lojaId: loja2.lojaId, totais: vendas(6, 7000) }, { lojaId: principal.lojaId, totais: vendas(2, 3000) },
      ] } });
      expect(vi.mocked(lerSituacaoAnalyticsDaLoja).mock.calls.map(([, , , filtros]) => filtros?.lojaId))
        .toEqual([principal.lojaId, principal.lojaId, loja2.lojaId]);

      // Gourmet só existe na Centro: a Barra fica fora da soma, pelo nome, e não vira zero.
      const soGourmet = await comparar({ marca: gourmet.id });
      expect(soGourmet.comparacaoDaRede).toMatchObject({ ok: true,
        marcas: { escolhida: opcoes[1], semAMarca: [{ id: loja2.lojaId, nome: barra }] },
        lojas: [{ id: principal.lojaId, vitrines: 1, vitrinesDaMarca: [{ chave: segunda.conexaoId }] }],
        selecionado: { totais: vendas(40, 19000), porLoja: [{ lojaId: principal.lojaId, totais: vendas(40, 19000) }] } });

      // Marca de fora do recorte, repetida ou sem vitrine liberada: a rede explica e mantém as opções; a loja aberta continua.
      const outra = await db.marca.create({ data: { parceiroId, nome: `Sem vitrine ${randomUUID()}` } });
      for (const marca of [outra.id, [burger.id, burger.id], 'marca-inexistente']) {
        const recusada = await comparar({ marca });
        expect(recusada.comparacaoDaRede).toEqual({ ok: false, mensagem: MARCA_FORA_DO_RECORTE,
          marcas: { opcoes, escolhida: null, semAMarca: [], vitrinesSemMarca: 1 } });
        expect(recusada.comparacaoDaLoja).toMatchObject({ ok: true, selecionado: { totais: vendas(42, 22000) } });
      }
      // O teto conta as lojas da marca escolhida.
      vi.mocked(recusaDaRede).mockReturnValueOnce('Teto de lojas da rede (teste).');
      expect((await comparar({ marca: gourmet.id })).comparacaoDaRede).toMatchObject({ ok: false, marcas: { escolhida: opcoes[1] } });
      expect(vi.mocked(recusaDaRede)).toHaveBeenLastCalledWith(1);

      // A marca só vale para quem vê a rede e no período: sem a rede inteira ou no dia, ela não lê nada.
      const leitura = ['consultoria.ver', 'integracao.ver', 'faturamento.ver'] as Permissao[];
      expect(await comparar({ marca: burger.id }, al(principal.lojaId, leitura))).not.toHaveProperty('comparacaoDaRede');
      const noDia = await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { marca: burger.id });
      expect(noDia).toMatchObject({ ok: true });
      expect(noDia).not.toHaveProperty('comparacaoDaRede');

      // Vitrine da marca sem coleta (Analytics pausado): a loja fica sem número e a vitrine é marcada, para "Abrir loja"
      // não abrir a marca por ela.
      await db.integracaoConexaoModulo.updateMany({ where: { conexaoId: loja2.conexaoId, modulo: 'ANALYTICS' }, data: { estado: 'PAUSADO' } });
      const burgerSemColeta = await comparar({ marca: burger.id });
      expect(burgerSemColeta.comparacaoDaRede).toMatchObject({ ok: true, lojas: [
        { id: loja2.lojaId, semColeta: 1, vitrinesDaMarca: [{ chave: loja2.conexaoId, comColeta: false }] },
        { id: principal.lojaId, semColeta: 0, vitrinesDaMarca: [{ chave: principal.conexaoId, comColeta: true }] },
      ] });

      // Nenhum identificador do merchant sai do servidor.
      for (const segredo of [principal.merchantId, segunda.merchantId, loja2.merchantId, loja2b.merchantId]) {
        expect(JSON.stringify([todasAsVitrines, soBurger, soGourmet])).not.toContain(segredo);
      }
    } finally {
      vi.useRealTimers();
      vi.mocked(recusaDaRede).mockReset();
      vi.mocked(lerSituacaoAnalyticsDaLoja).mockClear();
    }
  });

  it('Consultoria mantém a fonte principal por padrão e isola dia e período de cada marca liberada', async () => {
    const principal = await massa();
    const mesmaLoja = { cliente: principal.cliente, lojaId: principal.lojaId };
    const segunda = await massaFinanceira(db, inventario, mesmaLoja);
    const terceira = await massaFinanceira(db, inventario, mesmaLoja);
    await liberarRecorte(principal);
    const { versaoRecorte } = await recorteDaConsultoria(principal.cliente);
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      ambiente: principal.ambiente, conexaoId: principal.conexaoId, conexoesAdicionais: [segunda.conexaoId], versaoEsperada: versaoRecorte,
    })).toMatchObject({ ok: true, mudou: true });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 2)]);
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20)]);
    // Somente a segunda marca autorizou Review; ambas têm Analytics publicado.
    const appReview = await registrarApp({ nome: 'Avaliações de teste do portal', provedor: 'IFOOD', ambiente: 'PRODUCAO',
      categoria: 'AVALIACOES', clientId: `qa-${randomUUID()}`, nomeDoSegredo: 'IFOOD_REVIEW_CLIENT_SECRET', modulos: ['REVIEW'] }, inventario.autor);
    if (!appReview.ok) throw new Error('Não criou o app sintético de Avaliações.');
    inventario.apps.push(appReview.id);
    const review = await prepararModulo(segunda.cliente, segunda.conexaoId, appReview.id, 'REVIEW', inventario.autor);
    if (!review.ok) throw new Error('Não preparou o módulo de Avaliações.');
    expect(await mudarModulo(segunda.cliente, review.id, 'solicitar', inventario.autor)).toMatchObject({ ok: true });
    expect(await mudarModulo(segunda.cliente, review.id, 'autorizar', inventario.autor)).toMatchObject({ ok: true });
    const lerDia = (fonteId?: unknown) => lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { dia: DIA, fonteId });
    const padrao = await lerDia();
    expect(padrao).toMatchObject({ ok: true, vozDoCliente: 'sem-vinculo', fonte: { chave: principal.conexaoId }, visaoGeral: {
      indicadores: { pedidos: d('2') }, cobertura: { fontesCobertas: 1, fontesEsperadas: 1 },
      historicoPublicacoes: { versoes: [{ concluidos: '2', gmvConcluido: '1500' }], temMais: false },
      canalSituacao: { estado: 'disponivel', linhas: [{ canal: 'IFOOD', situacao: 'CONCLUDED', pedidos: '2', gmv: '1500', gmvSemEntrega: '1000' }] },
    } });
    if (!padrao.ok) throw new Error('Consulta da marca principal indisponível.');
    expect(padrao.fontesLiberadas.map(f => f.chave).sort()).toEqual([principal.conexaoId, segunda.conexaoId].sort());
    expect(await lerDia(segunda.conexaoId)).toMatchObject({ ok: true, vozDoCliente: 'aguardando-publicacao', fonte: { chave: segunda.conexaoId },
      visaoGeral: { indicadores: { pedidos: d('20') }, cobertura: { fontesCobertas: 1, fontesEsperadas: 1 },
        historicoPublicacoes: { versoes: [{ concluidos: '20', gmvConcluido: '9500' }], temMais: false },
        canalSituacao: { estado: 'disponivel', linhas: [{ canal: 'IFOOD', situacao: 'CONCLUDED', pedidos: '20', gmv: '9500', gmvSemEntrega: '9000' }] } } });
    expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), {
      fonteId: segunda.conexaoId, inicio: DIA, fim: DIA,
    })).toMatchObject({ ok: true, comparacao: { selecionado: { diasCobertos: 1, diasEsperados: 1, indicadores: { pedidos: d('20') } } } });
    for (const origem of [terceira.conexaoId, [principal.conexaoId, segunda.conexaoId]]) {
      expect(await lerDia(origem)).toMatchObject({ ok: false, motivo: 'consulta' });
    }
    await desligarConexao(terceira.cliente, terceira.conexaoId, inventario.autor);
    await massaFinanceira(db, inventario, { cliente: principal.cliente, merchantId: terceira.merchantId });
    expect(await lerDia(segunda.conexaoId)).toMatchObject({ ok: true, vozDoCliente: 'aguardando-publicacao' });
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      ambiente: principal.ambiente, conexaoId: principal.conexaoId, conexoesAdicionais: [],
      versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
    })).toMatchObject({ ok: true, mudou: true });
    expect(await lerDia(segunda.conexaoId)).toMatchObject({ ok: false, motivo: 'consulta' });
  });

  it('Consultoria: mesa de fechamento soma só vitrines liberadas e lidas, separa seleção, releitura e pausa', async () => {
    const principal = await massa();
    const mesmaLoja = { cliente: principal.cliente, lojaId: principal.lojaId };
    const segunda = await massaFinanceira(db, inventario, mesmaLoja);
    const terceira = await massaFinanceira(db, inventario, mesmaLoja);
    const naoLiberada = await massaFinanceira(db, inventario, mesmaLoja);
    await liberarRecorte(principal);
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      ambiente: principal.ambiente, conexaoId: principal.conexaoId, conexoesAdicionais: [segunda.conexaoId, terceira.conexaoId],
      versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
    })).toMatchObject({ ok: true, mudou: true });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 2)]);
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20), bucketFinanceiro(30, 1, { orderStatus: 'CANCELLED' })]);
    await publicarFinanceiro(naoLiberada, lider.posse, [bucketFinanceiro(999, 99)]);
    const lerMesa = async (vitrines?: unknown, acesso = todas) => {
      const r = await lerConsultoriaDelivery(principal.cliente, acesso, contexto(principal), { dia: DIA, vitrines });
      if (!r.ok || !r.mesa) throw new Error(`Mesa esperada: ${JSON.stringify(r)}`);
      return r.mesa;
    };
    const chaves = (m: Awaited<ReturnType<typeof lerMesa>>) => m.ok ? m.mesa.vitrines.map(v => [v.chave, v.incluida, v.leitura]) : null;

    // Padrão: as três liberadas; a terceira sem leitura não vira zero e a não liberada não aparece.
    const padrao = await lerMesa();
    expect(padrao).toMatchObject({ ok: true, mesa: { situacao: 'parcial', totais: null, cobertura: { esperadas: 3, incluidas: 3, lidas: 2 } } });
    expect(chaves(padrao)).toEqual([
      [principal.conexaoId, true, 'publicado'], [segunda.conexaoId, true, 'publicado'], [terceira.conexaoId, true, 'ausente'],
    ]);
    if (!padrao.ok) throw new Error('Mesa padrão esperada.');
    expect(padrao.mesa.vitrines[2]).toMatchObject({ vendas: null, publicadaEm: null });

    // Conferir só as lidas: total exato da seleção e contribuição explícita da vitrine fora.
    const lidas = await lerMesa([segunda.conexaoId, principal.conexaoId]);
    expect(lidas).toMatchObject({ ok: true, mesa: {
      situacao: 'pronto', cobertura: { esperadas: 3, incluidas: 2, lidas: 2 },
      totais: { concluidos: '22', gmvConcluido: '11000', cancelados: '1' },
    } });
    expect(chaves(lidas)?.map(([, incluida]) => incluida)).toEqual([true, true, false]);
    // A seleção validada volta no resultado para os outros formulários, mesmo que a mesa falhe.
    expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { dia: DIA, vitrines: [segunda.conexaoId, principal.conexaoId] }))
      .toMatchObject({ ok: true, vitrinesDaMesa: [principal.conexaoId, segunda.conexaoId] });
    expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { dia: DIA }))
      .toMatchObject({ ok: true, vitrinesDaMesa: [] });

    // URL direta: chave de vitrine não liberada, de outra loja ou malformada recusa a consulta inteira.
    const outraLoja = await massa();
    for (const vitrines of [[naoLiberada.conexaoId], [principal.conexaoId, outraLoja.conexaoId], [{}], []]) {
      expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { dia: DIA, vitrines }))
        .toMatchObject({ ok: false, motivo: 'consulta' });
    }
    // Comparação de períodos não monta a mesa.
    expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { inicio: DIA, fim: DIA }))
      .not.toHaveProperty('mesa');

    // Zero confirmado entra na soma; a releitura publicada usa a versão atual e vira diferença a explicar, sem apagar a anterior.
    await publicarFinanceiro(terceira, lider.posse, []);
    expect(await lerMesa()).toMatchObject({ ok: true, mesa: { situacao: 'pronto', cobertura: { lidas: 3 } } });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(20, 4)], { ciclo: '2026-10-23' });
    const completa = await lerMesa();
    expect(completa).toMatchObject({ ok: true, mesa: {
      situacao: 'diferenca', cobertura: { lidas: 3 }, totais: { concluidos: '24', gmvConcluido: '12000', cancelados: '1' },
    } });
    if (!completa.ok) throw new Error('Mesa completa esperada.');
    const [releida, , vazia] = completa.mesa.vitrines;
    expect(releida).toMatchObject({ vendas: { concluidos: '4', gmvConcluido: '2500' },
      releitura: { geracaoAnterior: 1, geracaoAtual: 2, concluidosAnterior: '2', gmvConcluidoAnterior: '1500', canceladosAnterior: '0' } });
    expect(vazia).toMatchObject({ leitura: 'vazio-oficial', vendas: { concluidos: '0', gmvConcluido: '0', cancelados: '0' }, releitura: null });
    expect(completa.mesa.ultimaPublicacao).toBe(releida.publicadaEm);
    // Sem a vitrine relida, o recorte das outras duas volta a ficar pronto.
    expect(await lerMesa([segunda.conexaoId, terceira.conexaoId])).toMatchObject({ ok: true, mesa: { situacao: 'pronto' } });
    // Geração 3 muda a composição, mas repete os números da 2: a diferença com a 1 continua visível.
    // Só cancelados mudando também é releitura.
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(7.5, 2), bucketFinanceiro(7.5, 2, { category: 'GROCERY' })], { ciclo: '2026-10-24' });
    const repetida = await lerMesa();
    if (!repetida.ok) throw new Error('Mesa com geração repetida esperada.');
    expect(repetida.mesa).toMatchObject({ situacao: 'diferenca', totais: { concluidos: '24', gmvConcluido: '12000' } });
    expect(repetida.mesa.vitrines[0].releitura).toMatchObject({ geracaoAnterior: 1, geracaoAtual: 3 });
    await publicarFinanceiro(terceira, lider.posse, [bucketFinanceiro(0, 2, { orderStatus: 'CANCELLED' })], { ciclo: '2026-10-23' });
    const cancelamento = await lerMesa([terceira.conexaoId]);
    if (!cancelamento.ok) throw new Error('Mesa com releitura de cancelados esperada.');
    expect(cancelamento.mesa).toMatchObject({ situacao: 'diferenca', totais: { concluidos: '0', cancelados: '2' } });
    expect(cancelamento.mesa.vitrines[2].releitura).toMatchObject({ geracaoAnterior: 1, geracaoAtual: 2, concluidosAnterior: '0', canceladosAnterior: '0' });

    // Analytics pausado na segunda: sai da soma como sem leitura liberada, mesmo com publicação guardada.
    expect(await mudarModulo(segunda.cliente, segunda.moduloId, 'pausar', inventario.autor)).toMatchObject({ ok: true });
    // As outras duas seguem com releitura a explicar: a diferença prevalece sobre a cobertura parcial.
    const pausada = await lerMesa();
    expect(pausada).toMatchObject({ ok: true, mesa: { situacao: 'diferenca', totais: null, cobertura: { lidas: 2 } } });
    expect(await lerMesa([segunda.conexaoId])).toMatchObject({ ok: true, mesa: { situacao: 'parcial', totais: null, cobertura: { lidas: 0 } } });
    expect(chaves(pausada)?.[1]).toEqual([segunda.conexaoId, true, 'sem-autorizacao']);
    if (!pausada.ok) throw new Error('Mesa com pausa esperada.');
    expect(pausada.mesa.vitrines[1].vendas).toBeNull();

    // Gerente de outra loja não chega à mesa desta loja.
    expect(await lerConsultoriaDelivery(principal.cliente, al(outraLoja.lojaId, ['consultoria.ver', 'integracao.ver', 'faturamento.ver']),
      contexto(principal), { dia: DIA })).toMatchObject({ ok: false });
  });

  it('Consultoria: comparação da loja soma as vitrines incluídas por dia, sem tratar falta de leitura como zero', async () => {
    const principal = await massa();
    const mesmaLoja = { cliente: principal.cliente, lojaId: principal.lojaId };
    const segunda = await massaFinanceira(db, inventario, mesmaLoja);
    const terceira = await massaFinanceira(db, inventario, mesmaLoja);
    const naoLiberada = await massaFinanceira(db, inventario, mesmaLoja);
    await liberarRecorte(principal);
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      ambiente: principal.ambiente, conexaoId: principal.conexaoId, conexoesAdicionais: [segunda.conexaoId, terceira.conexaoId],
      versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
    })).toMatchObject({ ok: true, mudou: true });
    const ontem = deslocarDiaDoPainel(DIA, -1);
    const [inicioAnterior, fimAnterior] = [deslocarDiaDoPainel(DIA, -3), deslocarDiaDoPainel(DIA, -2)];
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 1)], { dia: ontem });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 2)]);
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20)], { dia: ontem });
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20), bucketFinanceiro(30, 1, { orderStatus: 'CANCELLED' })]);
    await publicarFinanceiro(terceira, lider.posse, [], { dia: ontem });
    await publicarFinanceiro(naoLiberada, lider.posse, [bucketFinanceiro(999, 99)]);
    const comparar = async (vitrines?: unknown, acesso = todas) => {
      const r = await lerConsultoriaDelivery(principal.cliente, acesso, contexto(principal), { inicio: ontem, fim: DIA, vitrines });
      if (!r.ok || !r.comparacao) throw new Error(`Comparação esperada: ${JSON.stringify(r)}`);
      return r;
    };

    // Padrão: as três liberadas. Em DIA a terceira não tem leitura: o dia e o período ficam sem número.
    const padrao = await comparar();
    expect(padrao).toMatchObject({ vitrinesDaMesa: [], comparacao: { selecionado: { indicadores: { pedidos: d('3') } } }, comparacaoDaLoja: {
      ok: true, selecionado: { inicio: ontem, fim: DIA, incluidas: 3, diasEsperados: 2, diasCompletos: 1, totais: null, dias: [
        { dia: ontem, lidas: 3, semLeitura: [], vendas: { concluidos: '21', gmvConcluido: '11000', cancelados: '0' } },
        { dia: DIA, lidas: 2, semLeitura: [terceira.conexaoId], vendas: null },
      ] },
      anterior: { inicio: inicioAnterior, fim: fimAnterior, diasCompletos: 0, totais: null },
    } });
    if (!padrao.comparacaoDaLoja.ok) throw new Error('Comparação da loja esperada.');
    // Composição por vitrine: cada uma com a sua cobertura; a terceira, sem leitura em DIA, fica sem total.
    expect(padrao.comparacaoDaLoja.selecionado.composicao).toEqual([
      { chave: principal.conexaoId, diasLidos: 2, revisaoPendente: false, totais: { concluidos: '3', gmvConcluido: '3000', cancelados: '0' } },
      { chave: segunda.conexaoId, diasLidos: 2, revisaoPendente: false, totais: { concluidos: '40', gmvConcluido: '19000', cancelados: '1' } },
      { chave: terceira.conexaoId, diasLidos: 1, revisaoPendente: false, totais: null },
    ]);
    expect(padrao.comparacaoDaLoja.anterior.composicao.map(c => [c.diasLidos, c.totais])).toEqual([[0, null], [0, null], [0, null]]);
    expect(padrao.comparacaoDaLoja.vitrines.map(v => [v.chave, v.incluida, v.leitura])).toEqual([
      [principal.conexaoId, true, 'com-coleta'], [segunda.conexaoId, true, 'com-coleta'], [terceira.conexaoId, true, 'com-coleta'],
    ]);
    for (const segredo of [principal.merchantId, segunda.merchantId, naoLiberada.conexaoId, naoLiberada.merchantId]) {
      expect(JSON.stringify(padrao)).not.toContain(segredo);
    }

    // Só as duas lidas: total exato do período; a seleção volta para os formulários.
    const duas = await comparar([segunda.conexaoId, principal.conexaoId]);
    expect(duas).toMatchObject({ vitrinesDaMesa: [principal.conexaoId, segunda.conexaoId], comparacaoDaLoja: { ok: true, selecionado: {
      incluidas: 2, diasCompletos: 2, totais: { concluidos: '43', gmvConcluido: '22000', cancelados: '1' },
      dias: [{ vendas: { concluidos: '21' } }, { vendas: { concluidos: '22', gmvConcluido: '11000', cancelados: '1' } }],
    } } });
    if (!duas.comparacaoDaLoja.ok) throw new Error('Comparação da loja esperada.');
    expect(duas.comparacaoDaLoja.vitrines.map(v => v.incluida)).toEqual([true, true, false]);
    // Só as incluídas compõem a loja, e as linhas fecham com o total do período.
    expect(duas.comparacaoDaLoja.selecionado.composicao.map(c => c.chave)).toEqual([principal.conexaoId, segunda.conexaoId]);
    expect(somarVendas(duas.comparacaoDaLoja.selecionado.composicao.map(c => c.totais!))).toEqual(duas.comparacaoDaLoja.selecionado.totais);

    // Zero confirmado nos dois dias anteriores é zero; antes disso, o anterior era sem dado.
    for (const dia of [inicioAnterior, fimAnterior]) {
      await publicarFinanceiro(principal, lider.posse, [], { dia });
      await publicarFinanceiro(segunda, lider.posse, [], { dia });
    }
    expect(await comparar([principal.conexaoId, segunda.conexaoId])).toMatchObject({ comparacaoDaLoja: { anterior: {
      diasCompletos: 2, totais: { concluidos: '0', gmvConcluido: '0', cancelados: '0' },
      composicao: [{ diasLidos: 2, totais: { concluidos: '0', gmvConcluido: '0' } }, { diasLidos: 2, totais: { concluidos: '0', cancelados: '0' } }],
    } } });

    // Analytics pausado na segunda: a vitrine segue incluída, sem coleta, e nenhum dia tem número.
    expect(await mudarModulo(segunda.cliente, segunda.moduloId, 'pausar', inventario.autor)).toMatchObject({ ok: true });
    const pausada = await comparar([principal.conexaoId, segunda.conexaoId]);
    expect(pausada).toMatchObject({ comparacaoDaLoja: { ok: true, selecionado: {
      diasCompletos: 0, totais: null, dias: [{ lidas: 1, semLeitura: [segunda.conexaoId], vendas: null }, { lidas: 1, vendas: null }],
    }, anterior: { totais: null } } });
    if (!pausada.comparacaoDaLoja.ok) throw new Error('Comparação da loja esperada.');
    expect(pausada.comparacaoDaLoja.vitrines[1]).toMatchObject({ leitura: 'sem-autorizacao', explicacao: expect.any(String) });
    // A vitrine pausada fica sem total; a outra continua com a sua parte, sem virar total da loja.
    expect(pausada.comparacaoDaLoja.selecionado.composicao.map(c => [c.diasLidos, c.totais?.concluidos ?? null])).toEqual([[2, '3'], [0, null]]);
    // Só a vitrine pausada: nenhuma leitura de Analytics, nenhum total.
    expect(await comparar([segunda.conexaoId])).toMatchObject({ comparacaoDaLoja: { ok: true, selecionado: {
      incluidas: 1, diasCompletos: 0, totais: null, dias: [{ lidas: 0, semLeitura: [segunda.conexaoId] }, { lidas: 0 }],
    } } });

    // URL direta com vitrine não liberada recusa a consulta; gerente de outra loja e acesso sem Faturamento também.
    expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { inicio: ontem, fim: DIA, vitrines: [naoLiberada.conexaoId] }))
      .toMatchObject({ ok: false, motivo: 'consulta' });
    const outraLoja = await massa();
    for (const acesso of [al(outraLoja.lojaId, ['consultoria.ver', 'integracao.ver', 'faturamento.ver']), al(principal.lojaId, ['consultoria.ver', 'integracao.ver'])]) {
      expect(await lerConsultoriaDelivery(principal.cliente, acesso, contexto(principal), { inicio: ontem, fim: DIA })).toMatchObject({ ok: false });
    }
    // O dia da mesa não traz a comparação da loja.
    expect(await lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { dia: DIA })).not.toHaveProperty('comparacaoDaLoja');
  });

  it('Consultoria: comparação da loja usa a publicação confirmada com revisão pendente; marca aberta sem coleta recusa o período', async () => {
    const principal = await massa();
    const segunda = await massaFinanceira(db, inventario, { cliente: principal.cliente, lojaId: principal.lojaId });
    await liberarRecorte(principal);
    expect(await mudarLiberacao(principal.cliente, 'consultoria-de-delivery', true, inventario.autor, {
      ambiente: principal.ambiente, conexaoId: principal.conexaoId, conexoesAdicionais: [segunda.conexaoId],
      versaoEsperada: (await recorteDaConsultoria(principal.cliente)).versaoRecorte,
    })).toMatchObject({ ok: true, mudou: true });
    await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(10, 2)]);
    // GMV não informado numa linha concluída da segunda: a parte dela e o total da loja ficam sem GMV, as contagens somam.
    const semGmv = bucketFinanceiro(9, 3, { category: 'GROCERY' }); semGmv.gmv = { sum: null };
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(90, 20), semGmv]);
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      const comparar = (fonteId?: string) => lerConsultoriaDelivery(principal.cliente, todas, contexto(principal), { inicio: DIA, fim: DIA, fonteId });
      await principal.cliente.transacao(tx => criarPeriodoFechadoDeTeste(tx, { nome: 'QA revisão loja', inicio: '2026-10-01', fim: '2026-10-31' }));
      await publicarFinanceiro(principal, lider.posse, [bucketFinanceiro(90, 20)], { ciclo: '2026-10-23' });
      // A revisão ainda não publicada marca o dia e a vitrine; o número continua o da publicação confirmada.
      const revisada = await comparar();
      expect(revisada).toMatchObject({ ok: true, comparacaoDaLoja: { ok: true, selecionado: {
        diasCompletos: 1, totais: { concluidos: '25', gmvConcluido: null, cancelados: '0' },
        dias: [{ dia: DIA, lidas: 2, semLeitura: [], revisaoPendente: true, vendas: { concluidos: '25', gmvConcluido: null } }],
        composicao: [
          { chave: principal.conexaoId, diasLidos: 1, revisaoPendente: true, totais: { concluidos: '2', gmvConcluido: '1500', cancelados: '0' } },
          { chave: segunda.conexaoId, diasLidos: 1, revisaoPendente: false, totais: { concluidos: '23', gmvConcluido: null, cancelados: '0' } },
        ],
      } } });
      if (!revisada.ok || !revisada.comparacao || !revisada.comparacaoDaLoja.ok) throw new Error('Comparação da loja esperada.');
      const { selecionado } = revisada.comparacaoDaLoja;
      expect(somarVendas(selecionado.composicao.map(c => c.totais!))).toEqual(selecionado.totais);

      // Marca aberta pausada: a consulta de período é recusada inteira, sem comparação da loja.
      expect(await mudarModulo(segunda.cliente, segunda.moduloId, 'pausar', inventario.autor)).toMatchObject({ ok: true });
      const recusada = await comparar(segunda.conexaoId);
      expect(recusada).toMatchObject({ ok: false });
      expect(recusada).not.toHaveProperty('comparacaoDaLoja');
      // Com a marca principal aberta, a pausada segue incluída e sem coleta: o dia fica sem número.
      expect(await comparar()).toMatchObject({ ok: true, comparacaoDaLoja: { ok: true, selecionado: {
        diasCompletos: 0, totais: null, dias: [{ lidas: 1, semLeitura: [segunda.conexaoId], vendas: null }],
      } } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('Consultoria: leitura anterior fica separada e zero confirmado de TEST é Demonstração', async () => {
    const m = await massaFinanceira(db, inventario, { ambiente: 'TEST' });
    expect(await liberarRecorte(m)).toMatchObject({ ok: true });
    const anterior = deslocarDiaDoPainel(DIA, -1);
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(50, 2)], { dia: anterior });
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      expect(await consultoria(m)).toMatchObject({
        ok: true, dia: DIA, ambiente: 'TEST', visaoGeral: {
          estado: 'atraso', publicadaEm: null, ultimaLeituraAnterior: { dia: anterior }, indicadores: null, canalSituacao: null,
          historicoPublicacoes: { versoes: [], temMais: false },
        },
      });
      expect(await lerConsultoriaDelivery(m.cliente, todas, contexto(m), { dia: anterior })).toMatchObject({
        ok: true, dia: anterior, vozDoCliente: 'homologacao', visaoGeral: {
          estado: 'demonstracao', cobertura: { fontesCobertas: 1, fontesEsperadas: 1 },
          indicadores: { pedidos: d('2') },
        },
      });
      for (const dia of [deslocarDiaDoPainel(DIA, 1), '2026-02-30', [anterior, DIA]]) {
        expect(await lerConsultoriaDelivery(m.cliente, todas, contexto(m), { dia })).toMatchObject({ ok: false, motivo: 'consulta' });
      }
      await publicarFinanceiro(m, lider.posse, []);
      expect(await consultoria(m)).toMatchObject({
        dia: DIA, ambiente: 'TEST', visaoGeral: {
          estado: 'demonstracao', ultimaLeituraAnterior: null, canalSituacao: { estado: 'vazio-oficial' },
          indicadores: { pedidos: d('0'), ticketConcluidos: { estado: 'sem-dado' } },
          historicoPublicacoes: { versoes: [{ concluidos: '0', gmvConcluido: '0' }], temMais: false },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('Consultoria: mostra a publicação confirmada do próprio dia com a revisão pendente', async () => {
    const m = await massa();
    expect(await liberarRecorte(m)).toMatchObject({ ok: true });
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 2)]);
    vi.setSystemTime(new Date(`${deslocarDiaDoPainel(DIA, 1)}T13:00:00Z`));
    try {
      const antes = await consultoria(m);
      expect(antes).toMatchObject({ ok: true, visaoGeral: { estado: 'disponivel', revisaoPendente: false } });
      if (!antes.ok || !antes.visaoGeral) throw new Error('Visão diária esperada.');
      await m.cliente.transacao(tx => criarPeriodoFechadoDeTeste(tx, { nome: 'QA revisão', inicio: '2026-10-01', fim: '2026-10-31' }));
      await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(90, 20)], { ciclo: '2026-10-23' });
      expect(await consultoria(m)).toMatchObject({
        ok: true, dia: DIA, visaoGeral: {
          estado: 'parcial', revisaoPendente: true, publicadaEm: antes.visaoGeral.publicadaEm,
          ultimaLeituraAnterior: null, indicadores: { gmvConcluido: d('1500'), pedidos: d('2') }, canalSituacao: null,
          historicoPublicacoes: { versoes: [{ geracao: 1, publicadaEm: antes.visaoGeral.publicadaEm, concluidos: '2', gmvConcluido: '1500' }], temMais: false },
        },
      });
      expect(await lerConsultoriaDelivery(m.cliente, todas, contexto(m), { inicio: DIA, fim: DIA })).toMatchObject({
        comparacao: { selecionado: { dias: [{ revisaoPendente: true }], diasCobertos: 1, indicadores: { gmvConcluido: d('1500'), pedidos: d('2') } } },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('Consultoria: histórico retém dez publicações reais, no-op não cria versão e os totais CONCLUDED são exatos', async () => {
    const m = await massa();
    await liberarRecorte(m);
    const lerDia = () => lerConsultoriaDelivery(m.cliente, todas, contexto(m), { dia: DIA });
    const semGmv = bucketFinanceiro(20, 4, { salesChannel: 'EMBEDDED_UBER' });
    semGmv.gmv = { sum: null };
    const cancelado = bucketFinanceiro(90, 3, { orderStatus: 'CANCELLED' });
    cancelado.gmv = { sum: null };
    const totalGrande = [
      bucketFinanceiro(35_000_000_000_000, 2), bucketFinanceiro(35_000_000_000_000, 2, { salesChannel: 'EMBEDDED_UBER' }),
      bucketFinanceiro(35_000_000_000_000, 1, { category: 'GROCERY' }), bucketFinanceiro(1.01, 1, { deliveredBy: 'MERCHANT' }), cancelado,
    ];
    const outra = await massa();
    await publicarFinanceiro(outra, lider.posse, [bucketFinanceiro(999, 99)]);
    expect(await lerConsultoriaDelivery(m.cliente, todas, contexto(outra), { dia: DIA })).toMatchObject({ ok: false });
    for (let i = 0; i < 10; i++) {
      const dados = i === 9 ? [bucketFinanceiro(10, 2), semGmv, cancelado] : [bucketFinanceiro(10, i + 1)];
      await publicarFinanceiro(m, lider.posse, dados, { ciclo: deslocarDiaDoPainel(DIA, i + 1) });
    }
    const dez = await lerDia();
    if (!dez.ok || !dez.visaoGeral?.historicoPublicacoes) throw new Error('Histórico de dez publicações esperado.');
    expect(dez.visaoGeral.historicoPublicacoes.temMais).toBe(false);
    expect(dez.visaoGeral.historicoPublicacoes.versoes).toHaveLength(10);
    const nula = dez.visaoGeral.historicoPublicacoes.versoes[0];
    expect(nula).toEqual({ geracao: 10, publicadaEm: dez.visaoGeral.publicadaEm, concluidos: '6', gmvConcluido: null, cancelados: '3' });
    await publicarFinanceiro(m, lider.posse, totalGrande, { ciclo: deslocarDiaDoPainel(DIA, 11) });
    const vigente = await lerDia();
    if (!vigente.ok || !vigente.visaoGeral?.historicoPublicacoes) throw new Error('Histórico truncado esperado.');
    const { versoes, temMais } = vigente.visaoGeral.historicoPublicacoes;
    expect(temMais).toBe(true);
    expect(versoes.map(v => v.geracao)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    expect(versoes[0]).toEqual({ geracao: 11, publicadaEm: vigente.visaoGeral.publicadaEm, concluidos: '6', gmvConcluido: '10500000000002101', cancelados: '3' });
    expect(versoes[1]).toEqual(nula);
    expect(vigente.visaoGeral.indicadores?.gmvConcluido).toEqual(d('10500000000002101'));
    await publicarFinanceiro(m, lider.posse, totalGrande, { ciclo: deslocarDiaDoPainel(DIA, 12) });
    const repetida = await lerDia();
    expect(repetida).toMatchObject({ visaoGeral: { historicoPublicacoes: vigente.visaoGeral.historicoPublicacoes } });
  });

  it('Consultoria: compara a mesma origem nos dois períodos, distinguindo ausência, zero e revisão publicada', async () => {
    const m = await massa(), outraMarca = await massaFinanceira(db, inventario, { cliente: m.cliente, lojaId: m.lojaId });
    const inicio = deslocarDiaDoPainel(DIA, -1), fimAnterior = deslocarDiaDoPainel(inicio, -1);
    const inicioAnterior = deslocarDiaDoPainel(fimAnterior, -1);
    await liberarRecorte(m);
    await publicarFinanceiro(m, lider.posse, [], { dia: fimAnterior });
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 1)], { dia: inicio });
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(25, 3)]);
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(35, 4)], { ciclo: '2026-10-21' });
    await publicarFinanceiro(outraMarca, lider.posse, [bucketFinanceiro(500, 100)]);
    const intervalo = { inicio, fim: DIA };
    const comparar = () => lerConsultoriaDelivery(m.cliente, todas, contexto(m), intervalo);
    const parcial = await comparar();
    expect(parcial).toMatchObject({ ok: true, comparacao: {
      selecionado: { inicio, fim: DIA, diasEsperados: 2, diasCobertos: 2, indicadores: {
        pedidos: d('5'), gmvConcluido: d('5500'), ticketConcluidos: { valor: { numerador: '5500', denominador: '5' } },
      } },
      anterior: { inicio: inicioAnterior, fim: fimAnterior, diasEsperados: 2, diasCobertos: 1, indicadores: null,
        dias: [{ dia: inicioAnterior, estado: 'ausente' }, { dia: fimAnterior, estado: 'vazio-oficial' }] },
    } });
    expect(JSON.stringify(parcial)).not.toContain(m.merchantId);
    expect(JSON.stringify(parcial)).not.toContain(outraMarca.conexaoId);
    expect(await lerConsultoriaDelivery(m.cliente, todas, contexto(m), { ...intervalo, fonteId: outraMarca.conexaoId })).toMatchObject({ ok: false });
    expect(await lerConsultoriaDelivery(m.cliente, al('outra-loja', ['consultoria.ver', 'integracao.ver', 'faturamento.ver']), contexto(m), intervalo)).toMatchObject({ ok: false });
    expect(await lerConsultoriaDelivery(m.cliente, al(m.lojaId, ['consultoria.ver', 'integracao.ver']), contexto(m), intervalo)).toMatchObject({ ok: false });
    await publicarFinanceiro(m, lider.posse, [], { dia: inicioAnterior });
    expect(await comparar()).toMatchObject({ comparacao: { anterior: { diasCobertos: 2, indicadores: { pedidos: d('0'), ticketConcluidos: { estado: 'sem-dado' } } } } });
    await desligarConexao(m.cliente, m.conexaoId, inventario.autor);
    expect(await comparar()).toMatchObject({ ok: false });
  });

  it('Consultoria: falha vigente no interior de cada janela fica separada da cobertura e da fonte vizinha', async () => {
    const m = await massa(), vizinha = await massaFinanceira(db, inventario, { cliente: m.cliente, lojaId: m.lojaId });
    const inicio = deslocarDiaDoPainel(DIA, -2);
    const meio = deslocarDiaDoPainel(DIA, -1), meioAnterior = deslocarDiaDoPainel(DIA, -4);
    await liberarRecorte(m);
    for (const dia of [inicio, meio, DIA]) await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 1)], { dia });
    async function falhar(origem: MassaFinanceira, dia: string) {
      await agendarJanela(origem.cliente, { moduloId: origem.moduloId, dia, ciclo: '2026-10-21', tipo: 'D1', fuso: 'America/Sao_Paulo', unidade: 'REAL' });
      const repo = criarRepositorioAnalytics(origem.cliente, lider.posse, () => true), tarefa = await repo.adquirir();
      if (!tarefa || tarefa.moduloId !== origem.moduloId || tarefa.perfil !== 'diario' || tarefa.identidade.dia !== dia) throw new Error('A fixture precisa da janela da origem escolhida.');
      await repo.falhar(tarefa, { codigo: 'contrato' });
    }
    await falhar(m, meio);
    await falhar(m, meioAnterior);
    await falhar(vizinha, DIA);
    const comparar = () => lerConsultoriaDelivery(m.cliente, todas, contexto(m), { inicio, fim: DIA });
    expect(await comparar()).toMatchObject({ comparacao: {
      selecionado: { diasCobertos: 3, indicadores: { pedidos: d('3') }, dias: [
        { dia: inicio, falhaDaTentativa: null },
        { dia: meio, estado: 'publicado', publicadaEm: expect.any(String), falhaDaTentativa: expect.any(String) },
        { dia: DIA, falhaDaTentativa: null },
      ] },
      anterior: { diasCobertos: 0, indicadores: null, dias: [
        { falhaDaTentativa: null }, { dia: meioAnterior, estado: 'ausente', publicadaEm: null, falhaDaTentativa: expect.any(String) }, { falhaDaTentativa: null },
      ] },
    } });
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 1)], { dia: meio, ciclo: '2026-10-22' });
    expect(await comparar()).toMatchObject({ comparacao: { selecionado: {
      indicadores: { pedidos: d('3') }, dias: [{ falhaDaTentativa: null }, { falhaDaTentativa: null }, { falhaDaTentativa: null }],
    } } });
  });

  it('domínio exige duas permissões, loja, tenant e liberação antes das métricas', async () => {
    const m = await massa(), outra = await massa(); await publicarFinanceiro(m, lider.posse);
    for (const permissoes of [[], ['integracao.ver'], ['faturamento.ver']] as Permissao[][]) expect(await ler(m, m.cliente, al(m.lojaId, permissoes))).toMatchObject({ motivo: 'sem-permissao' });
    expect(await ler(m, m.cliente, todas, { lojaId: outra.lojaId })).toMatchObject({ motivo: 'filtro-invalido' });
    expect(await lerPainelAnalytics(m.cliente, todas, contexto(outra), { lojaId: m.lojaId, inicio: DIA, fim: DIA })).toMatchObject({ motivo: 'contexto-invalido' });
    expect(await ler(m, m.cliente, todas, { merchants: outra.merchantId })).toMatchObject({ motivo: 'filtro-invalido' });
    await mudarLiberacao(m.cliente, 'integracao', false, inventario.autor);
    expect(await ler(m)).toMatchObject({ motivo: 'nao-liberado' });
  });
  it('oráculo SQL propaga NULL parcial mesmo quando outra categoria tem valor; mantém pedidos/ticket independente', async () => {
    const m = await massa();
    const nulo = bucketFinanceiro(9, 3, { category: 'GROCERY' }); nulo.gmv = { sum: null };
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 2), nulo, bucketFinanceiro(20, 5, { orderStatus: 'CANCELLED' })]);
    const r = await ler(m); expect(r).toMatchObject({ painel: { resumo: { indicadores: {
      gmv: { estado: 'sem-dado', motivo: 'valor-nao-informado' }, gmvSemEntrega: d('3900'), gmvCancelado: d('2500'), pedidos: d('10'), concluidos: d('5'), cancelados: d('5'),
      ticketConcluidos: { estado: 'sem-dado', motivo: 'valor-nao-informado' }, taxaCancelamento: { valor: { numerador: '5', denominador: '10' } },
    } } } });
    expect(JSON.stringify(r)).not.toMatch(/corpoOriginal|sha256|leaseAte|execucaoId|snapshotId|appId/);
    expect(r).toMatchObject({ painel: { vendasPorFonte: { [m.merchantId]: { concluidos: '5', gmvConcluido: null, cancelados: '5' } } } });
    expect(r.ok && r.painel).not.toHaveProperty('canalSituacao');
    await liberarRecorte(m);
    const diario = await lerConsultoriaDelivery(m.cliente, todas, contexto(m), { dia: DIA, fonteId: m.conexaoId });
    expect(diario).toMatchObject({ visaoGeral: { canalSituacao: { estado: 'disponivel', linhas: [
      { canal: 'IFOOD', situacao: 'CANCELLED', pedidos: '5', gmv: '2500', gmvSemEntrega: '2000' },
      { canal: 'IFOOD', situacao: 'CONCLUDED', pedidos: '5', gmv: null, gmvSemEntrega: '1900' },
    ] } } });
  });
  it('vazio oficial cobre zero, falta de dia não; série preserva apenas os dias completos', async () => {
    const m = await massa();
    expect(await ler(m)).toMatchObject({ painel: { resumo: { indicadores: { pedidos: { motivo: 'cobertura-parcial' } } } } });
    await publicarFinanceiro(m, lider.posse, []);
    expect(await ler(m)).toMatchObject({ painel: { cobertura: { completa: true, dias: [{ fontes: [{ estado: 'vazio-oficial' }] }] }, resumo: { indicadores: { pedidos: d('0'), gmv: d('0'), ticketConcluidos: { motivo: 'sem-pedidos' } } },
      vendasPorFonte: { [m.merchantId]: { concluidos: '0', gmvConcluido: '0', cancelados: '0' } } } });
    expect(await ler(m, m.cliente, al(m.lojaId), { fim: '2026-10-20' })).toMatchObject({ painel: { cobertura: { completa: false, diasCompletos: 1 }, serie: [{ completo: true, indicadores: { pedidos: d('0') } }, { completo: false }] } });
  });
  it('todos os merchants são necessários; seleção explícita deduplicada não soma fonte ausente', async () => {
    const m = await massa(); await publicarFinanceiro(m, lider.posse);
    const segunda = await massaFinanceira(db, inventario, { cliente: m.cliente, lojaId: m.lojaId });
    const parcial = await ler(m);
    expect(parcial).toMatchObject({ painel: { cobertura: { paresEsperados: 2, paresCobertos: 1, completa: false }, resumo: { indicadores: { gmv: { motivo: 'cobertura-parcial' } } } } });
    expect(parcial.ok && parcial.painel?.vendasPorFonte).toEqual({ [m.merchantId]: { concluidos: '3', gmvConcluido: '2499', cancelados: '0' } });
    expect(await ler(m, m.cliente, al(m.lojaId), { merchants: [m.merchantId, m.merchantId] })).toMatchObject({ painel: { cobertura: { paresEsperados: 1, completa: true } } });
    await publicarFinanceiro(segunda, lider.posse, [bucketFinanceiro(5, 2)]);
    expect(await ler(m)).toMatchObject({ painel: { cobertura: { completa: true }, resumo: { indicadores: { pedidos: d('5'), gmv: d('3499') } },
      vendasPorFonte: { [m.merchantId]: { concluidos: '3', gmvConcluido: '2499', cancelados: '0' },
        [segunda.merchantId]: { concluidos: '2', gmvConcluido: '1000', cancelados: '0' } } } });
    const selecionada = await ler(m, m.cliente, al(m.lojaId), { merchants: [segunda.merchantId] });
    expect(selecionada.ok && selecionada.painel?.vendasPorFonte).toEqual({ [segunda.merchantId]: { concluidos: '2', gmvConcluido: '1000', cancelados: '0' } });
    const periodo = await ler(m, m.cliente, al(m.lojaId), { fim: deslocarDiaDoPainel(DIA, 1) });
    expect(periodo.ok && periodo.painel).not.toHaveProperty('vendasPorFonte');
  });
  it('SUM numeric sai como texto exato acima de MAX_SAFE, para dinheiro e contagem', async () => {
    const m = await massa(); const massas = [m,
      await massaFinanceira(db, inventario, { cliente: m.cliente, lojaId: m.lojaId }),
      await massaFinanceira(db, inventario, { cliente: m.cliente, lojaId: m.lojaId })];
    for (const x of massas) await publicarFinanceiro(x, lider.posse, [bucketFinanceiro(35_000_000_000_000, Number.MAX_SAFE_INTEGER)]);
    const r = await ler(m);
    expect(r).toMatchObject({ painel: { resumo: { indicadores: { pedidos: d('27021597764222973'), gmv: d('10500000000001500'), gmvSemEntrega: d('10500000000000000') } } } });
    expect(() => JSON.stringify(r)).not.toThrow();
  });
  it('somente a última geração PUBLICADO entra, no-op não muda data e pendente não substitui', async () => {
    const m = await massa(); await publicarFinanceiro(m, lider.posse); await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(35)], { ciclo: '2026-10-21' });
    const antes = await ler(m);
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(35)], { ciclo: '2026-10-22' });
    expect(await ler(m)).toEqual(antes);
    await m.cliente.transacao(tx => criarPeriodoFechadoDeTeste(tx, { nome: 'QA período', inicio: '2026-10-01', fim: '2026-10-31' }));
    await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(90)], { ciclo: '2026-10-23' });
    expect(await ler(m)).toMatchObject({ painel: { resumo: { indicadores: { gmv: d('4000'), pedidos: d('3') } }, cobertura: { completa: true, dias: [{ fontes: [{ estado: 'publicado', revisaoPendente: true }] }] } } });
  });
  it('403 e desligamento preservam histórico; religação em outra loja marca ambiguidade sem vazar a loja', async () => {
    const m = await massa(); await publicarFinanceiro(m, lider.posse);
    await agendarJanela(m.cliente, { moduloId: m.moduloId, dia: DIA, tipo: 'REVISAO', ciclo: '2026-10-21', fuso: 'America/Sao_Paulo', unidade: 'REAL' });
    const repo = criarRepositorioAnalytics(m.cliente, lider.posse, () => true), t = await repo.adquirir(); if (!t) throw new Error('Sem tarefa.');
    await repo.falhar(t, { codigo: 'sem-permissao', http: 403 });
    expect(await ler(m)).toMatchObject({ painel: { resumo: { indicadores: { gmv: d('2499') } } } });
    await desligarConexao(m.cliente, m.conexaoId, inventario.autor);
    expect(await ler(m)).toMatchObject({ painel: { fontes: [{ ativa: false }], cobertura: { completa: true },
      vendasPorFonte: { [m.merchantId]: { concluidos: '3', gmvConcluido: '2499', cancelados: '0' } } } });
    const outra = await massaFinanceira(db, inventario, { cliente: m.cliente, merchantId: m.merchantId });
    const r = await ler(m); expect(r).toMatchObject({ painel: { cobertura: { completa: false, dias: [{ fontes: [{ estado: 'vinculo-ambiguo' }] }] } } });
    expect(JSON.stringify(r)).not.toContain(outra.lojaId); expect(JSON.stringify(r)).not.toContain(outra.conexaoId);
    expect(r.ok && r.painel?.vendasPorFonte).toEqual({});
  });
  it('status/canais/logística novos e nulos permanecem separados; taxa não os classifica', async () => {
    const m = await massa(); await publicarFinanceiro(m, lider.posse, [bucketFinanceiro(10, 2), bucketFinanceiro(5, 3, { orderStatus: 'NOVO', salesChannel: 'NOVO_CANAL', deliveredBy: null }), bucketFinanceiro(2, 1, { orderStatus: null, salesChannel: null })]);
    expect(await ler(m)).toMatchObject({ painel: { resumo: { indicadores: { pedidos: d('6'), concluidos: d('2'), taxaCancelamento: { motivo: 'status-nao-classificado' }, ticketConcluidos: { valor: { numerador: '1500', denominador: '2' } } },
      distribuicoes: { canal: { valor: expect.arrayContaining([{ valor: null, pedidos: '1' }, { valor: 'NOVO_CANAL', pedidos: '3' }]) }, pagamento: { motivo: 'contrato-indisponivel' } } } } });
  });
  it('TEST persistido permanece TEST; acesso não publica indicadores nem cria números de amostra', async () => {
    const m = await massaFinanceira(db, inventario, { ambiente: 'TEST' });
    await agendarJanela(m.cliente, { moduloId: m.moduloId, dia: DIA, tipo: 'ACESSO', ciclo: '2026-10-21', fuso: 'America/Sao_Paulo', unidade: 'REAL' });
    const repo = criarRepositorioAnalytics(m.cliente, lider.posse, () => true), t = await repo.adquirir(); if (!t) throw new Error('Sem tarefa.');
    await repo.salvarPagina(t, { pagina: 1, http: 200, requestId: 'qa-acesso', corpoOriginal: JSON.stringify({ orderStatus: { value: { CONCLUDED: 7 } } }) }); await repo.verificarAcesso(t);
    expect(await ler(m)).toMatchObject({ ambiente: 'TEST', painel: { resumo: { indicadores: { pedidos: { motivo: 'cobertura-parcial' } } } } });
    await publicarFinanceiro(m, lider.posse);
    expect(await ler(m)).toMatchObject({ ambiente: 'TEST', painel: { ambiente: 'TEST', resumo: { indicadores: { pedidos: d('3') } } } });
    expect(await lerPainelAnalytics(m.cliente, todas, { ...contexto(m), homologacaoDeIntegracao: false }, { lojaId: m.lojaId, inicio: DIA, fim: DIA })).toMatchObject({ motivo: 'contexto-invalido' });
  });
  it('nested inadequado recusa; RR+RO aceita e impede escrita acidental', async () => {
    const m = await massa(); await publicarFinanceiro(m, lider.posse);
    expect(await m.cliente.transacao(tx => ler(m, tx))).toMatchObject({ motivo: 'leitura-indisponivel' });
    expect(await m.cliente.transacao(tx => ler(m, tx), { repetivel: true, relatorio: {} })).toMatchObject({ ok: true });
    await expect(m.cliente.transacao(async tx => { await ler(m, tx); await tx.loja.update({ where: { id: m.lojaId }, data: { nome: 'não escrever' } }); }, { repetivel: true, relatorio: {} })).rejects.toThrow();
  });
  it('publicação em outra conexão entre metadados e soma não mistura as versões', async () => {
    const m = await massa(); await publicarFinanceiro(m, lider.posse); const antes = await ler(m);
    const outro = { ...m, cliente: doParceiro(m.cliente.parceiroId, concorrente) }; let mudou = false;
    const interrompido: ClienteDoParceiro = { ...m.cliente, transacao: (fn, opcoes) => m.cliente.transacao(tx => fn({ ...tx,
      sql: async <T>(partes: TemplateStringsArray, ...valores: unknown[]): Promise<T[]> => {
        const r = await tx.sql<T>(partes, ...valores);
        if (!mudou && partes.join('').includes('DISTINCT ON')) { mudou = true; await publicarFinanceiro(outro, lider.posse, [bucketFinanceiro(50)], { ciclo: '2026-10-21' }); }
        return r;
      },
    }), opcoes) };
    const durante = await ler(m, interrompido), depois = await ler(m);
    expect(mudou).toBe(true); expect(durante).toEqual(antes);
    expect(depois).toMatchObject({ painel: { resumo: { indicadores: { gmv: d('5500') } } } });
  });
});
