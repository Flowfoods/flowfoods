import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'no-preference', serviceWorkers: 'block' });

test('Entrada: falha de mídia após play() remove a pausa e mantém o formulário', async ({ page, baseURL }) => {
  if (!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) throw new Error('Use o ERP local.');

  // O Chromium do portão pode não ler H.264. Simular só o sucesso inicial de
  // play() e deixar o próprio navegador emitir o erro HTTP em seguida.
  await page.addInitScript(() => {
    HTMLVideoElement.prototype.play = function () {
      this.dataset.iniciado = 'sim';
      return Promise.resolve();
    };
  });
  let liberar!: () => void;
  const aguardar = new Promise<void>((resolve) => { liberar = resolve; });
  const pedidos: string[] = [];
  await page.route('**/entrada/*.mp4', async (rota) => {
    pedidos.push(new URL(rota.request().url()).pathname);
    await aguardar;
    await rota.fulfill({ status: 503, body: '' });
  });

  const botao = page.getByRole('button', { name: /a animação do fundo/ });
  const email = page.getByLabel('E-mail', { exact: true });
  try {
    await page.goto('/entrar', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('video[data-iniciado="sim"]')).toHaveCount(1);
    await expect(botao).toBeVisible();
    await email.focus();
  } finally {
    liberar();
  }

  await expect(botao).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);
  await expect(email).toBeFocused();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeEnabled();

  const { width, height } = page.viewportSize()!;
  // O navegador pode pedir mais de um trecho do mesmo vídeo antes do erro.
  const inicial = width > height ? '/entrada/cozinha-paisagem.mp4' : '/entrada/cozinha-retrato.mp4';
  expect(new Set(pedidos)).toEqual(new Set([inicial]));
  const antesDeGirar = pedidos.length;
  await page.setViewportSize({ width: height, height: width });
  const quadro = width > height ? /cozinha-retrato\.webp/ : /cozinha-paisagem\.webp/;
  await expect(page.locator('.ff-entrada-fundo')).toHaveCSS('background-image', quadro);
  await expect(page.locator('video')).toHaveCount(0);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(botao).toHaveCount(0);
  expect(pedidos).toHaveLength(antesDeGirar);
});
