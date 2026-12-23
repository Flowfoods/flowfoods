import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { hash } from 'bcryptjs';
import { doParceiro } from '@/lib/erp/tenant';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import type { DependenciasLeituraOferta } from '@/lib/integracoes/ifood/consultar-oferta-ficha-test';
import { gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import { registrarObservacaoOfertaFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import { gravarPedidoVendaIfood } from '@/lib/integracoes/ifood/pedido-venda';
import { processarUmaReleituraCatalogTest } from '@/lib/integracoes/ifood/worker-releitura-catalog-test';
import { processarUmaReleituraStatusMerchantTest } from '@/lib/integracoes/ifood/worker-releitura-status-merchant-test';
import { processarUmaRodadaJanelaEventsTest } from '@/lib/integracoes/ifood/worker-janela-events-test';
import { processarUmaImportacaoJanelaTest } from '@/lib/integracoes/ifood/worker-importacao-janela-test';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';
import { abrir, dados, fecharAjudaQuandoAbrir } from './apoio';

const rota = '/erp/fichas/ofertas-ifood';
const produtoNome = 'Produto da cozinha';
const fichaNome = 'Ficha do prato';
const ofertaNome = 'Oferta observada na loja';
const rotuloDoPrincipal = 'Produto principal no iFood · Prato do catálogo';

async function entrar(page: Page, email: string, senha: string, barney = false) {
  await page.goto(barney ? '/rodolfo/login' : '/entrar');
  await page.locator(barney ? '#email' : 'input[name="email"]').fill(email);
  await page.locator(barney ? '#senha' : 'input[name="senha"]').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  // Destino exato: cada senha abre só o próprio ambiente, sem passar pela escolha de quem tem os dois.
  const destino = barney ? '/rodolfo' : '/erp';
  await expect(page).toHaveURL(url => url.pathname === destino, { timeout: 12_000 });
}

test('oferta da loja exige escolha explícita, confere alterações concorrentes e preserva histórico no ERP e Barney', async ({ page, browser, baseURL }) => {
  await fecharAjudaQuandoAbrir(page);
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Use o ERP e o banco locais.');
  }
  const db = new PrismaClient();
  const id = randomUUID(), email = `catalogo-${id}@example.invalid`, senha = randomUUID();
  const slug = `prova-catalogo-${id}`, senhaHash = await hash(senha, 8);
  // Login unificado: mesmo e-mail com a mesma senha abre ERP e administração juntos. A administração tem senha própria para
  // a prova manter as sessões separadas: a do ERP não alcança o Barney.
  const senhaDaAdministracao = randomUUID();
  const criarOrigem = async (parceiroId: string, appId: string, nome: string) => {
    const tx = doParceiro(parceiroId, db);
    const loja = await tx.loja.create({ data: { parceiroId, nome, slug: randomUUID() } });
    const merchantId = randomUUID();
    const conexao = await ligarConexao(tx, { lojaId: loja.id, provedor: 'IFOOD', ambiente: 'TEST',
      idExterno: merchantId, nomeExterno: nome }, { nome: 'Prova de Fichas' });
    if (!conexao.ok) throw new Error('A origem sintética da loja não foi aceita.');
    await tx.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: conexao.id, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: 'Prova de Fichas' } });
    return { lojaId: loja.id, conexaoId: conexao.id, merchantId, appId, marcaId: null, marcaAtiva: true, ambiente: 'TEST' as const };
  };
  const { isMobile, hasTouch } = test.info().project.use;
  const barney = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
  try {
    const parceiro = await db.parceiroFlow.create({ data: { nome: 'Homologação de fichas', slug, status: 'ATIVO', homologacaoDeIntegracao: true } });
    const parceiroId = parceiro.id;
    const cliente = doParceiro(parceiroId, db);
    const app = await db.integracaoApp.upsert({
      where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'TEST', clientId: '7ed4d170-9ebc-4b8a-b98c-abec0ecf41ab' } },
      update: {}, create: { provedor: 'IFOOD', ambiente: 'TEST', clientId: '7ed4d170-9ebc-4b8a-b98c-abec0ecf41ab', nome: 'App sintético de Fichas',
        nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT'], categoria: 'TEST', criadoPorNome: 'Prova de Fichas' },
    });
    const alvo = await criarOrigem(parceiroId, app.id, 'Loja da oferta');
    const outra = await criarOrigem(parceiroId, app.id, 'Loja vizinha');
    const usuario = await db.usuarioErp.create({ data: { email, nome: 'Pessoa de Fichas', senhaHash, senhaDefinidaEm: new Date() } });
    const acesso = await db.acessoParceiro.create({ data: { parceiroId, usuarioId: usuario.id, perfilBase: 'OPERADOR',
      permissoesExtras: ['fichas.ver', 'fichas.editar'], redeInteira: false, lojaIds: [alvo.lojaId] } });
    const administrador = await db.user.create({ data: { email, senhaHash: await hash(senhaDaAdministracao, 8) } });
    await entrar(page, email, senha);
    await abrir(page, '/erp/fichas');
    await page.getByRole('link', { name: 'Ofertas do iFood' }).click();
    await expect(page.getByText('Nenhuma oferta observada nesta loja.')).toBeVisible();
    const itemId = randomUUID(), primeiroContexto = randomUUID();
    let instante = Date.now();
    const observar = async (itemContextoId: string, codigoExterno: string) => {
      const consultaSha256 = createHash('sha256').update(JSON.stringify([app.id, alvo.merchantId, 'menu', itemId, 'DEFAULT'])).digest('hex');
      const leitura = await registrarObservacaoOfertaFicha(cliente, alvo, { ambiente: 'TEST', appId: app.id, merchantId: alvo.merchantId,
        catalogoId: 'menu', grupoId: 'grupo', contexto: 'DEFAULT', itemId, itemContextoId, categoriaId: 'pratos', nome: ofertaNome,
        codigoExterno, statusCatalogo: 'AVAILABLE', statusCategoria: 'AVAILABLE', statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE',
        listagem: 'presente', preco: null, consultaSha256, observadoEm: new Date(++instante).toISOString() });
      if (leitura.situacao !== 'registrada') throw new Error(`Leitura sintética recusada: ${leitura.situacao}`);
      return leitura.ofertaId;
    };
    const ofertaId = await observar(primeiroContexto, 'SKU-1');
    await page.reload();
    await page.getByRole('link', { name: new RegExp(ofertaNome) }).click();
    await expect(page.getByText('Sem vínculo', { exact: true })).toBeVisible();
    await expect(page.getByText(/nenhum produto interno com ficha de prato/i)).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Produto interno e ficha' })).toHaveCount(0);
    const detalhe = page.url();
    await expect(page.getByRole('heading', { name: 'Releitura do catálogo TEST' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Disponibilidade da loja TEST' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Consultar disponibilidade no iFood TEST' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Recepção de pedidos TEST' })).toHaveCount(0);
    const conferencia = page.getByRole('heading', { name: 'Conferência com pedido da cozinha' });
    await expect(conferencia).toHaveCount(0);
    const ficha = await cliente.fichaTecnica.create({ data: { parceiroId, nome: fichaNome, tipo: 'PRATO', rendimentoMilesimos: 1000, unidadeRendimento: 'UN' } });
    const produto = await cliente.produtoVenda.create({ data: { parceiroId, fichaId: ficha.id, nome: produtoNome, codigoExterno: 'SKU-1' } });
    await page.reload();
    const escolha = page.getByRole('combobox', { name: 'Produto interno e ficha' });
    await expect(escolha).toHaveValue('');
    await escolha.selectOption(produto.id);
    const vincular = page.getByRole('button', { name: 'Vincular produto' });
    await vincular.click();
    const dialogo = page.getByRole('dialog', { name: 'Vincular a este produto?' });
    await expect(dialogo).toContainText(ofertaNome);
    await expect(dialogo).toContainText(produtoNome);
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(vincular).toBeFocused();
    await expect(page.getByText('Nenhuma alteração de vínculo registrada.')).toBeVisible();
    await vincular.click();
    expect(await observar(primeiroContexto, 'SKU-2')).toBe(ofertaId);
    await dialogo.getByRole('button', { name: 'Confirmar vínculo' }).click();
    await expect(page.getByText(/a oferta ou o vínculo mudou/i)).toBeVisible();
    await expect(page.getByText('Sem vínculo', { exact: true })).toBeVisible();
    await escolha.selectOption(produto.id);
    await vincular.click();
    await dialogo.getByRole('button', { name: 'Confirmar vínculo' }).click();
    await expect(page.getByText('Vínculo salvo.', { exact: true })).toBeVisible();
    await expect(page.getByText(`Sem vínculo → ${produtoNome}`)).toBeVisible();
    await db.acessoParceiro.update({ where: { id: acesso.id }, data: { permissoesExtras: ['fichas.ver'], permissoesRemovidas: ['fichas.editar', 'precos.ver'] } });
    await page.reload();
    await expect(page.getByRole('link', { name: `${produtoNome} · ${fichaNome}` })).toBeVisible();
    await expect(page.getByRole('button', { name: /alterar vínculo|remover vínculo/i })).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('R$');
    for (const loja of [outra.lojaId, dados().beta.loja.id]) {
      await page.goto(`${rota}?${new URLSearchParams({ loja, oferta: ofertaId })}`);
      await expect(page.getByText(ofertaNome, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Ofertas do iFood' })).toHaveCount(0);
    }
    const admin = await barney.newPage();
    await fecharAjudaQuandoAbrir(admin);
    await entrar(admin, email, senhaDaAdministracao, true);
    const fichasBarney = `/rodolfo/erp/${slug}/fichas`;
    await admin.goto(fichasBarney);
    await admin.getByRole('link', { name: 'Ofertas do iFood' }).click();
    await admin.getByRole('combobox', { name: 'Loja' }).selectOption(alvo.lojaId);
    await admin.getByRole('button', { name: 'Ver ofertas' }).click();
    await admin.getByRole('link', { name: new RegExp(ofertaNome) }).click();
    await expect(admin.getByRole('heading', { name: ofertaNome, exact: true })).toBeVisible();
    await expect(admin.getByText('Nenhuma releitura solicitada para esta oferta.')).toBeVisible();
    const disponibilidade = admin.locator('#disponibilidade-loja-test');
    const consultarStatus = disponibilidade.getByRole('button', { name: 'Consultar disponibilidade no iFood TEST' });
    await expect(disponibilidade.getByText('Nenhuma consulta de disponibilidade solicitada para esta loja.')).toBeVisible();
    await admin.getByRole('button', { name: 'Reler oferta no iFood TEST' }).click();
    await expect(admin.getByText('Aguardando leitura pelo worker.')).toBeVisible();
    await expect(admin.getByText('Solicitação · horário de Brasília')).toBeVisible();
    await admin.reload();
    await expect(admin.getByRole('button', { name: 'Reler oferta no iFood TEST' })).toHaveCount(0);
    await expect(admin.getByRole('button', { name: 'Atualizar andamento' })).toBeVisible();
    await db.liberacaoDeModulo.create({ data: { parceiroId, modulo: 'pedidos-na-cozinha', liberado: true, mudadoPorNome: 'Prova de Fichas' } });
    await admin.reload();
    await expect(admin.getByText('Nenhum pedido recebido para esta origem.')).toBeVisible();
    const pedidoId = randomUUID(), eventoId = randomUUID(), agora = new Date().toISOString();
    const produtoPrincipalId = randomUUID();
    const origemPedido = { lojaId: alvo.lojaId, conexaoId: alvo.conexaoId, appId: alvo.appId,
      merchantId: alvo.merchantId, ambiente: alvo.ambiente };
    const evento = { id: eventoId, orderId: pedidoId, merchantId: alvo.merchantId, code: 'PLC', fullCode: 'PLACED', createdAt: agora };
    await gravarLoteEventsIfood(cliente, origemPedido, { status: 200, dados: [evento] });
    const recebido = await gravarPedidoVendaIfood(cliente, { ...origemPedido, pedidoId, eventoId }, {
      id: pedidoId, merchant: { id: alvo.merchantId }, category: 'FOOD', isTest: true, displayId: '4512',
      orderType: 'DELIVERY', orderTiming: 'IMMEDIATE', createdAt: agora, total: { subTotal: 20, orderAmount: 20 },
      items: [itemId, produtoPrincipalId].map((id, index) => ({ id, index, uniqueId: randomUUID(), name: 'Linha sintética', quantity: 1 })),
    });
    await admin.reload();
    const seletorDePedido = admin.getByRole('combobox', { name: 'Pedido recebido' });
    await expect(seletorDePedido.locator('optgroup[label="Com linha correspondente à oferta"] option')).toHaveAttribute('value', recebido.pedidoId);
    await expect(seletorDePedido.locator(`option[value="${recebido.pedidoId}"]`)).toHaveCount(1);
    await seletorDePedido.selectOption(recebido.pedidoId);
    await admin.getByRole('button', { name: 'Comparar pedido' }).click();
    const comparacao = admin.getByRole('region', { name: 'Resultado da comparação' });
    await expect(comparacao.getByRole('heading', { name: 'Pedido 4512 · revisão 1' })).toBeVisible();
    await expect(comparacao.locator('dd')).toHaveText(['2', '1', '0', 'ID ausente na leitura da oferta']);
    const catalogo = `/catalog/v2.0/merchants/${alvo.merchantId}`;
    const statusMerchant = `/merchant/v1.0/merchants/${alvo.merchantId}/status`;
    const respostas: Record<string, unknown> = {
      '/authentication/v1.0/oauth/token': { accessToken: 'token-sintetico', expiresIn: 3600 },
      [CAMINHO_DAS_LOJAS]: [{ id: alvo.merchantId }],
      '/events/v1.0/events:polling': [evento],
      [statusMerchant]: [
        { operation: 'TAKEOUT', salesChannel: 'MARKETPLACE', available: true, state: 'OK', validations: [] },
        { operation: 'delivery', salesChannel: 'ifood-app', available: false, state: 'ERROR',
          validations: [{ code: 'is-connected', state: 'ERROR', message: { description: 'Detalhe reservado da fixture' } }] },
      ],
      [`${catalogo}/catalogs`]: [{ catalogId: 'menu', groupId: 'grupo', context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 1 }],
      [`${catalogo}/items/${itemId}/flat`]: {
        item: { id: itemId, productId: produtoPrincipalId, categoryId: 'pratos', status: 'AVAILABLE',
          contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: primeiroContexto, externalCode: 'SKU-2', status: 'AVAILABLE' }] },
        products: [{ id: produtoPrincipalId, name: 'Prato do catálogo' }],
      },
      [`${catalogo}/catalogs/menu/categories`]: [{ id: 'pratos', name: 'Pratos', index: 0, status: 'AVAILABLE' }],
      [`${catalogo}/catalogs/grupo/sellableItems`]: [{ itemId: primeiroContexto, categoryId: 'pratos', itemExternalCode: 'SKU-2' }],
    };
    const dependencias: DependenciasLeituraOferta = {
      env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
        INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64), IFOOD_TEST_CLIENT_SECRET: 'fixture-local' },
      buscarApp: async id => id === app.id ? app : null, armazem: armazemEmMemoria(),
      transporte: async pedido => {
        const caminho = new URL(pedido.url).pathname;
        if (caminho === '/events/v1.0/events/acknowledgment') return { status: 202, cabecalhos: {}, corpo: '' };
        expect(Object.hasOwn(respostas, caminho)).toBe(true);
        return { status: 200, cabecalhos: {}, corpo: JSON.stringify(respostas[caminho]) };
      },
    };
    await processarUmaReleituraCatalogTest(parceiroId, dependencias, db);
    await admin.getByRole('button', { name: 'Atualizar andamento' }).click();
    await expect(admin.getByText('Oferta vendável no momento da releitura.', { exact: true })).toBeVisible();
    await expect(admin.getByText('Conclusão · horário de Brasília')).toBeVisible();
    await expect(admin.getByRole('heading', { name: rotuloDoPrincipal })).toBeVisible();
    await expect(comparacao.locator('dd')).toHaveText(['2', '1', '0', '1']);
    await consultarStatus.click();
    await expect(disponibilidade.getByText('Aguardando consulta de disponibilidade.')).toBeVisible();
    await expect(consultarStatus).toHaveCount(0);
    await processarUmaReleituraStatusMerchantTest(parceiroId, dependencias, db);
    await disponibilidade.getByRole('button', { name: 'Atualizar andamento' }).click();
    await expect(disponibilidade.getByText('Loja indisponível para entrega no momento da consulta.')).toBeVisible();
    await expect(disponibilidade.getByText('Concluída em · horário de Brasília')).toBeVisible();
    await expect(disponibilidade.getByText('HTTP 200')).toBeVisible();
    await expect(disponibilidade.getByText('ifood-app', { exact: true })).toBeVisible();
    await expect(disponibilidade.getByText('Erro (ERROR)', { exact: true })).toBeVisible();
    await expect(disponibilidade.getByRole('list', { name: 'Validações do iFood' })).toContainText('Conexão com o iFood (is-connected) · ERROR');
    await expect(disponibilidade).not.toContainText('Detalhe reservado da fixture');
    const janela = admin.locator('#janela-recepcao-test');
    const abrirJanela = janela.getByRole('button', { name: 'Abrir janela de recepção TEST' });
    await expect(abrirJanela).toBeDisabled();
    await janela.getByRole('checkbox', { name: /único receptor/ }).check();
    await abrirJanela.click();
    await expect(janela.getByText('Janela aberta para recepção.')).toBeVisible();
    await expect(abrirJanela).toHaveCount(0);
    await expect(janela.getByText('Eventos novos')).toHaveCount(0);
    await admin.reload();
    await expect(janela.getByText('0 de 10')).toBeVisible();
    await expect(janela.getByRole('button', { name: 'Atualizar andamento' })).toBeVisible();
    const importacoes = janela.getByRole('region', { name: 'Importação de pedidos da janela' });
    await expect(importacoes.getByText('Nenhum recebimento encaminhado à importação nesta janela.')).toBeVisible();
    await processarUmaRodadaJanelaEventsTest(parceiroId, dependencias, db);
    await janela.getByRole('button', { name: 'Atualizar andamento' }).click();
    await expect(janela.getByText('Janela encerrada após receber eventos.')).toBeVisible();
    await expect(importacoes.getByText('Aguardando importação')).toBeVisible();
    await processarUmaImportacaoJanelaTest(parceiroId, {
      ...dependencias, env: { ...dependencias.env, DATABASE_URL: process.env.DATABASE_URL },
    }, db);
    await janela.getByRole('button', { name: 'Atualizar andamento' }).click();
    await expect(importacoes.getByText('Pedido já presente na cozinha')).toBeVisible();
    await expect(importacoes.locator('dd')).toHaveText(['1']);
    await expect(importacoes.getByRole('link', { name: 'Conferir pedidos com esta oferta' })).toHaveAttribute('href', '#conferencia-pedido-cozinha');
    await expect(seletorDePedido.locator(`option[value="${recebido.pedidoId}"]`)).toHaveCount(1);
    await expect(admin.getByText('Oferta vendável no momento da releitura.', { exact: true })).toBeVisible();
    const pedida = new URL(admin.url());
    await page.goto(admin.url());
    // Sem sessão da administração, o /rodolfo leva à porta única com a página pedida.
    await expect(page).toHaveURL(url => url.pathname === '/entrar' && url.searchParams.get('callbackUrl') === pedida.pathname + pedida.search);
    await page.goto(detalhe);
    await expect(conferencia).toHaveCount(0);
    await expect(page.getByRole('heading', { name: rotuloDoPrincipal })).toBeVisible();
    await cliente.produtoVenda.update({ where: { id: produto.id }, data: { ativo: false } });
    await admin.reload();
    await expect(admin.getByText(/o produto vinculado deixou de ser elegível/i)).toBeVisible();
    const remover = admin.getByRole('button', { name: 'Remover vínculo', exact: true });
    const remocao = admin.getByRole('dialog', { name: 'Remover vínculo da oferta?' });
    await remover.click();
    await expect(remocao).toBeVisible();
    await admin.keyboard.press('Escape');
    await expect(remocao).toBeHidden();
    await expect(remover).toBeFocused();
    expect(await cliente.ofertaCatalogFicha.findFirstOrThrow({
      where: { id: ofertaId }, select: { produtoId: true, fichaId: true },
    })).toEqual({ produtoId: produto.id, fichaId: ficha.id });
    await remover.click();
    await remocao.getByRole('button', { name: 'Confirmar remoção' }).click();
    await expect(admin.getByText('Vínculo removido.', { exact: true })).toBeVisible();
    await page.goto(detalhe);
    await expect(page.getByText(`${produtoNome} → Sem vínculo`)).toBeVisible();
    await expect(page.getByText('Sem vínculo', { exact: true })).toBeVisible();
    expect(await cliente.historicoAlteracao.findMany({ where: { entidade: 'OfertaCatalogFicha', entidadeId: ofertaId },
      orderBy: { ocorridoEm: 'asc' }, select: { acao: true, depois: true } })).toMatchObject([
      { acao: 'VINCULOU', depois: { autorUsuarioId: usuario.id } }, { acao: 'REMOVEU', depois: { autorUsuarioId: administrador.id } },
    ]);
    instante = Date.now();
    expect(await observar(randomUUID(), 'SKU-3')).not.toBe(ofertaId);
    await admin.getByRole('button', { name: 'Reler oferta no iFood TEST' }).click();
    await expect(admin.getByText(/a releitura exige uma oferta atual e autorizada/i)).toBeVisible();
    expect(await cliente.releituraCatalogTest.count({ where: { ofertaId } })).toBe(1);
    await admin.reload();
    await expect(admin.getByText('Oferta vendável no momento da releitura.', { exact: true })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Reler oferta no iFood TEST' })).toHaveCount(0);
    await expect(consultarStatus).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Histórica · substituída no catálogo')).toBeVisible();
    await expect(page.getByText('Confirmada', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Voltar às ofertas da loja' }).click();
    await expect(page.getByRole('link', { name: /Oferta histórica/ })).toContainText(rotuloDoPrincipal);
  } finally {
    await barney.close();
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
