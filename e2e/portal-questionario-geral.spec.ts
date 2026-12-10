import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

async function cadastrarComModeloGeral(painel: Page, nome: string, baseURL: string) {
  await painel.goto('/rodolfo/portal');
  const questionario = painel.getByLabel('Questionário', { exact: true });
  await expect(questionario).toHaveValue('geral-v1');
  await expect(questionario.locator('option:checked')).toContainText('Diagnóstico inicial FlowFoods');

  const confirmarMarca = painel.getByRole('checkbox', { name: /confirmo que este cliente/i });
  await expect(confirmarMarca).toHaveCount(0);
  await questionario.selectOption('valentins');
  await expect(confirmarMarca).toBeVisible();
  await expect(confirmarMarca).not.toBeChecked();
  expect(await confirmarMarca.evaluate(el => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
  await questionario.selectOption('geral-v1');
  await expect(confirmarMarca).toHaveCount(0);

  await painel.getByLabel('Nome do cliente', { exact: true }).fill(nome);
  await painel.getByRole('button', { name: 'Cadastrar e gerar o link' }).click();
  await expect(painel.getByRole('heading', { level: 1, name: nome, exact: true })).toBeVisible();
  await expect(painel.getByRole('button', { name: 'Copiar link' })).toBeVisible();
  const codigo = painel.locator('code').filter({ hasText: /\/portal\/[a-f0-9]{32}$/ });
  const link = new URL(await codigo.innerText());
  expect(link.origin).toBe(new URL(baseURL).origin);
  return { link: link.href, detalhes: painel.url() };
}

test('o cliente recebe o diagnóstico geral por link próprio e a resposta aparece no cadastro correto', async ({ page, browser, baseURL, isMobile, hasTouch }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some(
    destino => !['localhost', '127.0.0.1'].includes(new URL(destino).hostname),
  )) throw new Error('Use o ERP e o banco locais para a prova do Portal.');

  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  const lote = randomUUID().slice(0, 8);
  const nomes = [`Restaurante Alfa ${lote}`, `Restaurante Beta ${lote}`];
  const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
  try {
    await entrarNoBarney(page, usuario);
    const alfa = await cadastrarComModeloGeral(page, nomes[0], baseURL);
    const beta = await cadastrarComModeloGeral(page, nomes[1], baseURL);
    expect(alfa.link).not.toBe(beta.link);

    const cliente = await contexto.newPage();
    await cliente.goto(alfa.link);
    await expect(cliente.getByRole('heading', { level: 1, name: nomes[0], exact: true })).toBeVisible();
    await expect(cliente.locator('body')).not.toContainText(/valentin/i);
    const pergunta = cliente.getByPlaceholder('Sua resposta', { exact: true }).first();
    const resposta = 'Queremos reduzir o tempo de preparo nos finais de semana.';
    const salvo = cliente.waitForResponse(r => r.url().endsWith('/salvar') && r.request().method() === 'POST');
    await pergunta.fill(resposta);
    expect((await salvo).ok()).toBe(true);

    await cliente.goto(beta.link);
    await expect(cliente.getByRole('heading', { level: 1, name: nomes[1], exact: true })).toBeVisible();
    await expect(pergunta).toHaveValue('');
    await cliente.goto(alfa.link);
    await expect(pergunta).toHaveValue(resposta);

    await page.goto(alfa.detalhes);
    await expect(page.getByText(resposta, { exact: true })).toBeVisible();
    await page.goto(beta.detalhes);
    await expect(page.getByText(resposta, { exact: true })).toHaveCount(0);
  } finally {
    await contexto.close();
    await db.portalCliente.deleteMany({ where: { nome: { in: nomes } } });
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});
