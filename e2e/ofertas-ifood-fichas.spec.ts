import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { hash } from 'bcryptjs';
import { abrir, dados } from './apoio';

const rota = '/erp/fichas/ofertas-ifood';
const produtoNome = 'Produto da cozinha';
const fichaNome = 'Ficha do prato';
const ofertaNome = 'Oferta observada na loja';

async function entrar(page: Page, email: string, senha: string, barney = false) {
  await page.goto(barney ? '/rodolfo/login' : '/entrar');
  await page.locator(barney ? '#email' : 'input[name="email"]').fill(email);
  await page.locator(barney ? '#senha' : 'input[name="senha"]').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(url => !['/rodolfo/login', '/entrar'].includes(url.pathname));
}

test('oferta da loja exige escolha explícita, confere alterações concorrentes e preserva histórico no ERP e Barney', async ({ page, browser, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Use o ERP e o banco locais.');
  }
  const db = new PrismaClient();
  const id = randomUUID(), email = `catalogo-${id}@example.invalid`, senha = randomUUID();
  const slug = `prova-catalogo-${id}`, senhaHash = await hash(senha, 8);
  const criarOrigem = async (parceiroId: string, appId: string, nome: string) => {
    const loja = await db.loja.create({ data: { parceiroId, nome, slug: randomUUID() } });
    const conexao = await db.integracaoConexao.create({ data: { parceiroId, lojaId: loja.id, provedor: 'IFOOD', ambiente: 'TEST',
      idExterno: randomUUID(), nomeExterno: nome, criadoPorNome: 'Prova de Fichas' } });
    await db.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: conexao.id, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: 'Prova de Fichas' } });
    return { lojaId: loja.id, conexaoId: conexao.id, merchantId: conexao.idExterno };
  };
  const barney = await browser.newContext({ baseURL });
  try {
    const parceiro = await db.parceiroFlow.create({ data: { nome: 'Homologação de fichas', slug, status: 'ATIVO', homologacaoDeIntegracao: true } });
    const parceiroId = parceiro.id;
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
    const administrador = await db.user.create({ data: { email, senhaHash } });
    await entrar(page, email, senha);
    await abrir(page, '/erp/fichas');
    await page.getByRole('link', { name: 'Ofertas do iFood' }).click();
    await expect(page.getByText('Nenhuma oferta observada nesta loja.')).toBeVisible();
    const oferta = await db.ofertaCatalogFicha.create({ data: { parceiroId, ...alvo, appId: app.id, ambiente: 'TEST',
      catalogoId: 'menu', grupoId: 'grupo', contexto: 'DEFAULT', itemId: randomUUID(), itemContextoId: randomUUID(),
      categoriaId: 'pratos', nome: ofertaNome, codigoExterno: 'SKU-1', identidade: '1'.repeat(64), conteudoSha256: '2'.repeat(64),
      consultaSha256: '3'.repeat(64), observadoEm: new Date(), vendavel: true } });
    await page.reload();
    await page.getByRole('link', { name: new RegExp(ofertaNome) }).click();
    await expect(page.getByText('Sem vínculo', { exact: true })).toBeVisible();
    await expect(page.getByText(/nenhum produto interno com ficha de prato/i)).toBeVisible();
    await expect(page.getByRole('combobox')).toHaveCount(0);
    const detalhe = page.url();
    const ficha = await db.fichaTecnica.create({ data: { parceiroId, nome: fichaNome, tipo: 'PRATO', rendimentoMilesimos: 1000, unidadeRendimento: 'UN' } });
    const produto = await db.produtoVenda.create({ data: { parceiroId, fichaId: ficha.id, nome: produtoNome, codigoExterno: 'SKU-1' } });
    await page.reload();
    const escolha = page.getByRole('combobox', { name: 'Produto interno e ficha' });
    await expect(escolha).toHaveValue('');
    await escolha.selectOption(produto.id);
    const vincular = page.getByRole('button', { name: 'Vincular produto' });
    await vincular.click();
    const dialogo = page.getByRole('dialog');
    await expect(dialogo).toContainText(ofertaNome);
    await expect(dialogo).toContainText(produtoNome);
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(vincular).toBeFocused();
    await expect(page.getByText('Nenhuma alteração de vínculo registrada.')).toBeVisible();
    await vincular.click();
    await db.ofertaCatalogFicha.update({ where: { id: oferta.id }, data: { revisaoOferta: { increment: 1 } } });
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
      await page.goto(`${rota}?${new URLSearchParams({ loja, oferta: oferta.id })}`);
      await expect(page.getByText(ofertaNome, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Ofertas do iFood' })).toHaveCount(0);
    }
    const admin = await barney.newPage();
    await entrar(admin, email, senha, true);
    const fichasBarney = `/rodolfo/erp/${slug}/fichas`;
    await admin.goto(fichasBarney);
    await admin.getByRole('link', { name: 'Ofertas do iFood' }).click();
    await admin.getByRole('combobox', { name: 'Loja' }).selectOption(alvo.lojaId);
    await admin.getByRole('button', { name: 'Ver ofertas' }).click();
    await admin.getByRole('link', { name: new RegExp(ofertaNome) }).click();
    await db.produtoVenda.update({ where: { id: produto.id }, data: { ativo: false } });
    await admin.reload();
    await expect(admin.getByText(/o produto vinculado deixou de ser elegível/i)).toBeVisible();
    await admin.getByRole('button', { name: 'Remover vínculo' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Confirmar remoção' }).click();
    await expect(admin.getByText('Vínculo removido.', { exact: true })).toBeVisible();
    await page.goto(detalhe);
    await expect(page.getByText(`${produtoNome} → Sem vínculo`)).toBeVisible();
    await expect(page.getByText('Sem vínculo', { exact: true })).toBeVisible();
    expect(await db.historicoAlteracao.findMany({ where: { parceiroId, entidade: 'OfertaCatalogFicha', entidadeId: oferta.id },
      orderBy: { ocorridoEm: 'asc' }, select: { acao: true, depois: true } })).toMatchObject([
      { acao: 'VINCULOU', depois: { autorUsuarioId: usuario.id } }, { acao: 'REMOVEU', depois: { autorUsuarioId: administrador.id } },
    ]);
    await db.ofertaCatalogFicha.update({ where: { id: oferta.id }, data: { atual: false, revisaoOferta: { increment: 1 } } });
    await page.reload();
    await expect(page.getByText('Histórica · substituída no catálogo')).toBeVisible();
    await expect(page.getByText('Confirmada', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Voltar às ofertas da loja' }).click();
    await expect(page.getByRole('link', { name: new RegExp(ofertaNome) })).toContainText('Oferta histórica');
  } finally {
    await barney.close();
    const p = await db.parceiroFlow.findUnique({ where: { slug } });
    if (p) {
      const where = { parceiroId: p.id };
      await db.$transaction([db.historicoAlteracao.deleteMany({ where }), db.ofertaCatalogFicha.deleteMany({ where }),
        db.produtoVenda.deleteMany({ where }), db.fichaTecnica.deleteMany({ where }), db.integracaoConexaoModulo.deleteMany({ where }),
        db.integracaoConexao.deleteMany({ where }), db.loja.deleteMany({ where }), db.sessaoErp.deleteMany({ where }),
        db.acessoParceiro.deleteMany({ where }), db.parceiroFlow.delete({ where: { id: p.id } })]);
    }
    await db.usuarioErp.deleteMany({ where: { email } });
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
