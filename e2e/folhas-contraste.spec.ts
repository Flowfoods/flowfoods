/**
 * Janelas do ERP (decisões 534 e 543). No alto contraste, o navegador troca as
 * cores da página e pode pintar até um contorno transparente do Tailwind.
 * Cores forçadas no Chromium complementam a conferência no aparelho.
 */
import { expect, test, type Locator } from '@playwright/test';
import { abrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono'), forcedColors: 'active', reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });
  await abrir(page, '/erp/fichas');
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
});

async function conferirFoco(alvo: Locator) {
  await expect(alvo).toBeFocused();
  await expect(alvo).toBeInViewport({ ratio: 1 });
  const anel = await alvo.evaluate((el) => {
    const janela = el.closest('dialog')!;
    const css = getComputedStyle(el);
    const caixa = el.getBoundingClientRect();
    const limite = janela.getBoundingClientRect();
    const largura = parseFloat(css.outlineWidth);
    // O navegador recorta o contorno no lado interno da borda do diálogo.
    const topo = limite.top + janela.clientTop;
    const esquerda = limite.left + janela.clientLeft;
    const folga = Math.min(caixa.top - topo, topo + janela.clientHeight - caixa.bottom,
      caixa.left - esquerda, esquerda + janela.clientWidth - caixa.right);
    return {
      estilo: css.outlineStyle, largura, cor: css.outlineColor, fundo: getComputedStyle(janela).backgroundColor,
      folga, alcance: largura + parseFloat(css.outlineOffset),
    };
  });
  expect.soft(anel.estilo).toBe('solid');
  expect.soft(anel.largura).toBeGreaterThanOrEqual(2);
  expect.soft(anel.cor).not.toBe(anel.fundo);
  expect.soft(anel.cor).not.toBe('rgba(0, 0, 0, 0)');
  expect.soft(anel.folga, 'espaço para o contorno inteiro').toBeGreaterThanOrEqual(anel.alcance);
}

test('Ajuda em alto contraste: Tab leva ao fechar e o título perde o contorno', async ({ page }) => {
  const ajuda = page.getByRole('button', { name: 'Ajuda desta tela', exact: true });
  await ajuda.press('Enter');
  const janela = page.getByRole('dialog', { name: 'Fichas técnicas', exact: true });
  const titulo = janela.getByRole('heading', { name: 'Fichas técnicas', exact: true });
  await conferirFoco(titulo);
  await page.keyboard.press('Tab');
  const fechar = janela.getByRole('button', { name: 'Fechar', exact: true });
  await conferirFoco(fechar);
  await expect(titulo).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  await expect(ajuda).toBeFocused();
});

test('Busca em alto contraste: há um único fechar visível e o foco volta à barra', async ({ page }) => {
  const buscar = page.getByRole('button', { name: /^Buscar \(/ });
  await buscar.press('Enter');
  const janela = page.getByRole('dialog', { name: 'Buscar', exact: true });
  const campo = janela.getByRole('combobox');
  await conferirFoco(campo);
  await expect(janela.getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Tab');
  const fechar = janela.getByRole('button', { name: 'Fechar a busca' });
  await conferirFoco(fechar);
  await expect.soft(campo).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Shift+Tab');
  await expect(campo).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(janela).toBeHidden();
  await expect(buscar).toBeFocused();
});
