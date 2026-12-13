/** Decisão 551 · botão Filtro em Produção e Etiquetas (histórico da produção, indicadores e histórico de impressões). Somente massa local. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, dados, sessaoDe } from './apoio';

const filtro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async (card) => {
    await card.getByRole('button', { name: /^Fechar/ }).first().click();
  });
});

async function abrirFiltros(page: Page) {
  const botao = filtro(page);
  await expect(botao).toHaveCount(1);
  await expect(botao).toHaveAttribute('aria-expanded', 'false');
  await botao.click();
  const p = janela(page);
  await expect(p).toBeVisible();
  await p.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  await expect(aplicar(p)).toBeInViewport();
  expect(
    await p.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth + 1 && [el, ...el.querySelectorAll('form')].every((e) => e.scrollWidth <= e.clientWidth + 1);
    }),
    'janela sem rolagem lateral',
  ).toBe(true);
  const alvos = await p.locator('select:visible, input[type="text"]:visible, button[aria-pressed]:visible').all();
  if (await limpar(p).count()) alvos.push(limpar(p));
  for (const alvo of [botao, aplicar(p), p.getByRole('button', { name: 'Fechar', exact: true }), ...alvos]) {
    const caixa = await alvo.boundingBox();
    expect(caixa?.height ?? 0, 'altura de ' + alvo).toBeGreaterThanOrEqual(44);
    expect(caixa?.width ?? 0, 'largura de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return p;
}

async function descartar(page: Page) {
  const antes = page.url();
  await page.keyboard.press('Escape');
  await expect(janela(page)).toBeHidden();
  await expect(filtro(page)).toBeFocused();
  expect(page.url()).toBe(antes);
}

test.describe('Dono da rede', () => {
  test.use({ storageState: sessaoDe('dono') });

  test('histórico da produção: atalho só muda o rascunho, Aplicar envia e Limpar volta aos 7 dias', async ({ page }) => {
    const rota = '/erp/producao/historico/' + dados().alfa.lojaPenha.id;
    await abrir(page, rota);
    await expect(page.locator('select[name="pessoa"]')).toHaveCount(0);
    await expect(page.getByText('Quem fez: Todas · Pré-preparo: Todos')).toBeVisible();
    const p = await abrirFiltros(page);
    for (const nome of ['de', 'ate', 'pessoa', 'ficha']) await expect(p.locator(`[name="${nome}"]`)).toBeVisible();
    await expect(p.getByRole('button', { name: '7 dias', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(limpar(p)).toHaveCount(0);
    const antes = page.url();
    const trinta = p.getByRole('button', { name: '30 dias', exact: true });
    await trinta.click();
    await expect(trinta).toHaveAttribute('aria-pressed', 'true');
    expect(page.url()).toBe(antes);
    const inicio = await p.locator('input[name="de"]').inputValue();
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.searchParams.get('de') === inicio);
    await expect(janela(page)).toBeHidden();
    await expect(page.getByText(/\(30 dias\)/).first()).toBeVisible();
    await abrirFiltros(page);
    await expect(p.getByRole('button', { name: '30 dias', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await p.getByRole('button', { name: 'Hoje', exact: true }).click();
    await descartar(page);
    await abrirFiltros(page);
    await expect(p.locator('input[name="de"]')).toHaveValue(inicio);
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.has('de') && !u.searchParams.has('ate'));
    await expect(p).toBeHidden();
    await expect(filtro(page)).toBeFocused();
  });

  test('links antigos e data inválida: ?periodo=30 abre o atalho certo e a data impossível não é enviada', async ({ page }) => {
    const rota = '/erp/producao/historico/' + dados().alfa.lojaPenha.id;
    await abrir(page, rota + '?periodo=30');
    const p = await abrirFiltros(page);
    await expect(p.getByRole('button', { name: '30 dias', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const antes = page.url();
    const inicio = p.locator('input[name="de"]');
    await inicio.fill('31/02/2026');
    await inicio.blur();
    await expect(inicio).toHaveAttribute('aria-invalid', 'true');
    await aplicar(p).click();
    await expect(p).toBeVisible();
    expect(page.url()).toBe(antes);
    await descartar(page);
  });

  test('indicadores: só o período no pop-up', async ({ page }) => {
    await abrir(page, '/erp/producao/indicadores/' + dados().alfa.lojaPenha.id);
    const p = await abrirFiltros(page);
    await expect(p.locator('[name="pessoa"], [name="ficha"]')).toHaveCount(0);
    await p.getByRole('button', { name: 'Hoje', exact: true }).click();
    const hoje = await p.locator('input[name="ate"]').inputValue();
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.searchParams.get('de') === hoje && u.searchParams.get('ate') === hoje);
    await abrirFiltros(page);
    await expect(p.getByRole('button', { name: 'Hoje', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await descartar(page);
  });

  test('histórico de impressões: origem e período no pop-up, resumo da origem fora dele', async ({ page }) => {
    await abrir(page, '/erp/etiquetas/historico/' + dados().alfa.lojaPenha.id);
    await expect(page.getByText('Origem: Tudo', { exact: true })).toBeVisible();
    const p = await abrirFiltros(page);
    await p.locator('select[name="origem"]').selectOption('aberta');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.searchParams.get('origem') === 'aberta');
    await expect(page.getByText('Origem: Embalagens abertas', { exact: true })).toBeVisible();
    await abrirFiltros(page);
    await expect(p.locator('select[name="origem"]')).toHaveValue('aberta');
    await p.locator('select[name="origem"]').selectOption('lote');
    await descartar(page);
    await abrirFiltros(page);
    await expect(p.locator('select[name="origem"]')).toHaveValue('aberta');
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.has('origem'));
    await expect(filtro(page)).toBeFocused();
  });
});
