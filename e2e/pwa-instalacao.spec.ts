import { expect, test } from '@playwright/test';

test('o ERP instalado abre a entrada unificada e usa os ícones oficiais da tela inicial', async ({ page }) => {
  await page.goto('/entrar');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/pwa/erp.webmanifest');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/pwa/apple-touch-icon.png');
  const resposta = await page.request.get('/pwa/erp.webmanifest');
  expect(resposta.ok()).toBe(true);
  const manifest = await resposta.json();
  expect(manifest).toMatchObject({ id: '/entrar', start_url: '/entrar', display: 'standalone', scope: '/', name: 'FlowFoods ERP' });
  expect(manifest.icons).toContainEqual(expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }));
  for (const icone of [...manifest.icons, { src: '/pwa/apple-touch-icon.png', sizes: '180x180' }]) {
    const png = await page.request.get(icone.src);
    expect(png.headers()['content-type']).toContain('image/png');
    const bytes = await png.body();
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(icone.sizes);
  }
  const script = await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL);
  expect(script).toBe(new URL('/erp-sw.js', page.url()).href);
});
