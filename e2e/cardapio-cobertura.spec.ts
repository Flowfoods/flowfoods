import { expect, test } from '@playwright/test';
import { abrir, dados, fecharAjudaQuandoAbrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

test('Cardápio · a escolha de rede não afirma cobertura de vendas em Engenharia ou Margem', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/fichas');
  await expect(page.getByText(/Fichas internas da rede · \d+ fichas?/)).toBeVisible();
  const visao = page.getByRole('button', { name: 'Visão: Rede. Trocar' });
  await visao.click();
  const rede = page.getByRole('list', { name: 'Visão' }).getByRole('button', { name: 'Rede', exact: true });
  await expect(rede).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await abrir(page, '/erp/fichas/engenharia');
  const aviso = page.getByRole('note').filter({ hasText: 'C10' });
  const matriz = page.getByRole('img', { name: /sem produtos classificados/ });
  await expect(aviso).toHaveCount(1);
  await expect(aviso).toContainText('iFood');
  await expect(matriz.locator('.eng-quadrante')).toHaveCount(4);
  const detalhes = page.getByRole('button', { name: /^Entender / });
  await expect(detalhes).toHaveCount(4);
  for (const botao of await detalhes.all()) {
    await botao.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(botao).toBeFocused();
  }
  await page.getByRole('link', { name: 'Margem pós-promoção', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Margem pós-promoção', level: 1 })).toBeVisible();
  await expect(aviso).toHaveCount(1);
  await expect(aviso).toContainText('iFood');
  await expect(page.getByText('Aguardando dados do iFood', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Voltar à engenharia' }).click();
  await expect(matriz).toBeVisible();
  const loja = dados().alfa.lojaDelivery.nome;
  const opcoes = page.getByRole('list', { name: 'Visão' });
  await visao.click();
  await opcoes.getByRole('button', { name: loja, exact: true }).click();
  const recorte = page.getByText('Visão selecionada · ' + loja, { exact: false });
  await expect(recorte).toBeVisible();
  await abrir(page, '/erp/fichas/engenharia');
  await expect(recorte).toBeVisible();
  await expect(aviso).toHaveCount(1);
  await page.getByRole('button', { name: 'Visão: ' + loja + '. Trocar' }).click();
  await rede.click();
  await expect(page.getByText(/Visão da rede · Fichas internas da rede/)).toBeVisible();
  await expect(aviso).toHaveCount(1);
});
