/** Decisão 551 · botão Filtro no Barney (Leads e Inbox). Somente banco e servidor locais, com um operador fictício. */
import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

const filtro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });

async function abrirFiltros(page: Page) {
  const botao = filtro(page);
  await expect(botao).toHaveCount(1);
  await botao.click();
  const p = janela(page);
  await expect(p).toBeVisible();
  await p.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  await expect(aplicar(p)).toBeInViewport();
  expect(await p.evaluate((el) => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1), 'janela sem rolagem lateral').toBe(true);
  for (const alvo of [botao, aplicar(p), p.locator('select:visible').first()]) {
    expect((await alvo.boundingBox())?.height ?? 0, 'altura de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return p;
}

test('Leads e Inbox: o filtro vai pelo pop-up, a busca fica, Escape descarta e Limpar mantém a busca', async ({ page, baseURL, isMobile }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((d) => !['localhost', '127.0.0.1'].includes(new URL(d).hostname))) {
    throw new Error('Use o servidor e o banco locais.');
  }
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  try {
    await entrarNoBarney(page, usuario);

    await page.goto('/rodolfo/leads?q=zz-nenhum');
    await expect(page.getByText('Situação: Todos', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'página sem rolagem lateral').toBe(true);
    let p = await abrirFiltros(page);
    await expect(limpar(p)).toHaveCount(0);
    await p.locator('select[name="status"]').selectOption('NOVO');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/leads' && u.searchParams.get('status') === 'NOVO' && u.searchParams.get('q') === 'zz-nenhum');
    await expect(page.getByText('Situação: Novos', { exact: true })).toBeVisible();
    p = await abrirFiltros(page);
    await p.locator('select[name="status"]').selectOption('OPT_OUT');
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(filtro(page)).toBeFocused();
    p = await abrirFiltros(page);
    await expect(p.locator('select[name="status"]')).toHaveValue('NOVO');
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.get('status') && u.searchParams.get('q') === 'zz-nenhum');

    await page.goto('/rodolfo/inbox');
    await expect(page.getByText('Intenção: Todas', { exact: true })).toBeVisible();
    p = await abrirFiltros(page);
    await p.locator('select[name="intencao"]').selectOption('SEM');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/inbox' && u.searchParams.get('intencao') === 'SEM');
    await expect(page.getByText('Intenção: Sem classificar', { exact: true })).toBeVisible();
  } finally {
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});
