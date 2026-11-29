import { randomUUID } from 'node:crypto';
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
import type { Alcance } from '@/lib/erp/permissoes';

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

  async function massa() {
    const cliente = await criarParceiro();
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
