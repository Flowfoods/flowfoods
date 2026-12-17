/**
 * Porta única aberta antes de um deploy (16/12/2026): o envio levava a ação de um build que o servidor não conhece mais, e a
 * pessoa caía na página genérica do Next, em inglês, mesmo com a senha certa. Aqui o envio sai com um identificador de ação que
 * não existe (o mesmo que acontece com a tela de antes do deploy) e a tela tem de dizer, em português e no cartão da entrada,
 * que o sistema foi atualizado e oferecer recarregar; recarregada, o formulário volta. A internet que cai no envio também não
 * derruba a tela.
 *
 * Nenhuma conta é usada: o servidor recusa a ação antes de conferir qualquer coisa (o envio abortado nem chega a ele), então
 * nenhuma tentativa de entrada é registrada.
 */

import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const ACAO_DE_OUTRO_DEPLOY = '00'.repeat(21);

async function abrirEPreencher(page: Page, baseURL: string | undefined) {
  if (!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) throw new Error('Use o ERP local.');
  await page.goto('/entrar');
  await page.getByLabel('E-mail', { exact: true }).fill('ninguem.versao-nova@teste.flow');
  await page.getByLabel('Senha', { exact: true }).fill('nao e senha de ninguem');
}

/** Só o envio da ação (POST com `next-action`); a página e os arquivos seguem normais. */
async function interceptarEnvio(page: Page, fazer: 'trocar-acao' | 'derrubar') {
  await page.route('**/entrar**', async (rota) => {
    const pedido = rota.request();
    const acao = await pedido.headerValue('next-action');
    if (pedido.method() !== 'POST' || !acao) return rota.continue();
    if (fazer === 'derrubar') return rota.abort('internetdisconnected');
    return rota.continue({ headers: { ...pedido.headers(), 'next-action': ACAO_DE_OUTRO_DEPLOY } });
  });
}

async function semRolagemLateral(page: Page) {
  const larguras = await page.evaluate(() => ({ conteudo: document.documentElement.scrollWidth, janela: window.innerWidth }));
  expect(larguras.conteudo).toBeLessThanOrEqual(larguras.janela);
}

test('Entrar com a tela de antes do deploy: avisa que o sistema foi atualizado e recarrega', async ({ page, baseURL }) => {
  await abrirEPreencher(page, baseURL);
  await interceptarEnvio(page, 'trocar-acao');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();

  const titulo = page.getByRole('heading', { level: 1, name: 'O sistema foi atualizado' });
  await expect(titulo).toBeVisible();
  await expect(titulo).toBeFocused();
  await expect(page.getByText('Este envio não foi processado porque a tela estava aberta desde antes da atualização.')).toBeVisible();
  await expect(page.getByText(/couldn.t load|Reload to try again|Application error/i)).toHaveCount(0);
  // Continua dentro da entrada: a marca e o atalho para o WhatsApp da FlowFoods.
  await expect(page.getByText('Parceiros · Administração')).toBeVisible();
  await expect(page.getByRole('link', { name: /Fale com a FlowFoods/ })).toBeVisible();
  await semRolagemLateral(page);

  await page.unroute('**/entrar**');
  await page.getByRole('button', { name: 'Recarregar a página' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Acesse sua conta' })).toBeVisible();
  await expect(page.getByLabel('E-mail', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeEnabled();
});

test('Entrar com a internet caindo no envio: avisa e "Tentar de novo" volta o formulário', async ({ page, baseURL }) => {
  await abrirEPreencher(page, baseURL);
  await interceptarEnvio(page, 'derrubar');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();

  const titulo = page.getByRole('heading', { level: 1, name: 'Não deu para continuar agora' });
  await expect(titulo).toBeVisible();
  await expect(titulo).toBeFocused();
  await expect(page.getByText(/couldn.t load|Reload to try again|Application error/i)).toHaveCount(0);
  await semRolagemLateral(page);

  await page.unroute('**/entrar**');
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Acesse sua conta' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeEnabled();
});
