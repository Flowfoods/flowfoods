import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { ligarConexao, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { cadastrarPrimeiraPoliticaReviewTest } from '@/lib/integracoes/core/cadastro-politica-review-test';
import { lerConsultaPeriodoReviewTest, solicitarConsultaPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { abrirCasoReviewTest, aprovarRascunhoCasoReviewTest, lerCasoReviewTest, salvarRascunhoCasoReviewTest } from '@/lib/integracoes/core/caso-review-test';
import { lerHistoricoCasoReviewTest, listarHistoricoCasosReviewTest } from '@/lib/integracoes/core/historico-casos-review-test';
import { consultarReviewFila, gravarReviewFila, listarReviewFila } from '@/lib/integracoes/ifood/review-fila';
import { resolverReviewPolitica, versionarReviewPolitica } from '@/lib/integracoes/ifood/review-politica';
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
  async function preparar(banco = db) {
    const parceiro = await banco.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    parceiros.push(parceiro.id);
    const cliente = doParceiro(parceiro.id, banco);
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
      camposDoItem?: (indice: number) => Record<string, unknown>;
      paginaInformada?: (pagina: number) => number;
      respostaDaLista?: { status: number; corpo: string };
      dadosDoResumo?: { totalReviewsCount?: number; validReviewsCount?: number; score?: number };
    } = {}) => {
      const avaliacoes = notas.map((score, indice) => ({
        id: randomUUID(), merchantId, createdAt: dia + 'T18:00:00Z', score,
        replies: [], status: 'NOT_REPLIED', comment: 'conteudo-pessoal-ficticio', ...opcoes.camposDoItem?.(indice),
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
          if (opcoes.respostaDaLista) return { ...opcoes.respostaDaLista, cabecalhos: {} };
          if (opcoes.falhaSegunda && n === 2) return json({}, 503);
          return json({
            reviews: avaliacoes.slice(inicio, inicio + 50), page: opcoes.paginaInformada?.(n) ?? inicio, size: 50,
            ...(!opcoes.semContagem && { total: avaliacoes.length, pageCount: Math.ceil(avaliacoes.length / 50) })
          });
        }
        expect(caminho.endsWith('/summary')).toBe(true);
        await opcoes.duranteResumo?.();
        const dados = opcoes.dadosDoResumo ?? { totalReviewsCount: 80, validReviewsCount: 75, score: 4.8 };
        return json({ merchantId, ...dados }, opcoes.resumo);
      };
      await processarUmaConsultaPeriodoReviewTest(parceiro.id, {
        env, transporte, armazem: armazemEmMemoria(),
        buscarApp: id => banco.integracaoApp.findUnique({ where: { id } })
      }, banco, opcoes.signal);
    };
    return { ctx, entrada, solicitar, ler, gerar, cliente, modulo, chamadas, lojaId };
  }

  function dadosDaPolitica() {
    const dados = new FormData();
    for (const [campo, valor] of Object.entries({
      motivo: 'Primeiro cadastro', tom: 'Objetivo', assinatura: '', exemplos: '', restricoes: 'Sem nomes', limiteEditorial: '250',
    })) dados.set(campo, valor);
    return dados;
  }

  it('concorrência cria uma versão auditada, sem iniciar consulta ou enviar resposta', async () => {
    const q = await preparar();
    const cadastrar = () => cadastrarPrimeiraPoliticaReviewTest(q.ctx, q.lojaId, dadosDaPolitica());
    const resultados = await Promise.all([cadastrar(), cadastrar()]);
    expect(resultados.filter(r => r.ok)).toHaveLength(1);
    expect(await cadastrar()).toMatchObject({ ok: false });
    const politica = await resolverReviewPolitica(q.cliente, q.lojaId);
    expect(politica).toMatchObject({ origem: 'LOJA', capacidade: 'INATIVA', numero: 1, conteudo: { tom: 'Objetivo', limiteEditorial: 250 } });
    expect(await q.cliente.reviewPoliticaVersao.findMany({ where: { politicaId: politica!.politicaId } })).toMatchObject([
      { numero: 1, autorUserId: q.ctx.sessao.userId, autorNome: nome, motivo: 'Primeiro cadastro' },
    ]);
    expect(await q.cliente.historicoAlteracao.findMany({ where: { entidade: 'ReviewPolitica', entidadeId: politica!.politicaId } }))
      .toMatchObject([{ acao: 'VERSIONOU', depois: { capacidade: 'INATIVA', numero: 1, autorUserId: q.ctx.sessao.userId } }]);
    expect(await q.cliente.consultaPeriodoReviewTest.findMany({ where: { lojaId: q.lojaId } })).toHaveLength(0);
    expect(q.chamadas).toEqual([]);
  });

  it('não substitui a política herdada e mantém a demonstração em separado', async () => {
    const q = await preparar();
    const conteudo = { tom: 'Outra política', assinatura: '', exemplos: [], restricoes: [], limiteEditorial: 100 };
    const criar = { lojaId: q.lojaId, versaoEsperada: 0, motivo: nome, conteudo };
    const demo = await versionarReviewPolitica(q.cliente, q.ctx.sessao, criar, true);
    expect(await cadastrarPrimeiraPoliticaReviewTest(q.ctx, q.lojaId, dadosDaPolitica())).toEqual({ ok: true });
    expect((await resolverReviewPolitica(q.cliente, q.lojaId))?.conteudo.tom).toBe('Objetivo');
    expect(await q.cliente.reviewPoliticaVersao.findFirst({ where: { id: demo.versaoId } })).toMatchObject({ tom: 'Outra política' });
    const herda = await preparar();
    await versionarReviewPolitica(herda.cliente, herda.ctx.sessao, { ...criar, lojaId: null });
    expect(await cadastrarPrimeiraPoliticaReviewTest(herda.ctx, herda.lojaId, dadosDaPolitica())).toMatchObject({ ok: false });
    expect(await resolverReviewPolitica(herda.cliente, herda.lojaId)).toMatchObject({ origem: 'PARCEIRO', numero: 1, conteudo });
  });

  it('revalida parceiro, autoria, escrita e origem da loja no envio do formulário', async () => {
    const q = await preparar(), outra = await preparar();
    for (const ctx of [
      { ...q.ctx, podeEscrever: false }, { ...q.ctx, bloqueio: 'Bloqueado' },
      { ...q.ctx, parceiro: { ...q.ctx.parceiro, homologacaoDeIntegracao: false } },
      { ...q.ctx, sessao: { ...q.ctx.sessao, userId: '' } }, { ...q.ctx, parceiro: outra.ctx.parceiro },
    ]) expect(await cadastrarPrimeiraPoliticaReviewTest(ctx, q.lojaId, dadosDaPolitica())).toMatchObject({ ok: false });
    expect(await cadastrarPrimeiraPoliticaReviewTest(q.ctx, outra.lojaId, dadosDaPolitica())).toMatchObject({ ok: false });
    expect(await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome)).toMatchObject({ ok: true });
    expect(await mudarModulo(q.cliente, q.modulo.id, 'pausar', nome)).toMatchObject({ ok: true });
    expect(await cadastrarPrimeiraPoliticaReviewTest(q.ctx, q.lojaId, dadosDaPolitica())).toMatchObject({ ok: false });
    expect(await resolverReviewPolitica(q.cliente, q.lojaId)).toBeNull();
    expect(await resolverReviewPolitica(outra.cliente, outra.lojaId)).toBeNull();
  });


  it.each(['America/Sao_Paulo', 'Asia/Tokyo'])('o fuso da sessão %s não muda a hora do pedido nem a reserva de cinco minutos', async fuso => {
    const local = new URL(url!);
    local.searchParams.set('options', [local.searchParams.get('options'), '-c TimeZone=' + fuso].filter(Boolean).join(' '));
    const banco = new PrismaClient({ datasources: { db: { url: local.toString() } } });
    try {
      const [sessao] = await banco.$queryRaw<Array<{ fuso: string }>>`SELECT current_setting('TimeZone') AS fuso`;
      expect(sessao.fuso).toBe(fuso);
      const q = await preparar(banco);
      const inicio = Date.now();
      expect(await q.solicitar()).toEqual({ ok: true });
      let prazo = 0;
      await q.gerar([4], { duranteResumo: async () => {
        const consulta = await q.cliente.consultaPeriodoReviewTest.findFirst({ where: { estado: 'EM_EXECUCAO' } });
        prazo = consulta?.expiraEm?.getTime() ?? 0;
      } });
      const recibo = (await q.ler())!;
      expect(recibo.estado).toBe('CONCLUIDA');
      expect(Math.abs(recibo.solicitadoEm.getTime() - inicio)).toBeLessThan(30_000);
      expect(Math.abs(prazo - inicio - 300_000)).toBeLessThan(30_000);

      // Uma reserva de fato vencida falha sem outra chamada, mesmo fora de UTC.
      const expirada = await preparar(banco);
      expect(await expirada.solicitar()).toEqual({ ok: true });
      const { id } = (await expirada.ler())!;
      await expirada.cliente.consultaPeriodoReviewTest.update({ where: { id }, data: {
        estado: 'EM_EXECUCAO', posse: randomUUID(), expiraEm: new Date(Date.now() - 60_000),
      } });
      await expirada.gerar([4]);
      const fim = (await expirada.ler())!;
      expect(fim.estado).toBe('FALHA');
      expect(Math.abs(fim.concluidoEm!.getTime() - Date.now())).toBeLessThan(30_000);
      expect(expirada.chamadas).toHaveLength(0);
    } finally { await banco.$disconnect(); }
  });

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
  it('consulta só origem, versão e limite da política oficial antes da primeira avaliação', async () => {
    const q = await preparar();
    const ler = () => lerConsultaPeriodoReviewTest({ ...q.ctx, podeEscrever: false }, q.lojaId);
    const conteudo = { tom: 'Tom interno', assinatura: 'Assinatura interna', exemplos: ['Exemplo interno'], restricoes: ['Regra interna'], limiteEditorial: 250 };
    const gravar = (lojaId: string | null, versaoEsperada: number, limiteEditorial: number, demonstracao = false) =>
      versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId, versaoEsperada, motivo: nome, conteudo: { ...conteudo, limiteEditorial } }, demonstracao);
    await gravar(q.lojaId, 0, 500, true);
    expect(await ler()).toMatchObject({ origemDisponivel: true, recibo: null, politicaOficial: { estado: 'AUSENTE' } });
    await gravar(null, 0, 250);
    expect((await ler())?.politicaOficial).toEqual({ estado: 'CONFIGURADA', origem: 'PARCEIRO', numero: 1, limiteEditorial: 250 });
    const outraLoja = await q.cliente.loja.create({ data: { parceiroId: q.ctx.parceiro.id, nome: 'Outra loja de política', slug: randomUUID() } });
    await gravar(outraLoja.id, 0, 80);
    expect((await ler())?.politicaOficial).toEqual({ estado: 'CONFIGURADA', origem: 'PARCEIRO', numero: 1, limiteEditorial: 250 });
    await gravar(q.lojaId, 0, 125);
    await gravar(q.lojaId, 1, 150);
    const configurada = { estado: 'CONFIGURADA', origem: 'LOJA', numero: 2, limiteEditorial: 150 };
    expect((await ler())?.politicaOficial).toEqual(configurada);
    expect(q.chamadas).toEqual([]);
    expect(await q.solicitar()).toEqual({ ok: true });
    await q.gerar([]);
    const chamadas = q.chamadas.length;
    const painel = await ler();
    expect(painel?.politicaOficial).toEqual(configurada);
    expect(painel?.recibo).toMatchObject({ total: 0, cobertura: 'COMPLETA' });
    expect(q.chamadas).toHaveLength(chamadas);
    expect(await q.cliente.consultaPeriodoReviewTest.count()).toBe(1);
    expect(await q.cliente.casoReview.count()).toBe(0);
    expect(await q.cliente.reviewSugestao.count()).toBe(0);
  });
  it('oculta a política oficial ao perder a origem ou mudar de parceiro e contexto', async () => {
    const q = await preparar(), outro = await preparar();
    await versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId: null, versaoEsperada: 0, motivo: nome,
      conteudo: { tom: 'Interno', assinatura: '', exemplos: [], restricoes: [], limiteEditorial: 271 } });
    const inacessivel = { estado: 'ORIGEM_INDISPONIVEL' };
    expect((await lerConsultaPeriodoReviewTest(outro.ctx, q.lojaId))?.politicaOficial).toEqual(inacessivel);
    expect((await lerConsultaPeriodoReviewTest(outro.ctx, outro.lojaId))?.politicaOficial).toEqual({ estado: 'AUSENTE' });
    const foraDaHomologacao = { ...q.ctx, parceiro: { ...q.ctx.parceiro, homologacaoDeIntegracao: false } };
    expect(await lerConsultaPeriodoReviewTest(foraDaHomologacao, q.lojaId)).toBeNull();
    expect(await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome)).toMatchObject({ ok: true });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.politicaOficial).toEqual({
      estado: 'CONFIGURADA', origem: 'PARCEIRO', numero: 1, limiteEditorial: 271,
    });
    expect(await mudarModulo(q.cliente, q.modulo.id, 'pausar', nome)).toMatchObject({ ok: true });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.politicaOficial).toEqual(inacessivel);
    expect(q.chamadas).toEqual([]);
  });
  it('abre os exemplos por intenção humana, com um caso e política exclusivos por loja', async () => {
    const q = await preparar(), outra = await preparar();
    const alvo = { lojaId: q.lojaId, exemplo: 1 } as const, segundo = { ...alvo, exemplo: 2 } as const;
    expect(await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome)).toMatchObject({ ok: true });
    expect(await mudarModulo(q.cliente, q.modulo.id, 'pausar', nome)).toMatchObject({ ok: true });
    expect(await lerCasoReviewTest(q.ctx, alvo)).toMatchObject({ origem: 'DEMONSTRACAO', caso: null, politica: { numero: 1 } });
    expect(await q.cliente.reviewPolitica.count()).toBe(0);
    expect(await Promise.all([abrirCasoReviewTest(q.ctx, alvo), abrirCasoReviewTest(q.ctx, alvo)])).toEqual([{ ok: true }, { ok: true }]);
    const primeiro = (await lerCasoReviewTest(q.ctx, alvo))!.caso!;
    expect(primeiro).toMatchObject({ responsavel: nome, estado: 'NOVO', rascunho: { estado: 'RASCUNHO', revisao: 1 } });
    expect(await abrirCasoReviewTest(q.ctx, segundo)).toEqual({ ok: true });
    expect((await lerCasoReviewTest(q.ctx, segundo))!.caso!.id).not.toBe(primeiro.id);
    expect(await q.cliente.casoReview.count()).toBe(2);
    expect(await q.cliente.reviewSugestaoRevisao.count()).toBe(2);
    expect(await q.cliente.reviewPolitica.count()).toBe(1);
    expect(await resolverReviewPolitica(q.cliente, q.lojaId)).toBeNull();
    expect(await q.cliente.consultaPeriodoReviewTest.count()).toBe(0);
    expect((await listarReviewFila(q.cliente, { lojaId: q.lojaId, limite: 10 })).itens).toEqual([]);
    expect(await lerCasoReviewTest(outra.ctx, alvo)).toBeNull();
    expect(await abrirCasoReviewTest({ ...q.ctx, podeEscrever: false }, alvo)).toMatchObject({ ok: false });
    expect(await salvarRascunhoCasoReviewTest(q.ctx, alvo, { revisao: 1, texto: 'Resposta preparada pela equipe.' })).toEqual({ ok: true });
    expect(await aprovarRascunhoCasoReviewTest(q.ctx, alvo, { revisao: 1 })).toMatchObject({ ok: false });
    const revisor = { ...q.ctx, sessao: { userId: 'revisor-qa', autorNome: 'Pessoa revisora' } };
    expect(await aprovarRascunhoCasoReviewTest(revisor, alvo, { revisao: 2 })).toEqual({ ok: true });
    expect(await lerCasoReviewTest(q.ctx, alvo)).toMatchObject({ caso: { estado: 'NOVO', rascunho: {
      estado: 'APROVADA', revisao: 2, editadoPor: nome, revisadoPor: 'Pessoa revisora',
    } } });
    expect(await salvarRascunhoCasoReviewTest(q.ctx, alvo, { revisao: 2, texto: 'Revisão posterior.' })).toEqual({ ok: true });
    expect(await lerCasoReviewTest(q.ctx, alvo)).toMatchObject({ caso: { rascunho: { revisao: 3, estado: 'RASCUNHO', revisadoPor: null } } });
  });
  it('abre um caso para um GUID do contrato Review e preserva o vínculo após nova consulta com a origem autorizada', async () => {
    const q = await preparar(), outra = await preparar();
    const idExterno = '12345678-1234-1234-1234-123456789abc';
    const fixa = () => ({ id: idExterno.toUpperCase() });
    await q.solicitar(); await q.gerar([4], { camposDoItem: fixa });
    const a = { lojaId: q.lojaId, recibo: (await q.ler())!.id, item: 1 };
    expect(await lerCasoReviewTest(q.ctx, a)).toMatchObject({ origem: 'IFOOD_TEST', avaliacao: { nota: 4 }, caso: null, politica: null });
    expect(await abrirCasoReviewTest(q.ctx, a)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/política editorial/) });
    expect(await q.cliente.casoReview.count()).toBe(0);
    await abrirCasoReviewTest(q.ctx, { lojaId: q.lojaId, exemplo: 1 });
    expect(await abrirCasoReviewTest(q.ctx, a)).toMatchObject({ ok: false });
    await versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId: null, versaoEsperada: 0, motivo: 'Teste de política',
      conteudo: { tom: 'Atencioso', assinatura: 'Equipe', exemplos: [], restricoes: [], limiteEditorial: 100 } });
    expect(await Promise.all([abrirCasoReviewTest(q.ctx, a), abrirCasoReviewTest(q.ctx, a)])).toEqual([{ ok: true }, { ok: true }]);
    expect(await salvarRascunhoCasoReviewTest(q.ctx, a, { revisao: 1, texto: 'Resposta editada individualmente.' })).toEqual({ ok: true });
    const caso = (await lerCasoReviewTest(q.ctx, a))!.caso!;
    expect(await lerCasoReviewTest(outra.ctx, { ...a, lojaId: outra.lojaId })).toBeNull();
    expect(await lerCasoReviewTest(q.ctx, { ...a, item: 2 })).toBeNull();
    expect(JSON.stringify(await lerCasoReviewTest(q.ctx, a))).not.toContain(idExterno);
    await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: a.recibo });
    expect(await lerCasoReviewTest(q.ctx, a)).toBeNull();
    await q.gerar([4], { camposDoItem: fixa });
    const b = { ...a, recibo: (await q.ler())!.id };
    expect(b.recibo).not.toBe(a.recibo);
    expect(await abrirCasoReviewTest(q.ctx, b)).toEqual({ ok: true });
    expect(await lerCasoReviewTest(q.ctx, b)).toMatchObject({ caso: { id: caso.id, rascunho: { revisao: 2, texto: 'Resposta editada individualmente.' } } });
    expect(await q.cliente.casoReview.count({ where: { origem: 'IFOOD_TEST' } })).toBe(1);
    expect(await q.cliente.reviewSugestao.count({ where: { origem: 'IFOOD_TEST' } })).toBe(1);
    expect(await q.cliente.casoReview.findFirst({ where: { origem: 'IFOOD_TEST' } })).toMatchObject({ reciboId: a.recibo, avaliacaoRef: idExterno, id: caso.id });
    expect(await aprovarRascunhoCasoReviewTest(q.ctx, b, { revisao: 2 })).toEqual({ ok: true });
    await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: b.recibo });
    await q.gerar([2], { camposDoItem: fixa });
    const c = { ...b, recibo: (await q.ler())!.id };
    expect(await lerCasoReviewTest(q.ctx, c)).toMatchObject({ avaliacao: { nota: 2 }, caso: {
      id: caso.id, rascunho: { estado: 'APROVADA', revisao: 2, fatosAtuais: false },
    } });
    expect(await aprovarRascunhoCasoReviewTest(q.ctx, c, { revisao: 2 })).toMatchObject({ ok: false, mensagem: expect.stringMatching(/fatos da avaliação mudaram/) });
    expect(await salvarRascunhoCasoReviewTest(q.ctx, c, { revisao: 2, texto: 'Resposta editada individualmente.' })).toEqual({ ok: true });
    expect(await lerCasoReviewTest(q.ctx, c)).toMatchObject({ caso: { rascunho: { estado: 'RASCUNHO', revisao: 3, fatosAtuais: true } } });
    await versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId: null, versaoEsperada: 1, motivo: 'Segunda política',
      conteudo: { tom: 'Claro', assinatura: 'Loja', exemplos: [], restricoes: ['Sem promessas'], limiteEditorial: 8 } });
    expect(await lerCasoReviewTest(q.ctx, c)).toMatchObject({ politica: { numero: 2, restricoes: ['Sem promessas'] },
      caso: { rascunho: { politica: { numero: 1, limiteEditorial: 100, restricoes: [] } } } });
    expect((await listarReviewFila(q.cliente, { lojaId: q.lojaId, limite: 10 })).itens).toEqual([]);
    expect(await consultarReviewFila(q.cliente, { lojaId: q.lojaId, avaliacaoLocalId: caso.id })).toBeNull();
    const legado = await gravarReviewFila(q.cliente, q.ctx.sessao, {
      lojaId: q.lojaId, avaliacaoLocalId: 'exemplo-legado', revisaoEsperada: 0, fatos: { versao: 'v1', comentario: '' },
      texto: 'Preparação na fila de demonstração original.', visibilidade: 'PRIVADA', motivo: 'Teste de compatibilidade',
    });
    expect(legado).toMatchObject({ origem: 'LOCAL_SIMULATION', revisoes: [{ politicaSnapshot: { origem: 'PARCEIRO' } }] });
    expect((await listarReviewFila(q.cliente, { lojaId: q.lojaId, limite: 10 })).itens.map(i => i.avaliacaoLocalId)).toEqual(['exemplo-legado']);
    expect(await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome)).toMatchObject({ ok: true });
    expect(await mudarModulo(q.cliente, q.modulo.id, 'pausar', nome)).toMatchObject({ ok: true });
    expect(await lerCasoReviewTest(q.ctx, c)).toBeNull();
    expect(await aprovarRascunhoCasoReviewTest(q.ctx, c, { revisao: 3 })).toMatchObject({ ok: false });
  });
  const paginaVazia = { page: 1, size: 10, total: 0, pageCount: 0, reviews: [] };
  it('confere a página vazia numerada em 1 e mantém independente o resumo 404', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([], { resumo: 404, respostaDaLista: {
      status: 200, corpo: JSON.stringify(paginaVazia)
    } });
    expect(await q.ler()).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: 0, distribuicao: [0, 0, 0, 0, 0], semNota: 0,
      paginas: 1, httpLista: 200, httpResumo: 404, totalResumo: null, validasResumo: null, notaResumo: null
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toMatchObject({ itens: [], total: 0, paginas: 0, pagina: 1 });
  });
  it.each([
    { campo: 'success', valor: false },
    { campo: 'errors', valor: [{ message: 'erro-ficticio-restrito' }] },
    { campo: 'merchantId', valor: randomUUID() },
  ])('recusa a lista HTTP 200 com total zero e $campo divergente', async ({ campo, valor }) => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([], { respostaDaLista: { status: 200, corpo: JSON.stringify({ ...paginaVazia, [campo]: valor }) } });
    const leitura = await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId);
    expect(leitura?.recibo).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', total: null, distribuicao: null, semNota: null,
      paginas: 0, httpLista: 200, httpResumo: null,
    });
    expect(leitura?.caixa).toBeNull();
    expect(JSON.stringify(leitura)).not.toContain('erro-ficticio-restrito');
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
  });

  it.each([
    { totalReviewsCount: 1, validReviewsCount: 2 },
    { validReviewsCount: 0, score: 5 },
    { totalReviewsCount: 0, score: 5 },
  ])('preserva a lista e descarta as métricas de um resumo contraditório (%j)', async dadosDoResumo => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { dadosDoResumo });
    expect(await q.ler()).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'COMPLETA', total: 1, distribuicao: [0, 0, 0, 0, 1],
      httpLista: 200, httpResumo: 200, totalResumo: null, validasResumo: null, notaResumo: null,
    });
  });

  it('descarta a contagem e a caixa se um item da segunda página sinalizar erro', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar(Array(51).fill(5), {
      camposDoItem: i => i === 50 ? { errors: [{ message: 'falha-restrita-da-avaliacao' }] } : {},
    });
    const leitura = await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId);
    expect(leitura?.recibo).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', total: null, distribuicao: null, semNota: null,
      paginas: 1, httpLista: 200, httpResumo: null,
    });
    expect(leitura?.caixa).toBeNull();
    const salvo = await q.cliente.consultaPeriodoReviewTest.findFirstOrThrow();
    expect(salvo.itensCaixa).toBeNull();
    expect(JSON.stringify(salvo)).not.toContain('falha-restrita-da-avaliacao');
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
  });

  it('preserva uma avaliação publicada de cinco estrelas quando o resumo retorna 404', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { resumo: 404, camposDoItem: () => ({ status: 'PUBLISHED' }) });
    const leitura = await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId);
    expect(leitura?.recibo).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: 1, distribuicao: [0, 0, 0, 0, 1], semNota: 0,
      paginas: 1, httpLista: 200, httpResumo: 404, totalResumo: null, validasResumo: null, notaResumo: null,
    });
    expect(leitura?.caixa?.itens).toMatchObject([{ nota: 5, status: 'PUBLISHED' }]);
    expect(JSON.stringify(leitura)).not.toMatch(/avaliacaoId|merchantId|conteudo-pessoal/);
  });

  it('mantém texto, política e aprovação de cada revisão vinculados ao seu caso', async () => {
    const q = await preparar();
    const a = { lojaId: q.lojaId, exemplo: 1 as const }, b = { ...a, exemplo: 2 as const };
    await abrirCasoReviewTest(q.ctx, a);
    await abrirCasoReviewTest(q.ctx, b);
    const idA = (await lerCasoReviewTest(q.ctx, a))!.caso!.id;
    const idB = (await lerCasoReviewTest(q.ctx, b))!.caso!.id;
    const aprovador = { ...q.ctx, sessao: { userId: 'revisor-qa', autorNome: 'Revisor do exemplo A' } };
    expect(await aprovarRascunhoCasoReviewTest(aprovador, a, { revisao: 1 })).toEqual({ ok: true });
    await versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId: q.lojaId, versaoEsperada: 1,
      motivo: 'Atualizar política dos exemplos', conteudo: {
        tom: 'Cordial', assinatura: 'Loja teste', exemplos: [], restricoes: ['Sem promessas'], limiteEditorial: 200,
      } }, true);
    expect(await salvarRascunhoCasoReviewTest(q.ctx, a, { revisao: 1, texto: 'Resposta exclusiva de A.' })).toEqual({ ok: true });
    const ler = (id: string) => lerHistoricoCasoReviewTest({ ...q.ctx, podeEscrever: false }, q.lojaId, id, {});
    expect((await lerHistoricoCasoReviewTest(q.ctx, q.lojaId, idA))?.versoes).toBeNull();
    expect(await ler(idA)).toMatchObject({ rascunho: { estado: 'RASCUNHO' }, versoes: { proximaAntesDe: null, itens: [
      { revisao: 2, texto: 'Resposta exclusiva de A.', editadoPor: nome, criadoEm: expect.any(Date), aprovacao: null,
        politica: { numero: 2, restricoes: ['Sem promessas'] } },
      { revisao: 1, texto: 'Agradecemos pela sua avaliação de 2 estrelas.', editadoPor: nome, criadoEm: expect.any(Date),
        aprovacao: { revisadoPor: 'Revisor do exemplo A', aprovadaEm: expect.any(Date) },
        politica: { numero: 1, restricoes: ['Não inventar fatos sobre a compra nem prometer benefícios.'] } },
    ] } });
    expect((await ler(idB))?.versoes?.itens).toMatchObject([
      { revisao: 1, texto: 'Agradecemos pela sua avaliação de 5 estrelas.', politica: { numero: 1 }, aprovacao: null },
    ]);
    const recarregado = await ler(idA);
    expect(recarregado?.versoes?.itens).toHaveLength(2);
    expect(JSON.stringify(recarregado?.versoes)).not.toMatch(/editorUserId|fatosComentario|sugestaoId|aprovadorUserId|fatosVersao/);
    expect(await q.cliente.reviewSugestaoRevisao.count()).toBe(3);
    expect(q.chamadas).toHaveLength(0);
  });
  it('pagina as versões de um caso sem repetir números quando uma edição chega entre as leituras', async () => {
    const q = await preparar(), alvo = { lojaId: q.lojaId, exemplo: 1 as const };
    await abrirCasoReviewTest(q.ctx, alvo);
    const id = (await lerCasoReviewTest(q.ctx, alvo))!.caso!.id;
    const salvar = (revisao: number) => salvarRascunhoCasoReviewTest(q.ctx, alvo, { revisao, texto: `Texto da versão ${revisao + 1}.` });
    for (let versao = 1; versao < 12; versao++) expect(await salvar(versao)).toEqual({ ok: true });
    const ler = async (antesDe?: number) => (await lerHistoricoCasoReviewTest(q.ctx, q.lojaId, id, { antesDe }))?.versoes;
    const primeira = await ler();
    expect(primeira?.itens.map(v => v.revisao)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(primeira?.proximaAntesDe).toBe(3);
    expect(await salvar(12)).toEqual({ ok: true });
    const segunda = await ler(primeira!.proximaAntesDe!);
    expect(segunda?.itens.map(v => v.revisao)).toEqual([2, 1]);
    expect(segunda?.proximaAntesDe).toBeNull();
    for (const invalido of [0, 1, 1.5, 14, 2 ** 31]) expect(await ler(invalido)).toBeUndefined();
  });
  it('reabre o histórico por caso mesmo fora da caixa atual; mantém a origem, política e rascunho sem escrita ou transporte', async () => {
    const q = await preparar(), vizinho = await preparar();
    const demo = { lojaId: q.lojaId, exemplo: 1 as const }, idOficial = randomUUID();
    await abrirCasoReviewTest(q.ctx, demo);
    await versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId: null, versaoEsperada: 0, motivo: 'Política de teste',
      conteudo: { tom: 'Cordial', assinatura: 'Equipe', exemplos: [], restricoes: ['Sem promessas'], limiteEditorial: 100 } });
    await q.solicitar(); await q.gerar([2], { camposDoItem: () => ({ id: idOficial }) });
    const inicio = { lojaId: q.lojaId, recibo: (await q.ler())!.id, item: 1 };
    await abrirCasoReviewTest(q.ctx, inicio);
    await salvarRascunhoCasoReviewTest(q.ctx, inicio, { revisao: 1, texto: 'Resposta mantida no ERP.' });
    const id = (await lerCasoReviewTest(q.ctx, inicio))!.caso!.id;
    const ler = () => lerHistoricoCasoReviewTest(q.ctx, q.lojaId, id, {});
    const historico = await listarHistoricoCasosReviewTest(q.ctx, q.lojaId);
    expect(historico).toMatchObject({ lojaNome: nome, proximo: null, itens: [
      { id, origem: 'IFOOD_TEST', exemplo: null, estadoRascunho: 'RASCUNHO', revisao: 2 }, { origem: 'DEMONSTRACAO', exemplo: 1 },
    ] });
    const demonstra = await lerHistoricoCasoReviewTest(q.ctx, q.lojaId, historico!.itens[1].id);
    expect(demonstra).toMatchObject({ exemplo: 1, avaliacao: { nota: 2 }, reciboDaAbertura: null, alvoAtual: demo });
    expect(await ler()).toMatchObject({ id, alvoAtual: inicio, reciboDaAbertura: { de: dia, ate: dia, concluidoEm: expect.any(Date) } });
    await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: inicio.recibo });
    expect(await ler()).toMatchObject({ id, alvoAtual: null });
    await q.gerar([]);
    const lidoDoBanco = q.chamadas.length;
    const antigo = await ler();
    expect(antigo).toMatchObject({ id, avaliacao: { nota: 2 }, alvoAtual: null,
      rascunho: { texto: 'Resposta mantida no ERP.', revisao: 2, estado: 'RASCUNHO', politica: { numero: 1, restricoes: ['Sem promessas'] } } });
    expect(antigo?.versoes?.itens.map(v => v.revisao)).toEqual([2, 1]);
    expect(antigo?.rascunho).not.toHaveProperty('fatosAtuais');
    expect(JSON.stringify([historico, antigo])).not.toContain(idOficial);
    expect(q.chamadas).toHaveLength(lidoDoBanco);
    expect(await q.cliente.casoReview.count()).toBe(2);
    expect(await q.cliente.reviewSugestaoRevisao.count()).toBe(3);
    expect(await lerHistoricoCasoReviewTest(vizinho.ctx, vizinho.lojaId, id, {})).toBeNull();
    expect(await listarHistoricoCasosReviewTest(vizinho.ctx, vizinho.lojaId, id)).toBeNull();
    expect(await lerHistoricoCasoReviewTest(q.ctx, vizinho.lojaId, id, {})).toBeNull();
    await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: (await q.ler())!.id });
    await q.gerar([4, 5], { camposDoItem: i => i === 0 ? {} : { id: idOficial } });
    const detalhe = await ler();
    expect(detalhe?.alvoAtual).toMatchObject({ lojaId: q.lojaId, recibo: (await q.ler())!.id });
    expect(detalhe?.avaliacao.nota).toBe(2);
    expect(await lerCasoReviewTest(q.ctx, detalhe!.alvoAtual!)).toMatchObject({ caso: { id, rascunho: { fatosAtuais: false } }, avaliacao: { nota: 5 } });
    await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome);
    await mudarModulo(q.cliente, q.modulo.id, 'pausar', nome);
    expect(await ler()).toBeNull();
    expect((await listarHistoricoCasosReviewTest(q.ctx, q.lojaId))?.itens.map(c => c.exemplo)).toEqual([1]);
    expect(await listarHistoricoCasosReviewTest(q.ctx, q.lojaId, id)).toBeNull();
  });
  it('pagina apenas casos criados em ordem estável e evita repetir itens se outra abertura chegar entre páginas', async () => {
    const q = await preparar();
    await versionarReviewPolitica(q.cliente, q.ctx.sessao, { lojaId: null, versaoEsperada: 0, motivo: 'Política de teste',
      conteudo: { tom: 'Cordial', assinatura: '', exemplos: [], restricoes: [], limiteEditorial: 100 } });
    await q.solicitar(); await q.gerar(Array<number>(22).fill(5));
    const recibo = (await q.ler())!.id;
    for (let item = 1; item <= 21; item++) await abrirCasoReviewTest(q.ctx, { lojaId: q.lojaId, recibo, item });
    const primeira = await listarHistoricoCasosReviewTest(q.ctx, q.lojaId);
    expect(primeira!.itens).toHaveLength(20);
    expect(primeira!.proximo).toEqual(primeira!.itens.at(-1)!.id);
    await abrirCasoReviewTest(q.ctx, { lojaId: q.lojaId, recibo, item: 22 });
    const segunda = await listarHistoricoCasosReviewTest(q.ctx, q.lojaId, primeira!.proximo!);
    expect(segunda).toMatchObject({ proximo: null }); expect(segunda!.itens).toHaveLength(1);
    expect(primeira!.itens.map(c => c.id)).not.toContain(segunda!.itens[0].id);
    expect(await listarHistoricoCasosReviewTest(q.ctx, q.lojaId, '')).toBeNull();
  });
  it('confere duas páginas numeradas e publica todas as avaliações uma única vez', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([...Array<number>(50).fill(4), 5], { paginaInformada: n => n });
    expect(await q.ler()).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: 51, paginas: 2, distribuicao: [0, 0, 0, 50, 1]
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa?.total).toBe(51);
    expect(q.chamadas.filter(c => c.endsWith('/reviews'))).toHaveLength(2);
  });
  it('interrompe a listagem se o formato mudar e registra apenas as páginas confirmadas', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar(Array<number>(51).fill(4), { paginaInformada: n => n === 1 ? 1 : 50 });
    expect(await q.ler()).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', total: null, paginas: 1, httpLista: 200, httpResumo: null,
      motivo: 'A numeração retornada não corresponde à sequência solicitada.'
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
  });
  it.each([
    { status: 200, corpo: '{"page":1,"size":10,"reviews":[]}', motivo: /não informou o total/ },
    { status: 200, corpo: '{}', motivo: /fora do formato esperado/ },
    { status: 200, corpo: 'corpo-ficticio-invalido', motivo: /corpo da listagem não pôde ser interpretado/ },
    { status: 400, corpo: '{}', motivo: /não confirmou a listagem/ },
  ])('guarda o HTTP $status e a causa de uma lista sem cobertura ($motivo)', async ({ status, corpo, motivo }) => {
    const q = await preparar();
    await q.solicitar(); await q.gerar([], { respostaDaLista: { status, corpo } });
    expect(await q.ler()).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', total: null, paginas: 0, httpLista: status, httpResumo: null, motivo: expect.stringMatching(motivo),
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
  });
  it.each(['lista', 'resumo'])('preserva somente o HTTP quando a autorização falha em %s', async etapa => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], etapa === 'lista' ? { respostaDaLista: { status: 403, corpo: '{}' } } : { resumo: 403 });
    expect(await q.ler()).toMatchObject({
      estado: 'INDISPONIVEL', cobertura: null, total: null, paginas: 0, semNota: null, distribuicao: null,
      httpMerchant: 200, httpLista: etapa === 'lista' ? 403 : 200, httpResumo: etapa === 'lista' ? null : 403,
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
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
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa?.itens).toHaveLength(2);
  });
  it('mantém a identidade no servidor e pagina somente a projeção estável do recibo da loja', async () => {
    const q = await preparar(), outro = await preparar();
    const id = (i: number) => '10000000-1000-4000-9000-' + String(i).padStart(12, '0');
    const notas = Array.from({ length: 22 }, (_, i) => i === 21 ? null : (i % 5) + 1);
    const camposDoItem = (i: number) => ({
      id: id(i), orderId: randomUUID(), customer: { name: 'texto-ficticio-restrito' },
      createdAt: dia + (i >= 20 ? 'T15:00:00.000000003-03:00' : 'T18:00:00.000000002Z'),
      status: i === 21 ? 'texto-ficticio-restrito' : 'PUBLISHED', visibility: i === 21 ? 'texto-ficticio-restrito' : 'PRIVATE',
      version: i === 21 ? 'texto-ficticio-restrito' : 'V2', replies: [{ from: i === 21 ? 'APP' : 'MERCHANT', text: 'texto-ficticio-restrito' }],
    });
    await q.solicitar();
    await q.gerar(notas, { camposDoItem });
    const ler = (navegacao?: { pagina: string; recibo: string }) => lerConsultaPeriodoReviewTest(q.ctx, q.lojaId, navegacao);
    const inicial = (await ler())!, primeira = inicial.caixa!;
    expect(primeira).toMatchObject({ reciboId: inicial.recibo!.id, de: dia, ate: dia, total: 22, paginas: 2, pagina: 1 });
    expect(primeira.itens).toHaveLength(20);
    expect(primeira.itens[0]).toEqual({ criadaEm: dia + 'T18:00:00.000000003Z', nota: 1, status: 'PUBLISHED', visibilidade: 'PRIVATE', versao: 'V2', temRespostaDaLoja: true });
    expect(primeira.itens[1]).toMatchObject({ nota: null, status: null, visibilidade: null, versao: null, temRespostaDaLoja: null });
    const segunda = (await ler({ recibo: primeira.reciboId, pagina: '2' }))!.caixa!;
    expect(segunda.itens.map(i => i.nota)).toEqual([4, 5]);
    expect((await ler({ recibo: primeira.reciboId, pagina: '99' }))?.caixa).toEqual(segunda);
    expect((await ler({ recibo: 'recibo-de-outra-origem', pagina: '2' }))?.caixa).toEqual(primeira);
    expect(JSON.stringify([inicial, segunda])).not.toMatch(/10000000-1000-|avaliacaoId|orderId|customer|replies|texto-ficticio|conteudo-pessoal/);
    const armazenado = await q.cliente.consultaPeriodoReviewTest.findFirstOrThrow({ select: { itensCaixa: true } });
    expect(JSON.stringify(armazenado)).toContain(id(20));
    expect(JSON.stringify(armazenado)).not.toMatch(/orderId|customer|replies|texto-ficticio|conteudo-pessoal/);
    expect((await lerConsultaPeriodoReviewTest(outro.ctx, q.lojaId, { recibo: primeira.reciboId, pagina: '2' }))?.caixa).toBeNull();
    expect(q.chamadas).toHaveLength(5);
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: primeira.reciboId })).toEqual({ ok: true });
    expect((await ler())?.caixa).toBeNull();
    await q.gerar(notas, { camposDoItem });
    const releitura = (await ler({ recibo: primeira.reciboId, pagina: '2' }))!.caixa!;
    expect(releitura.reciboId).not.toBe(primeira.reciboId);
    expect(releitura.itens).toEqual(primeira.itens);
    const atual = await q.cliente.consultaPeriodoReviewTest.findFirstOrThrow({ where: { id: releitura.reciboId }, select: { itensCaixa: true } });
    expect(atual.itensCaixa).toEqual(armazenado.itensCaixa);
    expect(await solicitarConsultaPeriodoReviewTest(q.ctx, { ...q.entrada, anterior: releitura.reciboId })).toEqual({ ok: true });
    await q.gerar(notas, { semContagem: true });
    expect((await ler({ recibo: releitura.reciboId, pagina: '2' }))?.caixa).toBeNull();
  });
  it('preserva os sete estados de Review no recibo e na leitura, distinguindo UNKNOWN de null', async () => {
    const q = await preparar();
    const estados = ['CREATED', 'NOT_REPLIED', 'REPLIED', 'PUBLISHED', 'INVALID', 'DISCARDED', 'UNKNOWN', null];
    await q.solicitar();
    await q.gerar(estados.map(() => 3), {
      camposDoItem: i => ({
        status: estados[i], createdAt: dia + `T18:00:0${i}Z`,
        replies: estados[i] === 'REPLIED' ? [{ from: 'MERCHANT' }] : [],
      }),
    });
    const { itensCaixa } = await q.cliente.consultaPeriodoReviewTest.findFirstOrThrow({ select: { itensCaixa: true } });
    const maisRecentesPrimeiro = [...estados].reverse();
    expect(itensCaixa).toMatchObject(maisRecentesPrimeiro.map(status => ({ status })));
    const leitura = await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId);
    expect(leitura?.caixa?.itens.map(item => item.status)).toEqual(maisRecentesPrimeiro);
  });
  it('recibos antigos com ou sem avaliações conservam os agregados sem inferir uma caixa vazia', async () => {
    for (const total of [0, 1]) {
      const q = await preparar();
      await q.solicitar();
      const recibo = (await q.ler())!;
      await q.cliente.transacao(async tx => {
        await tx.consultaPeriodoReviewTest.update({ where: { id: recibo.id }, data: {
          estado: 'EM_EXECUCAO', posse: randomUUID(), expiraEm: new Date(Date.now() + 60_000),
        } });
        await tx.consultaPeriodoReviewTest.update({ where: { id: recibo.id }, data: {
          estado: 'CONCLUIDA', posse: null, expiraEm: null, concluidoEm: new Date(), cobertura: 'COMPLETA', httpLista: 200,
          httpResumo: 404, paginas: 1, total, semNota: 0, distribuicao: [total, 0, 0, 0, 0],
        } });
      });
      expect(await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId)).toMatchObject({ recibo: { total, cobertura: 'COMPLETA' }, caixa: null });
    }
  });
  it('o banco recusa dados pessoais, estado fora do contrato, nota incoerente e avaliação repetida no recibo', async () => {
    const q = await preparar();
    await q.solicitar();
    const recibo = (await q.ler())!;
    const item = { avaliacaoId: randomUUID(), criadaEm: dia + 'T18:00:00.000000000Z', nota: 5,
      status: 'PUBLISHED', visibilidade: 'PUBLIC', versao: 'V2', temRespostaDaLoja: false };
    await q.cliente.consultaPeriodoReviewTest.update({ where: { id: recibo.id }, data: {
      estado: 'EM_EXECUCAO', posse: randomUUID(), expiraEm: new Date(Date.now() + 60_000),
    } });
    for (const itensCaixa of [
      [{ ...item, comentario: 'texto-ficticio' }], [{ ...item, versao: 'texto-ficticio' }],
      [{ ...item, status: 'ESTADO_FORA_DO_CONTRATO' }], [{ ...item, nota: 2 }], [item, item],
    ]) {
      await expect(q.cliente.consultaPeriodoReviewTest.update({ where: { id: recibo.id }, data: {
        estado: 'CONCLUIDA', posse: null, expiraEm: null, concluidoEm: new Date(), cobertura: 'COMPLETA', httpLista: 200,
        httpResumo: 404, paginas: 1, total: itensCaixa.length, semNota: 0, distribuicao: [0, 0, 0, 0, itensCaixa.length], itensCaixa,
      } })).rejects.toThrow(/ConsultaReview_itens_da_cobertura/);
    }
    expect(await q.cliente.consultaPeriodoReviewTest.findFirst()).toMatchObject({ estado: 'EM_EXECUCAO', itensCaixa: null });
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
    expect(await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId)).toEqual({
      origemDisponivel: false, politicaOficial: { estado: 'ORIGEM_INDISPONIVEL' }, recibo: null, prazoAtivo: null, caixa: null,
    });
    expect(await q.cliente.consultaPeriodoReviewTest.findFirst()).toMatchObject({ estado: 'INDISPONIVEL', total: null, notaResumo: null, itensCaixa: null });
  });
  it.each(['pausar', 'erro-permissao'] as const)('interrompe a consulta enfileirada quando a própria origem Merchant recebe %s', async acao => {
    const q = await preparar();
    expect(await q.solicitar()).toEqual({ ok: true });
    const merchant = await q.cliente.integracaoConexaoModulo.create({
      data: { parceiroId: q.ctx.parceiro.id, conexaoId: q.modulo.conexaoId, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome },
    });
    expect(await mudarModulo(q.cliente, merchant.id, 'ativar', nome)).toMatchObject({ ok: true });
    expect(await mudarModulo(q.cliente, merchant.id, acao, nome, { erro: 'Permissão de teste.' })).toMatchObject({ ok: true });
    expect(await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId)).toMatchObject({
      origemDisponivel: false, politicaOficial: { estado: 'ORIGEM_INDISPONIVEL' },
    });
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
