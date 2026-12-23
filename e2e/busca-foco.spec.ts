import { expect, test } from '@playwright/test';
import { abrir, fecharAjudaQuandoAbrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

test('a busca devolve o foco ao botão ou ao local de onde veio o atalho', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/fichas');
  const lista = page.url();
  const buscar = page.getByRole('button', { name: /^Buscar \(/ });
  const dialogo = page.getByRole('dialog', { name: 'Buscar', exact: true });
  const campo = dialogo.getByRole('combobox');

  await buscar.click();
  await expect(campo).toBeFocused();
  await dialogo.getByRole('button', { name: 'Fechar a busca' }).click();
  await expect(dialogo).toBeHidden();
  await expect(buscar).toBeFocused();

  const filtro = page.getByRole('button', { name: 'Filtro', exact: true });
  await filtro.focus();
  await filtro.press('Control+k');
  await expect(campo).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialogo).toBeHidden();
  await expect(filtro).toBeFocused();
  await expect(page).toHaveURL(lista);
});
