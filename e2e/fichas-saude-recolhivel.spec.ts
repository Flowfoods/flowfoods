/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo): na lista de fichas, a saúde abre fechada numa linha;
 * abre ao tocar e o aparelho lembra a escolha da pessoa. Outra pessoa no MESMO aparelho (mesma memória do navegador,
 * outra sessão) começa fechada: aparelho compartilhado não reaproveita a escolha de quem usou antes.
 */

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { abrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

const saudeDa = (page: Page) => page.locator('details', { has: page.getByRole('heading', { name: 'Saúde do cardápio' }) });

/** O card "Como funciona esta tela" abre sozinho na primeira visita e, no celular, cobre a linha: a pessoa o fecha. */
const fecharAjudaQuandoAbrir = (page: Page) =>
  page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });

test('a saúde abre ao tocar, o aparelho lembra a escolha e outra pessoa no mesmo aparelho começa fechada', async ({ page, browser, baseURL }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/fichas');
  const saude = saudeDa(page);
  await expect(saude).toHaveCount(1);
  await expect(saude).not.toHaveAttribute('open');
  await expect(saude.locator('summary')).toContainText(/prontos? para decidir o preço/);
  await expect(saude.getByText('Pratos prontos para decidir o preço', { exact: true })).toBeHidden();

  await saude.locator('summary').click();
  await expect(saude).toHaveAttribute('open', '');
  await expect(saude.getByText('Pratos prontos para decidir o preço', { exact: true })).toBeVisible();
  await expect(saude.getByText('Ocultar detalhes')).toBeVisible();

  await page.reload();
  await expect(saudeDa(page)).toHaveAttribute('open', '');

  // Mesmo aparelho (a memória do navegador do dono), outra pessoa (sessão do gerente): começa fechada.
  const memoria = (await page.context().storageState()).origins;
  const gerente = JSON.parse(readFileSync(sessaoDe('gerente'), 'utf8')) as { cookies: [] };
  const outro = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: { cookies: gerente.cookies, origins: memoria } });
  const outraPagina = await outro.newPage();
  await abrir(outraPagina, '/erp/fichas');
  await expect(saudeDa(outraPagina)).toHaveCount(1);
  await outraPagina.waitForLoadState('networkidle');
  await expect(saudeDa(outraPagina)).not.toHaveAttribute('open');
  await outro.close();

  // Fechar também fica lembrado.
  await saudeDa(page).locator('summary').click();
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(saudeDa(page)).not.toHaveAttribute('open');
});
