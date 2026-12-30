import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { desligarConexao, ligarConexao } from '@/lib/integracoes/core/conexoes';
import { enviarAckPendenteIfood, gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { gravarPedidoVendaIfood } from '@/lib/integracoes/ifood/pedido-venda';
import { resolverRecebimentoPedidoTest } from '@/lib/integracoes/ifood/recebimento-pedido-test';
import { listarRecebimentosEventsTest, resolverOrigemEventsTest } from '@/lib/integracoes/ifood/origem-events-test';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { lerFilaDaCozinha } from '@/lib/erp/cozinha-pedidos';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ALCANCE_FLOWFOODS, type Alcance } from '@/lib/erp/permissoes';
import { registrarObservacaoOfertaFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import { situacaoAcompanhamentoCozinha } from '@/lib/integracoes/core/acompanhamento-cozinha-test';
import { lerOperacaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';
import { lerJanelaEventsTest, registrarRodadaJanelaEventsTest, reservarRodadaJanelaEventsTest,
  rodadaJanelaEventsTestVigente, solicitarJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import { concluirImportacaoDaJanela, enfileirarRecebimentosDaJanela,
  reservarImportacaoDaJanela } from '@/lib/integracoes/core/importacao-recebimento-janela-test';

const URL_TESTE = process.env.ERP_DB_TESTE;
const AUTOR = 'QA sintético de Events';
const CRIACAO_NO_IFOOD = '2026-11-28T10:00:00.123456789-03:00';
type EnviarAck = Parameters<typeof enviarAckPendenteIfood>[2];

function evento(merchantId: string) {
  return {
    id: `evt_${randomUUID()}`, orderId: randomUUID(), merchantId,
    code: 'PLC', fullCode: 'PLACED', createdAt: CRIACAO_NO_IFOOD,
    category: 'FOOD', salesChannel: 'IFOOD',
  };
}

function lote(...eventos: ReturnType<typeof evento>[]) {
  return { status: 200, dados: eventos };
}

describe.skipIf(!URL_TESTE)('iFood Events · inbox e ACK em PostgreSQL real', { timeout: 120_000 }, () => {
  let db: PrismaClient;
  let outraConexao: PrismaClient;
  let perfil: PerfilDoBanco;
  const parceiros: string[] = [];
  const apps: string[] = [];
  const operadores: string[] = [];

  beforeAll(async () => {
    const url = new URL(URL_TESTE!);
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('ERP_DB_TESTE precisa ser local.');
    db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    outraConexao = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    perfil = await perfilDoBanco(db);
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      if (operadores.length) await db.user.deleteMany({ where: { id: { in: operadores } } });
      if (apps.length > 0) {
        await db.$transaction(async tx => {
          await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
          await tx.$executeRawUnsafe('DELETE FROM "IntegracaoApp" WHERE id = ANY($1::text[])', apps);
          await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
        });
      }
    } finally {
      await Promise.all([db.$disconnect(), outraConexao.$disconnect()]);
    }
  }, 120_000);

  async function criarParceiro() {
    const sufixo = randomUUID();
    const { id } = await db.parceiroFlow.create({ data: {
      nome: `Parceiro sintético Events ${sufixo}`, slug: `events-${sufixo}`, status: 'ATIVO', homologacaoDeIntegracao: true,
    } });
    parceiros.push(id);
    return doParceiro(id, db);
  }

  async function criarLoja(cliente: ClienteDoParceiro) {
    const sufixo = randomUUID();
    return cliente.loja.create({ data: { parceiroId: cliente.parceiroId, nome: `Loja sintética Events ${sufixo}`, slug: `events-${sufixo}` } });
  }

  async function criarApp() {
    const app = await db.integracaoApp.create({ data: {
      provedor: 'IFOOD', ambiente: 'TEST', nome: AUTOR, categoria: 'TEST', clientId: randomUUID(),
      nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT'], criadoPorNome: AUTOR,
    } });
    apps.push(app.id);
    return app.id;
  }

  async function massa(existente?: ClienteDoParceiro) {
    const cliente = existente ?? await criarParceiro();
    const loja = await criarLoja(cliente);
    const merchantId = randomUUID();
    const conexao = await ligarConexao(cliente, {
      provedor: 'IFOOD', ambiente: 'TEST', lojaId: loja.id, idExterno: merchantId, nomeExterno: 'Loja externa sintética',
    }, { nome: AUTOR });
    if (!conexao.ok) throw new Error('A conexão sintética de Events não foi criada.');
    const appId = await criarApp();
    return {
      cliente, concorrente: doParceiro(cliente.parceiroId, outraConexao),
      alvo: { lojaId: loja.id, conexaoId: conexao.id, appId, merchantId, ambiente: 'TEST' as const },
    };
  }

  const comEventos = { situacao: 'OK', novos: 1, reentregues: 0, httpPolling: 200, ack: 'aceito' } as const;
  const semEventos = { situacao: 'OK', novos: 0, reentregues: 0, httpPolling: 204, ack: 'sem-lote-disponivel' } as const;

  // O dono do banco local ajusta apenas os recibos sintéticos da mesma origem, preservando sua ordem.
  async function transcorrerIntervalo(id: string, segundos = 34) {
    await db.$transaction(async tx => {
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" NO FORCE ROW LEVEL SECURITY`;
      await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" DISABLE TRIGGER "JanelaEventsTest_confere"`;
      await tx.$executeRaw`UPDATE "JanelaEventsTest" j SET
          "solicitadoEm"="solicitadoEm"-delta, "limiteEm"="limiteEm"-delta,
          "proximaEm"="proximaEm"-delta, "concluidoEm"="concluidoEm"-delta,
          "expiraEm"="expiraEm"-delta, "amostraAte"="amostraAte"-delta
        FROM (SELECT "parceiroId","conexaoId","appId",make_interval(secs => ${segundos}::int) AS delta
              FROM "JanelaEventsTest" WHERE id=${id}) origem
        WHERE (j."parceiroId",j."conexaoId",j."appId")=(origem."parceiroId",origem."conexaoId",origem."appId")`;
      await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" ENABLE TRIGGER "JanelaEventsTest_confere"`;
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" FORCE ROW LEVEL SECURITY`;
    });
  }

  async function prepararOferta(cliente: ClienteDoParceiro, alvo: Awaited<ReturnType<typeof massa>>['alvo']) {
    const { conexaoId, appId, merchantId } = alvo;
    await cliente.integracaoConexaoModulo.create({ data: {
      parceiroId: cliente.parceiroId, conexaoId, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: AUTOR,
    } });
    const itemId = randomUUID();
    await registrarObservacaoOfertaFicha(cliente, { ...alvo, marcaId: null, marcaAtiva: true }, {
      ambiente: 'TEST', appId, merchantId, itemId, catalogoId: 'menu', grupoId: 'grupo', contexto: 'DEFAULT',
      itemContextoId: randomUUID(), categoriaId: 'cat', codigoExterno: null, preco: 25, listagem: 'presente',
      statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE', statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE',
      observadoEm: new Date().toISOString(), consultaSha256: createHash('sha256')
        .update(JSON.stringify([appId,merchantId,'menu',itemId,'DEFAULT'])).digest('hex'),
    });
    const { id: ofertaId } = await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { lojaId: alvo.lojaId } });
    return { ofertaId, itemId };
  }

  async function prepararAcompanhamento(pertoDoLimite = false) {
    const { cliente, concorrente, alvo } = await massa();
    const { parceiroId } = cliente;
    const { lojaId, conexaoId, appId, merchantId } = alvo;
    const { id: usuarioId } = await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } });
    operadores.push(usuarioId);
    await mudarLiberacao(cliente, 'pedidos-na-cozinha', true, AUTOR);
    const { ofertaId, itemId } = await prepararOferta(cliente, alvo);
    const parceiro = await db.parceiroFlow.findFirstOrThrow({ where: { id: parceiroId } });
    const ctx = { cliente, parceiro, sessao: { userId: usuarioId, autorNome: AUTOR },
      alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, null)).toMatchObject({ ok: true });
    const manual = (await reservarRodadaJanelaEventsTest(cliente))!;
    const criadoEm = new Date(Date.now() - (pertoDoLimite ? 3_565_000 : 3000));
    const original = { ...evento(merchantId), createdAt: criadoEm.toISOString() };
    await gravarLoteEventsIfood(cliente, alvo, lote(original), (tx, ids) => enfileirarRecebimentosDaJanela(tx, manual, ids));
    const confirmarAck = () => enviarAckPendenteIfood(cliente, alvo, async () => ({ status: 202 }));
    expect(await confirmarAck()).toMatchObject({ situacao: 'aceito' });
    expect(await registrarRodadaJanelaEventsTest(cliente, manual, comEventos)).toBe(true);
    const reserva = (await reservarImportacaoDaJanela(cliente))!;
    const { pedidoId } = await gravarPedidoVendaIfood(cliente, { ...alvo, eventoId: original.id, pedidoId: original.orderId }, {
      id: original.orderId, merchant: { id: merchantId }, category: 'FOOD', isTest: true, displayId: '1234',
      orderType: 'DELIVERY', delivery: { deliveredBy: 'MERCHANT' }, orderTiming: 'IMMEDIATE', createdAt: original.createdAt,
      total: { subTotal: 25, orderAmount: 25 }, items: [{ id: itemId, uniqueId: randomUUID(), index: 0, name: AUTOR, quantity: 1 }],
    });
    expect(await concluirImportacaoDaJanela(cliente, reserva, { estado: 'IMPORTADO', httpOrders: 200, revisao: 1 })).toBe(true);
    const { revisao, detalheSha256 } = await cliente.pedidoVenda.findFirstOrThrow();
    const eventoDoPedido = (codigo: string) => ({ ...original, id: randomUUID(), fullCode: codigo, code: codigo, createdAt: new Date().toISOString() });
    if (pertoDoLimite) {
      await gravarLoteEventsIfood(cliente, alvo, lote(eventoDoPedido('CONFIRMED')));
      await confirmarAck();
    }
    const { id } = await cliente.comandoCozinhaTest.create({ data: { parceiroId, lojaId, appId, conexaoId, merchantId,
      usuarioId, pedidoId, revisao, detalheSha256, limiteEm: new Date(Date.now() + 20_000),
      acao: pertoDoLimite ? 'PREPARAR' : 'CONFIRMAR', estadoObservado: pertoDoLimite ? 'CONFIRMED' : 'PLACED' } });
    async function enviar(situacao: 'ACEITO' | 'INCERTO' | 'RECUSADO') {
      await cliente.comandoCozinhaTest.update({ where: { id }, data: { posse: randomUUID() } });
      await cliente.sql`UPDATE "ComandoCozinhaTest" SET situacao='ENVIANDO',"enviadoEm"=clock_timestamp()
        WHERE "parceiroId"=${parceiroId} AND id=${id} RETURNING id`;
      await cliente.comandoCozinhaTest.update({ where: { id }, data: {
        situacao, http: situacao === 'ACEITO' ? 202 : null, posse: null, concluidoEm: new Date(),
      } });
    }
    return { cliente, concorrente, alvo, ctx, ofertaId, manual, pedidoId, criadoEm, enviar, original, confirmarAck, eventoDoPedido };
  }

  it.each(['CONCLUDED', 'CANCELLED'])('segue o pedido comandado até %s com um único receptor e mantém a janela original', async terminal => {
    const { cliente, concorrente, alvo, ctx, ofertaId, manual, pedidoId, enviar, original, confirmarAck, eventoDoPedido } = await prepararAcompanhamento();
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBeNull();
    await enviar('ACEITO');
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBe('AGUARDANDO');
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: false });
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    await transcorrerIntervalo(manual.id);
    const rodada = (await Promise.all([reservarRodadaJanelaEventsTest(cliente), reservarRodadaJanelaEventsTest(concorrente)]))
      .filter(r => !!r);
    expect(rodada).toHaveLength(1);
    const [primeira] = rodada;
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBe('ATIVO');
    expect(primeira).toMatchObject({ acompanhamentoPedidoId: pedidoId, merchantId: alvo.merchantId, appId: alvo.appId });
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: false });
    expect(await lerJanelaEventsTest(ctx, ofertaId)).toMatchObject({ id: manual.id, estado: 'COM_EVENTOS', importarPedidos: true });
    expect(await rodadaJanelaEventsTestVigente(cliente, primeira)).toBe(true);
    expect(await rodadaJanelaEventsTestVigente(cliente, { ...primeira, acompanhamentoPedidoId: null })).toBe(false);
    const outroPedido = { ...eventoDoPedido('CANCELLED'), orderId: randomUUID() };
    await gravarLoteEventsIfood(cliente, alvo, lote(original, outroPedido, eventoDoPedido('CONFIRMED')));
    expect(await rodadaJanelaEventsTestVigente(cliente, primeira, true)).toBe(true);
    expect(await confirmarAck()).toMatchObject({ situacao: 'aceito', quantidade: 3 });
    expect(await registrarRodadaJanelaEventsTest(cliente, primeira, { ...comEventos, novos: 2, reentregues: 1 })).toBe(true);
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: false });
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    await transcorrerIntervalo(primeira.id);
    const segunda = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(segunda.acompanhamentoPedidoId).toBe(pedidoId);
    await gravarLoteEventsIfood(cliente, alvo, lote(eventoDoPedido(terminal)));
    expect(await rodadaJanelaEventsTestVigente(cliente, segunda)).toBe(false);
    expect(await rodadaJanelaEventsTestVigente(cliente, segunda, true)).toBe(true);
    expect(await confirmarAck()).toMatchObject({ situacao: 'aceito' });
    expect(await registrarRodadaJanelaEventsTest(cliente, segunda, comEventos)).toBe(true);
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBe('ENCERRADO');
    await transcorrerIntervalo(segunda.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.importacaoRecebimentoJanelaTest.count()).toBe(1);
    expect(await cliente.janelaEventsTest.count()).toBe(3);
    expect(await cliente.comandoCozinhaTest.count()).toBe(1);
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: true });
  });

  it('mostra só o recibo automático do pedido autorizado, inclusive após perda de posse e nova janela manual', async () => {
    const { cliente, alvo, ctx, ofertaId, manual, pedidoId, enviar } = await prepararAcompanhamento();
    const ler = () => lerOperacaoCozinhaTest(ctx, alvo.lojaId, pedidoId);
    await enviar('ACEITO');
    expect((await ler())?.ultimaJanela).toBeNull();
    await transcorrerIntervalo(manual.id);
    const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect((await ler())?.ultimaJanela).toMatchObject({ estado: 'ABERTA', tentativas: 1, rodadasConfirmadas: 0 });
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada, semEventos)).toBe(true);
    await transcorrerIntervalo(rodada.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toMatchObject({ id: rodada.id, tentativas: 2 });
    await transcorrerIntervalo(rodada.id);
    await transcorrerIntervalo(rodada.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    const janela = await cliente.janelaEventsTest.findFirstOrThrow({ where: { id: rodada.id } });
    expect(janela).toMatchObject({ estado: 'FALHA', httpPolling: 204, ack: 'sem-lote-disponivel' });
    const recibo = { estado: 'FALHA', solicitadoEm: janela.solicitadoEm, tentativas: 2, rodadasConfirmadas: 1 };
    const antes = await ler();
    expect(antes?.ultimaJanela).toEqual(recibo);
    expect(antes).toMatchObject({ estado: 'PLACED', acoes: [], acompanharAte: null });
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: true });
    expect((await ler())?.ultimaJanela).toEqual(recibo);
    expect(await cliente.janelaEventsTest.count()).toBe(3);
    expect(await cliente.comandoCozinhaTest.count()).toBe(1);
    expect(await lerOperacaoCozinhaTest(ctx, randomUUID(), pedidoId)).toBeNull();
    expect(await lerOperacaoCozinhaTest({ ...ctx, cliente: await criarParceiro() }, alvo.lojaId, pedidoId)).toBeNull();
    expect(await lerOperacaoCozinhaTest({ ...ctx, sessao: { ...ctx.sessao, userId: randomUUID() } }, alvo.lojaId, pedidoId)).toBeNull();
    expect(await lerOperacaoCozinhaTest({ ...ctx, podeEscrever: false }, alvo.lojaId, pedidoId)).toBeNull();
    await mudarLiberacao(cliente, 'pedidos-na-cozinha', false, AUTOR);
    expect(await ler()).toBeNull();
  });

  it('pula a 10ª rodada automática sem 45 s, renova a janela íntegra e para ao perder a posse seguinte', async () => {
    const { cliente, concorrente, manual, pedidoId, enviar, ctx, alvo } = await prepararAcompanhamento();
    await enviar('ACEITO');
    await transcorrerIntervalo(manual.id);
    let id = '';
    for (let n = 1; n <= 9; n++) {
      const r = (await reservarRodadaJanelaEventsTest(cliente))!;
      id ||= r.id;
      expect(r).toMatchObject({ id, tentativas: n });
      expect(await registrarRodadaJanelaEventsTest(cliente, r, semEventos)).toBe(true);
      await transcorrerIntervalo(id, 31);
    }
    // A nona coube com cerca de 52 s. A décima já venceu o intervalo entre consultas,
    // mas só restam cerca de 21 s na janela. Nenhum worker deve tomar a posse.
    const antes = await cliente.janelaEventsTest.findFirstOrThrow({ where: { id } });
    const [{ agora }] = await cliente.sql<{ agora: Date }>`SELECT clock_timestamp() AS agora`;
    expect(antes.proximaEm.getTime()).toBeLessThanOrEqual(agora.getTime());
    expect(antes.limiteEm.getTime() - agora.getTime()).toBeGreaterThan(0);
    expect(antes.limiteEm.getTime() - agora.getTime()).toBeLessThan(45_000);
    expect(await Promise.all([reservarRodadaJanelaEventsTest(cliente), reservarRodadaJanelaEventsTest(concorrente)]))
      .toEqual([null, null]);
    expect(await cliente.janelaEventsTest.findFirst({ where: { id } })).toMatchObject({
      estado: 'ABERTA', posse: null, expiraEm: null, limiteEm: antes.limiteEm, tentativas: 9, rodadasConfirmadas: 9,
    });
    await transcorrerIntervalo(id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.janelaEventsTest.findFirst({ where: { id } })).toMatchObject({ estado: 'EXPIRADA', rodadasConfirmadas: 9 });
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBe('AGUARDANDO');
    await transcorrerIntervalo(id);
    const seguinte = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(seguinte.id).not.toBe(id);
    expect(seguinte).toMatchObject({ acompanhamentoPedidoId: pedidoId, tentativas: 1 });
    await transcorrerIntervalo(seguinte.id);
    await transcorrerIntervalo(seguinte.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBe('INTERROMPIDO');
    expect((await lerOperacaoCozinhaTest(ctx, alvo.lojaId, pedidoId))?.ultimaJanela).toEqual({
      estado: 'FALHA', solicitadoEm: expect.any(Date), tentativas: 1, rodadasConfirmadas: 0,
    });
    await transcorrerIntervalo(seguinte.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.janelaEventsTest.count()).toBe(3);
  });

  it('pula a automática sem margem e atende na mesma passagem a janela manual de outra loja do parceiro', async () => {
    const { cliente, concorrente, ctx, manual, enviar } = await prepararAcompanhamento();
    await enviar('ACEITO');
    await transcorrerIntervalo(manual.id);
    const automatica = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(await registrarRodadaJanelaEventsTest(cliente, automatica, semEventos)).toBe(true);
    await transcorrerIntervalo(automatica.id, 265);

    const { alvo } = await massa(cliente);
    const { ofertaId } = await prepararOferta(cliente, alvo);
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, null)).toMatchObject({ ok: true });
    // A automática tem prioridade temporal, mas a reserva deve chegar à segunda origem sem novo ciclo do worker.
    const outra = (await reservarRodadaJanelaEventsTest(concorrente))!;
    expect(outra).toMatchObject({ ofertaId, lojaId: alvo.lojaId, acompanhamentoPedidoId: null, tentativas: 1 });
    expect(await registrarRodadaJanelaEventsTest(concorrente, outra, semEventos)).toBe(true);
    await transcorrerIntervalo(outra.id, 265);
    // Com cerca de 35 s restantes, a manual ainda pode obter uma posse limitada ao fim de sua janela.
    const curta = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(curta).toMatchObject({ id: outra.id, acompanhamentoPedidoId: null, tentativas: 2 });
    expect(curta.expiraEm).toEqual(curta.limiteEm);
    expect(await cliente.janelaEventsTest.findFirst({ where: { id: automatica.id } })).toMatchObject({
      estado: 'ABERTA', posse: null, tentativas: 1, rodadasConfirmadas: 1,
    });
  });

  it('não cria acompanhamento de um pedido só importado, pendente ou recusado', async () => {
    const { cliente, manual, enviar } = await prepararAcompanhamento();
    await transcorrerIntervalo(manual.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    await enviar('RECUSADO');
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.janelaEventsTest.count()).toBe(1);
  });

  it('não abre janela automática quando restam cerca de 35 s até completar uma hora do pedido', async () => {
    const { cliente, manual, criadoEm, enviar } = await prepararAcompanhamento(true);
    await enviar('INCERTO');
    await transcorrerIntervalo(manual.id);
    const [{ agora }] = await cliente.sql<{ agora: Date }>`SELECT clock_timestamp() AS agora`;
    const restante = criadoEm.getTime() + 3_600_000 - agora.getTime();
    expect(restante).toBeGreaterThan(0);
    expect(restante).toBeLessThan(45_000);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.janelaEventsTest.count()).toBe(1);
  });

  it('libera a recepção manual ao completar uma hora, mesmo se a janela automática ainda teria prazo', async () => {
    const { cliente, manual, pedidoId, enviar, ctx, ofertaId } = await prepararAcompanhamento();
    await enviar('ACEITO');
    await transcorrerIntervalo(manual.id);
    const automatica = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(await registrarRodadaJanelaEventsTest(cliente, automatica, semEventos)).toBe(true);
    await transcorrerIntervalo(automatica.id);
    // Avança o relógio apenas no pedido sintético. A janela continua com mais de quatro minutos.
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('app.parceiro_id', ${cliente.parceiroId}, true)`;
      await tx.$executeRaw`ALTER TABLE "PedidoVenda" DISABLE TRIGGER "PedidoVenda_origem"`;
      await tx.$executeRaw`UPDATE "PedidoVenda" SET "criadoNoIfoodEm"=clock_timestamp()-interval '60 minutes 1 second'
        WHERE "parceiroId"=${cliente.parceiroId} AND id=${pedidoId} AND ambiente='TEST'`;
      await tx.$executeRaw`ALTER TABLE "PedidoVenda" ENABLE TRIGGER "PedidoVenda_origem"`;
    });
    expect(await cliente.transacao(tx => situacaoAcompanhamentoCozinha(tx, pedidoId))).toBe('ENCERRADO');
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: true });
    const anterior = await cliente.janelaEventsTest.findFirstOrThrow({ where: { id: automatica.id } });
    expect(anterior).toMatchObject({ estado: 'EXPIRADA', tentativas: 1, rodadasConfirmadas: 1, posse: null });
    expect(anterior.concluidoEm!.getTime()).toBeLessThan(anterior.limiteEm.getTime());
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
  });

  it('interrompe o acompanhamento ao perder o módulo durante uma rodada automática', async () => {
    const { cliente, manual, enviar, ctx, ofertaId } = await prepararAcompanhamento();
    await enviar('INCERTO');
    await transcorrerIntervalo(manual.id);
    const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(await rodadaJanelaEventsTestVigente(cliente, rodada)).toBe(true);
    await mudarLiberacao(cliente, 'pedidos-na-cozinha', false, AUTOR);
    expect(await rodadaJanelaEventsTestVigente(cliente, rodada)).toBe(false);
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada, comEventos)).toBe(true);
    await mudarLiberacao(cliente, 'pedidos-na-cozinha', true, AUTOR);
    await transcorrerIntervalo(rodada.id);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await cliente.janelaEventsTest.findFirst({ where: { id: rodada.id } })).toMatchObject({ estado: 'FALHA' });
    expect(await solicitarJanelaEventsTest(ctx, ofertaId, manual.id)).toMatchObject({ ok: true });
  });

  async function caixa(cliente: ClienteDoParceiro) {
    return cliente.transacao(async tx => ({
      eventos: await tx.integracaoEventoIfood.findMany({ orderBy: { id: 'asc' } }),
      acks: await tx.integracaoEventoIfoodAck.findMany({ orderBy: { id: 'asc' } }),
    }));
  }

  it('admite apenas a conexão ativa de uma loja de homologação com MERCHANT autorizado para o mesmo app', async () => {
    const { cliente, alvo } = await massa();
    const resolver = () => resolverOrigemEventsTest(cliente.parceiroId, alvo.conexaoId, alvo.appId, db);
    await expect(resolver()).resolves.toBeNull();
    const modulo = await cliente.integracaoConexaoModulo.create({ data: {
      parceiroId: cliente.parceiroId, conexaoId: alvo.conexaoId, appId: alvo.appId, modulo: 'MERCHANT', criadoPorNome: AUTOR,
    } });
    await expect(resolver()).resolves.toBeNull();
    await cliente.integracaoConexaoModulo.update({ where: { id: modulo.id }, data: { estado: 'AUTORIZADO' } });
    await expect(resolver()).resolves.toEqual(alvo);
    const outro = await criarParceiro(), outroApp = await criarApp();
    await expect(resolverOrigemEventsTest(outro.parceiroId, alvo.conexaoId, alvo.appId, db)).resolves.toBeNull();
    await expect(resolverOrigemEventsTest(cliente.parceiroId, alvo.conexaoId, outroApp, db)).resolves.toBeNull();
    await cliente.integracaoConexaoModulo.update({ where: { id: modulo.id }, data: { estado: 'ATIVO', ativadoPorNome: AUTOR, ativadoEm: new Date() } });
    await expect(resolver()).resolves.toEqual(alvo);
    await cliente.loja.update({ where: { id: alvo.lojaId }, data: { ativa: false } });
    await expect(resolver()).resolves.toBeNull();
    await cliente.loja.update({ where: { id: alvo.lojaId }, data: { ativa: true } });
    await db.parceiroFlow.update({ where: { id: cliente.parceiroId }, data: { status: 'SUSPENSO' } });
    await expect(resolver()).resolves.toBeNull();
  });

  it('lista IDs internos do lote FOOD da mesma origem, inclusive reentrega depois de religar o merchant', async () => {
    const { cliente, alvo } = await massa(), outroApp = await criarApp();
    const parceiroId = cliente.parceiroId;
    await cliente.integracaoConexaoModulo.create({ data: {
      parceiroId, conexaoId: alvo.conexaoId, appId: alvo.appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: AUTOR,
    } });
    const food = evento(alvo.merchantId), legado = { ...evento(alvo.merchantId), category: null };
    const outroCodigo = { ...evento(alvo.merchantId), fullCode: 'DELIVERY_STATUS' };
    const foraDoLote = evento(alvo.merchantId);
    await gravarLoteEventsIfood(cliente, alvo, { status: 200, dados: [food, legado, outroCodigo, foraDoLote] });
    await gravarLoteEventsIfood(cliente, { ...alvo, appId: outroApp }, lote(food));
    const ids = [food.id, legado.id, outroCodigo.id, food.id];
    const acks = await cliente.integracaoEventoIfoodAck.findMany({
      where: { appId: alvo.appId, evento: { eventoId: { in: [food.id, legado.id] } } }, select: { id: true }, orderBy: { id: 'asc' },
    });
    const esperados = acks.map(ack => ack.id);
    expect(esperados).toHaveLength(2);
    await expect(listarRecebimentosEventsTest(parceiroId, alvo, ids, db)).resolves.toEqual(esperados);
    await expect(listarRecebimentosEventsTest(parceiroId, { ...alvo, lojaId: 'outra' }, ids, db)).resolves.toEqual([]);
    await expect(listarRecebimentosEventsTest(parceiroId, { ...alvo, merchantId: randomUUID() }, ids, db)).resolves.toEqual([]);
    await expect(listarRecebimentosEventsTest(parceiroId, { ...alvo, appId: outroApp }, ids, db)).resolves.toEqual([]);
    await expect(listarRecebimentosEventsTest(parceiroId, alvo, [], db)).resolves.toEqual([]);
    await desligarConexao(cliente, alvo.conexaoId, AUTOR);
    await expect(listarRecebimentosEventsTest(parceiroId, alvo, ids, db)).resolves.toEqual([]);
    const nova = await ligarConexao(cliente, {
      provedor: 'IFOOD', ambiente: 'TEST', lojaId: alvo.lojaId, idExterno: alvo.merchantId, nomeExterno: AUTOR,
    }, { nome: AUTOR });
    if (!nova.ok) throw new Error('A reconexão sintética falhou.');
    const atual = { ...alvo, conexaoId: nova.id };
    await cliente.integracaoConexaoModulo.create({ data: {
      parceiroId, conexaoId: nova.id, appId: alvo.appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: AUTOR,
    } });
    await gravarLoteEventsIfood(cliente, atual, lote(food));
    await expect(listarRecebimentosEventsTest(parceiroId, atual, ids, db)).resolves.toEqual(esperados);
  });

  it('KDS: separa evento sem detalhe, itens e estado recente por loja/ambiente e restringe a URL direta', async () => {
    const { cliente, alvo } = await massa(), outro = await massa(), vizinha = await criarLoja(cliente);
    const alcance = (loja: string): Alcance => ({ nivel: 'LOJA', lojas: [loja], permissoes: new Set(['kds.ver']) });
    const ctx = { parceiroId: cliente.parceiroId, homologacaoDeIntegracao: true };
    const formas = { loja: alvo.lojaId };
    expect(await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), ctx, formas)).toMatchObject({ motivo: 'bloqueada' });
    for (const c of [cliente, outro.cliente]) await mudarLiberacao(c, 'pedidos-na-cozinha', true, AUTOR);
    expect(await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), ctx, formas)).toMatchObject({ ok: true, pedidos: [], pendentes: [] });
    const colocado = evento(alvo.merchantId);
    const novoEvento = (codigo: string, data: string) => ({
      ...colocado, fullCode: codigo, code: codigo, id: randomUUID(), createdAt: data,
    });
    const disputa = { ...evento(alvo.merchantId), fullCode: 'HANDSHAKE_DISPUTE' };
    await gravarLoteEventsIfood(cliente, alvo, lote(colocado, disputa));
    const pendente = await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), ctx, formas);
    expect(pendente).toMatchObject({ pedidos: [], pendentes: [{ numero: colocado.orderId.slice(-8), codigo: 'PLACED' }] });
    const item = { id: randomUUID(), uniqueId: randomUUID(), index: 0, name: 'Prato', quantity: 1, unit: 'UN',
      options: [{ id: randomUUID(), name: 'Guarnição', quantity: 2, customizations: [{ id: randomUUID(), name: 'Molho', quantity: 1 }] }] };
    const segunda = { ...item, index: 1, uniqueId: randomUUID(), options: [] };
    const { pedidoId: id } = await gravarPedidoVendaIfood(cliente, { ...alvo, eventoId: colocado.id, pedidoId: colocado.orderId }, {
      id: colocado.orderId, merchant: { id: alvo.merchantId }, category: 'FOOD', isTest: true, displayId: '4321', salesChannel: 'IFOOD',
      orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', createdAt: colocado.createdAt, total: { subTotal: 10, orderAmount: 10 }, items: [item, segunda],
    });
    const confirmado = novoEvento('CONFIRMED', '2026-11-28T13:00:00.123456790Z');
    const despachado = novoEvento('DISPATCHED', '2026-11-28T10:00:00.123456791-03:00');
    await gravarLoteEventsIfood(cliente, alvo, lote(despachado, confirmado));
    const filtros = { ...formas, pedido: id };
    expect(await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), ctx, formas)).toMatchObject({ pedidos: [{ id, estado: 'DISPATCHED', conflito: false }], pendentes: [] });
    expect(await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), ctx, filtros)).toMatchObject({ detalhe: {
      numero: '4321', estado: 'DISPATCHED', revisao: 1, conflito: false,
      itens: [{ chave: item.uniqueId, quantidade: '1', complementos: [{ personalizacoes: [{ nome: 'Molho' }] }] }, { chave: segunda.uniqueId, complementos: [] }],
      eventos: [{ codigo: 'DISPATCHED' }, { codigo: 'CONFIRMED' }, { codigo: 'PLACED' }],
    } });
    expect(await lerFilaDaCozinha(cliente, alcance(vizinha.id), ctx, { loja: vizinha.id, pedido: id })).toMatchObject({ ok: false });
    expect(await lerFilaDaCozinha(cliente, alcance(vizinha.id), ctx, filtros)).toMatchObject({ ok: false });
    expect(await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), { ...ctx, homologacaoDeIntegracao: false }, filtros)).toMatchObject({ ok: false });
    expect(await lerFilaDaCozinha(outro.cliente, alcance(outro.alvo.lojaId), { ...ctx, parceiroId: outro.cliente.parceiroId }, { loja: outro.alvo.lojaId, pedido: id })).toMatchObject({ ok: false });
    await gravarLoteEventsIfood(cliente, alvo, lote(novoEvento('PLACED', '2026-11-29T00:00:00Z')));
    expect(await lerFilaDaCozinha(cliente, alcance(alvo.lojaId), ctx, filtros)).toMatchObject({ detalhe: { conflito: true, estado: 'PLACED', revisao: 1 } });
  });

  it('hidrata uma origem recebida, preserva linhas distintas e não regride em reentrega concorrente ou atrasada', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const plc = evento(alvo.merchantId);
    const cfm = { ...plc, id: randomUUID(), code: 'CFM', fullCode: 'CONFIRMED', createdAt: '2026-11-28T13:00:00.123456790Z' };
    const consulta = { ...alvo, eventoId: plc.id, pedidoId: plc.orderId };
    const item = { id: randomUUID(), uniqueId: randomUUID(), index: 0, name: 'Produto sintético', quantity: 1.5, unit: 'KG',
      options: [{ id: randomUUID(), name: 'Extra', quantity: 1, customizations: [{ id: randomUUID(), name: 'Pequeno', quantity: 2 }] }] };
    const segunda = { ...item, index: 1, uniqueId: randomUUID(), quantity: 2 };
    const detalhe = {
      id: plc.orderId, merchant: { id: alvo.merchantId }, category: 'FOOD', isTest: true, displayId: '0478', salesChannel: 'IFOOD',
      orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', createdAt: '2026-11-28T13:00:00Z', total: { subTotal: 10, orderAmount: 10 },
      customer: { name: 'NOME_PRIVADO' }, items: [{...item, observations: 'TEXTO_PRIVADO'}, segunda],
    };
    await expect(gravarPedidoVendaIfood(cliente, consulta, detalhe)).rejects.toMatchObject({ codigo: 'ALVO' });
    await gravarLoteEventsIfood(cliente, alvo, lote(plc, cfm));
    const resultados = await Promise.all([cliente, concorrente].map(c => gravarPedidoVendaIfood(c, consulta, detalhe)));
    expect(resultados.map(r => r.situacao).sort()).toEqual(['criado', 'reentregue']);
    const id = resultados[0].pedidoId;
    expect(resultados[1]).toMatchObject({ pedidoId: id, revisao: 1 });
    const confirmacao = await cliente.integracaoEventoIfoodAck.findFirstOrThrow({
      where: { appId: alvo.appId, evento: { eventoId: cfm.id } }, select: { id: true },
    });
    await expect(resolverRecebimentoPedidoTest(cliente.parceiroId, confirmacao.id, db))
      .resolves.toEqual({ situacao: 'ja-processado', revisao: 1 });
    const buscar = () => consultarPedidoPorId(cliente, id);
    const primeira = await buscar();
    expect(primeira).toMatchObject({ estado: 'PLACED', numeroExibicao: '0478', revisao: 1, itens: [
      { uniqueId: item.uniqueId, complementos: [{ nome: 'Extra', quantidade: 1, grupo: null, personalizacoes: [{ nome: 'Pequeno', quantidade: 2 }] }] },
      { uniqueId: segunda.uniqueId, produtoExternoId: item.id },
    ] });
    expect(JSON.stringify(primeira)).not.toMatch(/PRIVADO|observations|customer|orderAmount/);
    const novo = { ...detalhe, items: [{ ...segunda, quantity: 3 }] };
    await expect(gravarPedidoVendaIfood(cliente, consulta, novo)).rejects.toMatchObject({ codigo: 'CONFLITO' });
    await expect(gravarPedidoVendaIfood(cliente, { ...consulta, eventoId: cfm.id }, novo))
      .resolves.toEqual({ situacao: 'atualizado', pedidoId: id, revisao: 2 });
    await expect(gravarPedidoVendaIfood(cliente, consulta, detalhe)).resolves.toMatchObject({ situacao: 'anterior', revisao: 2 });
    const atual = await buscar();
    expect(atual).toMatchObject({ revisao: 2, estado: 'CONFIRMED', itens: [{ uniqueId: segunda.uniqueId }] });
    expect(atual?.itens[0].quantidade.toString()).toBe('3');
    const alheio = await criarParceiro();
    expect(await consultarPedidoPorId(alheio, id)).toBeNull();
    for (const alvoInvalido of [{ ...consulta, appId: randomUUID() }, { ...consulta, lojaId: randomUUID() }]) {
      await expect(gravarPedidoVendaIfood(cliente, alvoInvalido, detalhe)).rejects.toMatchObject({ codigo: 'ALVO' });
    }
    await expect(gravarPedidoVendaIfood(cliente, consulta, { ...detalhe, isTest: false })).rejects.toMatchObject({ codigo: 'IDENTIDADE' });
    await desligarConexao(cliente, alvo.conexaoId, AUTOR);
    await expect(gravarPedidoVendaIfood(cliente, consulta, detalhe)).rejects.toMatchObject({ codigo: 'ALVO' });
    const reconexao = await ligarConexao(cliente, {
      provedor: 'IFOOD', ambiente: 'TEST', lojaId: alvo.lojaId, idExterno: alvo.merchantId, nomeExterno: 'Reconectada',
    }, { nome: AUTOR });
    if (!reconexao.ok) throw new Error('A reconexão sintética falhou.');
    const dsp = { ...cfm, id: randomUUID(), code: 'DSP', fullCode: 'DISPATCHED', createdAt: '2026-11-28T13:05:00Z' };
    await gravarLoteEventsIfood(cliente, { ...alvo, conexaoId: reconexao.id }, lote(dsp));
    await expect(gravarPedidoVendaIfood(cliente, { ...consulta, conexaoId: reconexao.id, eventoId: dsp.id }, novo))
      .resolves.toEqual({ pedidoId: id, situacao: 'atualizado', revisao: 2 });
    expect(await buscar()).toMatchObject({ estado: 'DISPATCHED', conexaoId: reconexao.id, revisao: 2 });
    expect(await cliente.pedidoVenda.count()).toBe(1);
    expect(await cliente.pedidoVendaItem.count()).toBe(1);
  });

  function consultarPedidoPorId(cliente: ClienteDoParceiro, id: string) {
    return cliente.pedidoVenda.findFirst({ where: { id }, include: { itens: { orderBy: { indice: 'asc' } } } });
  }

  it('duas conexões concorrentes gravam um evento e uma pendência por app', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    const resposta = lote(recebido);
    const resultados = await Promise.all([
      gravarLoteEventsIfood(cliente, alvo, resposta),
      gravarLoteEventsIfood(concorrente, alvo, resposta),
    ]);
    expect(resultados).toEqual(expect.arrayContaining([{ novos: 1, reentregues: 0 }, { novos: 0, reentregues: 1 }]));
    const { eventos, acks } = await caixa(cliente);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({
      parceiroId: cliente.parceiroId, lojaId: alvo.lojaId, conexaoId: alvo.conexaoId,
      merchantId: alvo.merchantId, ambiente: alvo.ambiente, eventoId: recebido.id,
      pedidoId: recebido.orderId, criadoNoIfoodEm: recebido.createdAt,
    });
    expect(acks).toHaveLength(1);
    expect(acks[0]).toMatchObject({ eventoInternoId: eventos[0].id, appId: alvo.appId, ackAceitoEm: null });
  });

  it('HTTP 204 preserva o evento e a pendência existentes', async () => {
    const { cliente, alvo } = await massa();
    await gravarLoteEventsIfood(cliente, alvo, lote(evento(alvo.merchantId)));
    const antes = await caixa(cliente);
    expect(antes.eventos).toHaveLength(1);
    expect(antes.acks).toHaveLength(1);
    await expect(gravarLoteEventsIfood(cliente, alvo, { status: 204 })).resolves.toEqual({ novos: 0, reentregues: 0 });
    expect(await caixa(cliente)).toEqual(antes);
  });

  it('dois apps TEST compartilham o evento canônico e confirmam seus ACKs separadamente', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const outroAlvo = { ...alvo, appId: await criarApp() };
    const recebido = evento(alvo.merchantId);
    const resposta = lote(recebido);
    await expect(gravarLoteEventsIfood(cliente, alvo, resposta)).resolves.toEqual({ novos: 1, reentregues: 0 });
    await expect(gravarLoteEventsIfood(concorrente, outroAlvo, resposta)).resolves.toEqual({ novos: 0, reentregues: 1 });
    const { eventos, acks } = await caixa(cliente);
    expect(eventos).toHaveLength(1);
    expect(acks).toHaveLength(2);
    expect(acks.map(ack => [ack.eventoInternoId, ack.appId])).toEqual(expect.arrayContaining([
      [eventos[0].id, alvo.appId], [eventos[0].id, outroAlvo.appId],
    ]));

    const enviar = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    await expect(enviarAckPendenteIfood(cliente, alvo, enviar)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(enviar).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ appId: alvo.appId, corpo: [{ id: recebido.id }] }));
    const depois = (await caixa(concorrente)).acks;
    expect(depois.find(ack => ack.appId === alvo.appId)?.ackAceitoEm).toBeInstanceOf(Date);
    expect(depois.find(ack => ack.appId === outroAlvo.appId)?.ackAceitoEm).toBeNull();
    await expect(enviarAckPendenteIfood(concorrente, outroAlvo, enviar)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(enviar).toHaveBeenLastCalledWith(expect.objectContaining({ appId: outroAlvo.appId, corpo: [{ id: recebido.id }] }));
  });

  it('conflito com um evento já persistido reverte também o item novo do lote', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    const novo = evento(alvo.merchantId);
    await gravarLoteEventsIfood(cliente, alvo, lote(recebido));
    const antes = await caixa(cliente);
    await expect(gravarLoteEventsIfood(cliente, alvo, lote(novo, { ...recebido, orderId: randomUUID() })))
      .rejects.toMatchObject({ name: 'ErroEventsInbox', codigo: 'CONFLITO' });
    expect(await caixa(concorrente)).toEqual(antes);
    await expect(gravarLoteEventsIfood(concorrente, alvo, lote(novo))).resolves.toEqual({ novos: 1, reentregues: 0 });
  });

  it('recusa outra loja, outro parceiro e um app inexistente sem persistir eventos ou enviar ACK', async () => {
    const { cliente, alvo } = await massa();
    const outraLoja = await criarLoja(cliente);
    const outroParceiro = await criarParceiro();
    const alvoDeOutraLoja = { ...alvo, lojaId: outraLoja.id };
    const alvoSemApp = { ...alvo, appId: randomUUID() };
    const resposta = lote(evento(alvo.merchantId));

    await expect(gravarLoteEventsIfood(cliente, alvoDeOutraLoja, resposta)).rejects.toMatchObject({ codigo: 'ALVO' });
    await expect(gravarLoteEventsIfood(outroParceiro, alvo, resposta)).rejects.toMatchObject({ codigo: 'ALVO' });
    await expect(gravarLoteEventsIfood(cliente, alvoSemApp, resposta)).rejects.toThrow();
    expect(await caixa(cliente)).toEqual({ eventos: [], acks: [] });
    expect(await caixa(outroParceiro)).toEqual({ eventos: [], acks: [] });

    await expect(gravarLoteEventsIfood(cliente, alvo, resposta)).resolves.toEqual({ novos: 1, reentregues: 0 });
    const enviar = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    await expect(enviarAckPendenteIfood(cliente, alvoDeOutraLoja, enviar)).rejects.toMatchObject({ codigo: 'ALVO' });
    await expect(enviarAckPendenteIfood(outroParceiro, alvo, enviar)).rejects.toMatchObject({ codigo: 'ALVO' });
    await expect(enviarAckPendenteIfood(cliente, alvoSemApp, enviar)).resolves.toEqual({ situacao: 'sem-lote-disponivel', quantidade: 0 });
    expect(enviar).not.toHaveBeenCalled();
    expect((await caixa(cliente)).acks[0]).toMatchObject({ appId: alvo.appId, ackAceitoEm: null, posse: null });
  });

  it('o callback lê o evento e a reserva já commitados em outra transação; 202 evita novo envio sem reentrega', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    await gravarLoteEventsIfood(cliente, alvo, lote(recebido));
    let observacao: Awaited<ReturnType<typeof caixa>> | undefined;
    const enviar = vi.fn<EnviarAck>(async () => {
      observacao = await caixa(concorrente);
      return { status: 202 };
    });

    await expect(enviarAckPendenteIfood(cliente, alvo, enviar)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(enviar).toHaveBeenCalledExactlyOnceWith({
      appId: alvo.appId, ambiente: alvo.ambiente, merchantId: alvo.merchantId,
      metodo: 'POST', caminho: '/events/v1.0/events/acknowledgment', corpo: [{ id: recebido.id }],
    });
    expect(observacao?.eventos).toEqual([expect.objectContaining({ eventoId: recebido.id })]);
    expect(observacao?.acks).toEqual([expect.objectContaining({
      eventoInternoId: observacao?.eventos[0]?.id, ackAceitoEm: null, posse: expect.any(String), posseAte: expect.any(Date),
    })]);
    expect((await caixa(concorrente)).acks[0]).toMatchObject({ ackAceitoEm: expect.any(Date), posse: null, posseAte: null });
    await expect(enviarAckPendenteIfood(concorrente, alvo, enviar)).resolves.toEqual({ situacao: 'sem-lote-disponivel', quantidade: 0 });
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('rejeita gravar e enviar em transação externa, mesmo quando o chamador trata a rejeição', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    const enviar = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    await cliente.transacao(async tx => {
      await expect(gravarLoteEventsIfood(tx, alvo, lote(recebido))).rejects.toMatchObject({ name: 'ErroEventsInbox', codigo: 'ALVO' });
    });
    expect(await caixa(concorrente)).toEqual({ eventos: [], acks: [] });

    await expect(gravarLoteEventsIfood(cliente, alvo, lote(recebido))).resolves.toEqual({ novos: 1, reentregues: 0 });
    await cliente.transacao(async tx => {
      await expect(enviarAckPendenteIfood(tx, alvo, enviar)).rejects.toMatchObject({ name: 'ErroEventsInbox', codigo: 'ALVO' });
    });
    expect(enviar).not.toHaveBeenCalled();
    expect((await caixa(concorrente)).acks[0]).toMatchObject({ ackAceitoEm: null, posse: null });
    await expect(enviarAckPendenteIfood(concorrente, alvo, enviar)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('um 202 antigo não encerra a pendência reaberta por reentrega durante o envio', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    const resposta = lote(recebido);
    await gravarLoteEventsIfood(cliente, alvo, resposta);
    const pendenciaOriginal = (await caixa(cliente)).acks[0];
    let reentrega: Awaited<ReturnType<typeof gravarLoteEventsIfood>> | undefined;
    const primeiroCallback = vi.fn<EnviarAck>(async () => {
      reentrega = await gravarLoteEventsIfood(concorrente, alvo, resposta);
      return { status: 202 };
    });

    await expect(enviarAckPendenteIfood(cliente, alvo, primeiroCallback)).resolves.toEqual({ situacao: 'inconclusivo', quantidade: 1 });
    expect(reentrega).toEqual({ novos: 0, reentregues: 1 });
    expect(primeiroCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ corpo: [{ id: recebido.id }] }));
    const reaberta = await caixa(concorrente);
    expect(reaberta.eventos).toHaveLength(1);
    expect(reaberta.acks).toEqual([expect.objectContaining({
      id: pendenciaOriginal.id, ackAceitoEm: null, posse: null, posseAte: null,
    })]);

    const segundoCallback = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    await expect(enviarAckPendenteIfood(concorrente, alvo, segundoCallback)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(segundoCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ corpo: [{ id: recebido.id }] }));
    expect((await caixa(cliente)).acks).toEqual([
      expect.objectContaining({ id: pendenciaOriginal.id, ackAceitoEm: expect.any(Date), posse: null, posseAte: null }),
    ]);
  });

  it('nova conexão ativa da mesma loja recebe reentrega e confirma ACK sem trocar a origem do evento', async () => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    const resposta = lote(recebido);
    await gravarLoteEventsIfood(cliente, alvo, resposta);
    const original = await caixa(cliente);
    await expect(desligarConexao(cliente, alvo.conexaoId, AUTOR)).resolves.toMatchObject({ ok: true });
    const novaConexao = await ligarConexao(cliente, {
      provedor: 'IFOOD', ambiente: alvo.ambiente, lojaId: alvo.lojaId,
      idExterno: alvo.merchantId, nomeExterno: 'Loja externa sintética reconectada',
    }, { nome: AUTOR });
    if (!novaConexao.ok) throw new Error('A conexão sintética de Events não foi religada.');
    expect(novaConexao.id).not.toBe(alvo.conexaoId);
    const novoAlvo = { ...alvo, conexaoId: novaConexao.id };
    const enviar = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    await expect(resolverRecebimentoPedidoTest(cliente.parceiroId, original.acks[0].id, db))
      .resolves.toEqual({ situacao: 'indisponivel' });
    await cliente.integracaoConexaoModulo.create({ data: { parceiroId: cliente.parceiroId, conexaoId: novaConexao.id,
      appId: alvo.appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: AUTOR } });
    await expect(resolverRecebimentoPedidoTest(cliente.parceiroId, original.acks[0].id, db)).resolves.toMatchObject({
      situacao: 'consultar', alvo: { conexaoId: novaConexao.id, lojaId: alvo.lojaId, pedidoId: recebido.orderId },
    });

    await expect(enviarAckPendenteIfood(cliente, alvo, enviar)).rejects.toMatchObject({ codigo: 'ALVO' });
    expect(enviar).not.toHaveBeenCalled();
    await expect(gravarLoteEventsIfood(cliente, novoAlvo, resposta)).resolves.toEqual({ novos: 0, reentregues: 1 });
    await expect(enviarAckPendenteIfood(concorrente, novoAlvo, enviar)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(enviar).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ corpo: [{ id: recebido.id }] }));
    const depois = await caixa(cliente);
    expect(depois.eventos).toEqual(original.eventos);
    expect(depois.acks).toEqual([expect.objectContaining({ id: original.acks[0].id, ackAceitoEm: expect.any(Date) })]);
  });

  it.each([
    { falha: 'timeout do transporte', enviar: async () => { throw new Error('Timeout sintético'); }, situacao: 'inconclusivo' },
    { falha: 'status desconhecido', enviar: async () => ({ status: null }), situacao: 'inconclusivo' },
    { falha: 'HTTP 503', enviar: async () => ({ status: 503 }), situacao: 'inconclusivo' },
    { falha: 'HTTP 403', enviar: async () => ({ status: 403 }), situacao: 'pendente' },
  ])('$falha preserva a pendência e só permite reenvio após expirar a reserva', async ({ enviar, situacao }) => {
    const { cliente, concorrente, alvo } = await massa();
    const recebido = evento(alvo.merchantId);
    await gravarLoteEventsIfood(cliente, alvo, lote(recebido));
    const falhar = vi.fn<EnviarAck>(enviar);
    await expect(enviarAckPendenteIfood(cliente, alvo, falhar)).resolves.toEqual({ situacao, quantidade: 1 });
    expect(falhar).toHaveBeenCalledTimes(1);

    const pendentes = await caixa(concorrente);
    expect(pendentes.acks).toHaveLength(1);
    const reserva = pendentes.acks[0];
    expect(reserva).toMatchObject({ ackAceitoEm: null, posse: expect.any(String), posseAte: expect.any(Date) });
    const aceitar = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    await expect(enviarAckPendenteIfood(concorrente, alvo, aceitar)).resolves.toEqual({ situacao: 'sem-lote-disponivel', quantidade: 0 });
    expect(aceitar).not.toHaveBeenCalled();

    // Antecipar a expiração no PostgreSQL evita espera real de dois minutos na suíte.
    await expect(cliente.integracaoEventoIfoodAck.updateMany({
      where: { id: reserva.id, posse: reserva.posse }, data: { posseAte: new Date(0) },
    })).resolves.toEqual({ count: 1 });
    await expect(enviarAckPendenteIfood(concorrente, alvo, aceitar)).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(aceitar).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ corpo: [{ id: recebido.id }] }));
    expect((await caixa(cliente)).acks).toEqual([expect.objectContaining({ id: reserva.id, ackAceitoEm: expect.any(Date), posse: null })]);
  });

  it('duas conexões concorrentes não enviam o mesmo ACK enquanto a primeira reserva está vigente', async () => {
    const { cliente, concorrente, alvo } = await massa();
    await gravarLoteEventsIfood(cliente, alvo, lote(evento(alvo.merchantId)));
    const chamadaIniciada = Promise.withResolvers<void>();
    const liberarResposta = Promise.withResolvers<void>();
    const primeiroCallback = vi.fn<EnviarAck>(async () => {
      chamadaIniciada.resolve();
      await liberarResposta.promise;
      return { status: 202 };
    });
    const segundoCallback = vi.fn<EnviarAck>(async () => ({ status: 202 }));
    const primeira = enviarAckPendenteIfood(cliente, alvo, primeiroCallback);
    try {
      await Promise.race([chamadaIniciada.promise, primeira.then(() => {
        throw new Error('O primeiro envio terminou antes de chamar o transporte.');
      })]);
      await expect(enviarAckPendenteIfood(concorrente, alvo, segundoCallback)).resolves.toEqual({ situacao: 'sem-lote-disponivel', quantidade: 0 });
      expect(segundoCallback).not.toHaveBeenCalled();
    } finally {
      liberarResposta.resolve();
      await primeira;
    }
    await expect(primeira).resolves.toEqual({ situacao: 'aceito', quantidade: 1 });
    expect(primeiroCallback).toHaveBeenCalledTimes(1);
  });
});
