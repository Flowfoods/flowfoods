import { expect, test } from '@playwright/test';
import { abrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

test('nova ficha permite Pista quente em horas como principal e não exibe a coluna Fator', async ({ page }, info) => {
  if (info.project.name === 'celular') await page.setViewportSize({ width: 375, height: 812 });
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });
  await abrir(page, '/erp/fichas/nova');

  const pista = page.getByRole('switch', { name: 'Pista quente', exact: true });
  const principal = page.getByRole('radio', { name: /Principal.*pista quente/i });
  const prazo = page.getByLabel('Quanto dura em pista quente');
  const unidade = page.getByLabel('Dias ou horas em pista quente');
  await expect(pista).toBeEnabled();
  await expect(pista).not.toBeChecked();
  await expect(principal).toBeDisabled();
  await expect(unidade).toHaveValue('horas');
  await expect(prazo).toHaveValue('');
  await pista.check();
  await expect(principal).toBeChecked();
  await expect(principal).toHaveValue('PISTA_QUENTE');
  await prazo.fill('2');

  // Sair da guarda e voltar deve conservar o que foi digitado, sem enviar a ficha.
  const imediato = page.getByRole('checkbox', { name: /^Consumo imediato/ });
  await imediato.check();
  await expect(prazo).toBeHidden();
  await imediato.uncheck();
  await expect(prazo).toHaveValue('2');
  await expect(unidade).toHaveValue('horas');
  await expect(principal).toBeChecked();

  await expect(page.getByLabel('Quantidade limpa do item 1')).toBeVisible();
  await expect(page.getByText('Fator', { exact: true })).toHaveCount(0);
  const fator = page.locator('input[name="item_fator"]');
  await expect(fator).toHaveAttribute('type', 'hidden');
  await expect(fator).toHaveValue('');
});
