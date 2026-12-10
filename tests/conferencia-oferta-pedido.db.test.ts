import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lerConferenciaOfertaPedido } from '@/lib/erp/conferencia-oferta-pedido';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ALCANCE_FLOWFOODS, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { desligarConexao, ligarConexao } from '@/lib/integracoes/core/conexoes';
import { gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { registrarObservacaoOfertaFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import type { OrigemMerchantTest } from '@/lib/integracoes/ifood/origem-merchant-test';
import { gravarPedidoVendaIfood } from '@/lib/integracoes/ifood/pedido-venda';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const nome = 'Conferência sintética';
const data = '2026-11-29T12:00:00.000Z';

describe.skipIf(!url)('conferência de oferta e pedido no ERP', { timeout: 90_000 }, () => {
  let db: PrismaClient, perfil: PerfilDoBanco;
  const apps: string[] = [], parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use um banco de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    for (let i = 0; i < 2; i++) {
      const app = await db.integracaoApp.create({ data: { nome, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST',
        clientId: randomUUID(), nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT'], criadoPorNome: nome } });
      apps.push(app.id);
    }
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.deleteMany({ where: { id: { in: apps } } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); }
  });

  async function parceiro() {
    const p = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    parceiros.push(p.id);
    return doParceiro(p.id, db);
  }

  async function origem(cliente: ClienteDoParceiro, lojaExistente?: string): Promise<OrigemMerchantTest> {
    const parceiroId = cliente.parceiroId;
    const lojaId = lojaExistente ?? (await cliente.loja.create({ data: { parceiroId, nome: randomUUID(), slug: randomUUID() } })).id;
    const marca = await cliente.marca.create({ data: { parceiroId, nome: randomUUID() } });
    const merchantId = randomUUID();
    const conexao = await ligarConexao(cliente, { provedor: 'IFOOD', ambiente: 'TEST', lojaId, marcaId: marca.id,
      idExterno: merchantId, nomeExterno: nome }, { nome });
    if (!conexao.ok) throw Error('Falha na conexão de teste.');
    await cliente.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: conexao.id, appId: apps[0],
      modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome } });
    return { lojaId, conexaoId: conexao.id, marcaId: marca.id, merchantId, ambiente: 'TEST', marcaAtiva: true, appId: apps[0] };
  }

  async function oferta(cliente: ClienteDoParceiro, f: OrigemMerchantTest, principal: string | null) {
    const itemId = randomUUID(), itemContextoId = randomUUID();
    const consultaSha256 = createHash('sha256').update(JSON.stringify([f.appId, f.merchantId, 'menu', itemId, 'DEFAULT'])).digest('hex');
    const observacao = await registrarObservacaoOfertaFicha(cliente, f, {
      ambiente: 'TEST', appId: f.appId, merchantId: f.merchantId, itemId, itemContextoId, catalogoId: 'menu', grupoId: 'grupo',
      contexto: 'DEFAULT', categoriaId: 'categoria', nome: 'Oferta sintética', codigoExterno: null, preco: 10, observadoEm: data,
      statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE', statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE',
      produtoPrincipal: principal ? { id: principal, nome: null, codigoExterno: null } : null, listagem: 'presente', consultaSha256,
    });
    if (!('ofertaId' in observacao)) throw Error('Falha na oferta de teste.');
    return { id: observacao.ofertaId, itemId, itemContextoId };
  }

  async function pedido(cliente: ClienteDoParceiro, f: OrigemMerchantTest, produtos: string[], criadoEm = data) {
    const pedidoId = randomUUID(), eventoId = randomUUID();
    const alvo = { lojaId: f.lojaId, conexaoId: f.conexaoId, appId: f.appId, ambiente: f.ambiente, merchantId: f.merchantId };
    // Categoria opcional no evento. O detalhe importado identifica FOOD.
    await gravarLoteEventsIfood(cliente, alvo, { status: 200, dados: [{ id: eventoId, orderId: pedidoId, merchantId: f.merchantId,
      code: 'PLC', fullCode: 'PLACED', createdAt: criadoEm }] });
    const r = await gravarPedidoVendaIfood(cliente, { ...alvo, pedidoId, eventoId }, {
      id: pedidoId, merchant: { id: f.merchantId }, category: 'FOOD', isTest: true, displayId: '4321',
      orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', createdAt: criadoEm, total: { subTotal: 10, orderAmount: 10 },
      items: produtos.map((id, index) => ({ id, index, uniqueId: randomUUID(), name: 'Produto de teste', quantity: 3 })),
    });
    return r.pedidoId;
  }

  it('distingue contagens observadas de produto legado e pedido sem linhas, sem expor itens', async () => {
    const c = await parceiro(), f = await origem(c), principal = randomUUID();
    await mudarLiberacao(c, 'pedidos-na-cozinha', true, nome);
    const o = await oferta(c, f, principal);
    const id = await pedido(c, f, [principal, o.itemId, o.itemContextoId, principal]);
    const consulta = (ofertaId: string, pedidoId?: string) => lerConferenciaOfertaPedido(c, ALCANCE_FLOWFOODS, f.lojaId, ofertaId, pedidoId);
    const cabecalho = { id, numero: '4321', criadoEm: new Date(data) };
    expect(await consulta(o.id)).toMatchObject({ origem: expect.any(String), observadoEm: new Date(data), revisaoOferta: 1,
      pedidos: [cabecalho], pedidosCorrespondentes: [cabecalho], haMaisCorrespondentes: false,
      pedidoIndisponivel: false, comparacao: null });
    expect((await consulta(o.id, id))?.comparacao).toEqual({ ...cabecalho, revisaoPedido: 1, linhasDoPedido: 4,
      linhasComItem: 1, linhasComContexto: 1, linhasComProdutoPrincipal: 2 });
    const legado = await oferta(c, f, null);
    expect(await consulta(legado.id, id)).toMatchObject({ pedidosCorrespondentes: [], haMaisCorrespondentes: false,
      comparacao: { linhasComItem: 0, linhasComContexto: 0, linhasComProdutoPrincipal: null } });
    const outroProduto = await oferta(c, f, randomUUID());
    expect((await consulta(outroProduto.id, id))?.comparacao).toMatchObject({ linhasComProdutoPrincipal: 0 });
    const vazio = await pedido(c, f, []);
    expect((await consulta(o.id, vazio))?.comparacao).toMatchObject({ linhasDoPedido: 0, linhasComItem: null,
      linhasComContexto: null, linhasComProdutoPrincipal: null });
    expect(await c.pedidoVendaItem.count()).toBe(4);
  });

  it('exige as duas permissões na loja, KDS liberado e a mesma origem autorizada', async () => {
    const c = await parceiro(), f = await origem(c), o = await oferta(c, f, null);
    const outro = await parceiro(), fOutro = await origem(outro);
    const vizinha = await origem(c), mesmaLoja = await origem(c, f.lojaId);
    const id = await pedido(c, f, []);
    const alheios = [await pedido(outro, fOutro, [o.itemId]), await pedido(c, vizinha, [o.itemId]),
      await pedido(c, mesmaLoja, [o.itemId]), await pedido(c, { ...f, appId: apps[1] }, [o.itemId])];
    const ler = (alcance: Alcance, pedidoId = id) => lerConferenciaOfertaPedido(c, alcance, f.lojaId, o.id, pedidoId);
    expect(await ler(ALCANCE_FLOWFOODS)).toBeNull();
    await mudarLiberacao(c, 'pedidos-na-cozinha', true, nome);
    await mudarLiberacao(outro, 'pedidos-na-cozinha', true, nome);
    const permitido: Alcance = { nivel: 'LOJA', lojas: [f.lojaId], permissoes: new Set(['fichas.ver', 'kds.ver']) };
    for (const alcance of [{ ...permitido, lojas: [vizinha.lojaId] }, { ...permitido, permissoes: new Set(['fichas.ver'] as const) },
      { ...permitido, permissoes: new Set(['kds.ver'] as const) }]) {
      expect(await ler(alcance)).toBeNull();
    }
    for (const alheio of alheios) {
      expect(await ler(permitido, alheio)).toMatchObject({ pedidos: [{ id }], pedidosCorrespondentes: [],
        pedidoIndisponivel: true, comparacao: null });
    }
    expect(await lerConferenciaOfertaPedido(outro, ALCANCE_FLOWFOODS, f.lojaId, o.id, id)).toBeNull();
    await desligarConexao(c, f.conexaoId, nome);
    expect(await ler(permitido)).toBeNull();
  });

  it('encontra correspondências anteriores aos pedidos recentes e permite conferir um pedido antigo por ID', async () => {
    const c = await parceiro(), f = await origem(c), principal = randomUUID(), o = await oferta(c, f, principal);
    await mudarLiberacao(c, 'pedidos-na-cozinha', true, nome);
    const antigo = await pedido(c, f, [principal, principal], '2026-11-27T12:00:00.000Z');
    const comItem = await pedido(c, f, [o.itemId], '2026-11-27T13:00:00.000Z');
    const comContexto = await pedido(c, f, [o.itemContextoId], '2026-11-27T14:00:00.000Z');
    for (let i = 0; i < 30; i++) await pedido(c, f, []);
    const lista = await lerConferenciaOfertaPedido(c, ALCANCE_FLOWFOODS, f.lojaId, o.id);
    expect(lista?.pedidos).toHaveLength(30);
    expect(lista?.pedidos.some(p => p.id === antigo)).toBe(false);
    expect(lista?.pedidosCorrespondentes.map(p => p.id)).toEqual([comContexto, comItem, antigo]);
    expect(lista?.haMaisCorrespondentes).toBe(false);
    const escolhido = await lerConferenciaOfertaPedido(c, ALCANCE_FLOWFOODS, f.lojaId, o.id, antigo);
    expect(escolhido?.pedidos.at(-1)?.id).toBe(antigo);
    expect(escolhido?.comparacao).toMatchObject({ id: antigo, linhasDoPedido: 2, linhasComProdutoPrincipal: 2 });
  });

  it('informa o limite de pedidos com correspondência sem contar as linhas como pedidos', async () => {
    const c = await parceiro(), f = await origem(c), o = await oferta(c, f, null);
    await mudarLiberacao(c, 'pedidos-na-cozinha', true, nome);
    const antigo = await pedido(c, f, [o.itemContextoId], '2026-11-27T12:00:00.000Z');
    for (let i = 0; i < 29; i++) await pedido(c, f, [o.itemContextoId]);
    const ler = () => lerConferenciaOfertaPedido(c, ALCANCE_FLOWFOODS, f.lojaId, o.id);
    const completa = await ler();
    expect(completa?.pedidosCorrespondentes).toHaveLength(30);
    expect(completa?.haMaisCorrespondentes).toBe(false);
    await pedido(c, f, [o.itemContextoId, o.itemContextoId]);
    const limitada = await ler();
    expect(limitada?.pedidosCorrespondentes).toHaveLength(30);
    expect(limitada?.haMaisCorrespondentes).toBe(true);
    expect(limitada?.pedidosCorrespondentes.some(p => p.id === antigo)).toBe(false);
  });
});
