import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { ligarConexao, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { lerConsultaPeriodoReviewTest, solicitarConsultaPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';
import { processarUmaConsultaPeriodoReviewTest } from '@/lib/integracoes/ifood/worker-consulta-periodo-review-test';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE, dia = '2026-11-01', nome = 'QA de avaliações por período';
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) };
describe.skipIf(!url)('consulta de Avaliações TEST por período e loja', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appId: string, outroAppId: string;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use PostgreSQL de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    const criarApp = () => db.integracaoApp.create({
      data: {
        nome, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST',
        clientId: randomUUID(), modulos: ['MERCHANT', 'REVIEW'], nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', criadoPorNome: nome
      }
    });
    appId = (await criarApp()).id;
    outroAppId = (await criarApp()).id;
  });
  afterAll(async () => {
    if (!db) return;
    try {
      await limparParceiros(db, perfil, parceiros);
      if (appId) await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.deleteMany({ where: { id: { in: [appId, outroAppId] } } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); }
  });
  async function preparar() {
    const parceiro = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    parceiros.push(parceiro.id);
    const cliente = doParceiro(parceiro.id, db);
    const lojaId = (await cliente.loja.create({ data: { parceiroId: parceiro.id, nome, slug: randomUUID() } })).id;
    const merchantId = randomUUID();
    const conexao = await ligarConexao(cliente, { provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchantId, nomeExterno: nome, lojaId }, { nome });
    if (!conexao.ok) throw new Error('Conexão de teste não criada.');
    const modulo = await cliente.integracaoConexaoModulo.create({
      data: {
        parceiroId: parceiro.id, conexaoId: conexao.id, appId, modulo: 'REVIEW',
        estado: 'AUTORIZADO', criadoPorNome: nome
      }
    });
    await cliente.liberacaoDeModulo.create({ data: { parceiroId: parceiro.id, modulo: 'integracao', liberado: true, mudadoPorNome: nome } });
    const ctx = { cliente, parceiro, sessao: { userId: 'admin-sintetico', autorNome: nome }, alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    const entrada = { lojaId, de: dia, ate: dia, anterior: null };
    const solicitar = () => solicitarConsultaPeriodoReviewTest(ctx, entrada);
    const ler = async () => (await lerConsultaPeriodoReviewTest(ctx, lojaId))?.recibo;
    const chamadas: string[] = [];
    const gerar = async (notas: Array<number | null>, opcoes: {
      resumo?: number; falhaSegunda?: boolean; duplicar?: boolean; limitar?: 'oauth/token' | 'merchants' | 'reviews' | 'summary'; retryAfter?: string;
      divergir?: boolean; foraDoPeriodo?: boolean; semContagem?: boolean; duranteResumo?: () => Promise<void>; remote?: boolean; signal?: AbortSignal
    } = {}) => {
      const avaliacoes = notas.map(score => ({
        id: randomUUID(), merchantId, createdAt: dia + 'T18:00:00Z', score,
        replies: [], status: 'NOT_REPLIED', comment: 'conteudo-pessoal-ficticio'
      }));
      if (opcoes.duplicar && notas.length > 50) avaliacoes[50].id = avaliacoes[0].id;
      if (opcoes.divergir && avaliacoes.length) avaliacoes[0].merchantId = randomUUID();
      if (opcoes.foraDoPeriodo && avaliacoes.length) avaliacoes[0].createdAt = '2026-11-02T03:00:00Z';
      const transporte: Transporte = async req => {
        const endereco = new URL(req.url);
        const caminho = endereco.pathname;
        chamadas.push(caminho);
        const json = (corpo: unknown, status = 200) => ({ status, cabecalhos: {}, corpo: JSON.stringify(corpo) });
        if (opcoes.limitar && caminho.endsWith('/' + opcoes.limitar)) {
          const cabecalhos: Record<string, string> = {};
          if (opcoes.retryAfter !== undefined) cabecalhos['retry-after'] = opcoes.retryAfter;
          return { status: 429, cabecalhos, corpo: '{}' };
        }
        if (caminho.endsWith('/oauth/token')) return json({ accessToken: 'fixture-token', expiresIn: 3600 });
        expect(req.metodo).toBe('GET');
        if (caminho.endsWith('/merchants')) return json(opcoes.remote === false ? [] : [{ id: merchantId }]);
        if (caminho.endsWith('/reviews')) {
          expect(endereco.searchParams.get('pageSize')).toBe('50');
          expect(endereco.searchParams.get('addCount')).toBe('true');
          expect(endereco.searchParams.has('size')).toBe(false);
          expect(endereco.searchParams.get('dateFrom')).toBe(dia + 'T03:00:00.000Z');
          expect(endereco.searchParams.get('dateTo')).toBe('2026-11-02T02:59:59.999999999Z');
          const n = Number(endereco.searchParams.get('page')), inicio = (n - 1) * 50;
          if (opcoes.falhaSegunda && n === 2) return json({}, 503);
          return json({
            reviews: avaliacoes.slice(inicio, inicio + 50), page: inicio, size: 50,
            ...(!opcoes.semContagem && { total: avaliacoes.length, pageCount: Math.ceil(avaliacoes.length / 50) })
          });
        }
        expect(caminho.endsWith('/summary')).toBe(true);
        await opcoes.duranteResumo?.();
        return json({ merchantId, totalReviewsCount: 80, validReviewsCount: 75, score: 4.8 }, opcoes.resumo);
      };
      await processarUmaConsultaPeriodoReviewTest(parceiro.id, {
        env, transporte, armazem: armazemEmMemoria(),
        buscarApp: id => db.integracaoApp.findUnique({ where: { id } })
      }, db, opcoes.signal);
    };
    return { ctx, entrada, solicitar, ler, gerar, cliente, modulo, chamadas, lojaId };
  }

  it('deduplica formulários e workers; concilia duas páginas e separa o resumo de três meses', async () => {
    const q = await preparar();
    expect(await Promise.all([q.solicitar(), q.solicitar()])).toEqual([{ ok: true }, { ok: true }]);
    expect(await q.cliente.consultaPeriodoReviewTest.count()).toBe(1);
    const notas = [...Array<number>(49).fill(4), null, 1, 5];
    await Promise.all([q.gerar(notas), q.gerar(notas)]);
    const resultado = await q.ler();
    expect(resultado).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', paginas: 2, total: 52, distribuicao: [1, 0, 0, 49, 1], semNota: 1,
      totalResumo: 80, validasResumo: 75, notaResumo: 4.8, httpLista: 200, httpResumo: 200
    });
    expect(q.chamadas.filter(c => c.endsWith('/reviews'))).toHaveLength(2);
    expect(JSON.stringify(resultado)).not.toMatch(/conteudo-pessoal|merchantId|fixture-token/);
    expect(await q.solicitar()).toMatchObject({ ok: false });
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: resultado!.id })).toEqual({ ok: true });
  });
  it('distingue período completo vazio do resumo indisponível', async () => {
    const q = await preparar();
    await q.solicitar(); await q.gerar([], { resumo: 404 });
    expect(await q.ler()).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: 0, distribuicao: [0, 0, 0, 0, 0], semNota: 0,
      paginas: 1, httpLista: 200, httpResumo: 404, totalResumo: null, validasResumo: null, notaResumo: null
    });
  });
  it('um resumo 429 preserva as estrelas da lista e encerra a rede na resposta limitada', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([3, 4], { resumo: 429 });
    expect(await q.ler()).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'COMPLETA', httpResumo: 429, paginas: 1,
      total: 2, distribuicao: [0, 0, 1, 1, 0], notaResumo: null,
    });
    expect(q.chamadas.at(-1)).toMatch(/\/summary$/);
    expect(q.chamadas.filter(c => c.endsWith('/summary'))).toHaveLength(1);
  });
  it.each(['oauth/token', 'merchants', 'reviews', 'summary'] as const)('preserva o Retry-After de %s entre solicitações da loja', async limitar => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { limitar, retryAfter: '90' });
    const recibo = (await q.ler())!;
    expect(recibo.retomarEm!.getTime()).toBeGreaterThan(Date.now() + 70_000);
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.prazoAtivo).toEqual(recibo.retomarEm);
    const http = { merchants: recibo.httpMerchant, reviews: recibo.httpLista, summary: recibo.httpResumo };
    if (limitar === 'oauth/token') {
      expect(q.chamadas).toHaveLength(1);
      expect(recibo).toMatchObject({ motivo: expect.stringContaining('autenticação (HTTP 429)'), httpMerchant: null, httpLista: null });
    } else expect(http[limitar]).toBe(429);
    expect(q.chamadas.at(-1)).toMatch(new RegExp('/' + limitar + '$'));
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: recibo.id })).toMatchObject({ ok: false, mensagem: expect.stringContaining('prazo') });
    expect(await q.cliente.consultaPeriodoReviewTest.count()).toBe(1);
  });
  it('um limite sem prazo informado permite nova solicitação explícita após a conferência', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { limitar: 'reviews' });
    const recibo = (await q.ler())!;
    expect(recibo.retomarEm).toBeNull();
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: recibo.id })).toEqual({ ok: true });
  });
  it('não repete o token quando o iFood informa um prazo curto e libera a origem quando o prazo vence', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { limitar: 'oauth/token', retryAfter: '0' });
    const recibo = (await q.ler())!;
    expect(q.chamadas).toHaveLength(1);
    expect(recibo.retomarEm!.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.prazoAtivo).toBeNull();
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: recibo.id })).toEqual({ ok: true });
  });
  it.each(['parcial', 'id-repetido', 'outra-origem', 'nota-fora-da-escala', 'fora-do-periodo', 'sem-contagem'])('não publica números da consulta %s', async modo => {
    const q = await preparar();
    await q.solicitar(); await q.gerar(Array<number>(51).fill(modo === 'nota-fora-da-escala' ? 6 : 3),
      {
        falhaSegunda: modo === 'parcial', duplicar: modo === 'id-repetido', divergir: modo === 'outra-origem',
        foraDoPeriodo: modo === 'fora-do-periodo', semContagem: modo === 'sem-contagem'
      });
    expect(await q.ler()).toMatchObject({ estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', total: null, distribuicao: null, semNota: null });
    expect(q.chamadas.some(c => c.endsWith('/summary'))).toBe(false);
  });
  it('isola parceiro, loja e perfil; recusa período futuro e Merchant remoto sem a loja', async () => {
    const q = await preparar(), outra = await preparar();
    expect(await solicitarConsultaPeriodoReviewTest(outra.ctx, q.entrada)).toMatchObject({ ok: false });
    expect(await solicitarConsultaPeriodoReviewTest({ ...q.ctx, podeEscrever: false }, q.entrada)).toMatchObject({ ok: false });
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, ate: '2099-12-31' })).toMatchObject({ ok: false });
    await q.solicitar(); await q.gerar([5], { remote: false });
    expect(await q.ler()).toMatchObject({ estado: 'INDISPONIVEL', total: null, httpLista: null });
    expect(outra.chamadas).toEqual([]);
    expect(await outra.cliente.consultaPeriodoReviewTest.count()).toBe(0);
  });
  it('revogação entre o resumo oficial e a publicação descarta resultados da loja', async () => {
    const q = await preparar();
    expect(await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome)).toMatchObject({ ok: true });
    await q.solicitar();
    await q.gerar([5], {
      duranteResumo: async () => {
        expect(await mudarModulo(q.cliente, q.modulo.id, 'pausar', nome)).toMatchObject({ ok: true });
      }
    });
    expect(await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId)).toEqual({ origemDisponivel: false, recibo: null, prazoAtivo: null });
    expect(await q.cliente.consultaPeriodoReviewTest.findFirst()).toMatchObject({ estado: 'INDISPONIVEL', total: null, notaResumo: null });
  });
  it.each(['pausar', 'erro-permissao'] as const)('interrompe a consulta enfileirada quando a própria origem Merchant recebe %s', async acao => {
    const q = await preparar();
    expect(await q.solicitar()).toEqual({ ok: true });
    const merchant = await q.cliente.integracaoConexaoModulo.create({
      data: { parceiroId: q.ctx.parceiro.id, conexaoId: q.modulo.conexaoId, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome },
    });
    expect(await mudarModulo(q.cliente, merchant.id, 'ativar', nome)).toMatchObject({ ok: true });
    expect(await mudarModulo(q.cliente, merchant.id, acao, nome, { erro: 'Permissão de teste.' })).toMatchObject({ ok: true });
    expect(await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId)).toMatchObject({ origemDisponivel: false });
    await q.gerar([4]);
    expect(q.chamadas).toEqual([]);
    expect(await q.cliente.consultaPeriodoReviewTest.findFirst()).toMatchObject({ estado: 'INDISPONIVEL', httpMerchant: null });
    expect(await q.solicitar()).toMatchObject({ ok: false });
  });
  it('pausas Merchant de outra loja e de outro app na mesma conexão não bloqueiam a consulta', async () => {
    const q = await preparar();
    const outraLoja = await q.cliente.loja.create({ data: { parceiroId: q.ctx.parceiro.id, nome: 'Outra loja de avaliações', slug: randomUUID() } });
    const outraConexao = await ligarConexao(q.cliente, {
      provedor: 'IFOOD', ambiente: 'TEST', idExterno: randomUUID(), nomeExterno: nome, lojaId: outraLoja.id,
    }, { nome });
    if (!outraConexao.ok) throw new Error('A conexão de teste não foi criada.');
    for (const alvo of [{ conexaoId: outraConexao.id, appId }, { conexaoId: q.modulo.conexaoId, appId: outroAppId }]) {
      const merchant = await q.cliente.integracaoConexaoModulo.create({
        data: { ...alvo, parceiroId: q.ctx.parceiro.id, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome },
      });
      expect(await mudarModulo(q.cliente, merchant.id, 'ativar', nome)).toMatchObject({ ok: true });
      expect(await mudarModulo(q.cliente, merchant.id, 'pausar', nome)).toMatchObject({ ok: true });
    }
    expect(await q.solicitar()).toEqual({ ok: true });
    await q.gerar([4]);
    expect(await q.ler()).toMatchObject({ total: 1, estado: 'CONCLUIDA', httpMerchant: 200 });
  });
  it('observa o cancelamento que chega durante a conferência local antes da primeira chamada', async () => {
    const q = await preparar();
    await q.solicitar();
    let liberar!: () => void;
    let avisar!: (pid: number) => void;
    const liberada = new Promise<void>(resolve => { liberar = resolve; });
    const pronta = new Promise<number>(resolve => { avisar = resolve; });
    const trava = db.$transaction(async tx => {
      await tx.$executeRawUnsafe('LOCK TABLE "Loja" IN ACCESS EXCLUSIVE MODE');
      const [sessao] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
      avisar(sessao.pid);
      await liberada;
    }, { timeout: 10_000 });
    const pid = await pronta;
    const controle = new AbortController();
    const consulta = q.gerar([5], { signal: controle.signal });
    try {
      await vi.waitFor(async () => {
        const [espera] = await db.$queryRaw<Array<{ bloqueada: boolean }>>`SELECT EXISTS(
          SELECT FROM pg_stat_activity WHERE datname=current_database() AND ${pid}::int=ANY(pg_blocking_pids(pid))) AS bloqueada`;
        expect(espera.bloqueada).toBe(true);
      }, { timeout: 4000 });
      controle.abort();
    } finally {
      liberar();
      await Promise.all([trava, consulta]);
    }
    expect(q.chamadas).toEqual([]);
  });
});
