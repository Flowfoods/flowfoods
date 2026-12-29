import { solicitarComandoCozinhaTest, lerOperacaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';
import { processarUmComandoCozinhaTest } from '@/lib/integracoes/ifood/worker-comando-cozinha-test';
import { processarUmaRodadaJanelaEventsTest } from '@/lib/integracoes/ifood/worker-janela-events-test';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { custoPorCanal, salvarPrecos } from '@/lib/erp/canais';
import { cadastrarFicha, obterFicha } from '@/lib/erp/fichas';
import { escolherProdutoOferta } from '@/lib/erp/ofertas-catalog-fichas';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { ligarConexao, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { processarGestaoCatalogTeste } from '@/lib/integracoes/ifood/worker-gestao-catalog-test';
import { executarConferenciaCatalogItemTest } from '@/lib/integracoes/ifood/conferencia-catalog-item-test';
import { executarConferenciaProdutoPedidoTest } from '@/lib/integracoes/ifood/conferencia-produto-pedido-test';
import { enviarAckPendenteIfood, gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { gravarPedidoVendaIfood } from '@/lib/integracoes/ifood/pedido-venda';
import { concluirImportacaoDaJanela, enfileirarRecebimentosDaJanela, importacaoDaJanelaAutorizada,
  reservarImportacaoDaJanela } from '@/lib/integracoes/core/importacao-recebimento-janela-test';
import { processarUmaImportacaoJanelaTest } from '@/lib/integracoes/ifood/worker-importacao-janela-test';
import { comPossePedidoIfoodTest } from '@/lib/integracoes/core/posse-analytics';
import { executarPreviaCatalogFichaTest } from '@/lib/integracoes/ifood/previa-catalog-ficha-test';
import { executarRegistroOfertaFichaTest } from '@/lib/integracoes/ifood/registrar-oferta-ficha-test';
import { processarUmaReleituraCatalogTest } from '@/lib/integracoes/ifood/worker-releitura-catalog-test';
import { lerReleituraOfertaCatalogTest, solicitarReleituraOfertaCatalogTest } from '@/lib/integracoes/core/releitura-oferta-catalog-test';
import { lerGestaoCatalogTeste, solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { lerReleituraStatusMerchantTest, solicitarReleituraStatusMerchantTest } from '@/lib/integracoes/core/releitura-status-merchant-test';
import { processarUmaReleituraStatusMerchantTest } from '@/lib/integracoes/ifood/worker-releitura-status-merchant-test';
import { amostraMerchantJanelaEventsTestVigente, lerJanelaEventsTest, registrarAmostraMerchantJanelaEventsTest,
  registrarRodadaJanelaEventsTest, reservarRodadaJanelaEventsTest,
  rodadaJanelaEventsTestVigente, solicitarJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';
import { cadastrarInsumoDeTeste, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { JPG_LIMPO, PNG_LIMPO } from './erp-fotos-teste';

const url = process.env.ERP_DB_TESTE;
// O painel após o oitavo recibo também consulta o app global. Essa consulta
// precisa usar o mesmo PostgreSQL descartável que o restante da fixture.
let db: PrismaClient;
vi.mock('@/lib/integracoes/core/apps',async original=>({
  ...await original<typeof import('@/lib/integracoes/core/apps')>(),
  appPorId:(id:string)=>db.integracaoApp.findUnique({where:{id}}),
}));
const nome = 'QA de catálogo e fichas';
const observadoEm = '2026-11-29T12:00:00.000Z';
const proveniencia = { observadoEm, consultaSha256: expect.stringMatching(/^[0-9a-f]{64}$/) };
const itemId = randomUUID(), itemContexto = randomUUID(), sku = 'ABC-0';
const fotoSimples = 'data:image/png;base64,' + Buffer.from(PNG_LIMPO).toString('base64');
const fotoComposto = 'data:image/jpeg;base64,' + Buffer.from(JPG_LIMPO).toString('base64');
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
  IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) };

describe.skipIf(!url)('prévia de correspondência com Catalog TEST no PostgreSQL', () => {
  let perfil: PerfilDoBanco, appId: string;
  const parceiros: string[] = [];
  const operadores: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use um banco de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    const app = await db.integracaoApp.create({ data: { provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST',
      nome, clientId: randomUUID(), nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT'], criadoPorNome: nome } });
    appId = app.id;
  });
  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      if (operadores.length) await db.user.deleteMany({ where: { id: { in: operadores } } });
      if (appId) await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.delete({ where: { id: appId } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); }
  });

  async function parceiro() {
    const p = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    parceiros.push(p.id);
    return doParceiro(p.id, db);
  }
  async function origem(tx: ClienteDoParceiro, comMarca = true) {
    const parceiroId = tx.parceiroId;
    const loja = await tx.loja.create({ data: { parceiroId, nome: randomUUID(), slug: randomUUID() } });
    const marca = comMarca ? await tx.marca.create({ data: { parceiroId, nome: randomUUID() } }) : null;
    const merchant = randomUUID();
    const conexao = await ligarConexao(tx, { provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchant,
      nomeExterno: nome, lojaId: loja.id, marcaId: marca?.id }, { nome });
    if (!conexao.ok) throw new Error('Conexão sintética inválida.');
    const vinculo = await tx.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: conexao.id, appId,
      modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome } });
    expect(await mudarModulo(tx, vinculo.id, 'ativar', nome)).toMatchObject({ ok: true });
    return { parceiroId, merchant, lojaId: loja.id, conexaoId: conexao.id, marcaId: marca?.id ?? null, vinculoId: vinculo.id };
  }
  async function produto(tx: ClienteDoParceiro, marcaId: string | null, codigoExterno: string,
    opcoes: { ativo?: boolean; fichaAtiva?: boolean; canalAtivo?: boolean; manual?: number | null } = {}) {
    const parceiroId = tx.parceiroId;
    const ficha = await tx.fichaTecnica.create({ data: { parceiroId, nome: randomUUID(), tipo: 'PRATO', ativa: opcoes.fichaAtiva,
      rendimentoMilesimos: 1000, unidadeRendimento: 'UN' } });
    const p = await tx.produtoVenda.create({ data: { parceiroId, nome: randomUUID(), marcaId, codigoExterno,
      ativo: opcoes.ativo, fichaId: ficha.id } });
    if (opcoes.canalAtivo !== undefined || opcoes.manual !== undefined) {
      await tx.produtoCanal.create({ data: { parceiroId, produtoId: p.id, canal: 'IFOOD', ativo: opcoes.canalAtivo,
        precoManualCentavos: opcoes.manual } });
    }
    return p;
  }
  function consultar(alvo: Awaited<ReturnType<typeof origem>>, opcoes: { codigo?: string | null; preco?: number | null;
    naListagem?: boolean; erroNosVendaveis?: boolean; statusItem?: 'AVAILABLE' | 'UNAVAILABLE';
    statusUltimo?: number; noUltimo?: () => Promise<void>; parceiro?: string; item?: string; quando?: string; produtoPrincipal?: string;
    nomeItem?: string; nomePrincipal?: string | null; contextoId?: string; respostaIncompleta?: boolean } = {}) {
    const caminhos: string[] = [];
    const item = opcoes.item ?? itemId;
    const codigo = opcoes.codigo === undefined ? sku : opcoes.codigo;
    const preco = opcoes.preco === undefined ? 25 : opcoes.preco;
    const transporte: Transporte = async pedido => {
      const caminho = new URL(pedido.url).pathname;
      caminhos.push(caminho);
      const base = '/catalog/v2.0/merchants/' + alvo.merchant;
      const json = (dados: unknown, status = 200) => ({ status, cabecalhos: {}, corpo: JSON.stringify(dados) });
      if (caminho === '/authentication/v1.0/oauth/token') return json({ accessToken: 'fixture-local', expiresIn: 3600 });
      expect(pedido.metodo).toBe('GET');
      if (caminho === '/merchant/v1.0/merchants') return json([{ id: alvo.merchant }]);
      if (caminho === base + '/catalogs') return json([{ catalogId: 'menu', groupId: 'grupo', context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 1 }]);
      if (caminho === base + '/items/' + item + '/flat') {
        const oferta = { id: item, name: opcoes.nomeItem, categoryId: 'cat', status: opcoes.statusItem ?? 'AVAILABLE',
          contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: opcoes.contextoId ?? itemContexto, externalCode: codigo, status: 'AVAILABLE' }] };
        return json(opcoes.produtoPrincipal ? { item: { ...oferta, productId: opcoes.produtoPrincipal },
          products: [{ id: opcoes.produtoPrincipal, name: opcoes.nomePrincipal === undefined ? 'Prato' : opcoes.nomePrincipal,
            externalCode: 'produto-catalogo' }] } : oferta);
      }
      if (caminho === base + '/catalogs/menu/categories') return json([{ id: 'cat', name: 'Categoria', index: 0, status: 'AVAILABLE' }]);
      expect(caminho).toBe(base + '/catalogs/grupo/sellableItems');
      await opcoes.noUltimo?.();
      if (opcoes.respostaIncompleta) return json({ paginaIncompleta: true });
      return json(opcoes.naListagem === false ? [] :
        [{ itemId: opcoes.contextoId ?? itemContexto, categoryId: 'cat', itemExternalCode: codigo, itemPrice: { value: preco },
          ...(opcoes.erroNosVendaveis && { errors: [{ code: 'ERRO_SINTETICO' }] }) }], opcoes.statusUltimo);
    };
    const args = ['--parceiro', opcoes.parceiro ?? alvo.parceiroId, '--conexao', alvo.conexaoId, '--app', appId, '--item', item];
    const deps = { env, transporte, armazem: armazemEmMemoria(), agora: () => Date.parse(opcoes.quando ?? observadoEm),
      buscarApp: (id: string) => db.integracaoApp.findUnique({ where: { id } }) };
    return { caminhos, deps, executar: () => executarPreviaCatalogFichaTest(args, deps, db),
      compararPedido: (pedido: string, extra: string[] = []) => executarConferenciaProdutoPedidoTest([...args, '--pedido', pedido, ...extra], deps, db),
      registrar: () => executarRegistroOfertaFichaTest(args, deps, db),
      conferencia: () => executarConferenciaCatalogItemTest(['--app-id', appId, '--loja', alvo.merchant, '--item', item], deps) };
  }

  it('mantém a origem, o código exato e a elegibilidade de produto, ficha e canal', async () => {
    const a = await parceiro(), b = await parceiro(), alvo = await origem(a), outra = await origem(a);
    await produto(a, outra.marcaId, sku);
    await produto(b, null, sku);
    await produto(a, alvo.marcaId, sku, { ativo: false });
    await produto(a, alvo.marcaId, sku, { fichaAtiva: false });
    await produto(a, alvo.marcaId, sku, { canalAtivo: false });
    expect(await consultar(alvo).executar()).toEqual({ ...proveniencia, codigo: 0, situacao: 'sem-candidato', candidatos: 0, porMarca: { daMarca: 0, semMarca: 0 }, produtosElegiveis: 0, preco: 'nao-comparado' });
    expect(await consultar(alvo, { codigo: null }).executar()).toEqual({ ...proveniencia, codigo: 0, situacao: 'sem-codigo', candidatos: null, porMarca: null, produtosElegiveis: 0, preco: 'nao-comparado' });
    const estrangeira = consultar(alvo, { parceiro: b.parceiroId });
    expect(await estrangeira.executar()).toEqual({ codigo: 2, motivo: 'origem-indisponivel' });
    expect(estrangeira.caminhos).toEqual([]);
    await produto(a, alvo.marcaId, sku.toLowerCase());
    expect(await consultar(alvo).executar()).toMatchObject({ situacao: 'sem-candidato', candidatos: 0, produtosElegiveis: 1 });
    expect(await consultar(outra).executar()).toMatchObject({ situacao: 'candidato-unico-sem-vinculo', candidatos: 1, porMarca: { daMarca: 1, semMarca: 0 }, produtosElegiveis: 1 });
  });

  async function importarPedido(cliente: ClienteDoParceiro, alvo: Awaited<ReturnType<typeof origem>>, produtos: string[]) {
    const pedidoId = randomUUID(), eventoId = randomUUID();
    const fonte = { lojaId: alvo.lojaId, conexaoId: alvo.conexaoId, ambiente: 'TEST', merchantId: alvo.merchant, appId };
    await gravarLoteEventsIfood(cliente, fonte, { status: 200, dados: [{ id: eventoId, orderId: pedidoId, merchantId: alvo.merchant,
      code: 'PLC', fullCode: 'PLACED', category: 'FOOD', createdAt: observadoEm }] });
    await gravarPedidoVendaIfood(cliente, { ...fonte, eventoId, pedidoId }, {
      id: pedidoId, merchant: { id: alvo.merchant }, category: 'FOOD', isTest: true, displayId: '4321',
      orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', createdAt: observadoEm, total: { subTotal: 10, orderAmount: 10 },
      items: produtos.map((id, index) => ({ id, uniqueId: randomUUID(), name: 'Prato', index, quantity: 2 })),
    });
    return pedidoId;
  }

  async function prepararReleitura(produtoPrincipal?: string) {
    const cliente = await parceiro(), alvo = await origem(cliente);
    await consultar(alvo, { produtoPrincipal }).registrar();
    const oferta = await cliente.ofertaCatalogFicha.findFirstOrThrow();
    const cadastro = await db.parceiroFlow.findFirstOrThrow({ where: { id: cliente.parceiroId } });
    const ctx = { cliente, parceiro: cadastro, sessao: { userId: 'admin-sintetico', autorNome: nome },
      alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    return { alvo, oferta, ctx, cliente };
  }

  // Relógio de fixtures restrito ao banco de teste local, sob o dono das migrations.
  // Os gatilhos e a RLS estão ativos em todas as chamadas das APIs sob teste.
  async function simularTempoJanela(id: string, situacao: 'rodada-devida' | 'posse-expirada' | 'janela-expirada' | 'intervalo-entre-janelas') {
    await db.$transaction(async tx => {
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" NO FORCE ROW LEVEL SECURITY`;
      await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" DISABLE TRIGGER "JanelaEventsTest_confere"`;
      if (situacao === 'rodada-devida') {
        await tx.$executeRaw`UPDATE "JanelaEventsTest" SET "proximaEm"="solicitadoEm" WHERE id=${id}`;
      } else if (situacao === 'intervalo-entre-janelas') {
        // O intervalo de polling precisa transcorrer para todo o histórico da mesma fixture.
        await tx.$executeRaw`UPDATE "JanelaEventsTest" SET
          "solicitadoEm"="solicitadoEm"-interval '34 seconds', "limiteEm"="limiteEm"-interval '34 seconds',
          "proximaEm"="proximaEm"-interval '34 seconds', "concluidoEm"="concluidoEm"-interval '34 seconds',
          "expiraEm"="expiraEm"-interval '34 seconds', "amostraAte"="amostraAte"-interval '34 seconds'
          WHERE "parceiroId"=(SELECT "parceiroId" FROM "JanelaEventsTest" WHERE id=${id})`;
      } else if (situacao === 'posse-expirada') {
        await tx.$executeRaw`UPDATE "JanelaEventsTest" SET "expiraEm"="solicitadoEm" WHERE id=${id}`;
      } else {
        await tx.$executeRaw`UPDATE "JanelaEventsTest" SET "solicitadoEm"="solicitadoEm"-interval '6 minutes',
          "limiteEm"="limiteEm"-interval '6 minutes',"proximaEm"="proximaEm"-interval '6 minutes' WHERE id=${id}`;
      }
      await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" ENABLE TRIGGER "JanelaEventsTest_confere"`;
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "JanelaEventsTest" FORCE ROW LEVEL SECURITY`;
    });
  }

  const semEventos = { situacao: 'OK', novos: 0, reentregues: 0, httpPolling: 204, ack: 'sem-lote-disponivel' } as const;

  async function prepararImportacaoDaJanela(liberado = true) {
    const { cliente, alvo, oferta, ctx } = await prepararReleitura();
    const liberacao = await cliente.liberacaoDeModulo.create({ data: {
      parceiroId: cliente.parceiroId, modulo: 'pedidos-na-cozinha', liberado, mudadoPorNome: nome,
    } });
    expect(await solicitarJanelaEventsTest(ctx, oferta.id, null)).toMatchObject({ ok: true });
    const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
    const pedidoId = randomUUID(), criadoEm = new Date().toISOString();
    const fonte = { lojaId: alvo.lojaId, conexaoId: alvo.conexaoId, appId, ambiente: 'TEST', merchantId: alvo.merchant };
    const evento = (id = randomUUID(), fullCode = 'PLACED') => ({
      id, orderId: pedidoId, merchantId: alvo.merchant, code: fullCode === 'PLACED' ? 'PLC' : 'OUTRO', fullCode, category: 'FOOD', createdAt: criadoEm,
    });
    const receber = (eventos: ReturnType<typeof evento>[], naJanela = true) => gravarLoteEventsIfood(cliente, fonte, { status: 200, dados: eventos },
      naJanela ? (tx, ids) => enfileirarRecebimentosDaJanela(tx, rodada, ids) : undefined);
    const rotas: string[] = [];
    const detalhe = { id: pedidoId, merchant: { id: alvo.merchant }, category: 'FOOD', isTest: true, displayId: '3210', orderType: 'DELIVERY',
      orderTiming: 'IMMEDIATE', delivery: { deliveredBy: 'MERCHANT' }, createdAt: criadoEm, total: { subTotal: 10, orderAmount: 10 },
      items: [{ id: randomUUID(), uniqueId: randomUUID(), index: 0, name: 'Prato sintético', quantity: 1 }] };
    const processar = (status = 200, antesDoDetalhe?: () => Promise<void>) => processarUmaImportacaoJanelaTest(cliente.parceiroId, {
      ...consultar(alvo).deps, env: { ...env, DATABASE_URL: url },
      transporte: async req => {
        const rota = new URL(req.url).pathname;
        rotas.push(rota);
        const json = (corpo: unknown) => ({ status: 200, cabecalhos: {}, corpo: JSON.stringify(corpo) });
        if (rota === '/authentication/v1.0/oauth/token') return json({ accessToken: 'fixture', expiresIn: 3600 });
        expect(req.metodo).toBe('GET');
        if (rota === '/merchant/v1.0/merchants') return json([{ id: alvo.merchant }]);
        expect(rota).toBe('/order/v1.0/orders/' + pedidoId);
        await antesDoDetalhe?.();
        return { status, cabecalhos: { 'retry-after': '65' }, corpo: JSON.stringify(status === 200 ? detalhe : { error: 'aguarde' }) };
      },
    }, db);
    return { cliente, alvo, rodada, evento, receber, processar, rotas, pedidoId, liberacao, ctx, oferta, fonte, detalhe };
  }

  async function prepararComandos() {
    const base = await prepararImportacaoDaJanela();
    const { cliente, alvo, rodada, detalhe, receber, evento, fonte, processar } = base;
    const admin = await db.user.create({ data: { email: randomUUID() + '@example.invalid' } });
    operadores.push(admin.id);
    const ctx = { ...base.ctx, sessao: { ...base.ctx.sessao, userId: admin.id } };
    await receber([evento()]);
    expect(await enviarAckPendenteIfood(cliente, fonte, async () => ({ status: 202 }))).toMatchObject({ situacao: 'aceito' });
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada,
      { situacao: 'OK', novos: 1, reentregues: 0, httpPolling: 200, ack: 'aceito' })).toBe(true);
    await processar();
    const venda = await cliente.pedidoVenda.findFirstOrThrow();
    expect(venda).toMatchObject({ orderTiming: 'IMMEDIATE', deliveredBy: 'MERCHANT' });
    const entrada = { lojaId: venda.lojaId, pedidoId: venda.id, estado: 'PLACED', revisao: venda.revisao, acao: 'CONFIRMAR' } as const;
    const envios: string[] = [];
    const consultas: string[] = [];
    const motivos = [{ cancelCodeId: '503', description: 'Item indisponível' }];
    const corpos: string[] = [];
    const executar = (status = 202, antes?: () => Promise<void>) => processarUmComandoCozinhaTest(cliente.parceiroId, {
      ...consultar(alvo).deps, env: { ...env, DATABASE_URL: url },
      transporte: async req => {
        const rota = new URL(req.url).pathname;
        const json = (corpo: unknown) => ({ status: 200, cabecalhos: {}, corpo: JSON.stringify(corpo) });
        if (rota === '/authentication/v1.0/oauth/token') return json({ accessToken: 'fixture', expiresIn: 3600 });
        if (rota === '/merchant/v1.0/merchants') return json([{ id: alvo.merchant }]);
        if (req.metodo === 'GET') {
          if (rota.endsWith('/cancellationReasons')) {
            consultas.push(rota);
            return json(motivos);
          }
          await antes?.();
          return json(detalhe);
        }
        envios.push(rota);
        if (rota.endsWith('/requestCancellation')) corpos.push(req.corpo ?? '');
        if (status === 0) throw new Error('Falha de rede simulada');
        return { status, cabecalhos: {}, corpo: '' };
      },
    }, db);
    const observar = async (codigo: string) => {
      await receber([{ ...evento(randomUUID(), codigo), createdAt: new Date().toISOString() }], false);
      await enviarAckPendenteIfood(cliente, fonte, async () => ({ status: 202 }));
    };
    const ler = () => lerOperacaoCozinhaTest(ctx, venda.lojaId, venda.id);
    return { ...base, ctx, entrada, executar, observar, ler, envios, consultas, corpos, motivos };
  }

  it.each(['cancelado', 'falha', 'incerto', 'motivo alterado', 'revogado'])(
    'cozinha TEST confere a escolha e revalida o cancelamento uma única vez em caso de %s', async caso => {
      const { ctx, entrada, executar, observar, ler, envios, consultas, motivos, corpos, pedidoId, cliente } = await prepararComandos();
      const consultar = () => solicitarComandoCozinhaTest(ctx, { ...entrada, acao: 'MOTIVOS' });
      expect((await ler())?.cancelamento?.podeConsultar).toBe(true);
      expect((await Promise.all([consultar(), consultar()])).filter(r => r.ok)).toHaveLength(1);
      await Promise.all([executar(), executar()]);
      const tela = await ler();
      expect(consultas).toEqual(['/order/v1.0/orders/' + pedidoId + '/cancellationReasons']);
      expect(envios).toEqual([]);
      expect(tela?.comandos[0]).toMatchObject({ acao: 'MOTIVOS', situacao: 'CONSULTADO' });
      const consulta = tela?.cancelamento?.consulta;
      expect(consulta?.motivos).toEqual([{ codigo: '503', descricao: 'Item indisponível' }]);
      expect(tela?.acompanharAte).toBeNull();
      const opcao = { consultaId: consulta!.id, codigo: '503', confirmado: true };
      const cancelar = (cancelamento: unknown = opcao) => solicitarComandoCozinhaTest(ctx, { ...entrada, acao: 'CANCELAR', cancelamento });
      expect((await cancelar({ ...opcao, confirmado: false })).ok).toBe(false);
      expect((await cancelar({ ...opcao, consultaId: randomUUID() })).ok).toBe(false);
      expect((await cancelar({ ...opcao, codigo: '501' })).ok).toBe(false);
      expect((await consultar()).ok).toBe(false);
      expect((await Promise.all([cancelar(), cancelar()])).filter(r => r.ok)).toHaveLength(1);
      if (caso === 'motivo alterado') motivos[0].description = 'Outro motivo';
      if (caso === 'revogado') await cliente.liberacaoDeModulo.updateMany({ where: { modulo: 'pedidos-na-cozinha' }, data: { liberado: false } });
      await executar(caso === 'incerto' ? 0 : 202);
      await executar();
      expect((await cancelar()).ok).toBe(false);
      expect(await cliente.comandoCozinhaTest.count()).toBe(2);
      expect(await (await parceiro()).comandoCozinhaTest.count()).toBe(0);
      const recibo = await cliente.comandoCozinhaTest.findFirstOrThrow({ where: { acao: 'CANCELAR' } });
      expect(recibo).toMatchObject({ consultaMotivosId: consulta!.id, codigoCancelamento: '503' });
      if (caso === 'motivo alterado' || caso === 'revogado') {
        expect(envios).toEqual([]);
        expect(recibo.situacao).toBe('BLOQUEADO');
        return;
      }
      expect(consultas).toHaveLength(2);
      expect(envios).toEqual(['/order/v1.0/orders/' + pedidoId + '/requestCancellation']);
      expect(JSON.parse(corpos[0])).toEqual({ cancellationCode: '503', reason: 'Item indisponível' });
      expect(recibo.situacao).toBe(caso === 'incerto' ? 'INCERTO' : 'ACEITO');
      expect((await ler())?.acoes).toEqual([]);
      expect((await solicitarComandoCozinhaTest(ctx, entrada)).ok).toBe(false);
      await observar(caso === 'falha' ? 'CANCELLATION_REQUEST_FAILED' : 'CANCELLED');
      expect((await ler())?.comandos[0]).toMatchObject({ acao: 'CANCELAR', situacao: caso === 'falha' ? 'FALHA_CANCELAMENTO' : 'ENCERRADO' });
      expect((await consultar()).ok).toBe(false);
      await executar();
      expect(envios).toHaveLength(1);
    }, 30_000);

  it.each(['cancelar primeiro', 'despachar primeiro', 'segundo aceite após a primeira rodada'])(
    'cozinha TEST mantém os dois pedidos do mesmo lote no acompanhamento automático · %s', async caso => {
      const { cliente, alvo, ctx: sessao, rodada, evento, receber, fonte, detalhe: a } = await prepararImportacaoDaJanela();
      const admin = await db.user.create({ data: { email: randomUUID() + '@example.invalid' } });
      operadores.push(admin.id);
      const ctx = { ...sessao, sessao: { ...sessao.sessao, userId: admin.id } };
      const b = { ...a, id: randomUUID(), displayId: '4321', items: [{ ...a.items[0], uniqueId: randomUUID() }] };
      const criar = (pedido: typeof a, codigo: string) =>
        ({ ...evento(randomUUID(), codigo), orderId: pedido.id, createdAt: new Date().toISOString() });
      await receber([criar(a, 'PLACED'), criar(b, 'PLACED')]);
      expect(await enviarAckPendenteIfood(cliente, fonte, async () => ({ status: 202 })))
        .toMatchObject({ situacao: 'aceito', quantidade: 2 });
      expect(await registrarRodadaJanelaEventsTest(cliente, rodada,
        { situacao: 'OK', novos: 2, reentregues: 0, httpPolling: 200, ack: 'aceito' })).toBe(true);

      let lote: ReturnType<typeof criar>[] = [], ultima = rodada.id;
      const envios: string[] = [];
      const rotaA = '/order/v1.0/orders/' + a.id, rotaB = '/order/v1.0/orders/' + b.id;
      const transporte: Transporte = async req => {
        const rota = new URL(req.url).pathname;
        const json = (dados: unknown) => ({ status: 200, cabecalhos: {}, corpo: JSON.stringify(dados) });
        const aceito = { status: 202, cabecalhos: {}, corpo: '' };
        if (rota === '/authentication/v1.0/oauth/token') return json({ accessToken: 'fixture', expiresIn: 3600 });
        if (rota === '/merchant/v1.0/merchants') return json([{ id: alvo.merchant }]);
        if (rota === '/events/v1.0/events:polling' && req.metodo === 'GET') return json(lote);
        if (rota === '/events/v1.0/events/acknowledgment' && req.metodo === 'POST') {
          expect(JSON.parse(req.corpo!).map((e: { id: string }) => e.id).sort()).toEqual(lote.map(e => e.id).sort());
          return aceito;
        }
        if (req.metodo === 'GET') {
          if (rota === rotaA + '/cancellationReasons') return json([{ cancelCodeId: '503', description: 'Item indisponível' }]);
          expect([rotaA, rotaB]).toContain(rota);
          return json(rota === rotaA ? a : b);
        }
        envios.push(rota);
        return aceito;
      };
      const deps = { ...consultar(alvo).deps, env: { ...env, DATABASE_URL: url }, transporte };
      for (let i = 0; i < 2; i++) await processarUmaImportacaoJanelaTest(cliente.parceiroId, deps, db);
      const [cancelar, despachar] = await Promise.all([a, b].map(pedido =>
        cliente.pedidoVenda.findFirstOrThrow({ where: { pedidoExternoId: pedido.id } })));
      const ler = (v: typeof cancelar) => lerOperacaoCozinhaTest(ctx, v.lojaId, v.id);
      const enviar = async (v: typeof cancelar, estado: string, acao: Parameters<typeof solicitarComandoCozinhaTest>[1]['acao'],
        cancelamento?: unknown) => {
        expect(await solicitarComandoCozinhaTest(ctx,
          { lojaId: v.lojaId, pedidoId: v.id, revisao: v.revisao, estado, acao, cancelamento }), acao).toMatchObject({ ok: true });
        await processarUmComandoCozinhaTest(cliente.parceiroId, deps, db);
        expect((await ler(v))?.comandos[0]).toMatchObject({ acao, situacao: acao === 'MOTIVOS' ? 'CONSULTADO' : 'ACEITO' });
      };
      const observar = async (...eventos: typeof lote) => {
        await simularTempoJanela(ultima, 'intervalo-entre-janelas');
        lote = eventos;
        await processarUmaRodadaJanelaEventsTest(cliente.parceiroId, deps, db);
        const j = await cliente.janelaEventsTest.findFirstOrThrow({ orderBy: { solicitadoEm: 'desc' } });
        expect(j.id).not.toBe(ultima);
        expect(j).toMatchObject({ estado: 'COM_EVENTOS', ack: 'aceito', novos: lote.length, importarPedidos: false });
        expect([cancelar.id, despachar.id]).toContain(j.acompanhamentoPedidoId);
        ultima = j.id;
      };
      const ordem = caso === 'despachar primeiro' ? [despachar, cancelar] : [cancelar, despachar];
      const aguardar = caso === 'segundo aceite após a primeira rodada';
      await enviar(ordem[0], 'PLACED', 'CONFIRMAR');
      const outro = await db.user.create({ data: { email: randomUUID() + '@example.invalid' } });
      operadores.push(outro.id);
      const terceiro = { ...ctx, sessao: { ...ctx.sessao, userId: outro.id } };
      for (const v of ordem) {
        expect((await solicitarComandoCozinhaTest(terceiro, {
          lojaId: v.lojaId, pedidoId: v.id, revisao: v.revisao, estado: 'PLACED', acao: 'CONFIRMAR',
        })).ok).toBe(false);
      }
      if (aguardar) await observar(criar(a, 'CONFIRMED'));
      await enviar(ordem[1], 'PLACED', 'CONFIRMAR');
      if (aguardar) await observar(criar(b, 'CONFIRMED'));
      else await observar(criar(a, 'CONFIRMED'), criar(b, 'CONFIRMED'));
      expect((await ler(despachar))?.acoes).toContain('PREPARAR');
      await enviar(cancelar, 'CONFIRMED', 'MOTIVOS');
      const consultaId = (await ler(cancelar))?.cancelamento?.consulta?.id;
      await enviar(cancelar, 'CONFIRMED', 'CANCELAR', { consultaId, codigo: '503', confirmado: true });
      await observar(criar(a, 'CANCELLED'));
      expect(await ler(cancelar)).toMatchObject({ estado: 'CANCELLED', acoes: [], acompanharAte: null });
      await enviar(despachar, 'CONFIRMED', 'PREPARAR');
      await observar(criar(b, 'PREPARATION_STARTED'));
      await enviar(despachar, 'PREPARATION_STARTED', 'PRONTO');
      await observar(criar(b, 'READY_TO_PICKUP'));
      await enviar(despachar, 'READY_TO_PICKUP', 'DESPACHAR');
      await observar(criar(b, 'DISPATCHED'));
      await observar(criar(b, 'CONCLUDED'));
      expect(await ler(despachar)).toMatchObject({ estado: 'CONCLUDED', acoes: [], acompanharAte: null });
      expect(envios.sort()).toEqual([rotaA + '/confirm', rotaB + '/confirm', rotaA + '/requestCancellation',
        rotaB + '/startPreparation', rotaB + '/readyToPickup', rotaB + '/dispatch'].sort());
      expect(await cliente.pedidoVenda.count()).toBe(2);
      await simularTempoJanela(ultima, 'intervalo-entre-janelas');
      expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    }, 90_000);

  it('cozinha TEST serializa cliques, envia uma vez por ação e só confirma por Events até a conclusão', async () => {
    const { ctx, entrada, executar, observar, ler, envios, pedidoId, cliente } = await prepararComandos();
    expect((await ler())?.acoes).toEqual(['CONFIRMAR']);
    expect((await solicitarComandoCozinhaTest({ ...ctx, podeEscrever: false }, entrada)).ok).toBe(false);
    expect((await solicitarComandoCozinhaTest({ ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } }, entrada)).ok).toBe(false);
    expect((await solicitarComandoCozinhaTest(ctx, { ...entrada, revisao: 300 })).ok).toBe(false);
    expect((await solicitarComandoCozinhaTest(ctx, { ...entrada, lojaId: randomUUID() })).ok).toBe(false);
    expect((await solicitarComandoCozinhaTest(ctx, { ...entrada, acao: 'DESPACHAR' })).ok).toBe(false);
    let estado = 'PLACED';
    for (const [acao, evento, rota] of [
      ['CONFIRMAR','CONFIRMED','confirm'], ['PREPARAR','PREPARATION_STARTED','startPreparation'],
      ['PRONTO','READY_TO_PICKUP','readyToPickup'], ['DESPACHAR','DISPATCHED','dispatch'],
    ] as const) {
      const solicitar = () => solicitarComandoCozinhaTest(ctx, { ...entrada, estado, acao });
      expect((await Promise.all([solicitar(), solicitar()])).filter(x => x.ok)).toHaveLength(1);
      expect((await ler())?.acoes).toEqual([]);
      await Promise.all([executar(), executar()]);
      expect(envios.at(-1), (await cliente.comandoCozinhaTest.findFirst({ where: { acao } }))?.motivo ?? undefined).toBe('/order/v1.0/orders/' + pedidoId + '/' + rota);
      expect((await ler())?.comandos[0]).toMatchObject({ acao, situacao: 'ACEITO' });
      expect((await solicitar()).ok).toBe(false);
      await observar(evento);
      expect((await ler())?.comandos[0]).toMatchObject({ acao, situacao: 'CONFIRMADO' });
      estado = evento;
    }
    await observar('CONCLUDED');
    expect(await ler()).toMatchObject({ acoes: [], acompanharAte: null });
    expect(envios).toHaveLength(4);
    expect(await cliente.comandoCozinhaTest.count()).toBe(4);
    expect(await (await parceiro()).comandoCozinhaTest.count()).toBe(0);
  }, 30_000);

  it('recusa o primeiro comando quando uma janela mais recente substitui a de origem', async () => {
    const { ctx, entrada, executar, envios, rodada, oferta, ler } = await prepararComandos();
    expect((await solicitarComandoCozinhaTest(ctx, entrada)).ok).toBe(true);
    expect(await solicitarJanelaEventsTest(ctx, oferta.id, rodada.id)).toMatchObject({ ok: true });
    await executar();
    expect(envios).toEqual([]);
    expect(await ler()).toBeNull();
  }, 15_000);

  it.each(['revogacao','cancelamento','incerto','recusado','limite'])('protege o envio e o recibo quando ocorre %s', async caso => {
    const { ctx, entrada, executar, observar, ler, envios, cliente } = await prepararComandos();
    const solicitar = () => solicitarComandoCozinhaTest(ctx, entrada);
    expect((await solicitar()).ok).toBe(true);
    await executar(caso === 'incerto' ? 0 : caso === 'recusado' ? 400 : caso === 'limite' ? 429 : 202, async () => {
      if (caso === 'cancelamento') await observar('CANCELLED');
      if (caso === 'revogacao') await cliente.liberacaoDeModulo.updateMany({ where: { modulo: 'pedidos-na-cozinha' }, data: { liberado: false } });
    });
    await executar();
    const situacao = caso === 'incerto' ? 'INCERTO' : ['recusado','limite'].includes(caso) ? 'RECUSADO' : 'BLOQUEADO';
    expect(await cliente.comandoCozinhaTest.findFirst()).toMatchObject({ situacao });
    expect(envios).toHaveLength(situacao === 'BLOQUEADO' ? 0 : 1);
    if (caso === 'revogacao') expect(await ler()).toBeNull();
    expect((await solicitar()).ok).toBe(caso === 'recusado');
  }, 15_000);

  it.each([
    { etapa: 'item', codigo: '40001', falhas: 1, gravacoes: 2, recupera: true },
    { etapa: 'desfecho', codigo: '40001', falhas: 2, gravacoes: 3, recupera: true },
    { etapa: 'desfecho', codigo: '40P01', falhas: 1, gravacoes: 2, recupera: true },
    { etapa: 'item', codigo: '40001', falhas: 3, gravacoes: 3, recupera: false },
    { etapa: 'desfecho', codigo: '23514', falhas: 1, gravacoes: 1, recupera: false },
  ])('limita a repetição local de $etapa após $falhas falha(s) $codigo, sem repetir Orders nem ACK',
    async ({ etapa, codigo, falhas, gravacoes, recupera }) => {
      const { cliente, alvo, receber, evento, processar, rotas } = await prepararImportacaoDaJanela();
      const fonte = { lojaId: alvo.lojaId, conexaoId: alvo.conexaoId, appId, ambiente: 'TEST', merchantId: alvo.merchant };
      await receber([evento()]);
      expect(await enviarAckPendenteIfood(cliente, fonte, async () => ({ status: 202 }))).toEqual({ situacao: 'aceito', quantidade: 1 });
      const aceito = await cliente.integracaoEventoIfoodAck.findFirstOrThrow();

      // A sequência sobrevive ao rollback e conta somente as gravações desta massa sintética.
      const nome = 'qa_pedido_' + randomUUID().replaceAll('-', '');
      const tabela = etapa === 'item' ? '"PedidoVendaItem"' : '"ImportacaoRecebimentoJanelaTest"';
      const operacao = etapa === 'item' ? 'INSERT' : 'UPDATE OF estado';
      const condicao = etapa === 'item' ? '' : "AND NEW.estado = 'IMPORTADO'";
      expect(cliente.parceiroId).toMatch(/^[a-z0-9]+$/);
      await db.$executeRawUnsafe(`CREATE SEQUENCE public.${nome}`);
      try {
        if (perfil.rls) await db.$executeRawUnsafe(`GRANT USAGE ON SEQUENCE public.${nome} TO erp_tenant`);
        await db.$executeRawUnsafe(`CREATE FUNCTION public.${nome}() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF nextval('public.${nome}') <= ${falhas} THEN
              RAISE EXCEPTION 'Conflito sintético' USING ERRCODE='${codigo}';
            END IF;
            RETURN NEW;
          END $$`);
        await db.$executeRawUnsafe(`CREATE TRIGGER ${nome} BEFORE ${operacao} ON ${tabela}
          FOR EACH ROW WHEN (NEW."parceiroId"='${cliente.parceiroId}' ${condicao}) EXECUTE FUNCTION public.${nome}()`);
        await processar();
        await processar();
        const [contador] = await db.$queryRawUnsafe<{ vezes: number }[]>(`SELECT last_value::int AS vezes FROM public.${nome}`);
        expect(contador.vezes).toBe(gravacoes);
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${nome} ON ${tabela}`);
        await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${nome}()`);
        await db.$executeRawUnsafe(`DROP SEQUENCE public.${nome}`);
      }
      expect(rotas.filter(rota => rota.startsWith('/order/'))).toHaveLength(1);
      expect(await cliente.integracaoEventoIfoodAck.findMany()).toEqual([aceito]);
      expect(await cliente.importacaoRecebimentoJanelaTest.findMany()).toMatchObject([{
        estado: recupera ? 'IMPORTADO' : 'FALHA', tentativas: 1, httpOrders: 200, revisao: recupera ? 1 : null,
      }]);
      expect(await cliente.pedidoVenda.count()).toBe(recupera ? 1 : 0);
      expect(await cliente.pedidoVendaItem.count()).toBe(recupera ? 1 : 0);
    });

  it('importa só recibos operacionais da rodada, uma vez por pedido, incluindo lote com ACK ainda pendente', async () => {
    const { cliente, rodada, receber, processar, evento, rotas, ctx, oferta } = await prepararImportacaoDaJanela();
    await receber([evento()], false);
    const novo = evento();
    await receber([novo, evento(randomUUID(), 'NOVO_EVENTO')]);
    await receber([novo]);
    expect(await cliente.importacaoRecebimentoJanelaTest.count()).toBe(1);
    expect(await cliente.integracaoEventoIfoodAck.count({ where: { ackAceitoEm: null } })).toBe(3);
    await processar();
    expect(await cliente.importacaoRecebimentoJanelaTest.findFirst()).toMatchObject({ estado: 'IMPORTADO', tentativas: 1, httpOrders: 200, revisao: 1 });
    expect(await cliente.pedidoVenda.count()).toBe(1);
    const chamadas = rotas.length;
    await receber([evento(randomUUID(), 'CONFIRMED')]);
    await processar();
    expect(rotas.length).toBe(chamadas);
    expect(await cliente.importacaoRecebimentoJanelaTest.count({ where: { estado: 'JA_IMPORTADO', revisao: 1, httpOrders: null } })).toBe(1);
    expect(await cliente.pedidoVendaItem.count()).toBe(1);
    expect(await lerJanelaEventsTest(ctx, oferta.id)).toMatchObject({ id: rodada.id, importarPedidos: true });
  });

  it('preserva a inbox sem o KDS; a posterior liberação não inclui a janela anterior', async () => {
    const { cliente, rodada, receber, evento, liberacao, processar, rotas } = await prepararImportacaoDaJanela(false);
    await cliente.liberacaoDeModulo.update({ where: { id: liberacao.id }, data: { liberado: true } });
    await expect(cliente.janelaEventsTest.update({ where: { id: rodada.id }, data: { importarPedidos: true } })).rejects.toThrow();
    await receber([evento()]);
    await processar();
    expect(await cliente.integracaoEventoIfoodAck.count()).toBe(1);
    expect(await cliente.importacaoRecebimentoJanelaTest.count()).toBe(0);
    expect(rotas).toEqual([]);
  });

  it('a revogação entre GET Orders e commit impede a importação e preserva o recibo', async () => {
    const { cliente, receber, processar, evento, liberacao } = await prepararImportacaoDaJanela();
    await receber([evento()]);
    await processar(200, async () => { await cliente.liberacaoDeModulo.update({ where: { id: liberacao.id }, data: { liberado: false } }); });
    expect(await cliente.pedidoVenda.count()).toBe(0);
    expect(await cliente.importacaoRecebimentoJanelaTest.findFirst()).toMatchObject({ estado: 'INDISPONIVEL', httpOrders: 200 });
  });

  it.each([404,429])('respeita o prazo da origem para resposta temporária de Orders %i', async status => {
    const { cliente, receber, processar, evento, rotas } = await prepararImportacaoDaJanela();
    await receber([evento()]);
    const inicio = Date.now();
    await processar(status);
    const registro = await cliente.importacaoRecebimentoJanelaTest.findFirstOrThrow();
    expect(registro).toMatchObject({ estado: 'PENDENTE', httpOrders: status, tentativas: 1 });
    expect(registro.proximaEm.getTime()).toBeGreaterThanOrEqual(inicio + 65_000);
    const chamadas = rotas.length;
    await processar();
    expect(rotas.length).toBe(chamadas);
  });

  it('isola a reserva entre parceiros e encerra três tentativas sem apagar o recibo', async () => {
    const { cliente, receber, processar, evento, rotas } = await prepararImportacaoDaJanela();
    await receber([evento()]);
    expect(await reservarImportacaoDaJanela(await parceiro())).toBeNull();
    const concorrentes = await Promise.all([reservarImportacaoDaJanela(cliente), reservarImportacaoDaJanela(cliente)]);
    expect(concorrentes.filter(Boolean)).toHaveLength(1);
    const titular = concorrentes.find(r => r !== null)!;
    const retentar = { estado: 'PENDENTE', httpOrders: null, esperaSegundos: 0 } as const;
    expect(await concluirImportacaoDaJanela(cliente, { ...titular, posse: randomUUID() }, retentar)).toBe(false);
    expect(await concluirImportacaoDaJanela(cliente, titular, retentar)).toBe(true);
    const segunda = (await reservarImportacaoDaJanela(cliente))!;
    expect(segunda.tentativas).toBe(2);
    expect(await concluirImportacaoDaJanela(cliente, segunda, retentar)).toBe(true);
    await processar(503);
    const chamadas = rotas.length;
    await processar();
    expect(rotas.length).toBe(chamadas);
    expect(await cliente.importacaoRecebimentoJanelaTest.findFirst()).toMatchObject({ estado: 'FALHA', tentativas: 3, httpOrders: 503 });
    expect(await cliente.integracaoEventoIfoodAck.count()).toBe(1);
    expect(await cliente.pedidoVenda.count()).toBe(0);
  });

  it('aguarda três passagens com Orders ocupado e importa na primeira tentativa após o comando manual liberar a posse', async () => {
    const { cliente, receber, processar, evento, rotas } = await prepararImportacaoDaJanela();
    await receber([evento()]);
    const titular = await comPossePedidoIfoodTest(url!, async () => {
      for (let passagem = 0; passagem < 3; passagem++) await processar();
      return true;
    });
    expect(titular).toBe(true);
    expect(rotas).toEqual([]);
    expect(await cliente.importacaoRecebimentoJanelaTest.findFirst()).toMatchObject({ estado: 'PENDENTE', tentativas: 0 });
    await processar();
    expect(await cliente.importacaoRecebimentoJanelaTest.findFirst()).toMatchObject({ estado: 'IMPORTADO', tentativas: 1, httpOrders: 200 });
    expect(await cliente.pedidoVenda.count()).toBe(1);
  });

  it('recusa o grant revogado antes de emitir qualquer requisição', async () => {
    const { cliente, receber, processar, evento, rotas, alvo } = await prepararImportacaoDaJanela();
    await receber([evento()]);
    expect(await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome)).toMatchObject({ ok: true });
    await processar();
    expect(rotas).toEqual([]);
    expect(await cliente.importacaoRecebimentoJanelaTest.findFirst()).toMatchObject({ estado: 'INDISPONIVEL', httpOrders: null });
    expect(await cliente.pedidoVenda.count()).toBe(0);
  });

  it('mantém liberação da cozinha e vínculo da loja estáveis até concluir a gravação', async () => {
    const { cliente, receber, evento, liberacao, alvo } = await prepararImportacaoDaJanela();
    await receber([evento()]);
    const reserva = (await reservarImportacaoDaJanela(cliente))!;
    const disponiveisParaAlteracao = () => cliente.transacao(async tx => {
      const cozinha = await tx.sql`SELECT id FROM "LiberacaoDeModulo" WHERE "parceiroId"=${cliente.parceiroId}
        AND id=${liberacao.id} FOR UPDATE SKIP LOCKED`;
      const vinculo = await tx.sql`SELECT id FROM "IntegracaoConexaoModulo" WHERE "parceiroId"=${cliente.parceiroId}
        AND id=${alvo.vinculoId} FOR UPDATE SKIP LOCKED`;
      return [cozinha.length, vinculo.length];
    });
    await cliente.transacao(async tx => {
      expect(await importacaoDaJanelaAutorizada(tx, reserva)).toBe(true);
      expect(await disponiveisParaAlteracao()).toEqual([0,0]);
    });
    expect(await disponiveisParaAlteracao()).toEqual([1,1]);
  });

  it('janela Events TEST compartilha a origem entre ofertas, reserva uma rodada e recusa reenvio tardio do formulário', async () => {
    const { cliente, oferta, alvo, ctx } = await prepararReleitura();
    const item = randomUUID();
    await consultar(alvo, { item, contextoId: randomUUID() }).registrar();
    const outra = await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { itemId: item } });
    expect(await lerJanelaEventsTest(ctx, outra.id)).toBe('SEM_SOLICITACAO');
    const pedidos = await Promise.all([solicitarJanelaEventsTest(ctx, outra.id, null), solicitarJanelaEventsTest(ctx, oferta.id, null)]);
    expect(pedidos).toEqual([{ ok: true, estado: 'ABERTA' }, { ok: true, estado: 'ABERTA' }]);
    expect(await cliente.janelaEventsTest.count()).toBe(1);
    const reservas = await Promise.all([reservarRodadaJanelaEventsTest(cliente), reservarRodadaJanelaEventsTest(cliente)]);
    expect(reservas.filter(Boolean)).toHaveLength(1);
    const rodada = reservas.find(r => r !== null)!;
    expect(await rodadaJanelaEventsTestVigente(cliente, rodada)).toBe(true);
    const amostra = { disponivel: false, estadoCanal: 'ERROR' };
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada,
      { situacao: 'OK', novos: 1, reentregues: 0, httpPolling: 200, ack: 'aceito' })).toBe(true);
    expect(await lerJanelaEventsTest(ctx, outra.id)).toMatchObject({ estado: 'COM_EVENTOS', disponivel: null, ack: 'aceito' });
    expect(await rodadaJanelaEventsTestVigente(cliente, rodada)).toBe(false);
    expect(await amostraMerchantJanelaEventsTestVigente(cliente, rodada)).toBe(true);
    expect(await registrarAmostraMerchantJanelaEventsTest(cliente, { ...rodada, posse: randomUUID() }, amostra)).toBe(false);
    expect(await registrarAmostraMerchantJanelaEventsTest(cliente, rodada, amostra)).toBe(true);
    expect(await registrarAmostraMerchantJanelaEventsTest(cliente, rodada, { disponivel: true, estadoCanal: 'OK' })).toBe(false);
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada, semEventos)).toBe(false);
    expect(await lerJanelaEventsTest(ctx, outra.id)).toMatchObject({ id: rodada.id, estado: 'COM_EVENTOS', tentativas: 1,
      rodadasConfirmadas: 1, httpPolling: 200, novos: 1, reentregues: 0, ack: 'aceito', ...amostra, statusMerchantEm: expect.any(Date) });
    expect(await solicitarJanelaEventsTest(ctx, oferta.id, null)).toMatchObject({ ok: false });
    expect(await solicitarJanelaEventsTest(ctx, outra.id, rodada.id)).toEqual({ ok: true, estado: 'ABERTA' });
    expect(await cliente.janelaEventsTest.count()).toBe(2);
  });

  it('janela Events TEST só encerra sem eventos após dez rodadas confirmadas com intervalo mínimo', async () => {
    const { ctx, oferta, cliente } = await prepararReleitura();
    await solicitarJanelaEventsTest(ctx, oferta.id, null);
    const janela = await cliente.janelaEventsTest.findFirstOrThrow();
    expect(janela.limiteEm.getTime() - janela.solicitadoEm.getTime()).toBe(300000);
    for (let numero = 1; numero <= 10; numero++) {
      const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
      expect(rodada.tentativas).toBe(numero);
      expect(await registrarRodadaJanelaEventsTest(cliente, rodada, semEventos)).toBe(true);
      if (numero === 2) expect(await registrarAmostraMerchantJanelaEventsTest(cliente, rodada, { disponivel: true, estadoCanal: 'OK' })).toBe(true);
      expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
      if (numero < 10) {
        const [intervalo] = await cliente.sql<{ aguardar: boolean }>`SELECT "proximaEm">clock_timestamp()+interval '25 seconds' AS aguardar
          FROM "JanelaEventsTest" WHERE "parceiroId"=${cliente.parceiroId} AND id=${janela.id}`;
        expect(intervalo.aguardar).toBe(true);
        await simularTempoJanela(janela.id, 'rodada-devida');
      }
    }
    expect(await lerJanelaEventsTest(ctx, oferta.id)).toMatchObject({ estado: 'SEM_EVENTOS', rodadasConfirmadas: 10,
      tentativas: 10, disponivel: true, estadoCanal: 'OK', httpPolling: 204, novos: 0, reentregues: 0 });
  });

  it('janela Events TEST expira sem declarar polling e não atribui recibo de uma posse encerrada', async () => {
    const { ctx, oferta, cliente } = await prepararReleitura();
    await solicitarJanelaEventsTest(ctx, oferta.id, null);
    const anterior = await cliente.janelaEventsTest.findFirstOrThrow();
    await simularTempoJanela(anterior.id, 'janela-expirada');
    expect(await lerJanelaEventsTest(ctx, oferta.id)).toMatchObject({ estado: 'EXPIRADA', tentativas: 0, rodadasConfirmadas: 0, httpPolling: null, ack: null });
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await solicitarJanelaEventsTest(ctx, oferta.id, anterior.id)).toEqual({ ok: true, estado: 'ABERTA' });
    const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(await registrarRodadaJanelaEventsTest(cliente, { ...rodada, posse: randomUUID() }, semEventos)).toBe(false);
    await simularTempoJanela(rodada.id, 'posse-expirada');
    expect(await rodadaJanelaEventsTestVigente(cliente, rodada)).toBe(false);
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada, semEventos)).toBe(false);
    expect(await reservarRodadaJanelaEventsTest(cliente)).toBeNull();
    expect(await lerJanelaEventsTest(ctx, oferta.id)).toMatchObject({ estado: 'FALHA', tentativas: 1, rodadasConfirmadas: 0, ack: null });
  });

  it('janela Events TEST isola parceiros e recusa escopo revogado antes de adquirir ou publicar', async () => {
    const { ctx, oferta, alvo, cliente } = await prepararReleitura(), outro = await prepararReleitura();
    expect(await solicitarJanelaEventsTest({ ...ctx, podeEscrever: false }, oferta.id, null)).toMatchObject({ ok: false });
    expect(await solicitarJanelaEventsTest(outro.ctx, oferta.id, null)).toMatchObject({ ok: false });
    await solicitarJanelaEventsTest(ctx, oferta.id, null);
    const rodada = (await reservarRodadaJanelaEventsTest(cliente))!;
    expect(await reservarRodadaJanelaEventsTest(outro.cliente)).toBeNull();
    expect(await lerJanelaEventsTest(outro.ctx, oferta.id)).toBeNull();
    expect(await rodadaJanelaEventsTestVigente(outro.cliente, rodada)).toBe(false);
    if (perfil.rls) expect(await outro.cliente.sql`SELECT id FROM "JanelaEventsTest" WHERE id=${rodada.id}`).toEqual([]);
    await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome);
    expect(await rodadaJanelaEventsTestVigente(cliente, rodada)).toBe(false);
    expect(await registrarRodadaJanelaEventsTest(cliente, rodada, semEventos)).toBe(true);
    expect(await cliente.janelaEventsTest.findFirst()).toMatchObject({ estado: 'FALHA', rodadasConfirmadas: 0 });
    await expect(cliente.janelaEventsTest.deleteMany()).rejects.toThrow();
  });

  function statusMerchant(alvo: Awaited<ReturnType<typeof origem>>, duranteStatus?: () => Promise<void>, aposListar?: () => Promise<void>) {
    const caminhos: string[] = [];
    const deps = consultar(alvo).deps;
    const transporte: Transporte = async pedido => {
      const caminho = new URL(pedido.url).pathname;
      caminhos.push(caminho);
      if (caminho.endsWith('/oauth/token')) return deps.transporte(pedido);
      if (caminho === '/merchant/v1.0/merchants') {
        const resposta = await deps.transporte(pedido);
        await aposListar?.();
        return resposta;
      }
      expect(caminho).toBe('/merchant/v1.0/merchants/' + alvo.merchant + '/status');
      await duranteStatus?.();
      return { status: 200, cabecalhos: {}, corpo: JSON.stringify([{ operation: 'delivery', salesChannel: 'ifood-app',
        available: false, state: 'ERROR', validations: [{ code: 'is-connected', state: 'ERROR', message: 'Texto descartado' }] }]) };
    };
    return { caminhos, processar: () => processarUmaReleituraStatusMerchantTest(alvo.parceiroId, { ...deps, transporte }, db) };
  }

  it('compartilha um recibo Merchant entre ofertas da mesma origem e preserva o catálogo', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    const outroItem = randomUUID();
    await consultar(alvo, { item: outroItem, contextoId: randomUUID() }).registrar();
    const outra = await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { itemId: outroItem } });
    expect(await lerReleituraStatusMerchantTest(ctx, outra.id)).toBe('SEM_SOLICITACAO');
    const pedidos = await Promise.all([solicitarReleituraStatusMerchantTest(ctx, oferta.id), solicitarReleituraStatusMerchantTest(ctx, outra.id)]);
    expect(pedidos).toEqual([{ ok: true, estado: 'PENDENTE' }, { ok: true, estado: 'PENDENTE' }]);
    expect(await cliente.releituraStatusMerchantTest.count()).toBe(1);
    const consulta = statusMerchant(alvo);
    await Promise.all([consulta.processar(), consulta.processar()]);
    expect(consulta.caminhos).toEqual(['/authentication/v1.0/oauth/token', '/merchant/v1.0/merchants',
      '/merchant/v1.0/merchants/' + alvo.merchant + '/status']);
    const esperado = { estado: 'OBSERVADA', tentativas: 1, httpStatus: 200, canalRecebido: 'ifood-app', disponivel: false,
      estadoCanal: 'ERROR', quantidadeValidacoes: 1, validacoes: [{ codigo: 'is-connected', estado: 'ERROR' }] };
    expect(await lerReleituraStatusMerchantTest(ctx, oferta.id)).toMatchObject(esperado);
    expect(await lerReleituraStatusMerchantTest(ctx, outra.id)).toMatchObject(esperado);
    expect(await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { id: oferta.id } })).toEqual(oferta);
    expect(await cliente.releituraCatalogTest.count()).toBe(0);
    await expect(cliente.releituraStatusMerchantTest.deleteMany()).rejects.toThrow();
    await expect(cliente.releituraStatusMerchantTest.updateMany({ data: { disponivel: true } })).rejects.toThrow();
  });

  it('isola a origem Merchant, recusa perfil sem escrita e descarta o retorno se o grant local mudar', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura(), outro = await prepararReleitura();
    expect(await lerReleituraStatusMerchantTest(outro.ctx, oferta.id)).toBeNull();
    expect(await solicitarReleituraStatusMerchantTest(outro.ctx, oferta.id)).toMatchObject({ ok: false });
    expect(await solicitarReleituraStatusMerchantTest({ ...ctx, podeEscrever: false }, oferta.id)).toMatchObject({ ok: false });
    await solicitarReleituraStatusMerchantTest(ctx, oferta.id);
    const tarefa = await cliente.releituraStatusMerchantTest.findFirstOrThrow();
    expect(await outro.cliente.releituraStatusMerchantTest.count()).toBe(0);
    expect(await outro.cliente.releituraStatusMerchantTest.findFirst({ where: { id: tarefa.id } })).toBeNull();
    await statusMerchant(alvo, async () => { await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome); }).processar();
    expect(await lerReleituraStatusMerchantTest(ctx, oferta.id)).toBeNull();
    expect(await cliente.releituraStatusMerchantTest.findFirst()).toMatchObject({ estado: 'FALHA', httpStatus: null,
      disponivel: null, estadoCanal: null, quantidadeValidacoes: null, validacoes: [] });
  });

  it('rejeita a resposta com posse vencida e limita as retomadas da consulta Merchant', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    await solicitarReleituraStatusMerchantTest(ctx, oferta.id);
    const tarefa = await cliente.releituraStatusMerchantTest.findFirstOrThrow();
    await statusMerchant(alvo, async () => {
      await cliente.releituraStatusMerchantTest.update({ where: { id: tarefa.id }, data: { expiraEm: new Date(1) } });
    }).processar();
    expect(await lerReleituraStatusMerchantTest(ctx, oferta.id)).toMatchObject({ estado: 'EM_EXECUCAO', tentativas: 1, disponivel: null });
    await statusMerchant(alvo).processar();
    expect(await lerReleituraStatusMerchantTest(ctx, oferta.id)).toMatchObject({ estado: 'OBSERVADA', tentativas: 2, disponivel: false });
    await solicitarReleituraStatusMerchantTest(ctx, oferta.id);
    const ultima = await cliente.releituraStatusMerchantTest.findFirstOrThrow({ where: { estado: 'PENDENTE' } });
    await cliente.releituraStatusMerchantTest.update({ where: { id: ultima.id },
      data: { estado: 'EM_EXECUCAO', posse: randomUUID(), tentativas: 3, expiraEm: new Date(1) } });
    const esgotada = statusMerchant(alvo);
    await esgotada.processar();
    expect(esgotada.caminhos).toEqual([]);
    expect(await lerReleituraStatusMerchantTest(ctx, oferta.id)).toMatchObject({ estado: 'FALHA', tentativas: 3, disponivel: null });
  });

  it('detém o GET de status se o grant local for pausado durante a confirmação da identidade', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    await solicitarReleituraStatusMerchantTest(ctx, oferta.id);
    const leitura = statusMerchant(alvo, undefined, async () => { await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome); });
    await leitura.processar();
    expect(leitura.caminhos).toEqual(['/authentication/v1.0/oauth/token','/merchant/v1.0/merchants']);
    expect(await cliente.releituraStatusMerchantTest.findFirst()).toMatchObject({ estado: 'FALHA', httpStatus: null, disponivel: null });
  });

  it.each([
    { caso:'fluxo completo', bloqueio:0 },
    { caso:'fluxo completo com resumo do destino', bloqueio:0 },
    { caso:'fluxo completo após uma falha sem envio', bloqueio:0 },
    { caso:'fluxo completo após 201 sem confirmação', bloqueio:0 },
    { caso:'fluxo completo após item simples sem confirmação', bloqueio:0 },
    { caso:'fluxo completo após reconferência da foto do item simples', bloqueio:0 },
    { caso:'fluxo completo após conferência do preço sem repetir o PATCH', bloqueio:0 },
    { caso:'fluxo completo após reconferência do preço em DEFAULT', bloqueio:0 },
    { caso:'fluxo completo após conferência da pausa sem repetir o PATCH', bloqueio:0 },
    { caso:'fluxo completo após conferência da pausa do item simples sem repetir o PATCH', bloqueio:0 },
    { caso:'grupo independente no produto anterior', bloqueio:0 },
    { caso:'opção compartilhada', bloqueio:5 },
    { caso:'opção compartilhada', bloqueio:6 },
    { caso:'mesmo grupo Adicionais com outra opção', bloqueio:5 },
    { caso:'vínculo ao grupo Adicionais sem definição', bloqueio:5 },
    { caso:'vínculo ao grupo Adicionais sem definição', bloqueio:6 },
    { caso:'flat paginado', bloqueio:5 },
    { caso:'flat paginado', bloqueio:6 },
    { caso:'flat na primeira de duas páginas', bloqueio:5 },
    { caso:'flat marcado como incompleto', bloqueio:6 },
    { caso:'Queijo apenas na listagem externa', bloqueio:5 },
    { caso:'Queijo apenas na listagem externa', bloqueio:6 },
    { caso:'outra opção com o produto do Queijo', bloqueio:6 },
  ])('confere fila e transporte simulado sem repetir efeitos, $caso, bloqueio na etapa $bloqueio', async ({ caso, bloqueio }) => {
    const conferirPausaSimples = caso === 'fluxo completo após conferência da pausa do item simples sem repetir o PATCH';
    const conferirPausa = conferirPausaSimples || caso === 'fluxo completo após conferência da pausa sem repetir o PATCH';
    const precoBase = conferirPausa ? 2390 : 2550;
    const precoEntrega = conferirPausa ? 2490 : 2850;
    const precoQueijo = conferirPausa ? 400 : 450;
    const reconferirPreco = conferirPausa || caso === 'fluxo completo após reconferência do preço em DEFAULT';
    const conferirPreco = reconferirPreco || caso === 'fluxo completo após conferência do preço sem repetir o PATCH';
    const reconferir = conferirPreco || caso === 'fluxo completo após reconferência da foto do item simples';
    const conferirSimples = reconferir || caso === 'fluxo completo após item simples sem confirmação';
    const conferir = conferirSimples || caso === 'fluxo completo após 201 sem confirmação';
    const { alvo, oferta, cliente, ctx: base } = await prepararReleitura(conferir ? randomUUID() : undefined);
    const admin = await db.user.create({ data:{ email:randomUUID() + '@example.invalid' } });
    operadores.push(admin.id);
    const ctx = { ...base, sessao:{ ...base.sessao, userId:admin.id } };
    const deps = consultar(alvo).deps;
    const destino = JSON.stringify([cliente.parceiroId,oferta.id,oferta.appId,oferta.merchantId,admin.id]);
    const config = { ...env, IFOOD_CATALOG_TEST_ALVO: caso === 'fluxo completo com resumo do destino'
      ? 'sha256:' + createHash('sha256').update(destino).digest('hex') : destino };
    const api = '/catalog/v2.0/merchants/' + alvo.merchant;
    const categoriaId = randomUUID();
    const categorias = [{ id:'cat', name:'Existente', status:'AVAILABLE', index:0 }];
    type Venda = { id:string;productId:string;status:string;price:{ value:number };
      contextModifiers?:{catalogContext:string;itemContextId:string;externalCode:string;price:{value:number}}[] };
    const itens = new Map<string,{item:Venda;products:{id:string}[];options:Venda[];optionGroups:{id:string;optionIds:string[]}[]}>();
    const produtoAnterior = { id:oferta.produtoPrincipalIfoodId ?? randomUUID(),name:conferir ? 'Prato' : 'Produto' };
    const original = {
      item:{id:oferta.itemId,categoryId:'cat',productId:produtoAnterior.id,status:'AVAILABLE',price:{value:25},
        type:'DEFAULT',contextModifiers:[{catalogContext:'DEFAULT',itemContextId:oferta.itemContextoId,
          ...(conferir ? {status:'AVAILABLE',externalCode:sku} : {})}]},
      products:[produtoAnterior],optionGroups:[],options:[],
    };
    const grupoExterno = randomUUID(), opcaoExterna = randomUUID(), produtoExterno = randomUUID();
    function comGrupo(grupoId:string, opcaoId:string, produtoId:string, preco:number) {
      return {
        ...original,
        products:[{...produtoAnterior,optionGroups:[{id:grupoId,min:0,max:1}]},
          {id:produtoId,name:'Queijo',externalCode:produtoId,serving:'NOT_APPLICABLE'}],
        optionGroups:[{id:grupoId,name:'Adicionais',externalCode:grupoId,status:'AVAILABLE',optionGroupType:'OFFER_UNIT',
          min:0,max:1,optionIds:[opcaoId]}],
        options:[{id:opcaoId,productId:produtoId,externalCode:opcaoId,status:'AVAILABLE',price:{value:preco}}],
      };
    }
    let etapa = 0;
    const leiturasOriginais:number[] = [];
    const conflitosNaLista:number[] = [];
    const conflitoNaLista = caso === 'Queijo apenas na listagem externa';
    const opcaoQueijo = ()=>[...itens.values()].flatMap(i=>i.options)[0];
    function flatAnterior() {
      // Nomes iguais com identidades disjuntas não tornam a opção compartilhada.
      if (caso === 'grupo independente no produto anterior') return comGrupo(grupoExterno,opcaoExterna,produtoExterno,3.5);
      if (etapa !== bloqueio || conflitoNaLista) return original;
      if (caso === 'flat paginado') return {...original,hasNextPage:true};
      if (caso === 'flat na primeira de duas páginas') return {...original,page:1,totalPages:2};
      if (caso === 'flat marcado como incompleto') return {...original,complete:false};
      const queijo = opcaoQueijo();
      const grupo = [...itens.values()].flatMap(i=>i.optionGroups).find(g=>g.optionIds.includes(queijo.id))!;
      if (caso === 'vínculo ao grupo Adicionais sem definição') {
        return {...original,products:[{...produtoAnterior,optionGroups:[{id:grupo.id,min:0,max:2}]}]};
      }
      if (caso === 'mesmo grupo Adicionais com outra opção') return comGrupo(grupo.id,opcaoExterna,produtoExterno,3.5);
      const opcaoId = caso === 'opção compartilhada' ? queijo.id : opcaoExterna;
      return comGrupo(grupoExterno,opcaoId,queijo.productId,queijo.price.value);
    }
    const gravacoes:string[] = [];
    const imagem = alvo.merchant + '/teste.png';
    const imagemComposto = alvo.merchant + '/composto.jpg';
    let detalhesInconclusivos = reconferir ? 2 : conferirSimples ? 1 : 0;
    const retomar = conferir || caso === 'fluxo completo após uma falha sem envio';
    let primeiraLeitura = retomar;
    const transporte:Transporte = async req=>{
      const path = new URL(req.url).pathname;
      const json = (d:unknown,status=200)=>({status,cabecalhos:{'x-request-id':randomUUID()},corpo:JSON.stringify(d)});
      if (!path.startsWith(api)) return deps.transporte(req);
      const rota = path.substring(api.length);
      if (rota === '/catalogs' || rota === '/catalogs/grupo/sellableItems') return deps.transporte(req);
      if (req.metodo === 'GET') {
        if (rota === '/catalogs/menu/categories') return json(categorias);
        if (rota === '/categories/' + categoriaId + '/items' && conferirPausa && etapa >= 6) {
          const flats = [...itens.values()];
          return json({categoryId:categoriaId,items:flats.map(f=>f.item),products:flats.flatMap(f=>f.products),
            optionGroups:flats.flatMap(f=>f.optionGroups),options:flats.flatMap(f=>f.options)});
        }
        if (rota === '/categories/' + categoriaId + '/items') return json({categoryId:categoriaId,
          items:[...itens.values()].map(({item})=>reconferirPreco ? item : {id:item.id,categoryId:categoriaId})});
        if (rota === '/categories/cat/items') {
          if (primeiraLeitura) {
            primeiraLeitura = false;
            return json({error:'RESPOSTA_INCONCLUSIVA'});
          }
          if (etapa !== bloqueio || !conflitoNaLista) return json([{id:oferta.itemId}]);
          // A listagem aponta IDs compartilhados, embora o detalhe do produto não os traga.
          const queijo = opcaoQueijo();
          const resposta = json([{id:oferta.itemId,options:[{id:queijo.id,productId:queijo.productId}]}]);
          conflitosNaLista.push(etapa);
          return resposta;
        }
        if (rota === '/items/' + oferta.itemId + '/flat') {
          const resposta = json(flatAnterior());
          leiturasOriginais.push(etapa);
          return resposta;
        }
        const flat = /^\/items\/([^/]+)\/flat$/.exec(rota);
        if (flat && itens.has(flat[1]) && detalhesInconclusivos > 0) {
          detalhesInconclusivos--;
          return json({error:'RESPOSTA_INCONCLUSIVA'});
        }
        if (flat && itens.has(flat[1])) return json(itens.get(flat[1]));
        return json({error:'NOT_FOUND'},404);
      }
      const dados = JSON.parse(req.corpo!);
      gravacoes.push(req.metodo + ' ' + rota);
      if (req.metodo === 'POST' && rota === '/catalogs/menu/categories') {
        categorias.push({ ...dados,id:categoriaId,index:1 });
        if (conferir) {
          categorias[1].name = dados.name.replace('FlowFoods TEST','Flowfoods Test');
          return json({},201);
        }
        return json({id:categoriaId},201);
      }
      if (req.metodo === 'POST' && rota === '/image/upload' && dados.image === fotoSimples) {
        return json({ imagePath:imagem },201);
      }
      if (conferirPreco && req.metodo === 'POST' && rota === '/image/upload' && dados.image === fotoComposto) {
        return json({ imagePath:imagemComposto },201);
      }
      if (req.metodo === 'PUT' && rota === '/items' && dados.item.categoryId === categoriaId && !itens.has(dados.item.id)) {
        if ((reconferir && etapa === 2) || (conferirPreco && etapa === 3)) {
          // O upload devolve o caminho relativo. O detalhe do item traz a URL completa.
          const caminho = etapa === 2 ? imagem : imagemComposto;
          if (dados.products[0].imagePath !== caminho) return json({error:'FOTO_DIVERGENTE'},400);
          dados.products[0].imagePath = 'https://static-images.ifood.com.br/pratos/' + caminho;
        }
        itens.set(dados.item.id,dados);
        return json({},conferirPreco || (conferirSimples && etapa === 2) ? 200 : 202);
      }
      const item = /^\/items\/([^/]+)$/.exec(rota);
      const recurso = item ? itens.get(item[1])?.item :
        [...itens.values()].flatMap(i=>i.options).find(o=>o.id === dados.optionId);
      if (!recurso || req.metodo !== 'PATCH') return json({ error:'NOT_FOUND' },404);
      if (reconferirPreco && etapa === 4 && dados.price) {
        // A API mantém a base da criação e aplica o PATCH só no contexto DEFAULT.
        recurso.contextModifiers = [{catalogContext:'DEFAULT',itemContextId:randomUUID(),
          externalCode:recurso.id,price:dados.price}];
      } else if (dados.price) recurso.price = dados.price;
      if (conferirPreco && etapa === 4) detalhesInconclusivos = 1;
      if (dados.status) recurso.status = dados.status;
      if (conferirPausa && etapa === 6 && rota === '/options/status') {
        // O PATCH teve efeito, mas o GET imediato não permitiu confirmar o resultado.
        Object.assign(recurso,{contextModifiers:[{catalogContext:'DEFAULT',status:dados.status}]});
        detalhesInconclusivos = 1;
      }
      if (conferirPausaSimples && etapa === 7 && item && dados.status === 'UNAVAILABLE') {
        // A gravação ocorreu, só a consulta imediata é inconclusiva.
        Object.assign(recurso,{contextModifiers:[{catalogContext:'DEFAULT',status:dados.status,price:recurso.price}]});
        detalhesInconclusivos = 1;
      }
      return json(null);
    };
    const rodar = ()=>processarGestaoCatalogTeste(cliente.parceiroId,{
      ...deps,env:config,transporte,agora:conferirPausa ? Date.now : deps.agora,
    },db);
    const fila = cliente.gestaoCatalogTest;
    const retomada = () => solicitarGestaoCatalogTeste(ctx,oferta.id,1,{retomar:true},true,config);
    async function tentarSemEnvio() {
      expect((await retomada()).ok).toBe(false);
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,{},true,config)).ok).toBe(true);
      await rodar();
      const falha = await fila.findFirstOrThrow();
      expect(falha).toMatchObject({estado:'FALHA',tentativa:1});
      expect(await lerGestaoCatalogTeste(ctx,oferta.id,config)).toMatchObject({
        retomada:true,historico:[{etapa:1,estado:'FALHA',http:[200,200,200,200]}],
      });
      expect(gravacoes).toEqual([]);
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,{},true,config)).ok).toBe(false);
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,{retomar:true},false,config)).ok).toBe(false);
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,{retomar:true,lote:randomUUID()},true,config)).ok).toBe(false);
      const cliques = await Promise.all([retomada(),retomada()]);
      expect(cliques.filter(c=>c.ok)).toHaveLength(1);
      expect(await fila.findFirst({where:{tentativa:2}})).toMatchObject({estado:'PENDENTE',dados:falha.dados});
      return falha;
    }
    const falha = retomar ? await tentarSemEnvio() : null;
    for (etapa = 1; etapa <= 8; etapa++) {
      const entrada = etapa === 2 || etapa === 3 ? {nome:'Pão de queijo ' + etapa, descricao:'Com acentuação',centavos:etapa === 3 ? precoBase : 2550,
        ...(conferirSimples && etapa === 2 ? { foto:fotoSimples } : conferirPreco && etapa === 3 ? {foto:fotoComposto} : {})} :
        etapa === 4 || etapa === 5 ? {centavos:etapa === 4 ? precoEntrega : precoQueijo} : {};
      if (!retomar || etapa !== 1) expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,etapa,entrada,true,config)).ok).toBe(true);
      await Promise.all([rodar(),rodar()]);
      let linha = await fila.findFirstOrThrow({where:{etapa,tentativa:retomar && etapa===1 ? 2 : 1}});
      if (conferir && etapa === 1) {
        const incerta = linha;
        expect(incerta.estado).toBe('INCERTO');
        expect((await retomada()).ok).toBe(false);
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,{conferir:true},true,config)).ok).toBe(true);
        await Promise.all([rodar(),rodar()]);
        linha = await fila.findFirstOrThrow({where:{etapa,tentativa:3}});
        expect(linha).toMatchObject({operacao:'CONFERIR_CATEGORIA',estado:'CONFIRMADO',recibo:{categoriaId,
          chamadas:chamadasConsulta.map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
        expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
        expect(gravacoes).toEqual(['POST /catalogs/menu/categories']);
      }
      if (conferirSimples && etapa === 2) {
        const incerta = linha;
        expect(incerta).toMatchObject({estado:'INCERTO',operacao:'CRIAR_SIMPLES',recibo:{imagem}});
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,entrada,true,config)).ok).toBe(false);
        expect(await lerGestaoCatalogTeste(ctx,oferta.id,config)).toMatchObject({conferenciaSimples:true});
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,{conferir:true},true,config)).ok).toBe(true);
        await Promise.all([rodar(),rodar()]);
        linha = await fila.findFirstOrThrow({where:{etapa:2,tentativa:2}});
        if (reconferir) {
          const falhaLeitura = linha;
          expect(falhaLeitura).toMatchObject({estado:'FALHA',recibo:{mensagem:falhaFoto,
            chamadas:leiturasSimples.slice(0,5).map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
          expect(await lerGestaoCatalogTeste(ctx,oferta.id,config)).toMatchObject({reconferenciaSimples:true});
          expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,{conferir:true},true,config)).ok).toBe(false);
          const repetir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,2,{reconferir:true},true,config);
          const cliques = await Promise.all([repetir(),repetir()]);
          expect(cliques.filter(c=>c.ok)).toHaveLength(1);
          await Promise.all([rodar(),rodar()]);
          linha = await fila.findFirstOrThrow({where:{etapa:2,tentativa:3}});
          expect(await fila.findFirst({where:{id:falhaLeitura.id}})).toEqual(falhaLeitura);
          expect((await repetir()).ok).toBe(false);
        }
        expect(linha).toMatchObject({operacao:'CONFERIR_SIMPLES',estado:'CONFIRMADO',dados:incerta.dados,
          recibo:{imagem,chamadas:leiturasSimples.map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
        expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
        expect(gravacoes).toEqual(['POST /catalogs/menu/categories','POST /image/upload','PUT /items']);
        const painel = JSON.stringify(await lerGestaoCatalogTeste(ctx,oferta.id,config));
        for (const privado of [fotoSimples,imagem,alvo.merchant]) expect(painel).not.toContain(privado);
      }
      if (conferirPreco && etapa === 4) {
        const incerta = linha;
        expect(incerta).toMatchObject({estado:'INCERTO',operacao:'PRECO_ITEM',dados:{centavos:precoEntrega},
          recibo:{chamadas:envioPreco.map(passo=>({etapa:passo,metodo:passo === 'alterar item' ? 'PATCH' : 'GET',http:200}))}});
        expect(incerta.recibo).not.toHaveProperty('duracaoMs');
        const painel = () => lerGestaoCatalogTeste(ctx,oferta.id,config);
        expect(await painel()).toMatchObject({conferenciaPreco:true});
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,4,entrada,true,config)).ok).toBe(false);
        const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,4,{conferir:true},true,config);
        const antes = [...gravacoes];
        const cliques = await Promise.all([pedir(),pedir()]);
        expect(cliques.filter(c=>c.ok)).toHaveLength(1);
        await Promise.all([rodar(),rodar()]);
        linha = await fila.findFirstOrThrow({where:{etapa:4,tentativa:2}});
        if (reconferirPreco) {
          const divergencia = linha;
          expect(divergencia).toMatchObject({estado:'FALHA',recibo:{mensagem:falhaContexto,
            chamadas:leiturasPreco.slice(0,6).map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
          expect(await painel()).toMatchObject({reconferenciaPreco:true,precoParaConferir:precoEntrega});
          expect((await pedir()).ok).toBe(false);
          const reconferir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,4,{reconferir:true},true,config);
          const repetidas = await Promise.all([reconferir(),reconferir()]);
          expect(repetidas.filter(r=>r.ok)).toHaveLength(1);
          await Promise.all([rodar(),rodar()]);
          linha = await fila.findFirstOrThrow({where:{etapa:4,tentativa:3}});
          expect(await fila.findFirst({where:{id:divergencia.id}})).toEqual(divergencia);
          expect((await reconferir()).ok).toBe(false);
        }
        expect(linha).toMatchObject({operacao:'CONFERIR_PRECO_ITEM',estado:'CONFIRMADO',dados:incerta.dados,
          recibo:{mensagem:precoConfirmado,chamadas:leiturasPreco.map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
        expect(linha.recibo).not.toHaveProperty('duracaoMs');
        expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
        expect(gravacoes).toEqual(antes);
        expect((await pedir()).ok).toBe(false);
        const confirmado = await painel();
        expect(confirmado?.precoComposto).toBe(precoEntrega);
        if (reconferirPreco) expect(confirmado?.precoBaseComposto).toBe(precoBase);
        expect(confirmado?.historico.filter(l=>l.etapa===4)).toMatchObject([
          {etapa:4,estado:'INCERTO',duracaoMs:null,http:Array(8).fill(200)},
          ...(reconferirPreco ? [{etapa:4,estado:'FALHA',conferencia:true,duracaoMs:null,http:Array(6).fill(200)}] : []),
          {etapa:4,estado:'CONFIRMADO',conferencia:true,duracaoMs:null,http:Array(10).fill(200)},
        ]);
        for (const privado of [fotoComposto,imagemComposto,alvo.merchant]) expect(JSON.stringify(confirmado)).not.toContain(privado);
      }
      if (conferirPausa && etapa === 6) {
        const incerta = linha;
        expect(incerta).toMatchObject({estado:'INCERTO',operacao:'PAUSAR_OPCAO',recibo:{
          chamadas:envioOpcao.map(passo=>({etapa:passo,metodo:passo === 'alterar opcao' ? 'PATCH' : 'GET',http:200})),
        }});
        const antes = [...gravacoes];
        expect(antes.filter(c=>c==='PATCH /options/status')).toHaveLength(1);
        expect(await lerGestaoCatalogTeste(ctx,oferta.id,config)).toMatchObject({conferenciaPausa:true});
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,6,{},true,config)).ok).toBe(false);
        const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,6,{conferir:true},true,config);
        const cliques = await Promise.all([pedir(),pedir()]);
        expect(cliques.filter(c=>c.ok)).toHaveLength(1);
        await Promise.all([rodar(),rodar()]);
        linha = await fila.findFirstOrThrow({where:{etapa:6,tentativa:2}});
        expect(linha).toMatchObject({operacao:'CONFERIR_PAUSA_OPCAO',estado:'CONFIRMADO',dados:{},
          recibo:{mensagem:pausaConfirmada,chamadas:leiturasPausa.map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
        expect(linha.recibo).not.toHaveProperty('duracaoMs');
        expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
        expect(gravacoes).toEqual(antes);
        expect((await pedir()).ok).toBe(false);
        expect((await lerGestaoCatalogTeste(ctx,oferta.id,config))?.historico.filter(t=>t.etapa===6)).toMatchObject([
          {estado:'INCERTO',http:Array(12).fill(200),duracaoMs:null},
          {estado:'CONFIRMADO',conferencia:true,http:Array(15).fill(200),duracaoMs:null},
        ]);
      }
      if (conferirPausaSimples && etapa === 7) {
        const incerta = linha;
        const antes = [...gravacoes];
        const [simples,composto] = [...itens.keys()];
        expect(antes.filter(c=>c==='PATCH /items/' + simples)).toHaveLength(1);
        expect(incerta).toMatchObject({estado:'INCERTO',operacao:'PAUSAR_SIMPLES',recibo:{
          chamadas:envioPausaSimples.map(passo=>({etapa:passo,metodo:passo === 'alterar item' ? 'PATCH' : 'GET',http:200})),
        }});
        expect(await lerGestaoCatalogTeste(ctx,oferta.id,config)).toMatchObject({conferenciaPausaSimples:true});
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,7,{},true,config)).ok).toBe(false);
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,8,{},true,config)).ok).toBe(false);
        const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,7,{conferir:true},true,config);
        const cliques = await Promise.all([pedir(),pedir()]);
        expect(cliques.filter(c=>c.ok)).toHaveLength(1);
        await Promise.all([rodar(),rodar()]);
        linha = await fila.findFirstOrThrow({where:{etapa:7,tentativa:2}});
        expect(linha).toMatchObject({operacao:'CONFERIR_PAUSA_SIMPLES',estado:'CONFIRMADO',dados:{},
          recibo:{mensagem:pausaSimplesConfirmada,chamadas:leiturasPausa.map(passo=>({etapa:passo,metodo:'GET',http:200}))}});
        expect(linha.recibo).not.toHaveProperty('duracaoMs');
        expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
        expect(gravacoes).toEqual(antes);
        expect(itens.get(simples)?.item.status).toBe('UNAVAILABLE');
        expect(itens.get(composto)?.item.status).toBe('AVAILABLE');
        expect(opcaoQueijo()).toMatchObject({status:'UNAVAILABLE',price:{value:4}});
        expect((await pedir()).ok).toBe(false);
        expect((await lerGestaoCatalogTeste(ctx,oferta.id,config))?.historico.filter(t=>t.etapa===7)).toMatchObject([
          {estado:'INCERTO',http:Array(8).fill(200),duracaoMs:null},
          {estado:'CONFIRMADO',conferencia:true,http:Array(15).fill(200),duracaoMs:null},
        ]);
      }
      for (const privado of ['fixture-local',alvo.merchant,oferta.itemId,produtoAnterior.id,grupoExterno,opcaoExterna,produtoExterno]) {
        // A imagem gravada no recibo interno tem como pasta o merchant. O painel omite esse caminho.
        const recibo = JSON.stringify(linha.recibo);
        const caminho = conferirSimples && etapa === 2 ? imagem : conferirPreco && etapa === 3 ? imagemComposto : null;
        expect(caminho ? recibo.replace(caminho,'') : recibo).not.toContain(privado);
      }
      if (etapa === 1) expect(leiturasOriginais).toEqual(conferir ? [1,1,1] : [1,1]);
      if (etapa === bloqueio && conflitoNaLista) expect(conflitosNaLista).toContain(etapa);
      else if (etapa === 5 || etapa === 6) expect(leiturasOriginais).toContain(etapa);
      if (etapa === bloqueio) {
        expect(linha.estado).toBe('FALHA');
        expect(gravacoes).toHaveLength(etapa-1);
        expect(gravacoes.filter(g=>g.startsWith('PATCH /options/'))).toEqual(etapa === 5 ? [] : ['PATCH /options/price']);
        expect(opcaoQueijo()).toMatchObject({status:'AVAILABLE',price:{value:etapa === 5 ? 3.5 : 4.5}});
        expect(await cliente.ofertaCatalogFicha.findFirstOrThrow()).toEqual(oferta);
        expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,etapa,entrada,true,config)).ok).toBe(false);
        await rodar();
        expect(gravacoes).toHaveLength(etapa-1);
        return;
      }
      expect(linha.estado, JSON.stringify(linha.recibo)).toBe('CONFIRMADO');
      expect(gravacoes.length).toBe(etapa + (conferirSimples && etapa >= 2 ? 1 : 0) + (conferirPreco && etapa >= 3 ? 1 : 0));
    }
    const [simples, composto] = [...itens.keys()];
    expect(gravacoes).toEqual(['POST /catalogs/menu/categories',...(conferirSimples ? ['POST /image/upload'] : []),
      'PUT /items',...(conferirPreco ? ['POST /image/upload'] : []),'PUT /items','PATCH /items/' + composto,
      'PATCH /options/price','PATCH /options/status','PATCH /items/' + simples,'PATCH /items/' + composto]);
    expect(itens.size).toBe(2);
    expect(itens.has(oferta.itemId)).toBe(false);
    expect([...itens.values()].map(v=>v.item.status)).toEqual(['UNAVAILABLE','UNAVAILABLE']);
    if (reconferirPreco) {
      expect(itens.get(composto)?.item).toMatchObject({price:{value:precoBase/100},
        contextModifiers:[{catalogContext:'DEFAULT',price:{value:precoEntrega/100}}]});
      expect((await lerGestaoCatalogTeste(ctx,oferta.id,config))?.precoBaseComposto).toBe(precoBase);
    }
    expect(categorias[0]).toEqual({ id:'cat', name:'Existente', status:'AVAILABLE', index:0 });
    expect(await lerGestaoCatalogTeste(ctx,oferta.id,config)).toMatchObject({
      precoComposto:precoEntrega,precoQueijo,simples:'Pão de queijo 2',composto:'Pão de queijo 3',
    });
    if (falha) {
      expect(await fila.findFirst({where:{id:falha.id}})).toEqual(falha);
      expect((await retomada()).ok).toBe(false);
      const painel = await lerGestaoCatalogTeste(ctx,oferta.id,config);
      expect(painel?.retomada).toBeUndefined();
      expect(painel?.historico.map(t=>t.etapa)).toEqual([
        1,1,...(conferir ? [1] : []),2,...(conferirSimples ? [2] : []),...(reconferir ? [2] : []),
        3,4,...(conferirPreco ? [4] : []),...(reconferirPreco ? [4] : []),5,6,...(conferirPausa ? [6] : []),
        7,...(conferirPausaSimples ? [7] : []),8,
      ]);
      expect(painel?.historico.filter(t=>t.etapa===1).map(t=>t.estado)).toEqual(
        conferir ? ['FALHA','INCERTO','CONFIRMADO'] : ['FALHA','CONFIRMADO']);
    }
    expect(await cliente.ofertaCatalogFicha.findFirstOrThrow()).toEqual(oferta);
  }, 60000);

  it.each(['json','resumo'])('gestão Catalog TEST exige confirmação e alvo explícitos (%s) e só libera o item após a categoria', async formato => {
    const { cliente, oferta, ctx: base } = await prepararReleitura();
    const admin = await db.user.create({ data: { email: randomUUID() + '@example.invalid' } });
    operadores.push(admin.id);
    const ctx = { ...base, sessao: { ...base.sessao, userId: admin.id } };
    const alvo = [cliente.parceiroId, oferta.id, oferta.appId, oferta.merchantId, admin.id];
    const codificar = (ids: string[]) => formato === 'json' ? JSON.stringify(ids)
      : 'sha256:' + createHash('sha256').update(JSON.stringify(ids)).digest('hex');
    const configuracao = { ...env, IFOOD_CATALOG_TEST_ALVO: codificar(alvo) };
    const primeira = () => solicitarGestaoCatalogTeste(ctx, oferta.id, 1, {}, true, configuracao);
    const segunda = () => solicitarGestaoCatalogTeste(ctx, oferta.id, 2,
      { nome: 'Produto', descricao: 'Teste', centavos: 2450 }, true, configuracao);
    expect((await solicitarGestaoCatalogTeste(ctx, oferta.id, 1, {}, true, env)).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx, oferta.id, 1, {}, false, configuracao)).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste({ ...ctx, podeEscrever: false }, oferta.id, 1, {}, true, configuracao)).ok).toBe(false);
    for (let i = 0; i < alvo.length; i++) {
      const outro = alvo.map((valor, n) => n === i ? randomUUID() : valor);
      const divergente = { ...env, IFOOD_CATALOG_TEST_ALVO: codificar(outro) };
      expect(await lerGestaoCatalogTeste(ctx, oferta.id, divergente)).toBeNull();
      expect((await solicitarGestaoCatalogTeste(ctx, oferta.id, 1, {}, true, divergente)).ok).toBe(false);
    }
    expect((await segunda()).ok).toBe(false);
    const fila = cliente.gestaoCatalogTest;
    expect(await fila.count()).toBe(0);
    const cliques = await Promise.all([primeira(), primeira()]);
    expect(cliques.filter(c => c.ok)).toHaveLength(1);
    expect(await fila.count()).toBe(1);
    const categoria = await fila.findFirstOrThrow();
    expect(categoria).toMatchObject({ operacao: 'CRIAR_CATEGORIA', estado: 'PENDENTE', etapa: 1, usuarioId: admin.id,
      dados: { lote: expect.any(String) } });
    expect((await segunda()).ok).toBe(false);
    const where = { id: categoria.id };
    await fila.update({ where, data: { estado: 'EM_EXECUCAO', iniciadoEm: new Date() } });
    expect((await segunda()).ok).toBe(false);
    const categoriaId = randomUUID();
    await fila.update({ where, data: { estado: 'CONFIRMADO', concluidoEm: new Date(),
      recibo: { categoriaId, mensagem: 'Categoria confirmada.', chamadas: [{ http: 200 }] } } });
    expect((await segunda()).ok).toBe(true);
    expect(await fila.findFirst({ where: { etapa: 2 } })).toMatchObject({
      operacao: 'CRIAR_SIMPLES', estado: 'PENDENTE', dados: { nome: 'Produto', centavos: 2450, ids: [expect.any(String), expect.any(String)] },
    });
    const painel = await lerGestaoCatalogTeste(ctx, oferta.id, configuracao);
    expect(painel).toMatchObject({ simples: null, historico: [
      { etapa: 1, estado: 'CONFIRMADO', http: [200] }, { etapa: 2, estado: 'PENDENTE', http: [] },
    ] });
    for (const interno of [...alvo, categoriaId, oferta.consultaSha256, codificar(alvo)]) expect(JSON.stringify(painel)).not.toContain(interno);
    expect(await lerGestaoCatalogTeste(ctx, oferta.id, env)).toBeNull();
  });

  it.each(['incerta','escrita','incompleta','ordem','efeito','expiração','segunda falha'])(
    'retomada de categoria protege o recibo e as tentativas no banco em caso de %s', async caso => {
      const { alvo, cliente, oferta, ctx } = await prepararReleitura();
      const fila = cliente.gestaoCatalogTest;
      const dados = { lote: randomUUID() };
      const usuarioId = ctx.sessao.userId;
      const primeira = { parceiroId:cliente.parceiroId, ofertaId:oferta.id, conexaoId:oferta.conexaoId,
        consultaSha256:oferta.consultaSha256, usuarioId, etapa:1, operacao:'CRIAR_CATEGORIA', dados };
      const config = { ...env, IFOOD_CATALOG_TEST_ALVO:JSON.stringify([
        cliente.parceiroId,oferta.id,oferta.appId,oferta.merchantId,usuarioId,
      ]) };
      const retomar = ()=>solicitarGestaoCatalogTeste(ctx,oferta.id,1,{retomar:true},true,config);
      const segunda = { ...primeira,tentativa:2 };
      await expect(fila.create({data:segunda})).rejects.toThrow();
      const { id } = await fila.create({data:primeira});
      const chamadas = ['lojas','catálogos','categorias','itens da categoria'].map(etapa=>({
        etapa, metodo:'GET', http:200, tentativa:1, inicio:new Date().toISOString(), ms:2, requestId:null,
      }));
      if (caso === 'escrita') chamadas[3].metodo='POST';
      if (caso === 'incompleta') chamadas.pop();
      if (caso === 'ordem') chamadas.reverse();
      const recibo = { chamadas, mensagem:'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.',
        ...(caso === 'efeito' ? { categoriaId:randomUUID() } : {}) };
      await fila.update({where:{id},data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
      const falha = await fila.update({where:{id},data:{estado:caso === 'incerta' ? 'INCERTO' : 'FALHA',
        concluidoEm:new Date(),recibo}});
      if (caso !== 'expiração' && caso !== 'segunda falha') {
        expect((await lerGestaoCatalogTeste(ctx,oferta.id,config))?.retomada).toBeUndefined();
        expect((await retomar()).ok).toBe(false);
        await expect(fila.create({data:segunda})).rejects.toThrow();
        expect(await fila.count()).toBe(1);
        return;
      }
      await expect(fila.create({data:{...segunda,usuarioId:randomUUID()}})).rejects.toThrow();
      await expect(fila.create({data:{...segunda,dados:{lote:randomUUID()}}})).rejects.toThrow();
      await expect(fila.create({data:{...segunda,tentativa:3}})).rejects.toThrow();
      await expect(fila.update({where:{id},data:{estado:'PENDENTE',concluidoEm:null,iniciadoEm:null}})).rejects.toThrow();
      expect((await retomar()).ok).toBe(true);
      const where = {id:(await fila.findFirstOrThrow({where:{tentativa:2}})).id};
      await fila.update({where,data:{estado:'EM_EXECUCAO',iniciadoEm:new Date(Date.now()-420000)}});
      if (caso === 'expiração') {
        const leitura = consultar(alvo);
        await processarGestaoCatalogTeste(cliente.parceiroId,{...leitura.deps,env:config},db);
        expect(leitura.caminhos).toEqual([]);
        expect(await fila.findFirst({where})).toMatchObject({estado:'INCERTO'});
      } else {
        await fila.update({where,data:{estado:'FALHA',concluidoEm:new Date(),recibo}});
      }
      expect((await retomar()).ok).toBe(false);
      expect((await lerGestaoCatalogTeste(ctx,oferta.id,config))?.retomada).toBeUndefined();
      await expect(fila.create({data:segunda})).rejects.toThrow();
      await expect(fila.create({data:{...segunda,tentativa:3}})).rejects.toThrow();
      expect(await fila.count()).toBe(2);
      expect(await fila.findFirst({where:{id}})).toEqual(falha);
    });

  const leiturasIniciais = ['lojas','catálogos','categorias','itens da categoria'];
  const leiturasSimples = [...leiturasIniciais,'conferir item','itens da categoria','conferir item','revalidar catálogo'];
  const envioPreco = [...leiturasIniciais,'conferir item','conferir item','alterar item','conferir item'];
  const leiturasPreco = [...leiturasIniciais,'conferir item','conferir item',
    'itens da categoria','conferir item','conferir item','revalidar catálogo'];
  const precoConfirmado = 'Preço do item confirmado por leitura, sem novo envio.';
  const passagemOpcao = ['itens da categoria','conferir item','conferir item','itens da categoria','conferir exclusividade'];
  const envioOpcao = [...leiturasIniciais.slice(0,3),...passagemOpcao,'categorias','revalidar catálogo','alterar opcao','conferir item'];
  const leiturasPausa = [...leiturasIniciais.slice(0,3),...passagemOpcao,...passagemOpcao,'categorias','revalidar catálogo'];
  const pausaConfirmada = 'Pausa do complemento Queijo confirmada por leitura, sem novo envio.';
  const envioPausaSimples = [...leiturasIniciais,'conferir item','conferir item','alterar item','conferir item'];
  const pausaSimplesConfirmada = 'Pausa do item simples confirmada por leitura, sem novo envio.';
  const falhaContexto = 'O preço do contexto DEFAULT diverge do preço do item. Nenhuma alteração foi reenviada.';
  const falhaFoto = 'O item não foi confirmado por leitura. Confira o histórico e a oferta no Portal. Nenhum produto foi reenviado.';
  const chamadasConsulta = [...leiturasIniciais,'conferir inventário','vendáveis','itens da categoria',
    'categorias','itens da categoria','conferir inventário','vendáveis','itens da categoria','revalidar catálogo'];
  const registros = (passos: string[]) => passos.map((etapa,i) => ({
    etapa, metodo:etapa === 'criar categoria' ? 'POST' : 'GET', http:etapa === 'criar categoria' ? 201 : 200,
    tentativa:1, inicio:new Date().toISOString(), ms:2, requestId:i%2 ? randomUUID() : null,
  }));

  async function prepararCategoriaIncerta(caso = '') {
    const { cliente, oferta, ctx } = await prepararReleitura(randomUUID());
    const fila = cliente.gestaoCatalogTest;
    const usuarioId = ctx.sessao.userId;
    const config = { ...env, IFOOD_CATALOG_TEST_ALVO:JSON.stringify([
      cliente.parceiroId,oferta.id,oferta.appId,oferta.merchantId,usuarioId,
    ]) };
    const base = { parceiroId:cliente.parceiroId, ofertaId:oferta.id, conexaoId:oferta.conexaoId,
      consultaSha256:oferta.consultaSha256, usuarioId, etapa:1, operacao:'CRIAR_CATEGORIA', dados:{ lote:randomUUID() } };
    const consulta = { ...base, operacao:'CONFERIR_CATEGORIA', tentativa:3 };
    const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,1,{conferir:true},true,config);
    const iniciar = async (tentativa:number) => {
      const { id } = await fila.create({data:{...base,tentativa}});
      await fila.update({where:{id},data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
      return {id};
    };
    const where = await iniciar(1);
    const falha = await fila.update({where,data:{estado:'FALHA',concluidoEm:new Date(),recibo:{
      mensagem:'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.',
      chamadas:registros(leiturasIniciais),
    }}});
    await expect(fila.create({data:consulta})).rejects.toThrow();
    const segunda = await iniciar(2);
    const chamadas = registros([...leiturasIniciais,'conferir inventário','revalidar catálogo','criar categoria']);
    if (caso === 'ordem') chamadas.reverse();
    if (caso === 'sem 201') chamadas[6].http=200;
    if (caso === 'envio extra') chamadas[3].metodo='PUT';
    if (caso === 'leitura posterior') chamadas.push(chamadas[2]);
    const recibo = { chamadas, mensagem:'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.',
      ...(caso === 'identidade já gravada' ? {categoriaId:randomUUID()} : {}) };
    const incerta = await fila.update({where:segunda,data:{estado:caso === 'falha' ? 'FALHA' : 'INCERTO',
      concluidoEm:new Date(),recibo}});
    return { fila, cliente, oferta, ctx, config, falha, incerta, consulta, pedir };
  }

  it.each(['ordem','sem 201','envio extra','leitura posterior','identidade já gravada','falha'])(
    'conferência da categoria exige o recibo exato da segunda tentativa (%s)', async caso => {
      const { fila, consulta, pedir } = await prepararCategoriaIncerta(caso);
      expect((await pedir()).ok).toBe(false);
      await expect(fila.create({data:consulta})).rejects.toThrow();
      expect(await fila.count()).toBe(2);
    });

  it('guarda a conferência em linha própria, preserva os recibos e libera o item só após 13 leituras', async () => {
    const { fila, oferta, ctx, config, falha, incerta, consulta, pedir } = await prepararCategoriaIncerta();
    const item = { nome:'Produto', descricao:'Teste', centavos:2450 };
    const proxima = () => solicitarGestaoCatalogTeste(ctx,oferta.id,2,item,true,config);
    const painel = () => lerGestaoCatalogTeste(ctx,oferta.id,config);
    expect(await painel()).toMatchObject({conferencia:true});
    expect((await proxima()).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,{conferir:true},false,config)).ok).toBe(false);
    for (const entrada of [{},{retomar:true},{conferir:true,lote:consulta.dados.lote}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,1,entrada,true,config)).ok).toBe(false);
    }
    for (const alteracao of [{usuarioId:randomUUID()},{dados:{lote:randomUUID()}},{operacao:'CRIAR_CATEGORIA'},
      {consultaSha256:'0'.repeat(64)},{conexaoId:randomUUID()},{tentativa:4}]) {
      await expect(fila.create({data:{...consulta,...alteracao}})).rejects.toThrow();
    }
    const cliques = await Promise.all([pedir(),pedir()]);
    expect(cliques.filter(r=>r.ok)).toHaveLength(1);
    const linha = await fila.findFirstOrThrow({where:{tentativa:3}});
    expect(linha).toMatchObject({...consulta,estado:'PENDENTE'});
    const outro = await parceiro();
    expect(await outro.gestaoCatalogTest.findFirst({where:{id:linha.id}})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${linha.id}`).toEqual([]);
    const where = {id:linha.id};
    await fila.update({where,data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    expect((await proxima()).ok).toBe(false);
    const chamadas = registros(chamadasConsulta);
    const recibo = { chamadas, categoriaId:randomUUID(), mensagem:'Categoria de teste confirmada por leitura, sem novo envio.' };
    const confirmar = (dados: { chamadas:typeof chamadas; categoriaId:string; mensagem:string }) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:dados}});
    const divergentes = [
      {...recibo,categoriaId:'inválido'}, {...recibo,mensagem:'Resultado desconhecido'}, {...recibo,duracaoMs:1},
      {...recibo,chamadas:chamadas.slice(1)}, {...recibo,chamadas:[...chamadas].reverse()},
      ...[{metodo:'POST'},{http:201},{tentativa:2},{ms:-1},{inicio:'inválido'},{extra:true}].map(alteracao =>
        ({...recibo,chamadas:[{...chamadas[0],...alteracao},...chamadas.slice(1)]})),
    ];
    for (const dados of divergentes) await expect(confirmar(dados)).rejects.toThrow();
    await confirmar(recibo);
    expect((await pedir()).ok).toBe(false);
    await expect(confirmar(recibo)).rejects.toThrow();
    await expect(fila.create({data:{...consulta,etapa:2,tentativa:1,operacao:'CRIAR_SIMPLES',
      usuarioId:randomUUID(),dados:{...item,ids:[randomUUID(),randomUUID()]}}})).rejects.toThrow();
    expect((await proxima()).ok).toBe(true);
    expect(await painel()).toMatchObject({historico:[{estado:'FALHA'},{estado:'INCERTO'},
      {etapa:1,conferencia:true,estado:'CONFIRMADO',http:Array(13).fill(200)},{etapa:2,estado:'PENDENTE'}]});
    expect(await fila.findFirst({where:{id:falha.id}})).toEqual(falha);
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect(await fila.count()).toBe(4);
  }, 30000);

  async function prepararSimplesIncerto(caso = '') {
    const { fila, consulta, ctx, oferta, config } = await prepararCategoriaIncerta();
    const categoria = await fila.create({data:consulta});
    const where = {id:categoria.id};
    await fila.update({where,data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    await fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:{
      mensagem:'Categoria de teste confirmada por leitura, sem novo envio.',
      chamadas:registros(chamadasConsulta),categoriaId:randomUUID(),
    }}});
    const imagem = oferta.merchantId + '/teste.png';
    const dados = {nome:'Produto',descricao:'Teste',centavos:2450,ids:[randomUUID(),randomUUID()],foto:fotoSimples};
    if (caso === 'sem foto') dados.foto='';
    if (caso === 'identidade repetida') dados.ids[1]=dados.ids[0];
    const envio = {...consulta,etapa:2,tentativa:1,operacao:'CRIAR_SIMPLES',dados};
    const conferir = {...envio,tentativa:2,operacao:'CONFERIR_SIMPLES'};
    await expect(fila.create({data:conferir})).rejects.toThrow();
    const {id} = await fila.create({data:envio});
    await fila.update({where:{id},data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    const chamadas = registros([...leiturasIniciais,'enviar foto','criar item','conferir item']);
    chamadas[4].metodo='POST';
    chamadas[4].http=201;
    chamadas[5].metodo='PUT';
    if (caso === 'ordem') chamadas.reverse();
    if (caso === 'sem 201') chamadas[4].http=200;
    if (caso === 'outro método') chamadas[5].metodo='PATCH';
    if (caso === 'sem releitura') chamadas.pop();
    if (caso === 'chamada extra') chamadas.push(chamadas[6]);
    const incerta = await fila.update({where:{id},data:{
      estado:caso === 'falha' ? 'FALHA' : 'INCERTO', concluidoEm:new Date(),recibo:{
        mensagem:'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.',
        chamadas,imagem:caso === 'sem imagem' ? '' : caso === 'outra loja' ? randomUUID() + '/teste.png' : imagem,
        ...(caso === 'campo extra' ? {duracaoMs:1} : {}),
      },
    }});
    const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,2,{conferir:true},true,config);
    return {fila,ctx,oferta,config,imagem,incerta,conferir,pedir};
  }

  it.each(['ordem','sem 201','outro método','sem releitura','chamada extra','campo extra','falha',
    'sem imagem','outra loja','sem foto','identidade repetida'])(
    'conferência do item simples exige a criação incerta com foto e recibo exato (%s)', async caso => {
      const { fila, conferir, pedir } = await prepararSimplesIncerto(caso);
      expect((await pedir()).ok).toBe(false);
      await expect(fila.create({data:conferir})).rejects.toThrow();
      expect(await fila.count()).toBe(4);
    });

  it('só libera o composto após oito GETs do item simples, com a foto e todos os recibos preservados', async () => {
    const { fila, ctx, oferta, config, imagem, incerta, conferir, pedir } = await prepararSimplesIncerto();
    const painel = () => lerGestaoCatalogTeste(ctx,oferta.id,config);
    const item = { nome:'Produto', descricao:'Teste', centavos:2450 };
    const composto = () => solicitarGestaoCatalogTeste(ctx,oferta.id,3,item,true,config);
    expect(await painel()).toMatchObject({conferenciaSimples:true,simples:null});
    expect((await composto()).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,{conferir:true},false,config)).ok).toBe(false);
    for (const entrada of [item,{conferir:true,ids:conferir.dados.ids},{conferir:true,imagem},{retomar:true}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,entrada,true,config)).ok).toBe(false);
    }
    for (const alteracao of [{usuarioId:randomUUID()},{consultaSha256:'0'.repeat(64)},{conexaoId:randomUUID()},
      {tentativa:1},{tentativa:3},{operacao:'CRIAR_SIMPLES'},{dados:{...conferir.dados,centavos:900}},
      {dados:{...conferir.dados,ids:[randomUUID(),randomUUID()]}},{dados:{...conferir.dados,foto:''}}]) {
      await expect(fila.create({data:{...conferir,...alteracao}})).rejects.toThrow();
    }
    const cliques = await Promise.all([pedir(),pedir()]);
    expect(cliques.filter(r=>r.ok)).toHaveLength(1);
    const leitura = await fila.findFirstOrThrow({where:{etapa:2,tentativa:2}});
    expect(leitura).toMatchObject({...conferir,estado:'PENDENTE'});
    const outro = await parceiro();
    expect(await outro.gestaoCatalogTest.findFirst({where:{id:leitura.id}})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${leitura.id}`).toEqual([]);
    const where = {id:leitura.id};
    await fila.update({where,data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    expect((await composto()).ok).toBe(false);
    const chamadas = registros(leiturasSimples);
    const recibo = { chamadas, imagem, mensagem:'Item simples confirmado por leitura, sem novo envio.' };
    const confirmar = (dados: typeof recibo) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:dados}});
    const divergencias = [
      {...recibo,imagem:oferta.merchantId + '/outra.png'}, {...recibo,mensagem:'Resultado desconhecido'},
      {...recibo,duracaoMs:1}, {...recibo,chamadas:chamadas.slice(1)}, {...recibo,chamadas:[...chamadas].reverse()},
      ...[{metodo:'PUT'},{http:201},{tentativa:2},{ms:-1},{inicio:'inválido'},{extra:true}].map(alteracao =>
        ({...recibo,chamadas:[{...chamadas[0],...alteracao},...chamadas.slice(1)]})),
    ];
    for (const dados of divergencias) await expect(confirmar(dados)).rejects.toThrow();
    await confirmar(recibo);
    await expect(confirmar(recibo)).rejects.toThrow();
    expect((await pedir()).ok).toBe(false);
    expect(await painel()).toMatchObject({simples:item.nome,precoSimples:item.centavos});
    expect((await composto()).ok).toBe(true);
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect(await fila.count()).toBe(6);
  },30000);

  async function prepararFalhaFoto(caso = '') {
    const dados = await prepararSimplesIncerto();
    const {fila,ctx,oferta,config,conferir,pedir,imagem} = dados;
    const solicitar = () => solicitarGestaoCatalogTeste(ctx,oferta.id,2,{reconferir:true},true,config);
    expect((await solicitar()).ok).toBe(false);
    expect((await pedir()).ok).toBe(true);
    const {id} = await fila.findFirstOrThrow({where:{etapa:2,tentativa:2}});
    const where = {id};
    if (caso !== 'sem início') await fila.update({where,data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    const chamadas = registros(leiturasSimples.slice(0,5));
    if (caso === 'fora de ordem') chamadas.reverse();
    if (caso === 'incompleta') chamadas.pop();
    if (caso === 'leitura extra') chamadas.push(chamadas[3]);
    if (caso === 'HTTP') chamadas[4].http=201;
    if (caso === 'envio') chamadas[4].metodo='PUT';
    if (caso === 'tentativa') chamadas[4].tentativa=2;
    if (caso === 'instante') chamadas[4].inicio='inválido';
    if (caso === 'duração') chamadas[4].ms=-1;
    if (caso === 'metadado extra') Object.assign(chamadas[4],{extra:true});
    const recibo = caso === 'confirmada'
      ? {mensagem:'Item simples confirmado por leitura, sem novo envio.',imagem,chamadas:registros(leiturasSimples)}
      : {mensagem:caso === 'mensagem' ? 'Outra falha.' : falhaFoto,chamadas,...(caso === 'campo extra' ? {imagem} : {})};
    const falha = await fila.update({where,data:{concluidoEm:new Date(),recibo,
      estado:caso === 'incerta' ? 'INCERTO' : caso === 'confirmada' ? 'CONFIRMADO' : 'FALHA'}});
    return {...dados,falha,solicitar,nova:{...conferir,tentativa:3}};
  }

  it.each(['sem início','incerta','confirmada','mensagem','campo extra','fora de ordem','incompleta','leitura extra',
    'HTTP','envio','tentativa','instante','duração','metadado extra'])(
    'exige uma falha com os cinco GETs exatos antes de reconferir a foto (%s)', async caso => {
      const {fila,solicitar,nova,ctx,oferta,config} = await prepararFalhaFoto(caso);
      expect((await lerGestaoCatalogTeste(ctx,oferta.id,config))?.reconferenciaSimples).toBeUndefined();
      expect((await solicitar()).ok).toBe(false);
      await expect(fila.create({data:nova})).rejects.toThrow();
      expect(await fila.count()).toBe(5);
    });

  it('reconfere a foto somente para a mesma origem e libera a etapa 3 após a prova dos oito GETs', async () => {
    const {fila,ctx,oferta,config,imagem,incerta,falha,nova,pedir,solicitar} = await prepararFalhaFoto();
    const painel = () => lerGestaoCatalogTeste(ctx,oferta.id,config);
    const item = {nome:'Produto',descricao:'Teste',centavos:2450};
    const composto = () => solicitarGestaoCatalogTeste(ctx,oferta.id,3,item,true,config);
    const leitura = await painel();
    expect(leitura).toMatchObject({reconferenciaSimples:true,simples:null});
    expect(leitura?.conferenciaSimples).toBeUndefined();
    expect((await pedir()).ok).toBe(false);
    expect((await composto()).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,{reconferir:true},false,config)).ok).toBe(false);
    for (const entrada of [item,{reconferir:true,conferir:true},{reconferir:true,imagem},{reconferir:true,ids:nova.dados.ids}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,2,entrada,true,config)).ok).toBe(false);
    }
    for (const alteracao of [{usuarioId:randomUUID()},{consultaSha256:'0'.repeat(64)},{conexaoId:randomUUID()},
      {tentativa:4},{operacao:'CRIAR_SIMPLES'},{dados:{...nova.dados,centavos:900}},
      {dados:{...nova.dados,ids:[randomUUID(),randomUUID()]}},{dados:{...nova.dados,foto:''}}]) {
      await expect(fila.create({data:{...nova,...alteracao}})).rejects.toThrow();
    }
    const cliques = await Promise.all([solicitar(),solicitar()]);
    expect(cliques.filter(r=>r.ok)).toHaveLength(1);
    const tarefa = await fila.findFirstOrThrow({where:{etapa:2,tentativa:3}});
    expect(tarefa).toMatchObject({...nova,estado:'PENDENTE'});
    const outro = await parceiro();
    const where = {id:tarefa.id};
    expect(await outro.gestaoCatalogTest.findFirst({where})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${tarefa.id}`).toEqual([]);
    await fila.update({where,data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    expect((await composto()).ok).toBe(false);
    const chamadas = registros(leiturasSimples);
    const recibo = {chamadas,imagem,mensagem:'Item simples confirmado por leitura, sem novo envio.'};
    const confirmar = (prova: typeof recibo) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:prova}});
    await expect(confirmar({...recibo,imagem:oferta.merchantId + '/outra.png'})).rejects.toThrow();
    await expect(confirmar({...recibo,chamadas:chamadas.slice(0,5)})).rejects.toThrow();
    await expect(confirmar({...recibo,chamadas:[{...chamadas[0],metodo:'POST'},...chamadas.slice(1)]})).rejects.toThrow();
    await confirmar(recibo);
    expect((await solicitar()).ok).toBe(false);
    expect((await composto()).ok).toBe(true);
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect(await fila.findFirst({where:{id:falha.id}})).toEqual(falha);
    expect(await fila.count()).toBe(7);
  },30000);

  it('não abre nova tentativa de leitura nem criação se a reconferência da foto falhar', async () => {
    const {fila,nova,solicitar,pedir,ctx,oferta,config} = await prepararFalhaFoto();
    const {id} = await fila.create({data:nova});
    await fila.update({where:{id},data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    await fila.update({where:{id},data:{estado:'FALHA',concluidoEm:new Date(),recibo:{
      mensagem:falhaFoto,chamadas:registros(leiturasSimples.slice(0,5)),
    }}});
    expect((await solicitar()).ok).toBe(false);
    expect((await pedir()).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,3,{nome:'Item',descricao:'Teste',centavos:2450},true,config)).ok).toBe(false);
    await expect(fila.create({data:{...nova,tentativa:4}})).rejects.toThrow();
    await expect(fila.create({data:{...nova,tentativa:4,operacao:'CRIAR_SIMPLES'}})).rejects.toThrow();
    await expect(fila.create({data:{...nova,etapa:3,tentativa:1,operacao:'CRIAR_COMPOSTO'}})).rejects.toThrow();
    expect(await fila.count()).toBe(6);
  });

  async function prepararPrecoIncerto(caso = '', precos = { base:2550, entrega:2850 }) {
    const primeiraLeitura = caso === 'sem reconferência';
    const {fila,ctx,oferta,config,imagem,conferir} = primeiraLeitura
      ? await prepararSimplesIncerto() : await prepararFalhaFoto();
    const simples = await fila.create({data:{...conferir,tentativa:primeiraLeitura ? 2 : 3}});
    const iniciar = (id:string) => fila.update({where:{id},data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
    await iniciar(simples.id);
    await fila.update({where:{id:simples.id},data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:{
      mensagem:'Item simples confirmado por leitura, sem novo envio.',imagem,chamadas:registros(leiturasSimples),
    }}});
    const ids: string[] = Array.from({length:10},()=>randomUUID());
    if (caso === 'ID do simples') ids[8]=conferir.dados.ids[1];
    if (caso === 'ID duplicado') ids[8]=ids[7];
    if (caso === 'ID da loja') ids[8]=oferta.merchantId;
    const composto = await fila.create({data:{...conferir,etapa:3,tentativa:1,operacao:'CRIAR_COMPOSTO',
      dados:{nome:'Item com grupos',descricao:'Teste',centavos:precos.base,ids,...(caso === 'sem foto' ? {} : {foto:fotoComposto})}}});
    await iniciar(composto.id);
    const criacao = registros([...leiturasIniciais,'conferir item','enviar foto','criar item','conferir item']);
    criacao[5].metodo='POST';
    criacao[5].http=201;
    criacao[6].metodo='PUT';
    if (caso === 'PUT inconclusivo') criacao[6].http=202;
    await fila.update({where:{id:composto.id},data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:{
      mensagem:'Etapa confirmada por nova consulta ao catálogo TEST.',chamadas:criacao,
      imagem:(caso === 'outra loja' ? randomUUID() : oferta.merchantId) + '/composto.jpg',
      ...(caso === 'sem duração do composto' ? {} : {duracaoMs:901}),
    }}});
    const dados = {centavos:caso === 'mesmo preço' ? precos.base : precos.entrega,...(caso === 'alvo externo' ? {id:randomUUID()} : {})};
    const envio = {...conferir,etapa:4,tentativa:1,operacao:'PRECO_ITEM',dados};
    const consulta = {...envio,tentativa:2,operacao:'CONFERIR_PRECO_ITEM'};
    const {id} = await fila.create({data:envio});
    await iniciar(id);
    const chamadas = registros(envioPreco);
    chamadas[6].metodo=caso === 'sem PATCH' ? 'GET' : 'PATCH';
    if (caso === 'HTTP') chamadas[6].http=204;
    if (caso === 'sem confirmação') chamadas.pop();
    if (caso === 'ordem') chamadas.reverse();
    if (caso === 'tentativa') chamadas[6].tentativa=2;
    if (caso === 'metadado extra') Object.assign(chamadas[6],{extra:true});
    const incerta = await fila.update({where:{id},data:{estado:caso === 'falha' ? 'FALHA' : 'INCERTO',
      concluidoEm:new Date(),recibo:{
        mensagem:caso === 'mensagem' ? 'Outro resultado' : 'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.',
        chamadas,...(caso === 'duração do PATCH' ? {duracaoMs:900} : {}),
      }}});
    const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,4,{conferir:true},true,config);
    const painel = () => lerGestaoCatalogTeste(ctx,oferta.id,config);
    const proxima = () => solicitarGestaoCatalogTeste(ctx,oferta.id,5,{centavos:450},true,config);
    return {fila,ctx,oferta,config,incerta,consulta,pedir,painel,proxima,iniciar};
  }

  it.each(['sem reconferência','sem foto','outra loja','sem duração do composto','ID do simples','ID duplicado',
    'ID da loja','PUT inconclusivo','mesmo preço','alvo externo','sem PATCH','HTTP','sem confirmação','ordem',
    'tentativa','metadado extra','falha','mensagem','duração do PATCH'])(
    'recusa a leitura de preço sem o histórico exato do composto e da alteração (%s)', async caso => {
      const {fila,consulta,pedir,painel} = await prepararPrecoIncerto(caso);
      expect((await painel())?.conferenciaPreco).toBeUndefined();
      expect((await pedir()).ok).toBe(false);
      await expect(fila.create({data:consulta})).rejects.toThrow();
      expect(await fila.count({where:{etapa:4}})).toBe(1);
    });

  it('só aceita a leitura do preço original e dez GETs sem duração antes de liberar a opção', async () => {
    const {fila,ctx,oferta,config,incerta,consulta,pedir,painel,proxima,iniciar} = await prepararPrecoIncerto();
    expect(await painel()).toMatchObject({conferenciaPreco:true,precoParaConferir:2850,precoComposto:2550});
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,4,{conferir:true},false,config)).ok).toBe(false);
    for (const entrada of [{centavos:2850},{reconferir:true},{conferir:true,centavos:2850},{conferir:true,id:randomUUID()}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,4,entrada,true,config)).ok).toBe(false);
    }
    for (const erro of [{usuarioId:randomUUID()},{conexaoId:randomUUID()},{consultaSha256:'0'.repeat(64)},
      {tentativa:3},{operacao:'PRECO_ITEM'},{etapa:5},{dados:{centavos:2899}},{dados:{centavos:2850,id:randomUUID()}}]) {
      await expect(fila.create({data:{...consulta,...erro}})).rejects.toThrow();
    }
    expect((await pedir()).ok).toBe(true);
    const leitura = await fila.findFirstOrThrow({where:{etapa:4,tentativa:2}});
    expect(leitura).toMatchObject({...consulta,estado:'PENDENTE'});
    const where = {id:leitura.id};
    const outro = await parceiro();
    expect(await outro.gestaoCatalogTest.findFirst({where})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${leitura.id}`).toEqual([]);
    expect((await proxima()).ok).toBe(false);
    await iniciar(leitura.id);
    const chamadas = registros(leiturasPreco);
    const recibo = {mensagem:precoConfirmado,chamadas};
    const confirmar = (prova: Prisma.InputJsonObject) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:prova}});
    for (const divergente of [
      {...recibo,duracaoMs:10},{...recibo,mensagem:'Outro resultado'},{...recibo,chamadas:chamadas.slice(1)},
      {...recibo,chamadas:[...chamadas].reverse()},
      ...[{metodo:'PATCH'},{http:201},{tentativa:2},{inicio:'inválido'},{ms:-1},{requestId:'inválido'},{extra:true}]
        .map(erro=>({...recibo,chamadas:[{...chamadas[0],...erro},...chamadas.slice(1)]})),
    ]) await expect(confirmar(divergente)).rejects.toThrow();
    expect((await proxima()).ok).toBe(false);
    await confirmar(recibo);
    await expect(confirmar(recibo)).rejects.toThrow();
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect((await painel())?.conferenciaPreco).toBeUndefined();
    expect((await proxima()).ok).toBe(true);
  },30000);

  it('não repete o PATCH nem a consulta de preço após outra falha', async () => {
    const {fila,consulta,pedir,proxima,iniciar,incerta} = await prepararPrecoIncerto();
    const {id} = await fila.create({data:consulta});
    await iniciar(id);
    await fila.update({where:{id},data:{estado:'FALHA',concluidoEm:new Date(),recibo:{mensagem:'Falha',chamadas:[]}}});
    expect((await pedir()).ok).toBe(false);
    expect((await proxima()).ok).toBe(false);
    await expect(fila.create({data:{...consulta,tentativa:3}})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,tentativa:3,operacao:'PRECO_ITEM'}})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,etapa:5,tentativa:1,operacao:'PRECO_OPCAO'}})).rejects.toThrow();
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
  });

  async function prepararDivergenciaPreco(caso = '', precos?: {base:number;entrega:number}) {
    const base = await prepararPrecoIncerto('',precos);
    const {fila,consulta,ctx,oferta,config,iniciar} = base;
    const nova = {...consulta,tentativa:3};
    const reconferir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,4,{reconferir:true},true,config);
    const {id} = await fila.create({data:consulta});
    if (caso !== 'sem início') await iniciar(id);
    const chamadas = registros(leiturasPreco.slice(0,6));
    if (caso === 'ordem') chamadas.reverse();
    if (caso === 'incompleta') chamadas.pop();
    if (caso === 'a mais') chamadas.push(chamadas[5]);
    if (caso === 'HTTP') chamadas[5].http=201;
    if (caso === 'escrita') chamadas[5].metodo='PATCH';
    if (caso === 'tentativa') chamadas[5].tentativa=2;
    if (caso === 'instante') chamadas[5].inicio='inválido';
    if (caso === 'identificador') chamadas[5].requestId='a-b-c-d-e';
    if (caso === 'tempo') chamadas[5].ms=-1;
    if (caso === 'campo a mais') Object.assign(chamadas[5],{extra:true});
    const recibo = caso === 'confirmada'
      ? {mensagem:precoConfirmado,chamadas:registros(leiturasPreco)}
      : {mensagem:caso === 'mensagem' ? 'Outra divergência.' : falhaContexto,chamadas,...(caso === 'duração' ? {duracaoMs:5} : {})};
    const falha = await fila.update({where:{id},data:{concluidoEm:caso === 'fim anterior ao início' ? new Date(0) : new Date(),recibo,
      estado:caso === 'confirmada' ? 'CONFIRMADO' : caso === 'incerta' ? 'INCERTO' : 'FALHA'}});
    return {...base,nova,reconferir,falha};
  }

  it.each(['sem início','fim anterior ao início','incerta','confirmada','mensagem','duração','ordem','incompleta','a mais','HTTP','escrita',
    'tentativa','instante','identificador','tempo','campo a mais'])(
    'só permite nova consulta após seis GETs e a divergência de DEFAULT (%s)', async caso => {
      const {fila,painel,reconferir,nova} = await prepararDivergenciaPreco(caso);
      expect((await painel())?.reconferenciaPreco).toBeUndefined();
      expect((await reconferir()).ok).toBe(false);
      await expect(fila.create({data:nova})).rejects.toThrow();
      expect(await fila.count({where:{etapa:4}})).toBe(2);
    });

  it('vincula a nova leitura de DEFAULT à origem e ao preço anteriores, sem liberar o complemento antes dos dez GETs', async () => {
    const {fila,ctx,oferta,config,nova,pedir,painel,reconferir,iniciar,proxima,incerta,falha} = await prepararDivergenciaPreco();
    expect(await painel()).toMatchObject({reconferenciaPreco:true,precoParaConferir:2850});
    expect((await painel())?.conferenciaPreco).toBeUndefined();
    expect((await pedir()).ok).toBe(false);
    expect((await proxima()).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,4,{reconferir:true},false,config)).ok).toBe(false);
    for (const entrada of [{centavos:2850},{reconferir:true,centavos:2850},{reconferir:true,conferir:true},{reconferir:true,id:randomUUID()}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,4,entrada,true,config)).ok).toBe(false);
    }
    for (const alteracao of [{usuarioId:randomUUID()},{conexaoId:randomUUID()},{consultaSha256:'0'.repeat(64)},
      {tentativa:4},{operacao:'PRECO_ITEM'},{etapa:5},{dados:{centavos:2851}},{dados:{centavos:2850,id:randomUUID()}}]) {
      await expect(fila.create({data:{...nova,...alteracao}})).rejects.toThrow();
    }
    expect((await reconferir()).ok).toBe(true);
    const tarefa = await fila.findFirstOrThrow({where:{etapa:4,tentativa:3}});
    expect(tarefa).toMatchObject({...nova,estado:'PENDENTE'});
    const outro = await parceiro();
    const where = {id:tarefa.id};
    expect(await outro.gestaoCatalogTest.findFirst({where})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${tarefa.id}`).toEqual([]);
    expect((await proxima()).ok).toBe(false);
    await iniciar(tarefa.id);
    const chamadas = registros(leiturasPreco);
    const recibo = {mensagem:precoConfirmado,chamadas};
    const confirmar = (prova:typeof recibo) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:prova}});
    for (const divergente of [{...recibo,duracaoMs:100},{...recibo,mensagem:'Outro resultado'},
      {...recibo,chamadas:chamadas.slice(0,6)},{...recibo,chamadas:[...chamadas].reverse()},
      {...recibo,chamadas:[{...chamadas[0],metodo:'PATCH'},...chamadas.slice(1)]},
    ]) await expect(confirmar(divergente)).rejects.toThrow();
    expect((await proxima()).ok).toBe(false);
    await confirmar(recibo);
    await expect(confirmar(recibo)).rejects.toThrow();
    expect((await reconferir()).ok).toBe(false);
    expect(await painel()).toMatchObject({precoComposto:2850,precoBaseComposto:2550});
    expect((await proxima()).ok).toBe(true);
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect(await fila.findFirst({where:{id:falha.id}})).toEqual(falha);
  },30000);

  it('não reabre a alteração ou a leitura após a terceira tentativa de preço', async () => {
    const {fila,nova,reconferir,pedir,iniciar,proxima} = await prepararDivergenciaPreco();
    const {id} = await fila.create({data:nova});
    await iniciar(id);
    await fila.update({where:{id},data:{estado:'FALHA',concluidoEm:new Date(),recibo:{
      mensagem:falhaContexto,chamadas:registros(leiturasPreco.slice(0,6)),
    }}});
    expect((await pedir()).ok).toBe(false);
    expect((await reconferir()).ok).toBe(false);
    expect((await proxima()).ok).toBe(false);
    await expect(fila.create({data:{...nova,tentativa:4}})).rejects.toThrow();
    await expect(fila.create({data:{...nova,tentativa:4,operacao:'PRECO_ITEM'}})).rejects.toThrow();
    await expect(fila.create({data:{...nova,etapa:5,tentativa:1,operacao:'PRECO_OPCAO'}})).rejects.toThrow();
    expect(await fila.count({where:{etapa:4}})).toBe(3);
  });

  async function prepararPausaIncerta(caso = '') {
    const {fila,ctx,oferta,config,iniciar,nova} = await prepararDivergenciaPreco('',{
      base:caso === 'base' ? 2550 : 2390, entrega:caso === 'entrega' ? 2850 : 2490,
    });
    const preco = await fila.create({data:nova});
    await iniciar(preco.id);
    await fila.update({where:{id:preco.id},data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:{
      mensagem:precoConfirmado,chamadas:registros(leiturasPreco),
    }}});
    const queijo = await fila.create({data:{...nova,etapa:5,tentativa:1,operacao:'PRECO_OPCAO',
      dados:{centavos:caso === 'preço do Queijo' ? 450 : 400}}});
    await iniciar(queijo.id);
    const alteracao = registros(envioOpcao);
    alteracao[10].metodo='PATCH';
    if (caso === 'preço sem GET') alteracao.pop();
    await fila.update({where:{id:queijo.id},data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:{
      mensagem:'Etapa confirmada por nova consulta ao catálogo TEST.',duracaoMs:caso === 'preço tardio' ? 2001 : 100,
      chamadas:alteracao,
    }}});
    const envio = {...nova,etapa:6,tentativa:1,operacao:'PAUSAR_OPCAO',dados:{}};
    const consulta = {...envio,tentativa:2,operacao:'CONFERIR_PAUSA_OPCAO'};
    const {id} = await fila.create({data:envio});
    await iniciar(id);
    const chamadas = registros(envioOpcao);
    chamadas[10].metodo=caso === 'sem PATCH' ? 'GET' : 'PATCH';
    if (caso === 'sem GET') chamadas.pop();
    if (caso === 'HTTP') chamadas[11].http=202;
    if (caso === 'fora da execução') chamadas[0].inicio=new Date(0).toISOString();
    const incerta = await fila.update({where:{id},data:{estado:caso === 'falha' ? 'FALHA' : 'INCERTO',
      concluidoEm:new Date(),recibo:{mensagem:'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.',
        chamadas,...(caso === 'duração da pausa' ? {duracaoMs:100} : {})}}});
    const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,6,{conferir:true},true,config);
    const painel = () => lerGestaoCatalogTeste(ctx,oferta.id,config);
    const proxima = () => solicitarGestaoCatalogTeste(ctx,oferta.id,7,{},true,config);
    return {fila,ctx,oferta,config,iniciar,incerta,consulta,pedir,painel,proxima};
  }

  it.each(['base','entrega','preço do Queijo','preço sem GET','preço tardio','sem PATCH','sem GET','HTTP',
    'fora da execução','falha','duração da pausa'])('bloqueia leitura da pausa sem provas dos envios (%s)', async caso => {
    const {fila,consulta,pedir,painel} = await prepararPausaIncerta(caso);
    expect((await painel())?.conferenciaPausa).toBeUndefined();
    expect((await pedir()).ok).toBe(false);
    await expect(fila.create({data:consulta})).rejects.toThrow();
    expect(await fila.count({where:{etapa:6}})).toBe(1);
  });

  it('isola a consulta da pausa e exige duas passagens completas sem escrita para liberar a etapa 7', async () => {
    const {fila,ctx,oferta,config,iniciar,incerta,consulta,pedir,painel,proxima} = await prepararPausaIncerta();
    expect((await painel())?.conferenciaPausa).toBe(true);
    const entrada = {conferir:true};
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,6,entrada,false,config)).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste({...ctx,podeEscrever:false},oferta.id,6,entrada,true,config)).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,6,entrada,true,{IFOOD_CATALOG_TEST_ALVO:'outro'})).ok).toBe(false);
    for (const invalida of [{},{reconferir:true},{...entrada,id:randomUUID()},{...entrada,status:'AVAILABLE'}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,6,invalida,true,config)).ok).toBe(false);
    }
    for (const erro of [{usuarioId:randomUUID()},{conexaoId:randomUUID()},{consultaSha256:'0'.repeat(64)},
      {tentativa:3},{operacao:'PAUSAR_OPCAO'},{etapa:7},{dados:{status:'AVAILABLE'}},{solicitadoEm:new Date(0)}]) {
      await expect(fila.create({data:{...consulta,...erro}})).rejects.toThrow();
    }
    expect((await pedir()).ok).toBe(true);
    const leitura = await fila.findFirstOrThrow({where:{etapa:6,tentativa:2}});
    expect(leitura).toMatchObject({...consulta,estado:'PENDENTE',recibo:null});
    const where = {id:leitura.id};
    const outro = await parceiro();
    expect(await outro.gestaoCatalogTest.findFirst({where})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${leitura.id}`).toEqual([]);
    expect((await proxima()).ok).toBe(false);
    await iniciar(leitura.id);
    const chamadas = registros(leiturasPausa);
    const recibo = {mensagem:pausaConfirmada,chamadas};
    const confirmar = (prova:Prisma.InputJsonObject) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:prova}});
    for (const divergente of [
      {...recibo,duracaoMs:10},{...recibo,mensagem:'Outra consulta'},{...recibo,chamadas:chamadas.slice(0,14)},
      {...recibo,chamadas:[...chamadas].reverse()},
      ...[{metodo:'PATCH'},{http:204},{tentativa:2},{inicio:new Date(0).toISOString()},{ms:-1},{requestId:'inválido'},{extra:true}]
        .map(erro=>({...recibo,chamadas:[{...chamadas[0],...erro},...chamadas.slice(1)]})),
    ]) await expect(confirmar(divergente)).rejects.toThrow();
    expect((await proxima()).ok).toBe(false);
    await confirmar(recibo);
    await expect(confirmar(recibo)).rejects.toThrow();
    await expect(fila.create({data:consulta})).rejects.toThrow();
    expect((await pedir()).ok).toBe(false);
    expect((await painel())?.conferenciaPausa).toBeUndefined();
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect((await proxima()).ok).toBe(true);
  },30000);

  it('preserva a pausa incerta mesmo se a consulta falhar e não permite terceiro recibo', async () => {
    const {fila,iniciar,incerta,consulta,pedir,proxima} = await prepararPausaIncerta();
    const {id} = await fila.create({data:consulta});
    await iniciar(id);
    const falhar = (metodo:string) => fila.update({where:{id},data:{estado:'FALHA',concluidoEm:new Date(),
      recibo:{mensagem:'Leitura inconclusiva',chamadas:[{...registros(['lojas'])[0],metodo}]}}});
    await expect(falhar('PATCH')).rejects.toThrow();
    await falhar('GET');
    expect((await pedir()).ok).toBe(false);
    expect((await proxima()).ok).toBe(false);
    await expect(fila.create({data:consulta})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,tentativa:3}})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,operacao:'PAUSAR_OPCAO',tentativa:3}})).rejects.toThrow();
    expect(await fila.count({where:{etapa:6}})).toBe(2);
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
  });

  async function prepararPausaSimplesIncerta(caso = '') {
    const {fila,ctx,oferta,config,iniciar,consulta:leituraOpcao,painel} = await prepararPausaIncerta();
    const opcao = await fila.create({data:leituraOpcao});
    await iniciar(opcao.id);
    const chamadasOpcao = registros(leiturasPausa);
    const comprovante = await fila.update({where:{id:opcao.id},data:{estado:'CONFIRMADO',concluidoEm:new Date(),
      recibo:{mensagem:pausaConfirmada,chamadas:chamadasOpcao}}});
    const envio = {...leituraOpcao,etapa:7,tentativa:1,operacao:'PAUSAR_SIMPLES',dados:{}};
    const consulta = {...envio,tentativa:2,operacao:'CONFERIR_PAUSA_SIMPLES'};
    await expect(fila.create({data:consulta})).rejects.toThrow();
    // A conferência da categoria já vincula o próprio envio ao mesmo usuário.
    await expect(fila.create({data:{...envio,usuarioId:randomUUID()}})).rejects.toThrow();
    const {id} = await fila.create({data:{...envio,
      ...(caso === 'antes do Queijo' ? {solicitadoEm:new Date(0)} : {}),
      ...(caso === 'alvo avulso' ? {dados:{id:randomUUID()}} : {}),
    }});
    await iniciar(id);
    const chamadas = registros(envioPausaSimples);
    chamadas[6].metodo = caso === 'sem PATCH' ? 'GET' : 'PATCH';
    if (caso === 'duas alterações') chamadas[5].metodo='PATCH';
    if (caso === 'sem retorno') chamadas.pop();
    if (caso === 'ordem') chamadas.reverse();
    if (caso === 'HTTP') chamadas[6].http=202;
    if (caso === 'fora da execução') chamadas[0].inicio=new Date(0).toISOString();
    if (caso === 'tentativa') chamadas[6].tentativa=2;
    const incerta = await fila.update({where:{id},data:{estado:caso === 'falha' ? 'FALHA' : 'INCERTO',
      concluidoEm:new Date(),recibo:{
        mensagem:caso === 'mensagem' ? 'Outro resultado.' : 'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.',
        chamadas,...(caso === 'duração' ? {duracaoMs:100} : {})}}});
    const pedir = () => solicitarGestaoCatalogTeste(ctx,oferta.id,7,{conferir:true},true,config);
    const proxima = () => solicitarGestaoCatalogTeste(ctx,oferta.id,8,{},true,config);
    return {fila,ctx,oferta,config,iniciar,incerta,comprovante,consulta,pedir,painel,proxima};
  }

  it.each(['antes do Queijo','mensagem','alvo avulso','sem PATCH','duas alterações','sem retorno',
    'ordem','HTTP','fora da execução','tentativa','falha','duração'])(
    'recusa a leitura da pausa do item simples sem as oito chamadas da mesma origem (%s)', async caso => {
      const {fila,consulta,pedir,painel,proxima} = await prepararPausaSimplesIncerta(caso);
      expect((await painel())?.conferenciaPausaSimples).toBeUndefined();
      expect((await pedir()).ok).toBe(false);
      await expect(fila.create({data:consulta})).rejects.toThrow();
      expect((await proxima()).ok).toBe(false);
      expect(await fila.count({where:{etapa:7}})).toBe(1);
    });

  it('isola a leitura da pausa do item simples e libera a etapa 8 somente após os quinze GETs', async () => {
    const {fila,ctx,oferta,config,iniciar,incerta,comprovante,consulta,pedir,painel,proxima} =
      await prepararPausaSimplesIncerta();
    expect((await painel())?.conferenciaPausaSimples).toBe(true);
    const entrada = {conferir:true};
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,7,entrada,false,config)).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste({...ctx,podeEscrever:false},oferta.id,7,entrada,true,config)).ok).toBe(false);
    expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,7,entrada,true,{IFOOD_CATALOG_TEST_ALVO:'outro'})).ok).toBe(false);
    for (const invalida of [{},{reconferir:true},{...entrada,id:randomUUID()},{...entrada,status:'AVAILABLE'}]) {
      expect((await solicitarGestaoCatalogTeste(ctx,oferta.id,7,invalida,true,config)).ok).toBe(false);
    }
    for (const erro of [{usuarioId:randomUUID()},{conexaoId:randomUUID()},{consultaSha256:'0'.repeat(64)},
      {tentativa:3},{operacao:'PAUSAR_SIMPLES'},{etapa:8},{dados:{status:'AVAILABLE'}},{solicitadoEm:new Date(0)}]) {
      await expect(fila.create({data:{...consulta,...erro}})).rejects.toThrow();
    }
    const composto = {...consulta,etapa:8,tentativa:1,operacao:'PAUSAR_COMPOSTO'};
    await expect(fila.create({data:composto})).rejects.toThrow();
    expect((await pedir()).ok).toBe(true);
    const leitura = await fila.findFirstOrThrow({where:{etapa:7,tentativa:2}});
    expect(leitura).toMatchObject({...consulta,estado:'PENDENTE',recibo:null});
    const where = {id:leitura.id};
    const outro = await parceiro();
    expect(await outro.gestaoCatalogTest.findFirst({where})).toBeNull();
    if (perfil.rls) expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${leitura.id}`).toEqual([]);
    expect((await proxima()).ok).toBe(false);
    await iniciar(leitura.id);
    const chamadas = registros(leiturasPausa);
    const recibo = {mensagem:pausaSimplesConfirmada,chamadas};
    const confirmar = (prova:Prisma.InputJsonObject) =>
      fila.update({where,data:{estado:'CONFIRMADO',concluidoEm:new Date(),recibo:prova}});
    for (const divergente of [
      {...recibo,duracaoMs:10},{...recibo,mensagem:pausaConfirmada},{...recibo,chamadas:chamadas.slice(0,14)},
      {...recibo,chamadas:[...chamadas].reverse()},
      ...[{metodo:'PATCH'},{http:204},{tentativa:2},{inicio:new Date(0).toISOString()},{ms:-1},{requestId:'inválido'},{extra:true}]
        .map(erro=>({...recibo,chamadas:[{...chamadas[0],...erro},...chamadas.slice(1)]})),
    ]) await expect(confirmar(divergente)).rejects.toThrow();
    expect((await proxima()).ok).toBe(false);
    await confirmar(recibo);
    await expect(confirmar(recibo)).rejects.toThrow();
    await expect(fila.create({data:consulta})).rejects.toThrow();
    expect((await pedir()).ok).toBe(false);
    expect((await painel())?.conferenciaPausaSimples).toBeUndefined();
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
    expect(await fila.findFirst({where:{id:comprovante.id}})).toEqual(comprovante);
    expect((await proxima()).ok).toBe(true);
  },30000);

  it.each(['FALHA','INCERTO'])('não repete a pausa do item simples nem libera o composto após leitura em %s', async estado => {
    const {fila,iniciar,incerta,consulta,pedir,proxima} = await prepararPausaSimplesIncerta();
    const {id} = await fila.create({data:consulta});
    await iniciar(id);
    const encerrar = (metodo:string) => fila.update({where:{id},data:{estado,concluidoEm:new Date(),
      recibo:{mensagem:'Leitura inconclusiva',chamadas:[{...registros(['lojas'])[0],metodo}]}}});
    await expect(encerrar('PATCH')).rejects.toThrow();
    await encerrar('GET');
    expect((await pedir()).ok).toBe(false);
    expect((await proxima()).ok).toBe(false);
    await expect(fila.create({data:consulta})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,tentativa:3}})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,operacao:'PAUSAR_SIMPLES',tentativa:3}})).rejects.toThrow();
    await expect(fila.create({data:{...consulta,operacao:'PAUSAR_COMPOSTO',etapa:8,tentativa:1}})).rejects.toThrow();
    expect(await fila.count({where:{etapa:7}})).toBe(2);
    expect(await fila.findFirst({where:{id:incerta.id}})).toEqual(incerta);
  });

  it('gestão Catalog TEST exige a origem e a sequência e bloqueia reenvio após timeout', async () => {
    const { cliente, oferta, ctx, alvo } = await prepararReleitura();
    const outro = await parceiro();
    const fila = cliente.gestaoCatalogTest;
    const inicio = { parceiroId: cliente.parceiroId, ofertaId: oferta.id, conexaoId: oferta.conexaoId,
      consultaSha256: oferta.consultaSha256, usuarioId: ctx.sessao.userId, etapa: 1, operacao: 'CRIAR_CATEGORIA',
      dados: { lote: randomUUID() } };
    const segunda = { ...inicio, etapa: 2, operacao: 'CRIAR_SIMPLES',
      dados: { ids: [randomUUID(), randomUUID()], nome: 'Produto', descricao: 'Teste', centavos: 2450 } };
    await expect(outro.gestaoCatalogTest.create({ data: { ...inicio, parceiroId: outro.parceiroId } })).rejects.toThrow();
    await expect(fila.create({ data: { ...inicio, consultaSha256: '0'.repeat(64) } })).rejects.toThrow();
    await expect(fila.create({ data: { ...inicio, operacao: 'PRECO_ITEM' } })).rejects.toThrow();
    await expect(fila.create({ data: { ...inicio, dados: [] } })).rejects.toThrow();
    await expect(fila.create({ data: segunda })).rejects.toThrow();
    const primeira = await fila.create({ data: inicio });
    expect(primeira).toMatchObject({ estado: 'PENDENTE', iniciadoEm: null, concluidoEm: null, recibo: null });
    expect(await outro.gestaoCatalogTest.findFirst({ where: { id: primeira.id } })).toBeNull();
    if (perfil.rls) {
      expect(await outro.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${primeira.id}`).toEqual([]);
    }
    const where = { id: primeira.id };
    const iniciar = { estado: 'EM_EXECUCAO', iniciadoEm: new Date() };
    await expect(fila.update({ where, data: { ...iniciar, dados: { lote: randomUUID() } } })).rejects.toThrow();
    const confirmar = { estado: 'CONFIRMADO', concluidoEm: new Date(), recibo: { categoriaId: randomUUID() } };
    await expect(fila.update({ where, data: { ...confirmar, iniciadoEm: new Date() } })).rejects.toThrow();
    await fila.update({ where, data: iniciar });
    await expect(fila.update({ where, data: { ...confirmar, recibo: 'incorreto' } })).rejects.toThrow();
    await fila.update({ where, data: confirmar });
    await expect(fila.create({ data: inicio })).rejects.toThrow();
    const { id } = await fila.create({ data: segunda });
    await fila.update({ where: { id }, data: { estado: 'EM_EXECUCAO', iniciadoEm: new Date() } });
    await fila.update({ where: { id }, data: { estado: 'INCERTO', concluidoEm: new Date(), recibo: { motivo: 'timeout' } } });
    await expect(fila.update({ where: { id }, data: confirmar })).rejects.toThrow();
    await expect(fila.create({ data: segunda })).rejects.toThrow();
    await expect(fila.create({ data: { ...inicio, etapa: 3, operacao: 'CRIAR_COMPOSTO' } })).rejects.toThrow();
    await expect(fila.deleteMany({ where: { ofertaId: oferta.id } })).rejects.toThrow();
    expect(await fila.count()).toBe(2);
    expect(await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome)).toMatchObject({ ok: true });
    expect(await fila.findFirst({ where: { id } })).toMatchObject({ estado: 'INCERTO' });
  });

  it('gestão Catalog TEST admite uma única oferta ativa por conexão e recusa origem pausada', async () => {
    const { cliente, oferta, ctx, alvo } = await prepararReleitura();
    const item = randomUUID();
    await consultar(alvo, { item, contextoId: randomUUID() }).registrar();
    const outra = await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { itemId: item } });
    const fila = cliente.gestaoCatalogTest;
    const solicitar = (f: typeof oferta) => fila.create({ data: {
      parceiroId: cliente.parceiroId, ofertaId: f.id, conexaoId: f.conexaoId, consultaSha256: f.consultaSha256,
      usuarioId: ctx.sessao.userId, etapa: 1, operacao: 'CRIAR_CATEGORIA', dados: { lote: randomUUID() },
    } });
    const tentativas = await Promise.allSettled([solicitar(oferta), solicitar(outra)]);
    expect(tentativas.filter(t => t.status === 'fulfilled')).toHaveLength(1);
    const ativa = await fila.findFirstOrThrow();
    const restante = ativa.ofertaId === oferta.id ? outra : oferta;
    const where = { id: ativa.id };
    await fila.update({ where, data: { estado: 'EM_EXECUCAO', iniciadoEm: new Date() } });
    await expect(solicitar(restante)).rejects.toThrow();
    await fila.update({ where, data: { estado: 'FALHA', concluidoEm: new Date(), recibo: { motivo: 'recusa' } } });
    expect(await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome)).toMatchObject({ ok: true });
    await expect(solicitar(restante)).rejects.toThrow();
    expect(await fila.count()).toBe(1);
  });

  it('consolida dois cliques de nível 1 e só um worker confirma a leitura oficial sintética', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toBe('SEM_SOLICITACAO');
    const outra = await prepararReleitura();
    expect(await solicitarReleituraOfertaCatalogTest(outra.ctx, oferta.id)).toMatchObject({ ok: false });
    expect(await solicitarReleituraOfertaCatalogTest({ ...ctx, podeEscrever: false }, oferta.id)).toMatchObject({ ok: false });
    expect(await solicitarReleituraOfertaCatalogTest({ ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } }, oferta.id)).toMatchObject({ ok: false });
    const resultados = await Promise.all([solicitarReleituraOfertaCatalogTest(ctx, oferta.id), solicitarReleituraOfertaCatalogTest(ctx, oferta.id)]);
    expect(resultados).toEqual([{ ok: true, estado: 'PENDENTE' }, { ok: true, estado: 'PENDENTE' }]);
    expect(await cliente.releituraCatalogTest.count()).toBe(1);
    expect(await cliente.releituraCatalogTest.findFirst()).toMatchObject({ usuarioId: 'admin-sintetico' });
    const quando = '2026-11-30T12:05:00.000Z', principal = randomUUID();
    const leitura = consultar(alvo, { quando, produtoPrincipal: principal });
    await Promise.all([processarUmaReleituraCatalogTest(alvo.parceiroId, leitura.deps, db),
      processarUmaReleituraCatalogTest(alvo.parceiroId, leitura.deps, db)]);
    expect(leitura.caminhos).toHaveLength(6);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'VENDAVEL', tentativas: 1, concluidoEm: expect.any(Date) });
    await expect(cliente.releituraCatalogTest.deleteMany({ where: { ofertaId: oferta.id } })).rejects.toThrow();
    expect(await cliente.releituraCatalogTest.count({ where: { ofertaId: oferta.id } })).toBe(1);
    expect(await cliente.ofertaCatalogFicha.findFirst()).toMatchObject({ produtoPrincipalIfoodId: principal, observadoEm: new Date(quando) });
  });

  it('preserva a observação e o vínculo quando um item vendável traz erro dentro de um HTTP 200', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    const interno = await produto(cliente, alvo.marcaId, sku);
    expect(await escolherProdutoOferta(cliente, ALCANCE_FLOWFOODS, { lojaId: alvo.lojaId, ofertaId: oferta.id,
      revisaoOferta: oferta.revisaoOferta, revisaoVinculo: oferta.revisaoVinculo, produtoId: interno.id },
      { nome, usuarioId: randomUUID() })).toEqual({ situacao: 'vinculado' });
    const anterior = await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { id: oferta.id } });
    expect(anterior).toMatchObject({ revisaoOferta: 1, revisaoVinculo: 1, produtoId: interno.id,
      fichaId: interno.fichaId, observadoEm: new Date(observadoEm), vendavel: true });

    const leitura = consultar(alvo, { quando: '2026-11-30T12:05:00.000Z', preco: 29, erroNosVendaveis: true });
    expect(await solicitarReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ ok: true, estado: 'PENDENTE' });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, leitura.deps, db);
    expect(leitura.caminhos.at(-1)).toBe('/catalog/v2.0/merchants/' + alvo.merchant + '/catalogs/grupo/sellableItems');
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'INCONCLUSIVA', tentativas: 1 });
    expect(await cliente.ofertaCatalogFicha.findMany()).toEqual([anterior]);
  });

  it('mantém leitura incompleta e recusa de acesso distintas de uma observação de indisponibilidade', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    for (const falha of [{ statusUltimo: 429 }, { statusUltimo: 503 }, { noUltimo: async () => { throw new Error('timeout'); } }]) {
      await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
      await processarUmaReleituraCatalogTest(alvo.parceiroId, consultar(alvo, falha).deps, db);
      expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'FALHA' });
      expect(await cliente.ofertaCatalogFicha.findFirst()).toMatchObject({ vendavel: true });
    }
    await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
    await processarUmaReleituraCatalogTest(alvo.parceiroId, consultar(alvo, { respostaIncompleta: true }).deps, db);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'INCONCLUSIVA' });
    expect(await cliente.ofertaCatalogFicha.findFirst()).toMatchObject({ vendavel: true });
    await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
    const indisponivel = consultar(alvo, { quando: '2026-12-01T12:00:00.000Z', naListagem: false });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, indisponivel.deps, db);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'INDISPONIVEL' });
    expect(await cliente.ofertaCatalogFicha.findFirst()).toMatchObject({ vendavel: false });
    await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
    const revogada = consultar(alvo, { noUltimo: async () => { await mudarModulo(cliente, alvo.vinculoId, 'pausar', nome); } });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, revogada.deps, db);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toBeNull();
    expect(await cliente.releituraCatalogTest.findFirst({ orderBy: { solicitadoEm: 'desc' } })).toMatchObject({ estado: 'FALHA' });
    expect(await cliente.ofertaCatalogFicha.findFirst()).toMatchObject({ vendavel: false });
  });

  it('a substituição de contexto cria uma oferta atual e informa o alcance do recibo na histórica', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
    const contextoId = randomUUID();
    const leitura = consultar(alvo, { quando: '2026-12-02T12:00:00.000Z', contextoId });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, leitura.deps, db);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'INCONCLUSIVA', motivo: expect.stringContaining('substituiu') });
    expect(await cliente.ofertaCatalogFicha.findFirst({ where: { id: oferta.id } })).toMatchObject({ atual: false });
    const corrente = await cliente.ofertaCatalogFicha.findFirstOrThrow({ where: { atual: true } });
    expect(corrente).toMatchObject({ itemContextoId: contextoId, vendavel: true });
    expect(await lerReleituraOfertaCatalogTest(ctx, corrente.id)).toBe('SEM_SOLICITACAO');
    expect(await solicitarReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ ok: false });
  });

  it('recupera posse expirada, impede gravação tardia e encerra após três interrupções', async () => {
    const { alvo, oferta, ctx, cliente } = await prepararReleitura();
    await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
    const tarefa = await cliente.releituraCatalogTest.findFirstOrThrow();
    const expirar = async () => {
      await cliente.releituraCatalogTest.update({ where: { id: tarefa.id }, data: { expiraEm: new Date(1) } });
    };
    const obsoleta = consultar(alvo, { quando: '2026-12-02T12:00:00.000Z', produtoPrincipal: randomUUID(), noUltimo: expirar });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, obsoleta.deps, db);
    expect(await cliente.releituraCatalogTest.findFirst()).toMatchObject({ estado: 'EM_EXECUCAO', tentativas: 1 });
    expect(await cliente.ofertaCatalogFicha.findFirst()).toMatchObject({ produtoPrincipalIfoodId: null });
    const nova = consultar(alvo, { quando: '2026-12-02T12:05:00.000Z' });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, nova.deps, db);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'VENDAVEL', tentativas: 2 });
    await solicitarReleituraOfertaCatalogTest(ctx, oferta.id);
    const ultima = await cliente.releituraCatalogTest.findFirstOrThrow({ where: { estado: 'PENDENTE' } });
    await cliente.releituraCatalogTest.update({ where: { id: ultima.id },
      data: { estado: 'EM_EXECUCAO', posse: randomUUID(), tentativas: 3, expiraEm: new Date(1) } });
    await processarUmaReleituraCatalogTest(alvo.parceiroId, nova.deps, db);
    expect(await lerReleituraOfertaCatalogTest(ctx, oferta.id)).toMatchObject({ estado: 'FALHA', tentativas: 3 });
    expect(nova.caminhos).toHaveLength(6);
  });

  it('compara o produto principal, o item e o contexto com linhas persistidas, sem consultar Orders nem criar vínculos', async () => {
    const parceiroTeste = await parceiro(), alvo = await origem(parceiroTeste), principal = randomUUID();
    const pedido = await importarPedido(parceiroTeste, alvo, [principal, itemId, principal, itemContexto]);
    const leitura = consultar(alvo, { produtoPrincipal: principal });
    const recibo = await leitura.compararPedido(pedido.toUpperCase());
    expect(recibo).toMatchObject({ codigo: 0, situacao: 'comparacao-concluida', revisaoPedido: 1, linhasDoPedido: 4,
      linhasComProdutoPrincipal: 2, linhasComItem: 1, linhasComContexto: 1, conferenciaSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(leitura.caminhos).toHaveLength(6);
    expect(leitura.caminhos.some(c => c.startsWith('/order/'))).toBe(false);
    for (const privado of [pedido, alvo.merchant, alvo.conexaoId, principal, itemId, itemContexto, 'Prato', sku]) {
      expect(JSON.stringify(recibo)).not.toContain(privado);
    }
    expect(await parceiroTeste.ofertaCatalogFicha.count()).toBe(0);
    expect(await parceiroTeste.pedidoVendaItem.count()).toBe(4);
    expect(await consultar(alvo, { produtoPrincipal: randomUUID() }).compararPedido(pedido)).toMatchObject({ codigo: 0, linhasComProdutoPrincipal: 0 });
    expect(await consultar(alvo).compararPedido(pedido)).toMatchObject({ codigo: 1, motivo: 'produto-principal-indisponivel',
      linhasComProdutoPrincipal: null, linhasComItem: 1, linhasComContexto: 1 });
  });

  it('preserva ausência e isolamento por origem, e rejeita número de exibição e argumento duplicado', async () => {
    const parceiroTeste = await parceiro(), alvo = await origem(parceiroTeste), outra = await origem(parceiroTeste);
    const principal = randomUUID(), vazio = await importarPedido(parceiroTeste, alvo, []);
    const leitura = consultar(alvo, { produtoPrincipal: principal });
    expect(await leitura.compararPedido('4321')).toEqual({ codigo: 2, motivo: 'argumentos-invalidos' });
    expect(await leitura.compararPedido(vazio, ['--pedido', vazio])).toEqual({ codigo: 2, motivo: 'argumentos-invalidos' });
    expect(leitura.caminhos).toHaveLength(0);
    expect(await leitura.compararPedido(vazio)).toMatchObject({ codigo: 1, motivo: 'pedido-sem-linhas', linhasDoPedido: 0,
      linhasComProdutoPrincipal: null, linhasComContexto: null, linhasComItem: null });
    for (const origemErrada of [outra, await origem(await parceiro())]) {
      expect(await consultar(origemErrada).compararPedido(vazio)).toEqual({ codigo: 1, motivo: 'pedido-indisponivel' });
    }
    const revogada = consultar(alvo, { noUltimo: async () => { await mudarModulo(parceiroTeste, alvo.vinculoId, 'pausar', nome); } });
    expect(await revogada.compararPedido(vazio)).toEqual({ codigo: 2, motivo: 'origem-indisponivel' });
  });

  it('a captura explícita registra disponibilidade e reexecução, com um recibo sem identificadores privados', async () => {
    const a = await parceiro(), alvo = await origem(a);
    const previa = await consultar(alvo).executar();
    if (!('consultaSha256' in previa)) throw new Error('A prévia sintética esperada ficou indisponível.');
    expect(await a.ofertaCatalogFicha.count()).toBe(0);
    const primeira = await consultar(alvo).registrar();
    expect(primeira).toEqual({ ...proveniencia, codigo: 0, situacao: 'registrada', vendabilidade: 'confirmada' });
    expect(primeira).toHaveProperty('consultaSha256', previa.consultaSha256);
    expect(await consultar(alvo).registrar()).toMatchObject({ codigo: 0, situacao: 'repetida' });
    const depois = '2026-11-29T12:05:00.000Z';
    expect(await consultar(alvo, { statusUltimo: 503, quando: depois }).registrar()).toEqual({ codigo: 1, motivo: 'leitura-inconclusiva' });
    expect(await consultar(alvo, { naListagem: false, quando: depois }).registrar()).toMatchObject({
      codigo: 0, situacao: 'registrada', vendabilidade: 'nao-confirmada', observadoEm: depois,
    });
    expect(await consultar(alvo).registrar()).toMatchObject({ codigo: 1, situacao: 'anterior' });
  });

  it('revisa o principal da leitura oficial, preservando a identidade e o vínculo manual da oferta', async () => {
    const a = await parceiro(), alvo = await origem(a);
    expect(await consultar(alvo).registrar()).toMatchObject({ situacao: 'registrada' });
    const oferta = await a.ofertaCatalogFicha.findFirstOrThrow();
    const hashLegado = createHash('sha256').update(JSON.stringify([
      'grupo', 'cat', sku, null, 'AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'presente', 25,
    ])).digest('hex');
    expect(oferta).toMatchObject({ produtoPrincipalIfoodId: null, revisaoOferta: 1, conteudoSha256: hashLegado });

    const interno = await produto(a, alvo.marcaId, sku);
    expect(await escolherProdutoOferta(a, ALCANCE_FLOWFOODS, { lojaId: alvo.lojaId, ofertaId: oferta.id,
      revisaoOferta: 1, revisaoVinculo: 0, produtoId: interno.id }, { nome, usuarioId: randomUUID() })).toEqual({ situacao: 'vinculado' });
    const estado = () => a.ofertaCatalogFicha.findUniqueOrThrow({ where: { id: oferta.id } });
    const principal = randomUUID(), substituto = randomUUID();
    const t1 = '2026-11-29T12:05:00.000Z', t2 = '2026-11-29T12:10:00.000Z', t3 = '2026-11-29T12:15:00.000Z';
    expect(await consultar(alvo, { quando: t1, produtoPrincipal: principal }).registrar()).toMatchObject({ situacao: 'registrada' });
    expect(await consultar(alvo, { quando: t1, produtoPrincipal: principal }).registrar()).toMatchObject({ situacao: 'repetida' });
    const primeira = await estado();
    expect(primeira).toMatchObject({ produtoPrincipalIfoodId: principal, revisaoOferta: 2 });
    expect(primeira.conteudoSha256).not.toBe(hashLegado);
    expect(await consultar(alvo, { quando: t2, produtoPrincipal: substituto }).registrar()).toMatchObject({ situacao: 'registrada' });
    expect(await consultar(alvo, { quando: t3, statusUltimo: 503 }).registrar()).toEqual({ codigo: 1, motivo: 'leitura-inconclusiva' });
    const segunda = await estado();
    expect(segunda).toMatchObject({ produtoPrincipalIfoodId: substituto, revisaoOferta: 3, observadoEm: new Date(t2) });
    expect(segunda.conteudoSha256).not.toBe(primeira.conteudoSha256);

    expect(await consultar(alvo, { quando: t3 }).registrar()).toMatchObject({ situacao: 'registrada' });
    expect(await consultar(alvo, { quando: t3 }).registrar()).toMatchObject({ situacao: 'repetida' });
    expect(await consultar(alvo, { quando: t2, produtoPrincipal: substituto }).registrar()).toMatchObject({ situacao: 'anterior' });
    expect(await estado()).toMatchObject({ produtoPrincipalIfoodId: null, produtoId: interno.id, fichaId: interno.fichaId,
      revisaoOferta: 4, revisaoVinculo: 1, observadoEm: new Date(t3), identidade: oferta.identidade,
      consultaSha256: oferta.consultaSha256, conteudoSha256: hashLegado });
    expect(await a.ofertaCatalogFicha.count()).toBe(1);
  });

  it('identifica a oferta sem nome pelo principal confirmado e respeita a leitura mais recente', async () => {
    const cliente = await parceiro(), alvo = await origem(cliente);
    const produtoPrincipal = randomUUID();
    const ler = () => cliente.ofertaCatalogFicha.findFirstOrThrow();
    const inicial = { produtoPrincipal, nomePrincipal: null };
    await consultar(alvo, inicial).registrar();
    const legado = await ler();
    expect(legado).toMatchObject({ nome: null, nomeProdutoPrincipalIfood: null, produtoPrincipalIfoodId: produtoPrincipal });
    const comNome = { produtoPrincipal, nomePrincipal: '  Produto no catálogo  ', quando: '2026-11-29T12:01:00.000Z' };
    expect(await consultar(alvo, comNome).registrar()).toMatchObject({ situacao: 'registrada' });
    expect(await consultar(alvo, comNome).registrar()).toMatchObject({ situacao: 'repetida' });
    expect(await ler()).toMatchObject({ id: legado.id, nome: null, nomeProdutoPrincipalIfood: 'Produto no catálogo',
      codigoExterno: sku, produtoId: null, revisaoOferta: 2 });

    const comNomeItem = { ...comNome, nomeItem: 'Nome do item', quando: '2026-11-29T12:02:00.000Z' };
    await consultar(alvo, comNomeItem).registrar();
    expect(await ler()).toMatchObject({ nome: 'Nome do item', nomeProdutoPrincipalIfood: null, revisaoOferta: 3 });
    expect(await consultar(alvo, { ...comNomeItem, nomePrincipal: 'Outro nome', quando: '2026-11-29T12:03:00.000Z' }).registrar())
      .toMatchObject({ situacao: 'repetida' });

    await consultar(alvo, { ...inicial, quando: '2026-11-29T12:04:00.000Z' }).registrar();
    expect(await ler()).toMatchObject({ nome: null, nomeProdutoPrincipalIfood: null, revisaoOferta: 4, conteudoSha256: legado.conteudoSha256 });
  });

  it('compara o preço do vínculo escolhido mesmo quando outro produto tem o código do catálogo', async () => {
    const a = await parceiro(), alvo = await origem(a);
    expect(await consultar(alvo).registrar()).toMatchObject({ situacao: 'registrada' });
    const oferta = await a.ofertaCatalogFicha.findFirstOrThrow();
    await produto(a, alvo.marcaId, sku, { manual: 2500 });
    const escolhido = await produto(a, null, 'CODIGO-INTERNO', { manual: 2400 });
    expect(await escolherProdutoOferta(a, ALCANCE_FLOWFOODS, { lojaId: oferta.lojaId, ofertaId: oferta.id,
      produtoId: escolhido.id, revisaoOferta: oferta.revisaoOferta, revisaoVinculo: oferta.revisaoVinculo },
      { nome, usuarioId: randomUUID() })).toEqual({ situacao: 'vinculado' });
    expect(await consultar(alvo).executar()).toMatchObject({ situacao: 'vinculo-registrado', candidatos: 1, preco: 'divergente' });
    expect(await consultar(alvo, { codigo: null }).executar()).toMatchObject({ situacao: 'vinculo-registrado', candidatos: null, preco: 'divergente' });
    await a.produtoVenda.update({ where: { id: escolhido.id }, data: { ativo: false } });
    expect(await consultar(alvo).executar()).toMatchObject({ situacao: 'vinculo-a-revisar', candidatos: 1, preco: 'nao-comparado' });
  });

  it('correlaciona o recibo com a consulta oficial mesmo sem base e diferencia duas ofertas da mesma loja', async () => {
    const a = await parceiro(), alvo = await origem(a);
    const conferencia = await consultar(alvo).conferencia();
    if (conferencia.codigo !== 0) throw new Error('Conferência sintética incompleta.');
    const hash = conferencia.evidencia.consultaSha256;
    expect(await consultar(alvo).executar()).toMatchObject({ observadoEm, consultaSha256: hash, produtosElegiveis: 0 });
    const outra = await consultar(alvo, { item: randomUUID() }).executar();
    expect(outra).toMatchObject({ ...proveniencia, produtosElegiveis: 0 });
    expect(outra).not.toHaveProperty('consultaSha256', hash);
  });

  it('considera o produto da casa criado na ficha e explicita o mesmo código em uma variante da marca', async () => {
    const a = await parceiro(), alvo = await origem(a), neutra = await origem(a, false);
    const insumo = await cadastrarInsumoDeTeste(a, { nome: 'Ingrediente', tipo: 'INGREDIENTE', unidade: 'UN', escala: 'base', conteudo: '1', preco: '3' });
    if (!insumo.ok) throw new Error('Insumo de teste inválido.');
    const ficha = await cadastrarFicha(a, { nome: 'Prato de teste', tipo: 'PRATO', rendimento: '1',
      itens: [{ insumoId: insumo.id, quantidade: '1', unidade: 'un' }] }, { tipo: 'manter' }, nome);
    if (!ficha.ok) throw new Error('Ficha de teste inválida.');
    const inicial = (await custoPorCanal(a, (await obterFicha(a, ficha.id))!))!;
    expect(await salvarPrecos(a, ficha.id, { impressao: inicial.impressaoDosPrecos,
      custos: inicial.impressaoDosCustos, precos: { IFOOD: '25,00' } }, nome)).toMatchObject({ ok: true });
    const casa = await a.produtoVenda.findFirstOrThrow({ where: { fichaId: ficha.id, marcaId: null } });
    expect(await consultar(alvo).executar()).toMatchObject({ situacao: 'sem-candidato', produtosElegiveis: 1 });
    await a.produtoVenda.update({ where: { id: casa.id }, data: { codigoExterno: sku } });
    expect(await consultar(alvo).executar()).toMatchObject({ situacao: 'candidato-unico-sem-vinculo', porMarca: { daMarca: 0, semMarca: 1 }, preco: 'igual' });
    await produto(a, alvo.marcaId, sku);
    expect(await consultar(alvo).executar()).toMatchObject({ situacao: 'ambigua', candidatos: 2, porMarca: { daMarca: 1, semMarca: 1 }, preco: 'nao-comparado' });
    expect(await consultar(neutra).executar()).toMatchObject({ situacao: 'candidato-unico-sem-vinculo', candidatos: 1, porMarca: { daMarca: 0, semMarca: 1 } });
  });

  it('mostra preço manual, ausência de base e ambiguidade sem gravar vínculo', async () => {
    const a = await parceiro(), alvo = await origem(a, false);
    const p = await produto(a, null, sku);
    expect(await consultar(alvo).executar()).toEqual({ ...proveniencia, codigo: 0, situacao: 'candidato-unico-sem-vinculo', candidatos: 1, porMarca: { daMarca: 0, semMarca: 1 }, produtosElegiveis: 1, preco: 'sem-preco-manual-ifood' });
    await a.produtoCanal.create({ data: { parceiroId: a.parceiroId, produtoId: p.id, canal: 'IFOOD', ativo: true, precoManualCentavos: 0 } });
    expect(await consultar(alvo, { preco: 0 }).executar()).toMatchObject({ preco: 'igual' });
    expect(await consultar(alvo, { preco: 0.01 }).executar()).toMatchObject({ preco: 'divergente' });
    expect(await consultar(alvo, { preco: null }).executar()).toMatchObject({ preco: 'sem-preco-no-catalogo' });
    expect(await consultar(alvo, { preco: 0.001 }).executar()).toMatchObject({ preco: 'preco-sem-base-em-centavos' });
    await produto(a, null, sku);
    const diagnostico = await consultar(alvo).executar();
    expect(diagnostico).toEqual({ ...proveniencia, codigo: 0, situacao: 'ambigua', candidatos: 2, porMarca: { daMarca: 0, semMarca: 2 }, produtosElegiveis: 2, preco: 'nao-comparado' });
    for (const privado of [alvo.merchant, a.parceiroId, appId, sku, itemId, itemContexto, p.id, p.fichaId]) {
      expect(JSON.stringify(diagnostico)).not.toContain(privado);
    }
  });

  it.each([{ naListagem: false }, { statusItem: 'UNAVAILABLE' as const }])('preserva a vendabilidade inconclusiva depois da leitura íntegra com %j', async opcoes => {
    const a = await parceiro(), alvo = await origem(a);
    await produto(a, alvo.marcaId, sku, { manual: 2500 });
    const leitura = consultar(alvo, opcoes);
    expect(await leitura.executar()).toEqual({ codigo: 1, motivo: 'vendabilidade-nao-confirmada' });
    expect(leitura.caminhos).toHaveLength(6);
  });

  it('encerra a leitura parcial e recusa a revogação entre o GET e a consulta de fichas', async () => {
    const a = await parceiro(), alvo = await origem(a);
    expect(await consultar(alvo, { statusUltimo: 503 }).executar()).toEqual({ codigo: 1, motivo: 'leitura-inconclusiva' });
    const revogada = consultar(alvo, { noUltimo: async () => {
      expect(await mudarModulo(a, alvo.vinculoId, 'pausar', nome)).toMatchObject({ ok: true });
    } });
    expect(await revogada.executar()).toEqual({ codigo: 2, motivo: 'origem-indisponivel' });
    expect(revogada.caminhos).toHaveLength(6);
  });
});
