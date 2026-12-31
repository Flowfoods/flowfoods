import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { ligarConexao, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { cadastrarPrimeiraPoliticaReviewTest } from '@/lib/integracoes/core/cadastro-politica-review-test';
import { lerConsultaPeriodoReviewTest, solicitarConsultaPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { abrirCasoReviewTest, aprovarRascunhoCasoReviewTest, lerCasoReviewTest, salvarRascunhoCasoReviewTest } from '@/lib/integracoes/core/caso-review-test';
import { envioReviewLiberado, lerOperacoesReviewTest, solicitarOperacaoReviewTest } from '@/lib/integracoes/core/operacao-review-test';
import { lerHistoricoCasoReviewTest, listarHistoricoCasosReviewTest } from '@/lib/integracoes/core/historico-casos-review-test';
import { consultarReviewFila, gravarReviewFila, listarReviewFila } from '@/lib/integracoes/ifood/review-fila';
import { resolverReviewPolitica, versionarReviewPolitica } from '@/lib/integracoes/ifood/review-politica';
import type { TipoOperacaoReview } from '@/lib/integracoes/ifood/review-resposta';
import { FalhaDeRede, type Transporte } from '@/lib/integracoes/ifood/transporte';
import { processarUmaConsultaPeriodoReviewTest } from '@/lib/integracoes/ifood/worker-consulta-periodo-review-test';
import { processarUmaOperacaoReviewTest } from '@/lib/integracoes/ifood/worker-operacao-review-test';
import { cru, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE, dia = '2026-11-01', nome = 'QA de avaliações por período';
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) };
// O painel das operações também lê o aplicativo global: a leitura usa o mesmo PostgreSQL descartável.
let db: PrismaClient;
// Simula a reserva gravada no banco cujo retorno não chega ao worker.
const reserva = vi.hoisted(() => ({ perderRetorno: false }));
vi.mock('@/lib/integracoes/ifood/review-operacao-test', async original => {
  const real = await original<typeof import('@/lib/integracoes/ifood/review-operacao-test')>();
  return { ...real, executarOperacaoReview: ((alvo, d) => real.executarOperacaoReview(alvo, !reserva.perderRetorno ? d : { ...d,
    antesDeEnviar: async () => { await d.antesDeEnviar(); throw new Error('retorno perdido'); } })) satisfies typeof real.executarOperacaoReview };
});
vi.mock('@/lib/integracoes/core/apps', async original => ({
  ...await original<typeof import('@/lib/integracoes/core/apps')>(),
  appPorId: (id: string) => db.integracaoApp.findUnique({ where: { id } }),
}));
describe.skipIf(!url)('consulta de Avaliações TEST por período e loja', () => {
  let perfil: PerfilDoBanco, appId: string, outroAppId: string;
  const parceiros: string[] = [], operadores: string[] = [];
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
      if (operadores.length) await db.user.deleteMany({ where: { id: { in: operadores } } });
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
      falhaSegunda?: number; duplicar?: boolean; limitar?: 'oauth/token' | 'merchants' | 'reviews'; retryAfter?: string;
      divergir?: boolean; foraDoPeriodo?: boolean; semContagem?: boolean; duranteLista?: () => Promise<void>; remote?: boolean; signal?: AbortSignal
      camposDoItem?: (indice: number) => Record<string, unknown>;
      paginaInformada?: (pagina: number) => number;
      respostaDaLista?: { status: number; corpo: string };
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
          await opcoes.duranteLista?.();
          if (opcoes.respostaDaLista) return { ...opcoes.respostaDaLista, cabecalhos: {} };
          if (opcoes.falhaSegunda && n === 2) return json({}, opcoes.falhaSegunda);
          return json({
            reviews: avaliacoes.slice(inicio, inicio + 50), page: opcoes.paginaInformada?.(n) ?? inicio, size: 50,
            ...(!opcoes.semContagem && { total: avaliacoes.length, pageCount: Math.ceil(avaliacoes.length / 50) })
          });
        }
        throw new Error('Rota inesperada na consulta de Avaliações TEST.');
      };
      await processarUmaConsultaPeriodoReviewTest(parceiro.id, {
        env, transporte, armazem: armazemEmMemoria(),
        buscarApp: id => banco.integracaoApp.findUnique({ where: { id } })
      }, banco, opcoes.signal);
      expect(chamadas.some(c => c.endsWith('/summary'))).toBe(false);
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
      await q.gerar([4], { duranteLista: async () => {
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

  it('deduplica formulários e workers e conclui duas páginas sem repetir Merchant nem pedir o resumo', async () => {
    const q = await preparar();
    expect(await Promise.all([q.solicitar(), q.solicitar()])).toEqual([{ ok: true }, { ok: true }]);
    expect(await q.cliente.consultaPeriodoReviewTest.count()).toBe(1);
    const notas = [...Array<number>(49).fill(4), null, 1, 5];
    await Promise.all([q.gerar(notas), q.gerar(notas)]);
    const resultado = await q.ler();
    expect(resultado).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', paginas: 2, total: 52, distribuicao: [1, 0, 0, 49, 1], semNota: 1,
      httpMerchant: 200, httpLista: 200, httpResumo: null, totalResumo: null, validasResumo: null, notaResumo: null, motivo: null
    });
    expect(q.chamadas).toEqual([
      expect.stringMatching(/\/oauth\/token$/), '/merchant/v1.0/merchants',
      expect.stringMatching(/\/reviews$/), expect.stringMatching(/\/reviews$/),
    ]);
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
  it('confere a página vazia numerada em 1 sem atribuir uma nota ou um HTTP ao resumo', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([], { respostaDaLista: {
      status: 200, corpo: JSON.stringify(paginaVazia)
    } });
    expect(await q.ler()).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: 0, distribuicao: [0, 0, 0, 0, 0], semNota: 0,
      paginas: 1, httpLista: 200, httpResumo: null, totalResumo: null, validasResumo: null, notaResumo: null, motivo: null
    });
    expect(q.chamadas).toHaveLength(3);
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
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

  it('descarta a lista quando o serviço é interrompido durante a resposta da última página', async () => {
    const q = await preparar();
    await q.solicitar();
    const controle = new AbortController();
    await q.gerar([5], { signal: controle.signal, duranteLista: async () => controle.abort() });
    expect(await q.ler()).toMatchObject({
      estado: 'INDISPONIVEL', cobertura: null, total: null, distribuicao: null,
      httpLista: 200, httpResumo: null, totalResumo: null, validasResumo: null, notaResumo: null,
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
    expect(q.chamadas).toHaveLength(3);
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

  it('preserva a avaliação publicada de cinco estrelas sem inferir a nota da loja', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { camposDoItem: () => ({ status: 'PUBLISHED' }) });
    const leitura = await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId);
    expect(leitura?.recibo).toMatchObject({
      estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: 1, distribuicao: [0, 0, 0, 0, 1], semNota: 0,
      paginas: 1, httpLista: 200, httpResumo: null, totalResumo: null, validasResumo: null, notaResumo: null, motivo: null,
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
    { status: 404, corpo: '{}', motivo: /não confirmou a listagem/ },
  ])('guarda o HTTP $status e a causa de uma lista sem cobertura ($motivo)', async ({ status, corpo, motivo }) => {
    const q = await preparar();
    await q.solicitar(); await q.gerar([], { respostaDaLista: { status, corpo } });
    expect(await q.ler()).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', total: null, paginas: 0, httpLista: status, httpResumo: null, motivo: expect.stringMatching(motivo),
    });
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
  });
  it.each([1, 2])('descarta toda a lista quando a página %i retorna 403', async pagina => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar(Array(51).fill(5), pagina === 1 ? { respostaDaLista: { status: 403, corpo: '{}' } } : { falhaSegunda: 403 });
    expect(await q.ler()).toMatchObject({
      estado: 'INDISPONIVEL', cobertura: null, total: null, paginas: 0, semNota: null, distribuicao: null,
      httpMerchant: 200, httpLista: 403, httpResumo: null,
    });
    expect(q.chamadas).toHaveLength(2 + pagina);
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
  });
  it('um 429 na segunda página encerra a rede sem publicar uma amostra parcial', async () => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar(Array(51).fill(4), { falhaSegunda: 429 });
    expect(await q.ler()).toMatchObject({
      estado: 'INCONCLUSIVA', cobertura: 'PARCIAL', httpLista: 429, httpResumo: null, paginas: 1,
      total: null, distribuicao: null, notaResumo: null,
    });
    expect(q.chamadas.at(-1)).toMatch(/\/reviews$/);
    expect(q.chamadas.filter(c => c.endsWith('/reviews'))).toHaveLength(2);
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.caixa).toBeNull();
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
    expect(q.chamadas).toHaveLength(3);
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
  it.each([
    { httpResumo: 404, totalResumo: null, validasResumo: null, notaResumo: null },
    { httpResumo: 200, totalResumo: 80, validasResumo: 75, notaResumo: 4.8 },
  ])('recibos antigos preservam o resumo HTTP $httpResumo sem inferir uma caixa vazia', async historico => {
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
          ...historico, paginas: 1, total, semNota: 0, distribuicao: [total, 0, 0, 0, 0],
        } });
      });
      expect(await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId)).toMatchObject({
        recibo: { total, cobertura: 'COMPLETA', ...historico }, caixa: null,
      });
      expect(q.chamadas).toEqual([]);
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
  it.each(['oauth/token', 'merchants', 'reviews'] as const)('preserva o Retry-After de %s entre solicitações da loja', async limitar => {
    const q = await preparar();
    await q.solicitar();
    await q.gerar([5], { limitar, retryAfter: '90' });
    const recibo = (await q.ler())!;
    expect(recibo.retomarEm!.getTime()).toBeGreaterThan(Date.now() + 70_000);
    expect((await lerConsultaPeriodoReviewTest(q.ctx, q.lojaId))?.prazoAtivo).toEqual(recibo.retomarEm);
    const http = { merchants: recibo.httpMerchant, reviews: recibo.httpLista };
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
        falhaSegunda: modo === 'parcial' ? 503 : undefined, duplicar: modo === 'id-repetido', divergir: modo === 'outra-origem',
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
  it('revogação durante a última página descarta resultados da loja antes da publicação', async () => {
    const q = await preparar();
    expect(await mudarModulo(q.cliente, q.modulo.id, 'ativar', nome)).toMatchObject({ ok: true });
    await q.solicitar();
    await q.gerar([5], {
      duranteLista: async () => {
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

  /** Avaliação oficial com caso aberto e resposta aprovada, liberada para uma única pessoa. O iFood é simulado. */
  async function prepararOperacao({ status = 'NOT_REPLIED', nota = 2, texto = 'Obrigado pelo retorno. Vamos rever a embalagem.', outras = 0, avulsa = false } = {}) {
    const q = await preparar();
    const operador = await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } });
    operadores.push(operador.id);
    const ctx = { ...q.ctx, sessao: { ...q.ctx.sessao, userId: operador.id } };
    expect(await cadastrarPrimeiraPoliticaReviewTest(ctx, q.lojaId, dadosDaPolitica())).toEqual({ ok: true });
    const id = randomUUID(), campos = { id, status, visibility: 'PUBLIC', version: 'V2' };
    const ids = [id, ...Array.from({ length: outras }, () => randomUUID())];
    if (avulsa) expect(await solicitarConsultaPeriodoReviewTest(ctx, { lojaId: q.lojaId, de: dia, ate: dia, anterior: null })).toEqual({ ok: true });
    else await q.solicitar();
    await q.gerar(ids.map(() => nota), { camposDoItem: indice => ({ ...campos, id: ids[indice] }) });
    const recibo = await q.cliente.consultaPeriodoReviewTest.findFirstOrThrow();
    const itens = recibo.itensCaixa as { avaliacaoId: string }[];
    const [alvo, ...outrosAlvos] = ids.map(ref => ({ lojaId: q.lojaId, recibo: recibo.id, item: itens.findIndex(i => i.avaliacaoId === ref) + 1 }));
    let revisao = 1;
    const salvar = async (novo: string) => { expect(await salvarRascunhoCasoReviewTest(ctx, alvo, { revisao: revisao++, texto: novo })).toEqual({ ok: true }); };
    const aprovarSalvo = async () => { expect(await aprovarRascunhoCasoReviewTest(ctx, alvo, { revisao })).toEqual({ ok: true }); };
    const aprovar = async (novo: string) => { await salvar(novo); await aprovarSalvo(); };
    expect(await abrirCasoReviewTest(ctx, alvo)).toEqual({ ok: true });
    if (!avulsa) await aprovar(texto);
    const { merchantId } = recibo, parceiroId = q.cliente.parceiroId;
    const resumo = (ids: string[]) => 'sha256:' + createHash('sha256').update(JSON.stringify(ids)).digest('hex');
    const liberado: Record<string, string> = { ...env, IFOOD_REVIEW_TEST_ALVO: resumo([parceiroId, q.lojaId, appId, merchantId, operador.id]) };
    const ler = (contexto = ctx, ambiente = liberado) => lerOperacoesReviewTest(contexto, alvo, ambiente);
    const solicitar = async (operacao: TipoOperacaoReview, ambiente = liberado) => {
      const atual = await lerOperacoesReviewTest(ctx, alvo, liberado);
      return solicitarOperacaoReviewTest(ctx, alvo, { operacao, revisao: atual?.revisao ?? 0, anterior: atual?.historico[0]?.id ?? null }, ambiente);
    };
    const detalhe = { ...campos, merchant: { id: merchantId }, createdAt: dia + 'T18:00:00Z', score: nota, replies: [] as { from: string; text: string }[] };
    const envios: string[] = [], rotas: string[] = [];
    const executar = (iFood: { http?: number; httpDaLoja?: number; publicar?: boolean; antesDoDetalhe?: () => Promise<unknown>; retryAfter?: string;
      ambiente?: Record<string, string>; signal?: AbortSignal; durantePost?: () => Promise<unknown>; limitarDetalhe?: boolean | 'releitura' } = {}) =>
      processarUmaOperacaoReviewTest(parceiroId, { env: iFood.ambiente ?? liberado, armazem: armazemEmMemoria(), aguardar: async () => undefined, signal: iFood.signal,
        buscarApp: appBuscado => db.integracaoApp.findUnique({ where: { id: appBuscado } }),
        transporte: async req => {
          const { pathname, searchParams } = new URL(req.url);
          const json = (corpo: unknown, http = 200, cabecalhos = {}) => ({ status: http, cabecalhos, corpo: JSON.stringify(corpo) });
          rotas.push(pathname);
          if (pathname.endsWith('/oauth/token')) return json({ accessToken: 'fixture-token', expiresIn: 3600 });
          if (pathname.endsWith('/merchants')) return json([{ id: merchantId }], iFood.httpDaLoja);
          if (req.metodo === 'POST') {
            expect(pathname).toBe('/review/v2.0/merchants/' + merchantId + '/reviews/' + id + '/answers');
            const { text } = JSON.parse(req.corpo!);
            envios.push(text);
            await iFood.durantePost?.();
            if (iFood.publicar ?? true) detalhe.replies = [{ from: 'MERCHANT', text }];
            if (iFood.http === 0) throw new FalhaDeRede('tempo-esgotado');
            return json({}, iFood.http ?? 201, iFood.retryAfter ? { 'retry-after': iFood.retryAfter } : {});
          }
          if (pathname.endsWith('/reviews')) return searchParams.get('pageSize') === '100' ? json({}, 400)
            : json({ page: 1, size: 50, total: 0, pageCount: 0, reviews: [] });
          if (pathname.endsWith('/00000000-0000-0000-0000-000000000000')) return json({}, 404);
          await iFood.antesDoDetalhe?.();
          if (iFood.limitarDetalhe === true || (iFood.limitarDetalhe === 'releitura' && envios.length)) {
            return json({}, 429, { 'retry-after': '3600' });
          }
          return json(detalhe);
        } }, db);
    const linhas = () => q.cliente.operacaoReviewTest.findMany({ orderBy: [{ solicitadoEm: 'asc' }, { id: 'asc' }] });
    /** Recua só o relógio do recibo sintético, pelo dono do banco de teste local. */
    const envelhecer = (operacaoId: string, segundos = 120) => db.$transaction(async tx => {
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "OperacaoReviewTest" NO FORCE ROW LEVEL SECURITY`;
      await tx.$executeRaw`ALTER TABLE "OperacaoReviewTest" DISABLE TRIGGER "OperacaoReviewTest_confere"`;
      await tx.$executeRaw`UPDATE "OperacaoReviewTest" SET "solicitadoEm"="solicitadoEm"-${segundos}*interval '1 second',
        "limiteEm"="limiteEm"-${segundos}*interval '1 second',"enviadoEm"="enviadoEm"-${segundos}*interval '1 second' WHERE id=${operacaoId}`;
      await tx.$executeRaw`ALTER TABLE "OperacaoReviewTest" ENABLE TRIGGER "OperacaoReviewTest_confere"`;
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "OperacaoReviewTest" FORCE ROW LEVEL SECURITY`;
    });
    /** SQL direto com o contexto do parceiro que a aplicação abre: a recusa vem das regras da tabela. */
    const mudar = (operacaoId: string, sql: string) => db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.parceiro_id',${parceiroId},true)`;
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`SET LOCAL ROLE erp_tenant`;
      return tx.$executeRawUnsafe(`UPDATE "OperacaoReviewTest" SET ${sql} WHERE id=$1`, operacaoId);
    });
    return { ...q, ctx, alvo, outrosAlvos, salvar, aprovarSalvo, aprovar, ler, solicitar, executar, linhas, envelhecer, mudar,
      envios, rotas, detalhe, texto, operador, resumo, parceiroId, merchantId, liberado };
  }

  it('com envio desligado, cada leitura avulsa gera um recibo próprio e só usa GET em Avaliações', async () => {
    const o = await prepararOperacao({ status: 'PUBLISHED', nota: 5, avulsa: true });
    const entrada = { leituraAvulsa: true, operacao: 'AUSENTE', revisao: 0, anterior: null } as const;
    const ler = () => lerOperacoesReviewTest(o.ctx, o.alvo, env);
    const pedir = () => solicitarOperacaoReviewTest(o.ctx, o.alvo, entrada, env);
    expect(await ler()).toMatchObject({ leituraAvulsa: true, operacoes: ['AUSENTE', 'LIMITE'], revisao: 0, textoAprovado: null });
    expect(await envioReviewLiberado(o.ctx, o.lojaId, env)).toBe(false);
    for (const operacao of ['RESPONDER', 'CONFLITO', 'CONFERIR'] as const) {
      expect((await solicitarOperacaoReviewTest(o.ctx, o.alvo, { ...entrada, operacao }, env)).ok).toBe(false);
    }
    expect((await solicitarOperacaoReviewTest(o.ctx, o.alvo, { ...entrada, leituraAvulsa: undefined }, env)).ok).toBe(false);
    expect((await solicitarOperacaoReviewTest(o.ctx, o.alvo, entrada, o.liberado)).ok).toBe(false);
    expect(await lerOperacoesReviewTest(o.ctx, { lojaId: o.lojaId, exemplo: 1 }, env)).toBeNull();
    expect((await Promise.all([pedir(), pedir()])).filter(r => r.ok)).toHaveLength(1);
    const [primeira] = await o.linhas();
    expect(primeira).toMatchObject({ operacao: 'AUSENTE', leituraAvulsa: true, revisao: null, enviadoEm: null, usuarioId: o.operador.id });
    expect(primeira.limiteEm.getTime() - primeira.solicitadoEm.getTime()).toBe(90_000);
    await expect(o.mudar(primeira.id, '"leituraAvulsa"=false, posse=gen_random_uuid()')).rejects.toThrow();
    await Promise.all([o.executar({ ambiente: env }), o.executar({ ambiente: env })]);
    expect(await pedir()).toMatchObject({ ok: false });
    const painel = await ler();
    expect(painel?.historico[0].chamadas.map(c => [c.metodo, c.http])).toEqual([['GET', 200], ['GET', 200], ['GET', 404], ['GET', 200]]);
    expect(await solicitarOperacaoReviewTest(o.ctx, o.alvo, { ...entrada, operacao: 'LIMITE', anterior: primeira.id }, env)).toMatchObject({ ok: true });
    await o.executar({ ambiente: env });
    expect((await ler())?.historico[0].chamadas.map(c => [c.metodo, c.http])).toEqual([['GET', 200], ['GET', 400], ['GET', 200]]);
    expect(await o.linhas()).toMatchObject([
      { leituraAvulsa: true, situacao: 'CONFIRMADA', http: 404, enviadoEm: null },
      { leituraAvulsa: true, situacao: 'CONFIRMADA', http: 400, enviadoEm: null },
    ]);
    expect(o.envios).toEqual([]);
    expect((await lerCasoReviewTest(o.ctx, o.alvo))?.caso?.rascunho.estado).toBe('RASCUNHO');
    const { parceiroId, lojaId, reciboId, sugestaoId, usuarioId } = primeira;
    await o.aprovarSalvo();
    for (const operacao of ['RESPONDER', 'CONFLITO', 'CONFERIR']) {
      await expect(o.cliente.operacaoReviewTest.create({ data: {
        parceiroId, lojaId, reciboId, sugestaoId, usuarioId, operacao, revisao: 1, leituraAvulsa: true,
      } })).rejects.toThrow();
    }
  }, 30_000);

  it('o mesmo administrador precisa solicitar o período, abrir o caso e confirmar o teste avulso', async () => {
    const o = await prepararOperacao({ avulsa: true });
    const outro = await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } });
    operadores.push(outro.id);
    const entrada = { leituraAvulsa: true, operacao: 'LIMITE', revisao: 0, anterior: null } as const;
    for (const ctx of [{ ...o.ctx, sessao: { ...o.ctx.sessao, userId: outro.id } }, { ...o.ctx, podeEscrever: false },
      { ...o.ctx, bloqueio: 'Bloqueado' }]) {
      expect(await lerOperacoesReviewTest(ctx, o.alvo, env)).toBeNull();
      expect((await solicitarOperacaoReviewTest(ctx, o.alvo, entrada, env)).ok).toBe(false);
    }
    const caso = await o.cliente.casoReview.findFirstOrThrow();
    await expect(o.cliente.operacaoReviewTest.create({ data: {
      parceiroId: o.parceiroId, lojaId: o.lojaId, reciboId: o.alvo.recibo, sugestaoId: caso.sugestaoId,
      usuarioId: outro.id, operacao: 'AUSENTE', leituraAvulsa: true,
    } })).rejects.toThrow();
    expect(await o.linhas()).toEqual([]);
  }, 30_000);

  it.each(['operador', 'origem', 'recibo', 'prazo'] as const)('a leitura avulsa perde autorização se mudar o %s', async causa => {
    const o = await prepararOperacao({ avulsa: true });
    expect((await solicitarOperacaoReviewTest(o.ctx, o.alvo, {
      leituraAvulsa: true, operacao: 'AUSENTE', revisao: 0, anterior: null,
    }, env)).ok).toBe(true);
    if (causa === 'prazo') await o.envelhecer((await o.linhas())[0].id);
    await o.executar({ ambiente: env, antesDoDetalhe: async () => {
      if (causa === 'operador') await db.user.delete({ where: { id: o.operador.id } });
      if (causa === 'origem') {
        await mudarModulo(o.cliente, o.modulo.id, 'ativar', nome);
        await mudarModulo(o.cliente, o.modulo.id, 'pausar', nome);
      }
      if (causa === 'recibo') await solicitarConsultaPeriodoReviewTest(o.ctx, {
        lojaId: o.lojaId, de: dia, ate: dia, anterior: o.alvo.recibo,
      });
    } });
    expect(o.rotas.filter(r => r.includes('/reviews'))).toHaveLength(causa === 'prazo' ? 0 : 1);
    expect(o.envios).toEqual([]);
    expect(await o.linhas()).toMatchObject([{ leituraAvulsa: true, situacao: causa === 'prazo' ? 'BLOQUEADA' : 'INCERTA', enviadoEm: null }]);
  }, 30_000);

  it('envia a resposta aprovada uma única vez, mesmo com cliques e workers simultâneos', async () => {
    const o = await prepararOperacao();
    expect(await o.ler()).toMatchObject({ operacoes: ['RESPONDER', 'AUSENTE', 'LIMITE'], aviso: null, revisao: 2, emCurso: false, historico: [] });
    const pedidos = await Promise.all([o.solicitar('RESPONDER'), o.solicitar('RESPONDER')]);
    expect(pedidos.filter(p => p.ok)).toHaveLength(1);
    expect(await o.ler()).toMatchObject({ operacoes: [], emCurso: true });
    await Promise.all([o.executar(), o.executar()]);
    expect(o.envios).toEqual([o.texto]);
    const [linha, ...outras] = await o.linhas();
    expect(outras).toEqual([]);
    expect(linha).toMatchObject({ operacao: 'RESPONDER', situacao: 'CONFIRMADA', motivo: 'resposta-confirmada', http: 201, revisao: 2, posse: null, usuarioId: o.operador.id });
    expect(JSON.stringify(linha)).not.toMatch(/embalagem|fixture-token|conteudo-pessoal/);
    const painel = await o.ler();
    expect(painel).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], aviso: 'A resposta está registrada no iFood. Novo envio bloqueado.' });
    expect(painel?.historico[0].chamadas.map(c => c.http)).toEqual([200, 200, 201, 200]);
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    // Mesmo sem a regra do serviço, o banco recusa um segundo envio para a avaliação.
    const { parceiroId, lojaId, reciboId, sugestaoId, usuarioId, revisao } = linha;
    await expect(o.cliente.operacaoReviewTest.create({ data: { parceiroId, lojaId, reciboId, sugestaoId, usuarioId, revisao, operacao: 'CONFLITO' } })).rejects.toThrow();
    expect(await (await preparar()).cliente.operacaoReviewTest.count()).toBe(0);
  }, 30_000);

  it('fica desligada sem o destino exato e não oferece envio a outra pessoa ou sem escrita', async () => {
    const o = await prepararOperacao();
    const { IFOOD_REVIEW_TEST_ALVO: _alvo, ...desligado } = o.liberado;
    const deOutraPessoa = { ...env, IFOOD_REVIEW_TEST_ALVO: o.resumo([o.parceiroId, o.lojaId, appId, o.merchantId, 'outra']) };
    for (const ambiente of [desligado, deOutraPessoa]) {
      expect(await o.ler(o.ctx, ambiente)).toBeNull();
      expect((await o.solicitar('RESPONDER', ambiente)).ok).toBe(false);
    }
    expect(await o.ler({ ...o.ctx, sessao: { ...o.ctx.sessao, userId: 'outra' } })).toBeNull();
    const entrada = { operacao: 'RESPONDER', revisao: 2, anterior: null } as const;
    for (const ctx of [{ ...o.ctx, podeEscrever: false }, { ...o.ctx, bloqueio: 'Bloqueado' }]) {
      expect((await solicitarOperacaoReviewTest(ctx, o.alvo, entrada, o.liberado)).ok).toBe(false);
    }
    // Aba antiga: outra versão do texto ou outro último recibo.
    expect((await solicitarOperacaoReviewTest(o.ctx, o.alvo, { ...entrada, revisao: 1 }, o.liberado)).ok).toBe(false);
    expect((await solicitarOperacaoReviewTest(o.ctx, o.alvo, { ...entrada, anterior: 'antigo' }, o.liberado)).ok).toBe(false);
    expect(await o.linhas()).toEqual([]);
    expect(await Promise.all([o.liberado, desligado, deOutraPessoa].map(ambiente => envioReviewLiberado(o.ctx, o.lojaId, ambiente)))).toEqual([true, false, false]);
    expect((await o.solicitar('RESPONDER')).ok).toBe(true);
    await o.executar({ ambiente: desligado });
    await o.executar({ signal: AbortSignal.abort() });
    expect(o.rotas).toEqual([]);
    expect(await o.linhas()).toMatchObject([{ situacao: 'PENDENTE' }]);
    await o.executar({ ambiente: deOutraPessoa });
    expect(o.rotas).toEqual([]);
    expect(await o.linhas()).toMatchObject([{ situacao: 'BLOQUEADA', motivo: 'origem-indisponivel' }]);
  }, 30_000);

  it.each(['módulo', 'operador', 'texto', 'avaliação', 'consulta'])('não envia se mudar entre o pedido e o POST: %s', async caso => {
    const o = await prepararOperacao();
    expect((await o.solicitar('RESPONDER')).ok).toBe(true);
    await o.executar({ antesDoDetalhe: async () => {
      if (caso === 'módulo') { await mudarModulo(o.cliente, o.modulo.id, 'ativar', nome); await mudarModulo(o.cliente, o.modulo.id, 'pausar', nome); }
      if (caso === 'operador') expect(await db.user.delete({ where: { id: o.operador.id } })).toMatchObject({ id: o.operador.id });
      if (caso === 'texto') await salvarRascunhoCasoReviewTest(o.ctx, o.alvo, { revisao: 2, texto: 'Outra redação ainda sem aprovação.' });
      if (caso === 'avaliação') o.detalhe.score = 1;
      if (caso === 'consulta') await solicitarConsultaPeriodoReviewTest(o.ctx, { lojaId: o.lojaId, de: dia, ate: dia, anterior: o.alvo.recibo });
    } });
    expect(o.envios).toEqual([]);
    expect(await o.linhas()).toMatchObject([{ situacao: 'BLOQUEADA', enviadoEm: null, ...(caso === 'avaliação' && { motivo: 'avaliacao-mudou' }) }]);
  }, 30_000);

  it.each(['operador', 'origem', 'prazo'] as const)('revalida %s depois do POST antes de qualquer nova leitura', async caso => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    const [{ id }] = await o.linhas();
    await o.executar({ durantePost: async () => {
      if (caso === 'operador') await db.user.delete({ where: { id: o.operador.id } });
      if (caso === 'origem') {
        await mudarModulo(o.cliente, o.modulo.id, 'ativar', nome);
        await mudarModulo(o.cliente, o.modulo.id, 'pausar', nome);
      }
      if (caso === 'prazo') await o.envelhecer(id);
    } });
    expect(o.envios).toEqual([o.texto]);
    expect(o.rotas.at(-1)).toMatch(/\/answers$/);
    expect(await o.linhas()).toMatchObject([{ situacao: 'INCERTA', http: 201 }]);
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
  }, 30_000);

  it('recusa uma consulta durante o POST sem perder o prazo informado no 429', async () => {
    const o = await prepararOperacao();
    const consulta = { lojaId: o.lojaId, de: dia, ate: dia, anterior: o.alvo.recibo };
    await o.solicitar('RESPONDER');
    const pedidos: boolean[] = [];
    await o.executar({ http: 429, publicar: false, retryAfter: '3600', durantePost: async () => {
      pedidos.push((await solicitarConsultaPeriodoReviewTest(o.ctx, consulta)).ok);
    } });
    expect(pedidos).toEqual([false]);
    expect((await solicitarConsultaPeriodoReviewTest(o.ctx, consulta)).ok).toBe(false);
    expect(await o.cliente.consultaPeriodoReviewTest.count()).toBe(1);
    expect(await o.linhas()).toMatchObject([{ http: 429, retomarEm: expect.any(Date) }]);
  });

  it.each(['AUSENTE', 'RESPONDER'] as const)('preserva o 429 da leitura em curso de %s se o prazo vencer e outro worker passar', async operacao => {
    const o = await prepararOperacao();
    await o.solicitar(operacao);
    const [{ id }] = await o.linhas();
    const emCurso: boolean[] = [], pedidos: boolean[] = [];
    await o.executar({ limitarDetalhe: operacao === 'AUSENTE' ? true : 'releitura', antesDoDetalhe: async () => {
      if (operacao === 'RESPONDER' && !o.envios.length) return;
      await o.envelhecer(id, 96);
      await o.executar();
      emCurso.push(!!(await o.ler())?.emCurso);
      pedidos.push((await solicitarConsultaPeriodoReviewTest(o.ctx, { lojaId: o.lojaId, de: dia, ate: dia, anterior: o.alvo.recibo })).ok);
      o.chamadas.length = 0;
      await o.gerar([2]);
    } });
    expect(emCurso).toEqual([true]);
    expect(pedidos).toEqual([operacao === 'AUSENTE']);
    expect(o.chamadas).toEqual([]);
    const [linha] = await o.linhas();
    expect(linha).toMatchObject({ posse: null, retomarEm: expect.any(Date) });
    expect((await lerConsultaPeriodoReviewTest(o.ctx, o.lojaId))?.prazoAtivo).toEqual(linha.retomarEm);
    expect(o.envios).toHaveLength(operacao === 'RESPONDER' ? 1 : 0);
  }, 30_000);

  it('respeita a espera do iFood mesmo se a consulta já estava na fila quando chegou o 429', async () => {
    const o = await prepararOperacao();
    const consulta = { lojaId: o.lojaId, de: dia, ate: dia, anterior: o.alvo.recibo };
    await o.solicitar('AUSENTE');
    const pedidos: boolean[] = [];
    await o.executar({ antesDoDetalhe: async () => {
      pedidos.push((await solicitarConsultaPeriodoReviewTest(o.ctx, consulta)).ok);
      o.chamadas.length = 0;
      await o.gerar([2]);
    }, limitarDetalhe: true });
    expect(pedidos).toEqual([true]);
    expect(await o.linhas()).toMatchObject([{ http: 429, retomarEm: expect.any(Date) }]);
    await o.gerar([2]);
    expect(o.chamadas).toEqual([]);
    expect((await lerConsultaPeriodoReviewTest(o.ctx, o.lojaId))?.recibo).toMatchObject({
      estado: 'INCONCLUSIVA', motivo: expect.stringContaining('prazo de espera de outra operação'),
      httpMerchant: null, httpLista: null, httpResumo: null, retomarEm: expect.any(Date),
    });
  }, 30_000);

  it('sem retorno do envio, bloqueia a avaliação e só libera a conferência por leitura', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    await o.executar({ http: 0, publicar: false });
    expect(await o.linhas()).toMatchObject([{ situacao: 'INCERTA', motivo: 'sem-confirmacao', http: null }]);
    expect(await o.ler()).toMatchObject({ operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'] });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    // Uma edição posterior não troca o texto procurado nem reabre o envio.
    await o.aprovar('Redação aprovada depois do envio incerto.');
    expect(await o.ler()).toMatchObject({ operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'], revisao: 2 });
    expect((await o.solicitar('CONFERIR')).ok).toBe(true);
    await o.executar();
    expect((await o.linhas())[1]).toMatchObject({ operacao: 'CONFERIR', situacao: 'INCERTA', motivo: 'sem-resposta', revisao: 2 });
    o.detalhe.replies = [{ from: 'MERCHANT', text: o.texto }];
    await o.solicitar('CONFERIR');
    await o.executar();
    expect((await o.linhas()).map(l => l.situacao)).toEqual(['INCERTA', 'INCERTA', 'CONFIRMADA']);
    expect(await o.ler()).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], aviso: 'A resposta está registrada no iFood. Novo envio bloqueado.' });
    expect(o.envios).toHaveLength(1);
  }, 30_000);

  it('uma queda do serviço depois da reserva do envio nunca repete o POST', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    const [{ id }] = await o.linhas();
    const posse = randomUUID();
    await o.cliente.sql`UPDATE "OperacaoReviewTest" SET posse=${posse}::uuid WHERE "parceiroId"=${o.parceiroId} AND id=${id}`;
    await o.cliente.sql`UPDATE "OperacaoReviewTest" SET situacao='ENVIANDO',"enviadoEm"=clock_timestamp() WHERE "parceiroId"=${o.parceiroId} AND id=${id}`;
    await o.executar();
    expect(await o.linhas()).toMatchObject([{ situacao: 'ENVIANDO' }]);
    await o.envelhecer(id);
    // Antes de o worker voltar, a tela já trata o envio como incerto.
    expect(await o.ler()).toMatchObject({ emCurso: false, operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'], historico: [{ situacao: 'INCERTA', motivo: 'prazo-encerrado' }] });
    await o.executar();
    expect(await o.linhas()).toMatchObject([{ situacao: 'INCERTA', motivo: 'prazo-encerrado', posse: null }]);
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    expect([o.envios, o.rotas]).toEqual([[], []]);
  }, 30_000);

  it('se a reserva é gravada e o retorno se perde, não envia nem libera outro envio', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    reserva.perderRetorno = true;
    try { await o.executar(); } finally { reserva.perderRetorno = false; }
    expect(await o.linhas()).toMatchObject([{ situacao: 'INCERTA', motivo: 'envio-interrompido', enviadoEm: expect.any(Date) }]);
    expect(await o.ler()).toMatchObject({ operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'] });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    expect(o.envios).toEqual([]);
  }, 30_000);

  it('um pedido vencido nunca é enviado e não prende a loja, mesmo com o worker parado', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    const [primeiro] = await o.linhas();
    // Logo depois do prazo, uma reserva de envio ainda pode estar terminando: a tela espera e nada novo entra.
    await o.envelhecer(primeiro.id, 90);
    expect(await o.ler()).toMatchObject({ emCurso: true, operacoes: [], historico: [{ situacao: 'PENDENTE', motivo: null }] });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    await o.envelhecer(primeiro.id);
    // O banco ainda guarda a linha na fila. A tela e o próximo pedido já respeitam o prazo.
    expect(await o.linhas()).toMatchObject([{ situacao: 'PENDENTE' }]);
    expect(await o.ler()).toMatchObject({ emCurso: false, operacoes: ['RESPONDER', 'AUSENTE', 'LIMITE'], historico: [{ situacao: 'BLOQUEADA', motivo: 'prazo-encerrado' }] });
    expect((await o.solicitar('RESPONDER')).ok).toBe(true);
    const vencido = { situacao: 'BLOQUEADA', motivo: 'prazo-encerrado', enviadoEm: null };
    expect(await o.linhas()).toMatchObject([vencido, { situacao: 'PENDENTE' }]);
    await o.envelhecer((await o.linhas())[1].id);
    await o.executar();
    expect(await o.linhas()).toMatchObject([vencido, vencido]);
    expect([o.envios, o.rotas]).toEqual([[], []]);
  }, 30_000);

  it('o prazo que vence entre a leitura e o POST impede o envio, também no banco', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    const [{ id }] = await o.linhas();
    await o.executar({ antesDoDetalhe: () => o.envelhecer(id) });
    expect(await o.linhas()).toMatchObject([{ situacao: 'BLOQUEADA', motivo: 'origem-indisponivel', enviadoEm: null }]);
    expect(o.envios).toEqual([]);
    await o.solicitar('RESPONDER');
    const novo = (await o.linhas()).find(l => l.situacao === 'PENDENTE')!.id;
    await o.mudar(novo, 'posse=gen_random_uuid()');
    await o.envelhecer(novo);
    await expect(o.mudar(novo, `situacao='ENVIANDO',"enviadoEm"=clock_timestamp()`)).rejects.toThrow();
  }, 30_000);

  it('roda uma operação por vez na loja, também entre avaliações diferentes', async () => {
    const o = await prepararOperacao({ outras: 1 }), [outra] = o.outrosAlvos;
    expect(await abrirCasoReviewTest(o.ctx, outra)).toEqual({ ok: true });
    const lerOutra = () => lerOperacoesReviewTest(o.ctx, outra, o.liberado);
    expect(await lerOutra()).toMatchObject({ emCurso: false, operacoes: ['AUSENTE', 'LIMITE'] });
    expect((await o.solicitar('LIMITE')).ok).toBe(true);
    expect(await lerOutra()).toMatchObject({ emCurso: true, operacoes: [], historico: [], aviso: 'Outra avaliação desta loja tem uma operação em andamento.' });
    expect((await solicitarOperacaoReviewTest(o.ctx, outra, { operacao: 'LIMITE', revisao: 1, anterior: null }, o.liberado)).ok).toBe(false);
    // Mesmo sem a regra do serviço, o banco recusa a segunda.
    const [{ parceiroId, lojaId, reciboId, sugestaoId, usuarioId }] = await o.linhas();
    const caso = await o.cliente.casoReview.findFirstOrThrow({ where: { sugestaoId: { not: sugestaoId } } });
    await expect(o.cliente.operacaoReviewTest.create({ data: { parceiroId, lojaId, reciboId, sugestaoId: caso.sugestaoId, usuarioId, operacao: 'LIMITE' } }))
      .rejects.toMatchObject({ code: 'P2002' });
    await o.executar();
    expect(await lerOutra()).toMatchObject({ emCurso: false, operacoes: ['AUSENTE', 'LIMITE'], historico: [] });
  }, 30_000);

  it('um envio sem confirmação continua bloqueando depois de cinquenta recibos', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    await o.executar({ http: 0, publicar: false });
    const [{ parceiroId, lojaId, reciboId, sugestaoId, usuarioId }] = await o.linhas();
    await o.cliente.transacao(async tx => {
      for (let n = 0; n < 50; n++) {
        const { id } = await tx.operacaoReviewTest.create({ data: { parceiroId, lojaId, reciboId, sugestaoId, usuarioId, operacao: 'LIMITE' } });
        await tx.sql`UPDATE "OperacaoReviewTest" SET situacao='BLOQUEADA',motivo='prazo-encerrado',"concluidoEm"=clock_timestamp()
          WHERE "parceiroId"=${parceiroId} AND id=${id}`;
      }
    }, { timeout: 20_000 });
    const painel = await o.ler();
    expect(painel).toMatchObject({ operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'], aviso: expect.stringContaining('O envio ficou sem confirmação.') });
    expect(painel?.historico.some(l => l.operacao === 'RESPONDER')).toBe(false);
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
  }, 30_000);

  it('uma conferência que para na confirmação da loja mantém o envio sem confirmação', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    await o.executar({ http: 0, publicar: false });
    await o.solicitar('CONFERIR');
    await o.executar({ httpDaLoja: 503 });
    expect((await o.linhas())[1]).toMatchObject({ operacao: 'CONFERIR', situacao: 'BLOQUEADA', motivo: 'consulta-merchant', http: 503 });
    expect(await o.ler()).toMatchObject({ operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'], aviso: expect.stringContaining('sem confirmação') });
  }, 30_000);

  it('a recusa conferida exige outro texto e nova aprovação sem atribuir a causa ao conteúdo', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    await o.executar({ http: 422, publicar: false });
    expect(await o.linhas()).toMatchObject([{ situacao: 'RECUSADA', motivo: 'recusa-conferida', http: 422 }]);
    expect(await o.ler()).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], aviso: expect.stringContaining('Confira o motivo') });
    await o.aprovar('  ' + o.texto + '\n');
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    await o.salvar('Obrigado por avisar. Já ajustamos o preparo.');
    expect(await o.ler()).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], aviso: 'Aprove a revisão da resposta para liberar o envio.' });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    await o.aprovarSalvo();
    expect((await o.solicitar('RESPONDER')).ok).toBe(true);
    await o.executar();
    expect((await o.linhas()).map(l => [l.situacao, l.revisao])).toEqual([['RECUSADA', 2], ['CONFIRMADA', 4]]);
    expect(o.envios).toEqual([o.texto, 'Obrigado por avisar. Já ajustamos o preparo.']);
  }, 30_000);

  it.each([400, 422])('recusa %i sem releitura mantém a avaliação bloqueada mesmo após nova aprovação', async http => {
    const o = await prepararOperacao();
    expect((await o.solicitar('RESPONDER')).ok).toBe(true);
    await o.executar({ http, publicar: false, durantePost: async () => { o.detalhe.merchant.id = randomUUID(); } });
    expect(await o.linhas()).toMatchObject([{ situacao: 'INCERTA', motivo: 'recusa-sem-leitura', http }]);
    await o.aprovar('Obrigado pelo retorno. Vamos reavaliar o atendimento.');
    expect(await o.ler()).toMatchObject({ operacoes: ['CONFERIR', 'AUSENTE', 'LIMITE'], revisao: 2, textoAprovado: null });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    expect(o.envios).toEqual([o.texto]);
  }, 30_000);

  it.each([400, 422])('recibo antigo %i sem releitura comprovada impede até outro texto aprovado e já enfileirado', async http => {
    const o = await prepararOperacao();
    expect((await o.solicitar('RESPONDER')).ok).toBe(true);
    const [{ id, parceiroId, lojaId, sugestaoId, usuarioId, reciboId }] = await o.linhas();
    await o.mudar(id, 'posse=gen_random_uuid()');
    await o.mudar(id, `situacao='ENVIANDO',"enviadoEm"=clock_timestamp()`);
    await o.mudar(id, `situacao='RECUSADA',http=${http},motivo='texto-recusado',"concluidoEm"=now(),posse=NULL`);
    const [legado] = await o.linhas();
    await o.aprovar('Obrigado por nos ajudar a melhorar o atendimento.');
    expect(await o.ler()).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], revisao: 3, textoAprovado: null,
      aviso: expect.stringContaining('não comprova a releitura') });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    await o.cliente.operacaoReviewTest.create({ data: { parceiroId, lojaId, sugestaoId, usuarioId, reciboId, revisao: 3, operacao: 'RESPONDER' } });
    await o.executar();
    const [original, nova] = await o.linhas();
    expect(original).toEqual(legado);
    expect(nova).toMatchObject({ situacao: 'BLOQUEADA', enviadoEm: null });
    expect(o.envios).toEqual([]);
  }, 30_000);

  it.each(['RESPONDER', 'CONFLITO'] as const)('a fila bloqueia %s com o mesmo texto recusado, até após nova aprovação', async operacao => {
    const o = await prepararOperacao({ status: operacao === 'CONFLITO' ? 'PUBLISHED' : 'NOT_REPLIED', nota: 4 });
    expect((await o.solicitar(operacao)).ok).toBe(true);
    await o.executar({ http: 422, publicar: false });
    const [{ parceiroId, lojaId, sugestaoId, usuarioId, reciboId }] = await o.linhas();
    await o.aprovar('  ' + o.texto + '  ');
    await o.cliente.operacaoReviewTest.create({ data: { parceiroId, lojaId, sugestaoId, usuarioId, reciboId, revisao: 3, operacao } });
    await o.executar();
    expect((await o.linhas())[1]).toMatchObject({ situacao: 'BLOQUEADA', enviadoEm: null });
    expect(o.envios).toEqual([o.texto]);
  }, 30_000);

  it.each([['curto', 'Obrigado'], ['longo', 'a'.repeat(301)]])('bloqueia texto %s antes de qualquer chamada', async (_caso, texto) => {
    const o = await prepararOperacao({ texto: 'Texto inicial dentro do limite.' });
    expect(await salvarRascunhoCasoReviewTest(o.ctx, o.alvo, { revisao: 2, texto })).toEqual({ ok: true });
    const painel = await o.ler();
    expect(painel).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], aviso: `Resposta com ${texto.length} caracteres. O iFood aceita de 10 a 300. Envio bloqueado.` });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    expect([o.rotas, await o.linhas()]).toEqual([[], []]);
  }, 30_000);

  it('um limite de chamadas segura as operações e a próxima consulta da mesma loja', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    await o.executar({ http: 429, publicar: false, retryAfter: '3600' });
    const [linha] = await o.linhas();
    expect(linha).toMatchObject({ situacao: 'RECUSADA', motivo: 'limite-de-chamadas', http: 429 });
    expect(await o.ler()).toMatchObject({ operacoes: [], retomarEm: linha.retomarEm });
    expect((await o.solicitar('LIMITE')).ok).toBe(false);
    const consulta = { lojaId: o.lojaId, de: dia, ate: dia, anterior: o.alvo.recibo };
    expect(await solicitarConsultaPeriodoReviewTest(o.ctx, consulta)).toMatchObject({ ok: false, mensagem: expect.stringContaining('Aguarde o prazo') });
    expect((await lerConsultaPeriodoReviewTest(o.ctx, o.lojaId))?.prazoAtivo).toEqual(linha.retomarEm);
  }, 30_000);

  it.each([400, 422])('no teste de conflito, a recusa %i exige nova redação aprovada', async http => {
    const o = await prepararOperacao({ status: 'PUBLISHED', nota: 5 });
    expect((await o.ler())?.textoAprovado).toBe(o.texto);
    await o.solicitar('CONFLITO');
    await o.executar({ http, publicar: false });
    expect((await o.solicitar('CONFLITO')).ok).toBe(false);
    await o.aprovar('  ' + o.texto + '  ');
    expect(await o.ler()).toMatchObject({ operacoes: ['AUSENTE', 'LIMITE'], textoAprovado: null });
    const novo = 'Muito obrigado pelo comentário. Vamos rever o processo.';
    await o.salvar(novo);
    expect((await o.ler())?.textoAprovado).toBeNull();
    await o.aprovarSalvo();
    expect((await o.ler())?.textoAprovado).toBe(novo);
    expect((await o.solicitar('CONFLITO')).ok).toBe(true);
    expect(o.envios).toEqual([o.texto]);
  });

  it('prova o conflito em avaliação publicada e mantém os erros de leitura sem envio', async () => {
    const o = await prepararOperacao({ status: 'PUBLISHED', nota: 5 });
    expect(await o.ler()).toMatchObject({ operacoes: ['CONFLITO', 'AUSENTE', 'LIMITE'], aviso: null });
    expect((await o.solicitar('RESPONDER')).ok).toBe(false);
    await o.solicitar('CONFLITO');
    await o.executar({ http: 409, publicar: false });
    for (const operacao of ['AUSENTE', 'LIMITE'] as const) { expect((await o.solicitar(operacao)).ok).toBe(true); await o.executar(); }
    expect((await o.linhas()).map(l => [l.operacao, l.situacao, l.http, l.enviadoEm !== null])).toEqual([
      ['CONFLITO', 'RECUSADA', 409, true], ['AUSENTE', 'CONFIRMADA', 404, false], ['LIMITE', 'CONFIRMADA', 400, false]]);
    expect(o.envios).toHaveLength(1);
  }, 30_000);

  it('não repete o conflito de quatro estrelas após nova aprovação, listagem ou reserva anterior à trava', async () => {
    const o = await prepararOperacao({ status: 'PUBLISHED', nota: 4 });
    expect((await o.solicitar('CONFLITO')).ok).toBe(true);
    await o.executar({ http: 409, publicar: false });
    const [recusa] = await o.linhas();
    expect(recusa).toMatchObject({ situacao: 'RECUSADA', motivo: 'conflito', http: 409 });
    expect((await o.solicitar('CONFLITO')).ok).toBe(false);
    await o.aprovar('Agradecemos por nos contar sua experiência.');
    expect((await o.solicitar('CONFLITO')).ok).toBe(false);

    expect(await solicitarConsultaPeriodoReviewTest(o.ctx, { ...o.entrada, anterior: o.alvo.recibo })).toEqual({ ok: true });
    const { id, status, visibility, version } = o.detalhe;
    await o.gerar([4], { camposDoItem: () => ({ id: id.toUpperCase(), status, visibility, version }) });
    const recibo = (await lerConsultaPeriodoReviewTest(o.ctx, o.lojaId))!.recibo!.id;
    expect(recibo).not.toBe(o.alvo.recibo);
    const alvo = { ...o.alvo, recibo };
    expect(await lerOperacoesReviewTest(o.ctx, alvo, o.liberado)).toMatchObject({
      operacoes: ['AUSENTE', 'LIMITE'], revisao: 3, textoAprovado: null, aviso: expect.stringContaining('Conflito já conferido'),
    });
    expect((await solicitarOperacaoReviewTest(o.ctx, alvo, { operacao: 'CONFLITO', revisao: 3, anterior: recusa.id }, o.liberado)).ok).toBe(false);
    // Um pedido antigo já na fila também precisa parar antes do POST.
    const { parceiroId, lojaId, sugestaoId, usuarioId } = recusa;
    await o.cliente.operacaoReviewTest.create({ data: { parceiroId, lojaId, sugestaoId, usuarioId, reciboId: recibo, revisao: 3, operacao: 'CONFLITO' } });
    await o.executar();
    expect((await o.linhas())[1]).toMatchObject({ situacao: 'BLOQUEADA', enviadoEm: null });
    expect(o.envios).toEqual([o.texto]);
  }, 30_000);

  it('o banco recusa apagar, reabrir ou desviar uma operação registrada', async () => {
    const o = await prepararOperacao();
    await o.solicitar('LIMITE');
    const [{ id }] = await o.linhas();
    const mudar = (sql: string) => cru(db, perfil, o.parceiroId, sql, id);
    await expect(mudar(`UPDATE "OperacaoReviewTest" SET situacao='CONFIRMADA',motivo='x',"concluidoEm"=now() WHERE id=$1`)).rejects.toThrow();
    await mudar(`UPDATE "OperacaoReviewTest" SET posse=gen_random_uuid() WHERE id=$1`);
    for (const sql of [`UPDATE "OperacaoReviewTest" SET situacao='ENVIANDO',"enviadoEm"=now() WHERE id=$1`,
      `UPDATE "OperacaoReviewTest" SET situacao='RECUSADA',motivo='x',"concluidoEm"=now(),posse=NULL WHERE id=$1`,
      `UPDATE "OperacaoReviewTest" SET operacao='RESPONDER' WHERE id=$1`, `DELETE FROM "OperacaoReviewTest" WHERE id=$1`]) {
      await expect(mudar(sql), sql).rejects.toThrow();
    }
    await mudar(`UPDATE "OperacaoReviewTest" SET situacao='CONFIRMADA',motivo='limite-conferido',"concluidoEm"=now(),posse=NULL WHERE id=$1`);
    await expect(mudar(`UPDATE "OperacaoReviewTest" SET situacao='BLOQUEADA' WHERE id=$1`)).rejects.toThrow();
  }, 30_000);

  it('depois da reserva do envio, o banco só aceita recusa com HTTP oficial', async () => {
    const o = await prepararOperacao();
    await o.solicitar('RESPONDER');
    const [{ id }] = await o.linhas();
    await o.mudar(id, 'posse=gen_random_uuid()');
    await o.mudar(id, `situacao='ENVIANDO',"enviadoEm"=clock_timestamp()`);
    const fim = `motivo='x',"concluidoEm"=now(),posse=NULL`;
    for (const sql of [`situacao='BLOQUEADA',${fim}`, `situacao='BLOQUEADA',"enviadoEm"=NULL,${fim}`, `situacao='RECUSADA',${fim}`,
      `situacao='RECUSADA',http=201,${fim}`, `situacao='RECUSADA',http=503,${fim}`]) await expect(o.mudar(id, sql), sql).rejects.toThrow();
    await o.mudar(id, `situacao='RECUSADA',http=422,${fim}`);
    expect(await o.linhas()).toMatchObject([{ situacao: 'RECUSADA', http: 422 }]);
  }, 30_000);
});
