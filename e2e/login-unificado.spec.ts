/**
 * Login unificado (porta única `/entrar`, referência visual v3): parceiros e administração no mesmo formulário, em cada
 * largura do portão (celular, tablet e desktop), contra o build e o banco local descartável. Contas sintéticas criadas
 * aqui e apagadas no fim; nenhuma conta da massa P-05 entra (o limite de tentativas dela fica intacto).
 *
 * - a tela: marca, "Parceiros · Administração", campos com rótulo, "Esqueceu a senha?", "Manter conectado", suporte, sem
 *   rolagem lateral;
 * - quem decide o destino é a conta conferida no servidor; o retorno só escolhe a página dentro do ambiente dela;
 * - contas de mesmo e-mail continuam separadas: as duas sessões só quando as duas senhas conferem, e então a escolha;
 * - "manter conectado" decide só a vida do cookie do ERP; a administração fecha com o navegador mesmo com a caixa marcada
 *   (decisão de 10/12/2026); Sair encerra as duas sessões do aparelho;
 * - se o banco não confirmar que desligou as notificações no Sair, a tela de entrar diz o que fazer (decisão 549), sem
 *   rolagem lateral.
 */

import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { hash } from 'bcryptjs';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';

const db = new PrismaClient();
const senha = `unificado ${randomUUID()}`;
const id = randomUUID().slice(0, 8);
const email = (n: string) => `e2e.unificado.${n}.${id}@teste.flow`;
const parceiros: string[] = [];
const contas = { parceiro: email('parceiro'), admin: email('admin'), ambos: email('ambos'), dois: email('dois') };

test.beforeAll(async ({ baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Use o ERP e o banco locais.');
  }
  const senhaHash = await hash(senha, 8);
  for (const nome of ['Porta Única Norte', 'Porta Única Sul']) {
    const p = await db.parceiroFlow.create({ data: { slug: `porta-unica-${nome.split(' ').pop()!.toLowerCase()}-${id}`, nome, status: 'ATIVO' } });
    parceiros.push(p.id);
  }
  const pessoa = async (e: string, ids: string[]) => {
    const u = await db.usuarioErp.create({ data: { email: e, nome: 'Pessoa sintética', senhaHash, senhaDefinidaEm: new Date() } });
    for (const parceiroId of ids) await db.acessoParceiro.create({ data: { usuarioId: u.id, parceiroId, perfilBase: 'DONO', redeInteira: true, lojaIds: [] } });
  };
  await pessoa(contas.parceiro, [parceiros[0]]);
  await pessoa(contas.ambos, [parceiros[0]]);
  await pessoa(contas.dois, parceiros);
  for (const e of [contas.admin, contas.ambos]) await db.user.create({ data: { email: e, senhaHash, role: 'ADMIN' } });
});

test.afterAll(async () => {
  const emails = Object.values(contas);
  await db.sessaoErp.deleteMany({ where: { usuario: { email: { in: emails } } } });
  await db.acessoParceiro.deleteMany({ where: { usuario: { email: { in: emails } } } });
  await db.usuarioErp.deleteMany({ where: { email: { in: emails } } });
  await db.tentativaEntradaErp.deleteMany({ where: { email: { in: emails } } });
  await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE dados->>'email' = ANY($1)`, emails);
  await db.user.deleteMany({ where: { email: { in: emails } } });
  await limparParceiros(db, await perfilDoBanco(db), parceiros);
  await db.$disconnect();
});

const caminho = (page: Page) => {
  const u = new URL(page.url());
  return `${u.pathname}${u.search}`;
};
const cookie = async (c: BrowserContext, nome: string) => (await c.cookies()).find((k) => k.name === nome);

async function entrar(page: Page, conta: string, opcoes: { senha?: string; manter?: boolean } = {}) {
  await page.getByLabel('E-mail').fill(conta);
  await page.getByLabel('Senha', { exact: true }).fill(opcoes.senha ?? senha);
  if (opcoes.manter) await page.getByLabel('Manter conectado').check();
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

test('a tela da referência: marca, campos com rótulo, senha esquecida, manter conectado e suporte, sem rolagem lateral', async ({ page }) => {
  await page.goto('/entrar');
  await expect(page.getByRole('img', { name: 'FlowFoods · Barney OS' })).toBeVisible();
  await expect(page.getByText('Parceiros · Administração')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Acesse sua conta' })).toBeVisible();
  await expect(page.getByText('Entre com seu e-mail e senha.')).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveAttribute('placeholder', 'seu@email.com');
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Mostrar senha' }).click();
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'text');
  await expect(page.getByLabel('Manter conectado')).not.toBeChecked();
  await expect(page.getByRole('link', { name: /Fale com a FlowFoods/ })).toHaveAttribute('href', /^https:\/\/wa\.me\//);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'sem rolagem lateral').toBe(true);
  // "Esqueceu a senha?" abre a troca assistida no próprio cartão (sem rota nova de senha).
  await expect(page.getByRole('heading', { name: 'Esqueci minha senha' })).toBeHidden();
  await page.getByRole('link', { name: 'Esqueceu a senha?' }).click();
  await expect(page.getByRole('heading', { name: 'Esqueci minha senha' })).toBeVisible();
  await expect(page).toHaveURL(/\/entrar#esqueci-a-senha$/);
});

test('parceiro: link direto volta à página pedida, "manter conectado" persiste e a administração não abre', async ({ page, context }) => {
  await page.goto('/erp/insumos?busca=sal');
  expect(caminho(page)).toBe('/entrar?retorno=%2Ferp%2Finsumos%3Fbusca%3Dsal');
  await entrar(page, contas.parceiro, { manter: true });
  await page.waitForURL('**/erp/insumos?busca=sal');
  const erp = await cookie(context, 'ff_erp');
  expect(erp?.httpOnly).toBe(true);
  expect(((erp?.expires ?? 0) - Date.now() / 1000) / 86400).toBeGreaterThan(6.9);
  expect(await cookie(context, 'next-auth.session-token')).toBeUndefined();
  await page.goto('/rodolfo');
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/entrar');
});

test('administração: entra pela porta única e o endereço antigo continua; mesmo com "manter", cookie de sessão do navegador', async ({ page, context }) => {
  await page.goto('/rodolfo/login?callbackUrl=%2Frodolfo%2Fleads');
  expect(caminho(page)).toBe('/entrar?retorno=%2Frodolfo%2Fleads');
  await entrar(page, contas.admin, { manter: true });
  await page.waitForURL('**/rodolfo/leads');
  expect((await cookie(context, 'next-auth.session-token'))?.expires).toBe(-1);
  // O endereço do next-auth que regravaria o cookie com 7 dias está fechado; o cookie segue de sessão.
  expect((await page.request.get('/api/auth/session')).status()).toBe(404);
  expect((await cookie(context, 'next-auth.session-token'))?.expires).toBe(-1);
  expect(await cookie(context, 'ff_erp')).toBeUndefined();
  // Aparelho compartilhado: a tela de entrar não leva quem chega à administração aberta; o /rodolfo continua aberto.
  await page.goto('/entrar');
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
  await page.goto('/rodolfo/leads');
  expect(new URL(page.url()).pathname).toBe('/rodolfo/leads');
  // Sem conta do ERP aberta, o /erp leva à porta única com o formulário (e não de volta ao /rodolfo).
  await page.goto('/erp');
  expect(caminho(page)).toBe('/entrar?retorno=%2Ferp');
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
});

test('mesmo e-mail nos dois ambientes: escolha depois de entrar, "manter" só no ERP, e Sair encerra as duas sessões', async ({ page, context }) => {
  await page.goto('/entrar');
  await entrar(page, contas.ambos, { manter: true });
  await page.waitForURL('**/entrar/escolher');
  // Aparelho compartilhado: o ERP fica os 7 dias pedidos; a administração sai quando o navegador fecha.
  expect((((await cookie(context, 'ff_erp'))?.expires ?? 0) - Date.now() / 1000) / 86400).toBeGreaterThan(6.9);
  expect((await cookie(context, 'next-auth.session-token'))?.expires).toBe(-1);
  await expect(page.getByRole('heading', { name: 'Onde você vai trabalhar?' })).toBeVisible();
  await page.getByRole('link', { name: /Administração FlowFoods/ }).click();
  await page.waitForURL((u) => u.pathname === '/rodolfo');
  await page.goto('/erp');
  expect(new URL(page.url()).pathname).toBe('/erp');
  await page.goto('/entrar/escolher');
  await page.getByRole('button', { name: 'Sair' }).click();
  await page.waitForURL('**/entrar?saiu=1');
  await expect(page.getByRole('status')).toHaveText('Você saiu. Até a próxima.');
  expect(await cookie(context, 'ff_erp')).toBeUndefined();
  expect(await cookie(context, 'next-auth.session-token')).toBeUndefined();
});

test('Sair sem confirmação do banco para as notificações: o aviso diz o que fazer, inteiro e sem rolagem lateral', async ({ page }) => {
  await page.goto('/entrar?saiu=avisos');
  const aviso = page.getByRole('status');
  await expect(aviso).toHaveText(
    'Você saiu, mas as notificações deste aparelho podem não ter sido desligadas. Se ele for compartilhado, bloqueie as notificações deste site no navegador.',
  );
  await expect(aviso).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'sem rolagem lateral').toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'Acesse sua conta' })).toBeVisible();
});

test('dois parceiros: erro anunciado, depois escolha do parceiro levando o retorno', async ({ page }) => {
  await page.goto('/erp/fichas');
  await entrar(page, contas.dois, { senha: 'senha errada de propósito' });
  const erro = page.locator('#entrar-erro');
  await expect(erro).toHaveText('E-mail ou senha incorretos.');
  await expect(erro).toHaveAttribute('role', 'alert');
  await expect(page.getByLabel('E-mail')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('E-mail')).toHaveValue(contas.dois);
  await entrar(page, contas.dois);
  await page.waitForURL('**/entrar/escolher?retorno=%2Ferp%2Ffichas');
  await expect(page.getByRole('heading', { name: 'Com qual parceiro vai trabalhar?' })).toBeVisible();
  await page.getByRole('button', { name: /Porta Única Sul/ }).click();
  await page.waitForURL((u) => u.pathname === '/erp/fichas');
});
