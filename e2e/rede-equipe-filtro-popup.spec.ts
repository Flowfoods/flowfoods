/** Decisão 551 · botão Filtro em Rede e Equipe (histórico de alterações e equipe), no ERP e na janela de módulo do Barney. Somente massa local. */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, sessaoDe } from './apoio';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });
});

/** Abre o pop-up pelo botão Filtro de `onde` (a página ou a janela de módulo) e confere foco, largura e alvos de toque. */
async function abrirFiltros(page: Page, onde: Page | Locator = page) {
  const botao = onde.getByRole('button', { name: 'Filtro', exact: true });
  await expect(botao).toHaveCount(1);
  await expect(botao).toHaveAttribute('aria-expanded', 'false');
  await botao.click();
  const p = janela(page);
  await expect(p).toBeVisible();
  await p.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  await expect(aplicar(p)).toBeInViewport();
  expect(
    await p.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth + 1 && [el, ...el.querySelectorAll('form')].every((e) => e.scrollWidth <= e.clientWidth + 1);
    }),
    'pop-up sem rolagem lateral',
  ).toBe(true);
  const alvos = await p.locator('select:visible').all();
  if (await limpar(p).count()) alvos.push(limpar(p));
  for (const alvo of [botao, aplicar(p), p.getByRole('button', { name: 'Fechar', exact: true }), ...alvos]) {
    const caixa = await alvo.boundingBox();
    expect(caixa?.height ?? 0, 'altura de ' + alvo).toBeGreaterThanOrEqual(44);
    expect(caixa?.width ?? 0, 'largura de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return { p, botao };
}

test.describe('Dono da rede', () => {
  test.use({ storageState: sessaoDe('dono') });

  test('histórico de alterações: o tipo de registro vai pelo pop-up, Escape descarta e Limpar volta a Tudo', async ({ page }) => {
    await abrir(page, '/erp/historico');
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
    let { p, botao } = await abrirFiltros(page);
    await expect(limpar(p)).toHaveCount(0);
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.searchParams.get('entidade') === 'Loja');
    await expect(p).toBeHidden();
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    ({ p, botao } = await abrirFiltros(page));
    await p.locator('select[name="entidade"]').selectOption('Marca');
    const antes = page.url();
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    expect(page.url()).toBe(antes);
    ({ p } = await abrirFiltros(page));
    await expect(p.locator('select[name="entidade"]')).toHaveValue('Loja');
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.get('entidade'));
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
  });

  test('equipe: o título recebe o foco ao retirar o último setor sem pessoas associadas', async ({ page }) => {
    const titulo = page.getByRole('heading', { name: 'Pessoas com acesso', exact: true });
    for (const modo of ['limpar', 'aplicar']) {
      await abrir(page, '/erp/equipe?setor=COZINHA');
      const { p, botao } = await abrirFiltros(page);
      if (modo === 'limpar') {
        await limpar(p).press('Enter');
      } else {
        await p.getByLabel('Setor', { exact: true }).selectOption('');
        await aplicar(p).press('Enter');
      }
      await expect(page).toHaveURL((u) => u.pathname === '/erp/equipe' && !u.search);
      await expect(botao).toHaveCount(0);
      await expect(titulo).toBeFocused({ timeout: 2500 });
    }
  });

  test('histórico: voltar fecha a seleção em curso e avançar não reabre o filtro', async ({ page }) => {
    await abrir(page, '/erp/historico');
    const { p, botao } = await abrirFiltros(page);
    await p.getByLabel('Alterações de').selectOption('Loja');
    await aplicar(p).click();
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    await abrirFiltros(page);
    await p.getByLabel('Alterações de').selectOption('Marca');
    await page.goBack();
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    await page.goForward();
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    await expect(p).toBeHidden();
  });

  test('equipe: o setor do link abre escolhido, Escape descarta, Aplicar e Limpar voltam a todos os setores', async ({ page }) => {
    await abrir(page, '/erp/equipe?setor=COZINHA');
    await expect(page.getByText('Setor: Cozinha', { exact: true })).toBeVisible();
    const nome = page.locator('#nova-pessoa input[name="nome"]');
    await nome.fill('Rascunho da equipe');
    let { p, botao } = await abrirFiltros(page);
    const setor = p.locator('select[name="setor"]');
    await expect(setor).toHaveValue('COZINHA');
    await setor.selectOption('');
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    expect(new URL(page.url()).searchParams.get('setor')).toBe('COZINHA');
    ({ p } = await abrirFiltros(page));
    await expect(setor).toHaveValue('COZINHA');
    await aplicar(p).click();
    await expect(p).toBeHidden();
    await expect(nome).toHaveValue('Rascunho da equipe');
    ({ p } = await abrirFiltros(page));
    await setor.selectOption('');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.get('setor'));
    await expect(p).toBeHidden();
    await expect(nome).toHaveValue('Rascunho da equipe');

    await abrir(page, '/erp/equipe?setor=COZINHA');
    ({ p } = await abrirFiltros(page));
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.has('setor'));
  });
});

test('Barney: na janela de módulo, o filtro do Histórico fica na janela e o Escape fecha só o pop-up', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((d) => !['localhost', '127.0.0.1'].includes(new URL(d).hostname))) {
    throw new Error('Use o servidor e o banco locais.');
  }
  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  try {
    await entrarNoBarney(page, usuario);
    // Um link direto de Equipe mantém a navegação em tela inteira. A janela nasce no início do parceiro.
    const modulo = await abrirEquipeNaJanela(page);
    await modulo.getByRole('link', { name: 'Ver o histórico completo', exact: true }).click();
    await expect(modulo).toBeVisible();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/erp/teste-casa-alfa/historico' && u.searchParams.get('entidade') === 'AcessoParceiro');
    await expect(modulo.getByText('Alterações de: Acessos', { exact: true })).toBeVisible();

    let { p, botao } = await abrirFiltros(page, modulo);
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    await expect(modulo).toBeVisible();
    expect(new URL(page.url()).searchParams.get('entidade')).toBe('AcessoParceiro');

    ({ p } = await abrirFiltros(page, modulo));
    await expect(p.locator('select[name="entidade"]')).toHaveValue('AcessoParceiro');
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/erp/teste-casa-alfa/historico' && u.searchParams.get('entidade') === 'Loja');
    await expect(p).toBeHidden();
    await expect(modulo).toBeVisible();
    await expect(modulo.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();

    ({ p } = await abrirFiltros(page, modulo));
    await limpar(p).click();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/erp/teste-casa-alfa/historico' && !u.searchParams.get('entidade'));
    await expect(p).toBeHidden();
    await expect(modulo).toBeVisible();
    await expect(modulo.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
  } finally {
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});

async function abrirEquipeNaJanela(page: Page) {
  await page.goto('/rodolfo/erp/teste-casa-alfa');
  await page.getByRole('link', { name: 'Rede e Equipe', exact: true }).last().click();
  const modulo = page.locator('dialog.ff-janela');
  await expect(modulo).toBeVisible();
  await modulo.getByRole('link', { name: 'Equipe', exact: true }).click();
  await expect(modulo.locator('#nova-pessoa input[name="nome"]')).toBeAttached();
  return modulo;
}

test('Barney: reaplicar o setor fecha só o filtro e a confirmação protege Nova pessoa ao aplicar e limpar', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((d) => !['localhost', '127.0.0.1'].includes(new URL(d).hostname))) {
    throw new Error('Use o servidor e o banco locais.');
  }
  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  const email = randomUUID() + '@example.invalid';
  try {
    const parceiro = await db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-alfa' } });
    const membro = await db.usuarioErp.create({ data: { nome: 'Cozinha de teste', email } });
    await db.acessoParceiro.create({ data: { usuarioId: membro.id, parceiroId: parceiro.id, perfilBase: 'OPERADOR', setores: ['COZINHA'] } });
    await entrarNoBarney(page, usuario);
    const modulo = await abrirEquipeNaJanela(page);
    const nome = modulo.locator('#nova-pessoa input[name="nome"]');
    const continuar = modulo.getByRole('button', { name: 'Continuar editando' });
    let { p } = await abrirFiltros(page, modulo);
    await p.getByLabel('Setor', { exact: true }).selectOption('COZINHA');
    await aplicar(p).click();
    await expect(p).toBeHidden();
    await expect(modulo.getByText('Setor: Cozinha', { exact: true })).toBeVisible();
    await nome.fill('Rascunho da equipe');
    ({ p } = await abrirFiltros(page, modulo));
    await aplicar(p).click();
    await expect(p).toBeHidden();
    await expect(continuar).toHaveCount(0);
    await expect(nome).toHaveValue('Rascunho da equipe');

    for (const modo of ['aplicar', 'limpar']) {
      ({ p } = await abrirFiltros(page, modulo));
      if (modo === 'aplicar') {
        await p.getByLabel('Setor', { exact: true }).selectOption('');
        await aplicar(p).click();
      } else {
        await limpar(p).click();
      }
      await expect(p).toBeHidden();
      await expect(continuar).toBeVisible();
      await expect(continuar).toBeFocused();
      await continuar.click();
      await expect(nome).toHaveValue('Rascunho da equipe');
      await expect(page).toHaveURL((u) => u.searchParams.get('setor') === 'COZINHA');
    }
  } finally {
    const membro = await db.usuarioErp.findUnique({ where: { email } });
    if (membro) {
      await db.acessoParceiro.deleteMany({ where: { usuarioId: membro.id } });
      await db.usuarioErp.delete({ where: { id: membro.id } });
    }
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});
