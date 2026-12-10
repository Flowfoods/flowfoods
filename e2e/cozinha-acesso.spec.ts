import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

test('Barney confirma o acesso à cozinha somente para o parceiro exibido', async ({ page, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('A prova exige o banco e o ERP locais.');
  }
  const db = new PrismaClient();
  const id = randomUUID();
  const email = `cozinha-${id}@example.invalid`;
  const senha = randomUUID();
  const parceiro = { nome: 'Parceiro da prova de acesso', slug: `prova-cozinha-${id}` };
  const rota = `/rodolfo/erp/${parceiro.slug}/pedidos-na-cozinha`;
  const modulo = 'pedidos-na-cozinha';
  try {
    const [alvo, vizinho] = await db.$transaction([
      db.parceiroFlow.create({ data: { ...parceiro, status: 'ATIVO' } }),
      db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-beta' } }),
      db.user.create({ data: { email, senhaHash: await hash(senha, 8) } }),
    ]);
    const acessoDoVizinho = () => db.liberacaoDeModulo.findUnique({
      where: { parceiroId_modulo: { parceiroId: vizinho.id, modulo } },
    });
    const antes = await acessoDoVizinho();
    const historico = () => db.historicoAlteracao.findMany({
      where: { parceiroId: alvo.id, entidade: 'LiberacaoDeModulo' }, orderBy: { ocorridoEm: 'asc' }, select: { acao: true },
    });

    await page.goto(rota);
    // Login unificado: sem sessão, o /rodolfo leva à porta única com a página pedida, e volta a ela depois de entrar.
    await expect(page).toHaveURL(url => url.pathname === '/entrar' && url.searchParams.get('callbackUrl') === rota);
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname + url.search === rota, { timeout: 12_000 });
    await page.goto(rota);
    const liberar = page.getByRole('button', { name: 'Liberar consulta', exact: true });
    const bloquear = page.getByRole('button', { name: 'Bloquear consulta', exact: true });
    const dialogo = page.getByRole('dialog');

    await liberar.click();
    await expect(dialogo).toHaveAccessibleName('Liberar consulta da cozinha?');
    await expect(dialogo).toContainText(parceiro.nome);
    await expect(dialogo.getByRole('heading')).toBeFocused();
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(liberar).toBeFocused();
    await liberar.click();
    await page.keyboard.press('Escape');
    await expect(liberar).toBeFocused();
    expect(await historico()).toEqual([]);

    await liberar.click();
    await dialogo.getByRole('button', { name: 'Confirmar liberação' }).click();
    await expect(page.getByText('Consulta da cozinha liberada.', { exact: true })).toBeVisible();
    await expect(bloquear).toBeFocused();
    await page.reload();
    await bloquear.click();
    await expect(dialogo).toHaveAccessibleName('Bloquear consulta da cozinha?');
    await expect(dialogo).toContainText(parceiro.nome);
    await dialogo.getByRole('button', { name: 'Confirmar bloqueio' }).click();
    await expect(page.getByText('Consulta da cozinha bloqueada.', { exact: true })).toBeVisible();
    await expect(liberar).toBeFocused();
    await page.reload();
    await expect(liberar).toBeVisible();
    expect(await historico()).toEqual([{ acao: 'LIBEROU' }, { acao: 'BLOQUEOU' }]);
    expect(await acessoDoVizinho()).toEqual(antes);
  } finally {
    const criado = await db.parceiroFlow.findUnique({ where: { slug: parceiro.slug } });
    if (criado) {
      await db.$transaction([
        db.historicoAlteracao.deleteMany({ where: { parceiroId: criado.id, entidade: 'LiberacaoDeModulo' } }),
        db.liberacaoDeModulo.deleteMany({ where: { parceiroId: criado.id, modulo } }),
        db.parceiroFlow.delete({ where: { id: criado.id } }),
      ]);
    }
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
