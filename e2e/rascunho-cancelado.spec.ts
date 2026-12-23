import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { VERSAO_DO_CATALOGO } from '@/lib/erp/permissoes';
import { fecharAjudaQuandoAbrir } from './apoio';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

for (const modo of ['tela inteira', 'janela']) {
  test(`Barney em ${modo}: cancelar a confirmação de Salvar perfil mantém a proteção da edição`, async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((url) => !['localhost', '127.0.0.1'].includes(new URL(url).hostname))) {
      throw new Error('Use o servidor e o banco locais.');
    }
    const db = new PrismaClient();
    const operador = await prepararOperador(db);
    const perfilId = randomUUID();
    const usuarioId = randomUUID();
    const original = `Consulta ${perfilId.slice(0, 8)}`;
    const editado = `${original} em revisão`;
    const base = '/rodolfo/erp/teste-casa-alfa';
    try {
      const { id: parceiroId } = await db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-alfa' } });
      // A confirmação só aparece se alguém já usa o perfil.
      await db.$transaction([
        db.perfilAcesso.create({
          data: { id: perfilId, parceiroId, nome: original, base: 'OPERADOR', permissoes: ['insumos.ver'], catalogoVersao: VERSAO_DO_CATALOGO },
        }),
        db.usuarioErp.create({ data: { id: usuarioId, nome: 'Pessoa de teste', email: `${usuarioId}@example.invalid` } }),
        db.acessoParceiro.create({ data: { parceiroId, usuarioId, perfilId } }),
      ]);
      await fecharAjudaQuandoAbrir(page);
      await entrarNoBarney(page, operador);
      const janela = page.locator('dialog.ff-janela');
      if (modo === 'janela') {
        await page.goto(base);
        await page.getByRole('link', { name: 'Rede e Equipe', exact: true }).last().click();
        await janela.getByRole('link', { name: 'Equipe', exact: true }).click();
        await expect(janela.locator('#nova-pessoa input[name="nome"]')).toBeAttached();
        await expect(page).toHaveURL(`${base}/equipe`);
        const perfis = janela.getByRole('link', { name: /^Perfis \d+$/ });
        await perfis.click({ timeout: 10_000 });
        await expect(page).toHaveURL(`${base}/equipe?ver=perfis`);
        await expect(perfis).toHaveAttribute('aria-current', 'true');
        await expect(janela.getByRole('heading', { name: 'Perfis', exact: true })).toBeVisible();
      } else {
        await page.goto(`${base}/equipe?ver=perfis`);
        await expect(janela).toHaveCount(0);
      }
      const tela = modo === 'janela' ? janela : page;
      const linha = tela.getByRole('listitem').filter({ hasText: original });
      await expect(linha).toBeVisible();
      await linha.getByRole('button', { name: 'Editar perfil' }).click();
      const nome = linha.getByLabel('Nome do perfil', { exact: true });
      await nome.fill(editado);
      await linha.getByRole('button', { name: 'Salvar perfil', exact: true }).click();
      const confirmar = linha.getByRole('alertdialog', { name: 'Muda o acesso de 1 pessoa agora.' });
      await confirmar.getByRole('button', { name: 'Cancelar' }).click();
      await expect(confirmar).toBeHidden();

      await tela.getByRole('link', { name: /^Pessoas \d+$/ }).click();
      const continuar = tela.getByRole('button', { name: 'Continuar editando', exact: true });
      await expect(continuar).toBeFocused();
      await continuar.click();
      await expect(continuar).toBeHidden();
      await expect(nome).toHaveValue(editado);
      await expect(page).toHaveURL(`${base}/equipe?ver=perfis`);
      const salvo = await db.perfilAcesso.findUniqueOrThrow({ where: { id: perfilId }, select: { nome: true } });
      expect(salvo.nome).toBe(original);
    } finally {
      await db.$transaction([
        db.acessoParceiro.deleteMany({ where: { usuarioId, perfilId } }),
        db.usuarioErp.deleteMany({ where: { id: usuarioId } }),
        db.perfilAcesso.deleteMany({ where: { id: perfilId } }),
        db.auditLog.deleteMany({ where: { userId: operador.id } }),
        db.user.delete({ where: { id: operador.id } }),
      ]);
      await db.$disconnect();
    }
  });
}
