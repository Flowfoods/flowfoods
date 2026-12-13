/** Decisão 551 · botão Filtro em Rede e Equipe (histórico de alterações e equipe). Somente massa local. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, sessaoDe } from './apoio';

const filtro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });
});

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
  const alvos = await p.locator('select:visible').all();
  if (await limpar(p).count()) alvos.push(limpar(p));
  for (const alvo of [botao, aplicar(p), ...alvos]) {
    const caixa = await alvo.boundingBox();
    expect(caixa?.height ?? 0, 'altura de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return p;
}

test.describe('Dono da rede', () => {
  test.use({ storageState: sessaoDe('dono') });

  test('histórico de alterações: o tipo de registro vai pelo pop-up, Escape descarta e Limpar volta a Tudo', async ({ page }) => {
    await abrir(page, '/erp/historico');
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
    const p = await abrirFiltros(page);
    await expect(limpar(p)).toHaveCount(0);
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.searchParams.get('entidade') === 'Loja');
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    await abrirFiltros(page);
    await p.locator('select[name="entidade"]').selectOption('Marca');
    const antes = page.url();
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(filtro(page)).toBeFocused();
    expect(page.url()).toBe(antes);
    await abrirFiltros(page);
    await expect(p.locator('select[name="entidade"]')).toHaveValue('Loja');
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.has('entidade'));
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
  });

  test('equipe: o setor do link abre escolhido e Limpar volta a todos os setores', async ({ page }) => {
    await abrir(page, '/erp/equipe?setor=COZINHA');
    await expect(page.getByText('Setor: Cozinha', { exact: true })).toBeVisible();
    const p = await abrirFiltros(page);
    await expect(p.locator('select[name="setor"]')).toHaveValue('COZINHA');
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.has('setor'));
  });
});
