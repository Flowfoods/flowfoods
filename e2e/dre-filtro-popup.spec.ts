/** Decisão 551. A seleção do filtro não salva despesas ou metas. */
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { abrir, dados, recusadaNoServidor, sessaoDe } from './apoio';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

const filtro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const dialogo = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (page: Page) => dialogo(page).getByRole('button', { name: 'Aplicar filtros' });

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async cartao => {
    await cartao.getByRole('button', { name: /^Fechar/ }).first().click();
  }, { noWaitAfter: true });
});

async function abrirFiltro(page: Page) {
  const botao = filtro(page);
  await expect(botao).toHaveCount(1);
  await botao.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await botao.click();
  const p = dialogo(page);
  await expect(p).toBeVisible();
  await p.evaluate(async e => { await Promise.all(e.getAnimations().map(a => a.finished)); });
  await expect(aplicar(page)).toBeInViewport();
  expect(await p.evaluate(e => e.scrollWidth <= e.clientWidth + 1
    && document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  for (const alvo of [botao, ...await p.locator('button:visible, a:visible, select:visible').all()]) {
    const caixa = await alvo.boundingBox();
    expect(Math.min(caixa?.width ?? 0, caixa?.height ?? 0), 'área de toque de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return p;
}

async function limpar(page: Page, rota: string) {
  await dialogo(page).getByRole('link', { name: 'Limpar os filtros' }).click();
  await expect(page).toHaveURL(u => u.pathname === rota && !u.search);
  await expect(dialogo(page)).toBeHidden();
  await expect(filtro(page)).toBeFocused();
}

async function verificarDespesas(page: Page, raiz: string) {
  const { lojaPenha, lojaDelivery } = dados().alfa;
  const rota = raiz + '/despesas';
  await abrir(page, rota + '?mes=2025-12&pagina=2');
  await expect(page.locator('#despesas-situacao')).toHaveCount(0);
  const p = await abrirFiltro(page);
  const loja = p.locator('#despesas-loja');
  const situacao = p.locator('#despesas-situacao');
  const proximo = p.getByRole('button', { name: /^Mês seguinte/ });
  await expect(loja.locator('option', { hasText: dados().beta.loja.nome })).toHaveCount(0);
  await loja.selectOption(lojaPenha.id);
  await situacao.selectOption('pagas');
  await proximo.click();
  await expect(p.locator('[name=mes]')).toHaveValue('2026-01');
  await page.keyboard.press('Escape');
  await expect(filtro(page)).toBeFocused();
  await expect(page).toHaveURL(u => u.searchParams.get('mes') === '2025-12' && !u.searchParams.has('loja'));
  await abrirFiltro(page);
  await expect(loja).toHaveValue('');
  await expect(situacao).toHaveValue('todas');
  await expect(p.locator('[name=mes]')).toHaveValue('2025-12');
  await proximo.click();
  await loja.selectOption(lojaDelivery.id);
  await situacao.selectOption('pagas');
  await aplicar(page).click();
  await expect(page).toHaveURL(u => u.pathname === rota && u.searchParams.get('loja') === lojaDelivery.id
    && u.searchParams.get('situacao') === 'pagas' && u.searchParams.get('mes') === '2026-01' && !u.searchParams.has('pagina'));
  await abrirFiltro(page);
  await expect(loja).toHaveValue(lojaDelivery.id);
  await expect(situacao).toHaveValue('pagas');
  await situacao.selectOption('a-pagar');
  await expect(proximo).toHaveCount(0);
  await aplicar(page).click();
  await expect(page).toHaveURL(u => u.pathname === rota && u.searchParams.get('loja') === lojaDelivery.id
    && u.searchParams.get('situacao') === 'a-pagar' && !u.searchParams.has('mes'));
  await abrirFiltro(page);
  await limpar(page, rota);
}

async function verificarMetas(page: Page, raiz: string) {
  const rota = raiz + '/metas-categorias';
  const { lojaPenha } = dados().alfa;
  await abrir(page, rota);
  await expect(page.locator('#metas-categorias-loja')).toHaveCount(0);
  const total = page.locator('#meta-total');
  await total.fill('31,25');
  const p = await abrirFiltro(page);
  const loja = p.locator('#metas-categorias-loja');
  await expect(loja).toHaveValue('');
  await expect(loja.locator('option', { hasText: dados().beta.loja.nome })).toHaveCount(0);
  await loja.selectOption(lojaPenha.id);
  await page.keyboard.press('Escape');
  await expect(filtro(page)).toBeFocused();
  await expect(total).toHaveValue('31,25');
  await abrirFiltro(page);
  await expect(loja).toHaveValue('');
  await aplicar(page).click();
  await expect(p).toBeHidden();
  await expect(total).toHaveValue('31,25');
  await expect(filtro(page)).toBeFocused();
  // O valor ainda não salvo da rede não deve migrar para a loja.
  await abrirFiltro(page);
  await loja.selectOption(lojaPenha.id);
  await aplicar(page).click();
  await expect(page).toHaveURL(u => u.pathname === rota && u.searchParams.get('loja') === lojaPenha.id);
  await expect(page.getByRole('radio', { name: /^Segue a rede/ })).toBeChecked();
  await expect(total).toHaveCount(0);
  await page.getByRole('radio', { name: /^Personalizar esta loja/ }).check();
  await expect(total).toHaveValue('');
  await abrirFiltro(page);
  await expect(loja).toHaveValue(lojaPenha.id);
  await limpar(page, rota);
  await expect(total).toHaveValue('');
}

test.describe('DRE do parceiro', () => {
  test.use({ storageState: sessaoDe('dono') });
  test('despesas preservam mês e loja e separam contas a pagar', async ({ page }) => verificarDespesas(page, '/erp/dre'));
  test('metas mantêm a digitação ao descartar ou reaplicar o filtro', async ({ page }) => verificarMetas(page, '/erp/dre'));
});

test.describe('Perfil de consulta sem acesso ao DRE', () => {
  test.use({ storageState: sessaoDe('proprio') });
  test('o servidor recusa as duas URLs, inclusive com loja explícita', async ({ page }) => {
    for (const tela of ['despesas', 'metas-categorias']) {
      await recusadaNoServidor(page, '/erp/dre/' + tela + '?loja=' + dados().alfa.lojaPenha.id);
    }
  });
});

test('Barney mantém o parceiro ao filtrar despesas e metas', async ({ page, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('O ensaio exige ERP e banco locais.');
  }
  const db = new PrismaClient();
  let usuario;
  try {
    usuario = await prepararOperador(db);
    await entrarNoBarney(page, usuario);
    const raiz = '/rodolfo/erp/teste-casa-alfa/dre';
    await verificarDespesas(page, raiz);
    await verificarMetas(page, raiz);
  } finally {
    if (usuario) await db.user.deleteMany({ where: { id: usuario.id, email: usuario.email } });
    await db.$disconnect();
  }
});
