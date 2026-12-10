import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test('a prévia da Agência exige nova aprovação só na loja que mudou', async ({ page }) => {
  const externas: string[] = [];
  page.on('request', (r) => {
    if (/^https?:/i.test(r.url())) externas.push(r.url());
  });
  await page.goto(pathToFileURL(resolve('docs/prototipos/agencia-de-marketing.html')).href);
  await expect(page.getByRole('heading', { name: 'Agência de Marketing' })).toBeVisible();
  const jardim = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Loja Jardim' }) });
  const praca = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Loja Praça' }) });

  await jardim.getByRole('button', { name: 'Aprovar versão' }).click();
  await praca.getByRole('button', { name: 'Aprovar versão' }).click();
  await expect(jardim.getByText('Aprovada', { exact: true })).toBeVisible();
  await expect(praca.getByText('Aprovada', { exact: true })).toBeVisible();

  await jardim.getByLabel('Preço (R$)').fill('35,90');
  await expect(jardim.getByRole('button', { name: 'Aprovar versão' })).toBeDisabled();
  await jardim.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(jardim.getByText('Em revisão', { exact: true })).toBeVisible();
  await expect(jardim.getByText('Versão 2', { exact: true })).toBeVisible();
  await expect(jardim.getByRole('listitem').filter({ hasText: 'v1 · Aprovada, sem publicação' })).toHaveCount(1);
  await expect(praca.getByText('Aprovada', { exact: true })).toBeVisible();
  await expect(praca.getByText('Versão 1', { exact: true })).toBeVisible();

  await jardim.getByRole('button', { name: 'Reprovar', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Informe o motivo da reprovação.');
  await expect(jardim.getByText('Em revisão', { exact: true })).toBeVisible();
  await jardim.getByLabel('Motivo da reprovação').fill('Preço não confere com o cardápio de teste.');
  await jardim.getByRole('button', { name: 'Reprovar', exact: true }).click();
  await expect(jardim.getByText('Reprovada', { exact: true })).toBeVisible();
  await expect(jardim.getByRole('button', { name: 'Aprovar versão' })).toBeDisabled();
  expect(externas).toEqual([]);
});
