/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo; DECISOES 548): na lista de fichas, a Saúde abre fechada
 * numa linha com pratos prontos e o resumo de cada canal; abre ao tocar e o aparelho lembra a escolha DA PESSOA num cookie
 * que o servidor lê — a página já chega como a pessoa deixou. Outra pessoa no MESMO aparelho (mesmo cookie, outra sessão)
 * começa fechada, e quem abre o parceiro pelo Barney é outra pessoa (outra entrada), mesmo no mesmo aparelho.
 */

import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { abrir, dados, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

const saudeDa = (page: Page) => page.locator('details', { has: page.getByRole('heading', { name: 'Saúde do cardápio' }) });
/** O valor do cookie como o servidor o lê (o Next grava codificado: ":" e "|" viram %3A e %7C). */
const cookieDaSaude = async (contexto: BrowserContext) =>
  decodeURIComponent((await contexto.cookies()).find((c) => c.name === 'ff_saude')?.value ?? '');

/** O que o SERVIDOR entrega, antes de qualquer JavaScript: a Saúde aberta ou fechada como a pessoa deixou. */
async function chegaAberta(page: Page, caminho: string) {
  const html = await (await page.request.get(caminho)).text();
  const detalhes = html.match(/<details[^>]*>(?=(?:(?!<\/details>)[\s\S])*Saúde do cardápio)/)?.[0];
  expect(detalhes, `${caminho}: a Saúde está na resposta do servidor`).toBeTruthy();
  return /\sopen=""/.test(detalhes!);
}

/** O card "Como funciona esta tela" abre sozinho na primeira visita e, no celular, cobre a linha: a pessoa o fecha. */
const fecharAjudaQuandoAbrir = (page: Page) =>
  page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });

test('a saúde chega como a pessoa deixou neste aparelho; outra pessoa no mesmo aparelho começa fechada', async ({ page, browser, baseURL }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/fichas');
  const saude = saudeDa(page);
  await expect(saude).toHaveCount(1);
  await expect(saude).not.toHaveAttribute('open');
  // A linha fechada: pratos prontos e cada canal com as contas das barras (nunca "0 na meta").
  const linha = saude.locator('summary');
  await expect(linha).toContainText(/\d+ de \d+ pratos? prontos? · Loja: /);
  await expect(linha).toContainText('Delivery: ');
  await expect(linha).toContainText('iFood: ');
  await expect(linha).not.toContainText(/(?<![\d.])0 (na meta|acima|sem dados)/);
  await expect(saude.getByText('Pratos prontos para decidir o preço', { exact: true })).toBeHidden();

  await linha.click();
  await expect(saude).toHaveAttribute('open', '');
  await expect(linha).toHaveAttribute('aria-expanded', 'true');
  await expect(saude.getByText('Pratos prontos para decidir o preço', { exact: true })).toBeVisible();
  await expect(saude.getByText('Ocultar detalhes')).toBeVisible();
  // Sinal explícito de que a escolha foi guardada: o cookie do aparelho já tem esta pessoa, e só ela.
  await expect.poll(() => cookieDaSaude(page.context())).toMatch(/^erp:[\w-]+$/);
  const doDono = await cookieDaSaude(page.context());

  // Recarregar: o servidor já entrega aberta (nada de abrir depois de carregar).
  expect(await chegaAberta(page, '/erp/fichas')).toBe(true);
  await page.reload();
  await expect(saudeDa(page)).toHaveAttribute('open', '');

  // Mesmo aparelho (o cookie do dono), outra pessoa (sessão do gerente): começa fechada, já no servidor.
  const outro = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: sessaoDe('gerente') });
  await outro.addCookies((await page.context().cookies()).filter((c) => c.name === 'ff_saude'));
  const outraPagina = await outro.newPage();
  expect(await chegaAberta(outraPagina, '/erp/fichas')).toBe(false);
  await fecharAjudaQuandoAbrir(outraPagina);
  await abrir(outraPagina, '/erp/fichas');
  await expect(saudeDa(outraPagina)).not.toHaveAttribute('open');
  expect(await cookieDaSaude(outro)).toBe(doDono);
  await outro.close();

  // Fechar também fica lembrado: o dono sai do cookie e a página chega fechada.
  await saudeDa(page).locator('summary').click();
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  await expect.poll(() => cookieDaSaude(page.context())).toBe('');
  expect(await chegaAberta(page, '/erp/fichas')).toBe(false);
  await page.reload();
  await expect(saudeDa(page)).not.toHaveAttribute('open');
});

test('pelo Barney, quem abre o parceiro é outra pessoa: a escolha do dono no mesmo aparelho não vale para ela', async ({ browser, baseURL, page }) => {
  const db = new PrismaClient();
  const email = `${randomUUID()}@example.invalid`;
  const senha = randomUUID();
  const { isMobile, hasTouch } = test.info().project.use;
  // Aparelho limpo DE VERDADE: sem isto o contexto herda o `storageState` do dono (test.use) e a entrada na
  // administração encerra a sessão do dono no banco (porta única, aparelho compartilhado), derrubando outros testes.
  const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch, storageState: { cookies: [], origins: [] } });
  try {
    const { parceiro } = await db.loja.findUniqueOrThrow({ where: { id: dados().alfa.lojaPenha.id }, select: { parceiro: { select: { slug: true } } } });
    await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
    const admin = await contexto.newPage();
    await test.step('Entrar na administração', async () => {
      await admin.goto('/rodolfo/login');
      await admin.locator('#email').fill(email);
      await admin.locator('#senha').fill(senha);
      await admin.getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(admin).toHaveURL((url) => url.pathname === '/rodolfo', { timeout: 15_000 });
    });
    // O dono já deixou a Saúde aberta neste aparelho (o cookie é dele: "erp:<id>").
    const { id: donoId } = await db.usuarioErp.findUniqueOrThrow({ where: { email: dados().emails.dono }, select: { id: true } });
    await contexto.addCookies([{ name: 'ff_saude', value: `erp:${donoId}`, url: baseURL! }]);

    const caminho = `/rodolfo/erp/${parceiro.slug}/fichas`;
    expect(await chegaAberta(admin, caminho)).toBe(false);
    await fecharAjudaQuandoAbrir(admin);
    await abrir(admin, caminho);
    const saude = saudeDa(admin);
    await expect(saude).not.toHaveAttribute('open');
    await saude.locator('summary').click();
    await expect(saude).toHaveAttribute('open', '');
    // A administração entra na frente, como outra pessoa; a escolha do dono continua guardada.
    await expect.poll(() => cookieDaSaude(contexto)).toMatch(new RegExp(`^barney:[\\w-]+\\|erp:${donoId}$`));
    expect(await chegaAberta(admin, caminho)).toBe(true);
    // A sessão do dono (outro aparelho) continua viva: o servidor ainda entrega a lista com a Saúde (fechada: neste
    // aparelho do dono ninguém a abriu). Se esta entrada a tivesse encerrado, a resposta seria a tela de entrar.
    expect(await chegaAberta(page, '/erp/fichas')).toBe(false);
  } finally {
    await contexto.close();
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
