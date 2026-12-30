import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { registrarRodadaJanelaEventsTest, reservarRodadaJanelaEventsTest,
  solicitarJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import { lerPedidosOutsideTest, solicitarPedidoOutsideTest } from '@/lib/integracoes/core/pedido-outside-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { enviarAckPendenteIfood, gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { registrarObservacaoOfertaFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import { gravarPedidoVendaIfood } from '@/lib/integracoes/ifood/pedido-venda';
import { FalhaDeRede, type Transporte } from '@/lib/integracoes/ifood/transporte';
import { processarUmPedidoOutsideTest } from '@/lib/integracoes/ifood/worker-pedido-outside-test';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

// Só o alvo nominal é substituído por UUIDs sintéticos. Permissões, vínculo, fila e janela usam o banco local.
vi.mock('@/lib/integracoes/core/alvo-outside-test', () => ({ alvoOutsidePermitido: () => true }));

const url = process.env.ERP_DB_TESTE;
const nome = 'Ensaio sintético de pedidos Outside';
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'fixture-local',
  INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64) };
type Simulacao = 'sem-marcador' | 'sem-distancia' | 'revogar' | 'timeout' | 'revogar-antes-do-envio';

describe.skipIf(!url)('Shipping Outside · pedido TEST com autorização e polling no PostgreSQL', { timeout: 60_000 }, () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appId: string, userId: string;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use apenas o PostgreSQL local de teste.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appId = (await db.integracaoApp.create({ data: { nome, provedor: 'IFOOD', categoria: 'TEST', ambiente: 'TEST',
      clientId: randomUUID(), modulos: ['MERCHANT'], nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', criadoPorNome: nome } })).id;
    userId = (await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } })).id;
  });
  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      if (userId) await db.user.delete({ where: { id: userId } });
      if (appId) await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.delete({ where: { id: appId } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); }
  }, 60_000);

  async function preparar() {
    const parceiro = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    const parceiroId = parceiro.id;
    parceiros.push(parceiroId);
    const cliente = doParceiro(parceiroId, db);
    const lojaId = (await cliente.loja.create({ data: { parceiroId, nome, slug: randomUUID() } })).id;
    const merchantId = randomUUID(), cotacaoId = randomUUID(), pedidoId = randomUUID();
    const conexao = await ligarConexao(cliente, { provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchantId, nomeExterno: nome, lojaId }, { nome });
    if (!conexao.ok) throw new Error('Não foi possível ligar a loja sintética.');
    const conexaoId = conexao.id;
    await cliente.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId, appId,
      modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome } });
    for (const modulo of ['integracao', 'pedidos-na-cozinha'] as const) {
      await cliente.liberacaoDeModulo.create({ data: { parceiroId, modulo, liberado: true, mudadoPorNome: nome } });
    }
    const ctx = { cliente, parceiro, sessao: { userId, autorNome: nome }, alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    const ler = () => lerPedidosOutsideTest(ctx, lojaId);
    const a = async () => (await ler())!.cenarios.find(x => x.cenario === 'A')!;
    const inicial = await a();
    expect(inicial).toMatchObject({ acao: 'COTAR' });
    const cotar = () => solicitarPedidoOutsideTest(ctx, lojaId, 'A', 'COTAR', inicial.anterior);
    const criar = (anterior: string) => solicitarPedidoOutsideTest(ctx, lojaId, 'A', 'CRIAR', anterior);
    const revogar = async () => { await cliente.loja.update({ where: { id: lojaId }, data: { ativa: false } }); };
    const registro = () => cliente.pedidoOutsideTest.findFirstOrThrow({ where: { cenario: 'A' } });
    const envios: string[] = [];
    const reservas: string[] = [];
    const chamadas: string[] = [];
    const consumir = async (simulacao?: Simulacao) => {
      const transporte: Transporte = async p => {
        const caminho = new URL(p.url).pathname;
        chamadas.push(p.metodo + ' ' + caminho);
        const json = (dados: unknown, status = 200) => ({ status, corpo: JSON.stringify(dados), cabecalhos: {} });
        if (caminho.endsWith('/oauth/token')) return json({ accessToken: 'token-ficticio', expiresIn: 3600 });
        if (caminho.endsWith('/merchants')) return json([{ id: merchantId }]);
        if (caminho === '/merchant/v1.0/merchants/' + merchantId) {
          if (simulacao === 'revogar-antes-do-envio') await revogar();
          return json({ id: merchantId, ...(simulacao === 'sem-marcador' ? {} : { test: 'TEST' }) });
        }
        if (caminho === '/shipping/v1.0/merchants/' + merchantId + '/deliveryAvailabilities') {
          if (simulacao === 'revogar') await revogar();
          return json({ id: cotacaoId, createdAt: new Date(Date.now() - 5000).toISOString(),
            expirationAt: new Date(Date.now() + 300000).toISOString(), distance: simulacao === 'sem-distancia' ? 0 : 1260,
            quote: { grossValue: 9.8, discount: 0.4, raise: 0, netValue: 9.4 }, deliveryTime: { min: 960, max: 1300 } });
        }
        if (p.metodo === 'POST' && caminho === '/shipping/v1.0/merchants/' + merchantId + '/orders') {
          envios.push(p.corpo!);
          reservas.push((await registro()).situacao);
          if (simulacao === 'timeout') throw new FalhaDeRede('tempo-esgotado');
          return json({ id: pedidoId }, 202);
        }
        throw new Error('Caminho inesperado no ensaio sintético.');
      };
      await processarUmPedidoOutsideTest(parceiroId, { transporte, env, armazem: armazemEmMemoria(),
        buscarApp: (id: string) => db.integracaoApp.findUnique({ where: { id } }) }, db);
    };

    async function abrirJanela() {
      const itemId = randomUUID();
      await registrarObservacaoOfertaFicha(cliente, {
        lojaId, conexaoId, appId, merchantId, ambiente: 'TEST', marcaId: null, marcaAtiva: true,
      }, {
        ambiente: 'TEST', appId, merchantId, itemId, catalogoId: 'menu', grupoId: 'grupo', contexto: 'DEFAULT',
        itemContextoId: randomUUID(), categoriaId: 'cat', codigoExterno: null, preco: 25, listagem: 'presente',
        statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE', statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE',
        observadoEm: new Date().toISOString(), consultaSha256: createHash('sha256')
          .update(JSON.stringify([appId, merchantId, 'menu', itemId, 'DEFAULT'])).digest('hex'),
      });
      const oferta = await cliente.ofertaCatalogFicha.findFirstOrThrow();
      expect(await solicitarJanelaEventsTest(ctx, oferta.id, null)).toMatchObject({ ok: true, estado: 'ABERTA' });
      const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
      expect(rodada).toMatchObject({ lojaId, merchantId, appId, conexaoId, acompanhamentoPedidoId: null });
      expect((await a()).acao).toBeNull();
      expect(await registrarRodadaJanelaEventsTest(cliente, rodada, {
        situacao: 'OK', novos: 0, reentregues: 0, httpPolling: 204, ack: 'sem-lote-disponivel',
      })).toBe(true);
      expect(await ler()).toMatchObject({ janelaAberta: true });
      const atual = await a();
      expect(atual).toMatchObject({ acao: 'CRIAR' });
      return atual.anterior;
    }
    const alvo = { lojaId, conexaoId, appId, ambiente: 'TEST', merchantId };
    return { ctx, alvo, cliente, lojaId, merchantId, cotacaoId, pedidoId, ler, a, inicial, cotar, criar, consumir,
      revogar, registro, envios, reservas, chamadas, abrirJanela };
  }

  it('reserva uma única cotação em concorrência, sem criar pedido com a janela fechada', async () => {
    const p = await preparar();
    expect((await Promise.all([p.cotar(), p.cotar()])).filter(x => x.ok)).toHaveLength(1);
    await Promise.all([p.consumir(), p.consumir()]);
    const r = await p.registro();
    expect(r).toMatchObject({ situacao: 'COTADO', cotacaoId: p.cotacaoId, liquidoCentavos: 940, envioEm: null });
    expect(p.chamadas.filter(c => c.endsWith('/deliveryAvailabilities'))).toHaveLength(1);
    const tela = await p.ler();
    expect(tela?.janelaAberta).toBe(false);
    expect(JSON.stringify(tela)).not.toContain(p.cotacaoId);
    const etapa = await p.a();
    expect(etapa.acao).toBeNull();
    expect((await p.cotar()).ok).toBe(false);
    expect((await p.criar(etapa.anterior)).ok).toBe(false);
    await p.consumir();
    expect(p.envios).toHaveLength(0);
    expect(await p.cliente.cotacaoShippingTest.count()).toBe(0);
  });

  it('recusa troca de parceiro, loja, cenário, usuário, permissão de escrita e revogação', async () => {
    const a = await preparar(), b = await preparar();
    expect(await lerPedidosOutsideTest(a.ctx, b.lojaId)).toBeNull();
    expect((await solicitarPedidoOutsideTest(a.ctx, b.lojaId, 'A', 'COTAR', a.inicial.anterior)).ok).toBe(false);
    expect((await solicitarPedidoOutsideTest(b.ctx, b.lojaId, 'A', 'COTAR', a.inicial.anterior)).ok).toBe(false);
    expect((await solicitarPedidoOutsideTest(a.ctx, a.lojaId, 'B', 'COTAR', a.inicial.anterior)).ok).toBe(false);
    for (const ctx of [{ ...a.ctx, podeEscrever: false }, { ...a.ctx, sessao: { userId: 'ausente', autorNome: nome } }]) {
      expect((await solicitarPedidoOutsideTest(ctx, a.lojaId, 'A', 'COTAR', a.inicial.anterior)).ok).toBe(false);
    }
    await a.revogar();
    expect((await a.cotar()).ok).toBe(false);
    expect(await a.cliente.pedidoOutsideTest.count()).toBe(0);
    expect(await b.cliente.pedidoOutsideTest.count()).toBe(0);
  });

  it.each(['sem-marcador', 'sem-distancia', 'revogar'] as const)('nega a cotação ao detectar %s', async opcao => {
    const p = await preparar();
    expect((await p.cotar()).ok).toBe(true);
    await p.consumir(opcao);
    await p.consumir();
    expect(await p.registro()).toMatchObject({ situacao: 'BLOQUEADO', pedidoId: null, envioEm: null, cotacaoId: null });
    if (opcao === 'sem-marcador') expect(p.chamadas.some(c => c.endsWith('/deliveryAvailabilities'))).toBe(false);
    expect(p.envios).toHaveLength(0);
  });

  it('cria uma só vez com janela confirmada e aguarda o evento do pedido após o 202', async () => {
    const p = await preparar();
    expect((await p.cotar()).ok).toBe(true);
    await p.consumir();
    const anterior = await p.abrirJanela();
    expect((await p.criar(p.inicial.anterior)).ok).toBe(false);
    expect((await Promise.all([p.criar(anterior), p.criar(anterior)])).filter(x => x.ok)).toHaveLength(1);
    await Promise.all([p.consumir(), p.consumir()]);
    const r = await p.registro();
    expect(r).toMatchObject({ situacao: 'RECEBIDO', http: 202, pedidoId: p.pedidoId, cotacaoId: p.cotacaoId });
    expect(r.envioEm).toBeInstanceOf(Date);
    expect(p.reservas).toEqual(['ENVIANDO']);
    expect(p.envios).toHaveLength(1);
    expect(JSON.parse(p.envios[0])).toMatchObject({ displayId: r.referencia, delivery: { quoteId: p.cotacaoId, merchantFee: 9.4 } });
    expect(await p.a()).toMatchObject({ acao: null, evento: null, pedidoFinal: p.pedidoId.slice(-8) });
    const b = async () => (await p.ler())!.cenarios.find(x => x.cenario === 'B')!;
    expect((await b()).acao).toBeNull();
    expect((await p.criar(anterior)).ok).toBe(false);
    await p.consumir();
    expect(p.envios).toHaveLength(1);

    // O 202 e o CON de outro pedido são insuficientes. Use o mesmo caminho de inbox e projeção do ERP.
    for (const pedidoId of [randomUUID(), p.pedidoId]) {
      const eventoId = randomUUID(), createdAt = new Date().toISOString();
      await gravarLoteEventsIfood(p.cliente, p.alvo, { status: 200, dados: [{
        id: eventoId, orderId: pedidoId, merchantId: p.merchantId, code: 'CON', fullCode: 'CONCLUDED',
        category: 'FOOD', salesChannel: 'POS', createdAt,
      }] });
      expect((await b()).acao).toBeNull();
      await gravarPedidoVendaIfood(p.cliente, { ...p.alvo, eventoId, pedidoId }, {
        id: pedidoId, merchant: { id: p.merchantId }, category: 'FOOD', isTest: true, displayId: r.referencia,
        salesChannel: 'POS', orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', delivery: { deliveredBy: 'IFOOD' }, createdAt,
        total: { subTotal: 25, orderAmount: 25 }, items: [{ id: randomUUID(), uniqueId: randomUUID(), index: 0, name: nome, quantity: 1 }],
      });
      expect((await b()).acao).toBeNull();
      await enviarAckPendenteIfood(p.cliente, p.alvo, async () => ({ status: 202 }));
      expect((await b()).acao).toBe(pedidoId === p.pedidoId ? 'COTAR' : null);
    }
    expect((await p.a()).evento).toBe('CONCLUDED');
  });

  it.each(['sem-marcador', 'revogar-antes-do-envio', 'timeout'] as const)('não repete a criação após %s', async opcao => {
    const p = await preparar();
    expect((await p.cotar()).ok).toBe(true);
    await p.consumir();
    const anterior = await p.abrirJanela();
    expect((await p.criar(anterior)).ok).toBe(true);
    await p.consumir(opcao);
    await p.consumir();
    const incerto = opcao === 'timeout';
    expect(await p.registro()).toMatchObject({ situacao: incerto ? 'INCERTO' : 'BLOQUEADO', pedidoId: null });
    expect(p.envios).toHaveLength(incerto ? 1 : 0);
    expect((await p.criar(anterior)).ok).toBe(false);
  });
});
