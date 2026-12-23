import { createHash, randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { solicitarJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import type { DependenciasMerchantTest } from '@/lib/integracoes/ifood/merchant-worker-test';
import { registrarObservacaoOfertaFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import { processarUmComandoCozinhaTest } from '@/lib/integracoes/ifood/worker-comando-cozinha-test';
import { processarUmaImportacaoJanelaTest } from '@/lib/integracoes/ifood/worker-importacao-janela-test';
import { processarUmaRodadaJanelaEventsTest } from '@/lib/integracoes/ifood/worker-janela-events-test';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';

test('Barney confirma o acesso à cozinha somente para o parceiro exibido', async ({ page, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('A prova exige o banco e o ERP locais.');
  }
  const db = new PrismaClient();
  const id = randomUUID();
  const email = `cozinha-${id}@example.invalid`;
  const senha = randomUUID();
  const parceiro = { nome: 'Parceiro da prova de acesso', slug: `prova-cozinha-${id}` };
  const rota = `/rodolfo/erp/${parceiro.slug}/pedidos-na-cozinha`;
  const modulo = 'pedidos-na-cozinha';
  try {
    const [alvo, vizinho] = await db.$transaction([
      db.parceiroFlow.create({ data: { ...parceiro, status: 'ATIVO' } }),
      db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-beta' } }),
      db.user.create({ data: { email, senhaHash: await hash(senha, 8) } }),
    ]);
    const acessoDoVizinho = () => db.liberacaoDeModulo.findUnique({
      where: { parceiroId_modulo: { parceiroId: vizinho.id, modulo } },
    });
    const antes = await acessoDoVizinho();
    const historico = () => db.historicoAlteracao.findMany({
      where: { parceiroId: alvo.id, entidade: 'LiberacaoDeModulo' }, orderBy: { ocorridoEm: 'asc' }, select: { acao: true },
    });

    await page.goto(rota);
    // Login unificado: sem sessão, o /rodolfo leva à porta única com a página pedida, e volta a ela depois de entrar.
    await expect(page).toHaveURL(url => url.pathname === '/entrar' && url.searchParams.get('callbackUrl') === rota);
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname + url.search === rota, { timeout: 12_000 });
    await page.goto(rota);
    const liberar = page.getByRole('button', { name: 'Liberar consulta', exact: true });
    const bloquear = page.getByRole('button', { name: 'Bloquear consulta', exact: true });
    const dialogo = page.getByRole('dialog');

    await liberar.click();
    await expect(dialogo).toHaveAccessibleName('Liberar consulta da cozinha?');
    await expect(dialogo).toContainText(parceiro.nome);
    await expect(dialogo.getByRole('heading')).toBeFocused();
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(liberar).toBeFocused();
    await liberar.click();
    await page.keyboard.press('Escape');
    await expect(liberar).toBeFocused();
    expect(await historico()).toEqual([]);

    await liberar.click();
    await dialogo.getByRole('button', { name: 'Confirmar liberação' }).click();
    await expect(page.getByText('Consulta da cozinha liberada.', { exact: true })).toBeVisible();
    await expect(bloquear).toBeFocused();
    await page.reload();
    await bloquear.click();
    await expect(dialogo).toHaveAccessibleName('Bloquear consulta da cozinha?');
    await expect(dialogo).toContainText(parceiro.nome);
    await dialogo.getByRole('button', { name: 'Confirmar bloqueio' }).click();
    await expect(page.getByText('Consulta da cozinha bloqueada.', { exact: true })).toBeVisible();
    await expect(liberar).toBeFocused();
    await page.reload();
    await expect(liberar).toBeVisible();
    expect(await historico()).toEqual([{ acao: 'LIBEROU' }, { acao: 'BLOQUEOU' }]);
    expect(await acessoDoVizinho()).toEqual(antes);
  } finally {
    const criado = await db.parceiroFlow.findUnique({ where: { slug: parceiro.slug } });
    if (criado) {
      await db.$transaction([
        db.historicoAlteracao.deleteMany({ where: { parceiroId: criado.id, entidade: 'LiberacaoDeModulo' } }),
        db.liberacaoDeModulo.deleteMany({ where: { parceiroId: criado.id, modulo } }),
        db.parceiroFlow.delete({ where: { id: criado.id } }),
      ]);
    }
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});

test('somente Barney comanda o pedido TEST e cada etapa espera o evento do iFood', async ({ page, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('A prova exige o banco e o ERP locais.');
  }
  const db = new PrismaClient();
  const slug = `cozinha-test-${randomUUID()}`, email = `${slug}@example.invalid`;
  const senhaAdmin = randomUUID(), senhaParceiro = randomUUID();
  const nome = 'Cozinha da prova';
  const entrar = async (senha: string, destino: string) => {
    await page.goto('/entrar');
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === destino, { timeout: 12_000 });
  };
  try {
    const parceiro = await db.parceiroFlow.create({ data: { nome, slug, status: 'ATIVO', homologacaoDeIntegracao: true } });
    const parceiroId = parceiro.id, cliente = doParceiro(parceiroId, db);
    const loja = await cliente.loja.create({ data: { parceiroId, nome, slug } });
    const admin = await db.user.create({ data: { email, senhaHash: await hash(senhaAdmin, 8) } });
    const operador = await db.usuarioErp.create({ data: { email, nome, senhaHash: await hash(senhaParceiro, 8), senhaDefinidaEm: new Date() } });
    await db.acessoParceiro.create({ data: { parceiroId, usuarioId: operador.id, perfilBase: 'OPERADOR',
      permissoesExtras: ['kds.ver'], redeInteira: false, lojaIds: [loja.id] } });
    await cliente.liberacaoDeModulo.create({ data: { parceiroId, modulo: 'pedidos-na-cozinha', liberado: true, mudadoPorNome: nome } });

    const clientId = 'ba04e6f5-983e-4fe3-9fdb-361dfebc4e8d';
    const app = await db.integracaoApp.upsert({
      where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'TEST', clientId } },
      update: {}, create: { provedor: 'IFOOD', ambiente: 'TEST', clientId, nome, nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
        modulos: ['MERCHANT'], categoria: 'TEST', criadoPorNome: nome },
    });
    const appId = app.id, merchantId = randomUUID(), itemId = randomUUID();
    const conexao = await ligarConexao(cliente, { lojaId: loja.id, provedor: 'IFOOD', ambiente: 'TEST',
      idExterno: merchantId, nomeExterno: nome }, { nome });
    if (!conexao.ok) throw new Error('Conexão sintética indisponível.');
    const fonte = { lojaId: loja.id, conexaoId: conexao.id, appId, merchantId, ambiente: 'TEST' as const };
    await cliente.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: conexao.id, appId,
      modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome } });
    const oferta = await registrarObservacaoOfertaFicha(cliente, { ...fonte, marcaId: null, marcaAtiva: true }, {
      ambiente: 'TEST', appId, merchantId, catalogoId: 'menu', grupoId: 'grupo', contexto: 'DEFAULT', itemId,
      itemContextoId: randomUUID(), categoriaId: 'pratos', nome, codigoExterno: null, statusCatalogo: 'AVAILABLE',
      statusCategoria: 'AVAILABLE', statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE', listagem: 'presente', preco: 25,
      consultaSha256: createHash('sha256').update(JSON.stringify([appId, merchantId, 'menu', itemId, 'DEFAULT'])).digest('hex'),
      observadoEm: new Date().toISOString(),
    });
    if (oferta.situacao !== 'registrada') throw new Error('Oferta sintética indisponível.');
    expect(await solicitarJanelaEventsTest({ parceiro, cliente, alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null,
      sessao: { userId: admin.id, autorNome: nome } }, oferta.ofertaId, null)).toMatchObject({ ok: true });

    // Só o transporte local conhece este pedido e aceita os comandos. O 202 nunca publica o evento por conta própria.
    const orderId = randomUUID(), caminho = `/order/v1.0/orders/${orderId}`;
    const evento = (code: string, fullCode: string) => ({
      id: randomUUID(), merchantId, orderId, category: 'FOOD', code, fullCode, createdAt: new Date().toISOString(),
    });
    const recebido = evento('PLC', 'PLACED');
    const respostas: Record<string, unknown> = {
      '/authentication/v1.0/oauth/token': { accessToken: 'token-sintetico', expiresIn: 3600 },
      [CAMINHO_DAS_LOJAS]: [{ id: merchantId }],
      [`/merchant/v1.0/merchants/${merchantId}/status`]: [{ operation: 'delivery', salesChannel: 'MARKETPLACE', available: true, state: 'OK', validations: [] }],
      '/events/v1.0/events:polling': [recebido],
      [caminho]: { id: orderId, merchant: { id: merchantId }, category: 'FOOD', isTest: true, displayId: '8512',
        orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', delivery: { deliveredBy: 'MERCHANT' }, createdAt: recebido.createdAt,
        total: { subTotal: 25, orderAmount: 25 }, items: [{ id: itemId, index: 0, uniqueId: randomUUID(), name: 'Prato sintético', quantity: 1 }] },
    };
    const enviados: string[] = [];
    const d: DependenciasMerchantTest = {
      env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64),
        IFOOD_TEST_CLIENT_SECRET: 'fixture-local', DATABASE_URL: process.env.DATABASE_URL },
      armazem: armazemEmMemoria(), buscarApp: async id => id === appId ? app : null,
      transporte: async req => {
        const rota = new URL(req.url).pathname;
        if (rota === '/events/v1.0/events/acknowledgment') return { status: 202, cabecalhos: {}, corpo: '' };
        if (req.metodo === 'POST' && rota.startsWith(caminho + '/')) {
          enviados.push(rota.slice(caminho.length + 1));
          return { status: 202, cabecalhos: {}, corpo: '' };
        }
        expect(Object.hasOwn(respostas, rota)).toBe(true);
        return { status: 200, cabecalhos: {}, corpo: JSON.stringify(respostas[rota]) };
      },
    };
    await processarUmaRodadaJanelaEventsTest(parceiroId, d, db);
    await processarUmaImportacaoJanelaTest(parceiroId, d, db);
    const pedido = await cliente.pedidoVenda.findFirstOrThrow();
    const operacao = page.getByRole('region', { name: 'Operação iFood TEST' });
    await entrar(senhaParceiro, '/erp');
    await page.goto(`/erp/pedidos-na-cozinha?loja=${loja.id}&pedido=${pedido.id}`);
    await expect(page.getByRole('heading', { name: 'Pedido 8512' })).toBeVisible();
    await expect(operacao).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Aceitar pedido' })).toHaveCount(0);
    await page.context().clearCookies();

    await entrar(senhaAdmin, '/rodolfo');
    await page.goto(`/rodolfo/erp/${slug}/pedidos-na-cozinha`);
    await page.getByRole('link', { name: /Pedido 8512.*Conferir aceite/ }).click();
    await expect(operacao).toContainText('Aceite até');
    const dialogo = page.getByRole('dialog');
    const aceitar = operacao.getByRole('button', { name: 'Aceitar pedido' });
    for (const saida of ['Voltar', 'Escape', 'Fechar']) {
      await aceitar.click();
      await expect(dialogo).toContainText('único receptor');
      await expect(dialogo).toContainText('60 minutos');
      if (saida === 'Escape') await page.keyboard.press('Escape');
      else await dialogo.getByRole('button', { name: saida, exact: true }).click();
      await expect(dialogo).toBeHidden();
      await expect(aceitar).toBeFocused();
      expect(await cliente.comandoCozinhaTest.count()).toBe(0);
      expect(enviados).toEqual([]);
    }

    // Só o relógio da página avança. O botão some enquanto a confirmação está aberta.
    await aceitar.click();
    await expect(dialogo).toBeVisible();
    await page.clock.setSystemTime(Date.now() + 60 * 60 * 1000);
    await expect(dialogo.getByRole('button', { name: 'Confirmar no TEST' })).toBeDisabled();
    await dialogo.getByRole('button', { name: 'Voltar' }).click();
    await expect(aceitar).toHaveCount(0);
    await expect(operacao.locator('p').filter({ hasText: 'Prazo de aceite encerrado.' })).toBeFocused();
    expect(await cliente.comandoCozinhaTest.count()).toBe(0);
    expect(enviados).toEqual([]);
    await page.clock.setSystemTime(Date.now());
    await page.reload();
    await expect(aceitar).toBeEnabled();

    const atualizar = operacao.getByRole('button', { name: 'Atualizar', exact: true });
    for (const [nomeDaAcao, rota, code, fullCode] of [
      ['Aceitar pedido', 'confirm', 'CFM', 'CONFIRMED'],
      ['Iniciar preparo', 'startPreparation', 'PRS', 'PREPARATION_STARTED'],
      ['Marcar como pronto', 'readyToPickup', 'RTP', 'READY_TO_PICKUP'],
      ['Despachar pedido', 'dispatch', 'DSP', 'DISPATCHED'],
    ]) {
      await operacao.getByRole('button', { name: nomeDaAcao }).click();
      await expect(dialogo).toContainText('Pedido 8512');
      await dialogo.getByRole('button', { name: 'Confirmar no TEST' }).click();
      await expect(operacao.getByText('Na fila', { exact: true })).toBeVisible();
      await processarUmComandoCozinhaTest(parceiroId, d, db);
      expect(enviados.at(-1)).toBe(rota);
      await atualizar.click();
      await expect(operacao.getByText('Aguardando evento', { exact: true })).toBeVisible();
      await expect(operacao.getByText('Conclusão confirmada pelo iFood.')).toHaveCount(0);
      await gravarLoteEventsIfood(cliente, fonte, { status: 200, dados: [evento(code, fullCode)] });
      await atualizar.click();
      // O iFood permite marcar pronto mesmo sem o evento de início do preparo.
      // A próxima ação pode existir antes da atualização desta revisão.
      await expect(operacao.getByText('Evento confirmado', { exact: true })).toHaveCount(enviados.length);
    }
    expect(enviados).toEqual(['confirm', 'startPreparation', 'readyToPickup', 'dispatch']);
    await expect(page.getByText('Despachado', { exact: true }).first()).toBeVisible();
    await gravarLoteEventsIfood(cliente, fonte, { status: 200, dados: [evento('CON', 'CONCLUDED')] });
    await expect(operacao.getByText('Conclusão confirmada pelo iFood.')).toBeVisible({ timeout: 12_000 });
  } finally {
    const p = await db.parceiroFlow.findUnique({ where: { slug } });
    if (p) {
      const where = { parceiroId: p.id };
      await db.$transaction([db.sessaoErp.deleteMany({ where }), db.acessoParceiro.deleteMany({ where })]);
      await limparParceiros(db, await perfilDoBanco(db), [p.id]);
    }
    await db.usuarioErp.deleteMany({ where: { email } });
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
