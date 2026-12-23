/** Decisão 551. Só filtros de leitura, contra o banco descartável do portão. */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';
import { abrir, dados, recusadaNoServidor, sessaoDe } from './apoio';
import { entrarNoBarney, prepararOperador, prepararOrigem } from './voz-do-cliente-apoio';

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
  await expect(p.locator('form')).toHaveAttribute('method', 'get');
  for (const alvo of [botao, ...await p.locator('button:visible, a:visible, select:visible, summary:visible, input[type=date]:visible, input[type=month]:visible').all()]) {
    const caixa = await alvo.boundingBox();
    expect(Math.min(caixa?.width ?? 0, caixa?.height ?? 0), 'área de toque de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return p;
}

async function limpar(page: Page, loja: string, sem: string[]) {
  const caminho = new URL(page.url()).pathname;
  await dialogo(page).getByRole('link', { name: 'Limpar os filtros' }).click();
  await expect(page).toHaveURL(u => u.pathname === caminho && u.searchParams.get('loja') === loja
    && sem.every(nome => !u.searchParams.has(nome)));
  await expect(dialogo(page)).toBeHidden();
  await expect(filtro(page)).toBeFocused();
}

async function analytics(page: Page, base: string) {
  const { lojaPenha, lojaDelivery } = dados().alfa;
  const caminho = base + '/analytics';
  await abrir(page, caminho + '?loja=' + lojaPenha.id);
  await expect(page.locator('#analytics-loja')).toHaveCount(0);
  const antes = page.url();
  const p = await abrirFiltro(page);
  const loja = p.locator('#analytics-loja');
  await expect(loja.locator('option', { hasText: dados().beta.loja.nome })).toHaveCount(0);
  await loja.selectOption(lojaDelivery.id);
  await expect(p.locator('[name=merchant],summary')).toHaveCount(0);
  const semana = p.getByRole('button', { name: 'Últimos 7 dias' });
  await semana.click();
  await expect(semana).toHaveAttribute('aria-pressed', 'true');
  await expect(loja).toHaveValue(lojaDelivery.id);
  await page.keyboard.press('Escape');
  await expect(filtro(page)).toBeFocused();
  expect(page.url()).toBe(antes);
  await abrirFiltro(page);
  await expect(loja).toHaveValue(lojaPenha.id);
  await semana.click();
  const inicio = await p.locator('#analytics-inicio').inputValue();
  const fim = await p.locator('#analytics-fim').inputValue();
  expect(Date.parse(fim) - Date.parse(inicio)).toBe(6 * 86400000);
  await loja.selectOption(lojaDelivery.id);
  await aplicar(page).click();
  await expect(page).toHaveURL(u => u.pathname === caminho && u.searchParams.get('loja') === lojaDelivery.id
    && !u.searchParams.has('merchant') && u.searchParams.get('inicio') === inicio && u.searchParams.get('fim') === fim);
  await abrirFiltro(page);
  await expect(p.locator('#analytics-inicio')).toHaveValue(inicio);
  await limpar(page, lojaDelivery.id, ['merchant']);
  await expect(page).toHaveURL(u => u.searchParams.get('inicio') !== inicio);
}

async function financeiro(page: Page, base: string) {
  const { lojaPenha, lojaDelivery } = dados().alfa;
  const caminho = base + '/financial';
  await abrir(page, caminho + '?loja=' + lojaPenha.id + '&competencia=2026-02');
  await expect(page.locator('#financial-loja')).toHaveCount(0);
  const p = await abrirFiltro(page);
  const loja = p.locator('#financial-loja');
  await expect(loja.locator('option', { hasText: dados().beta.loja.nome })).toHaveCount(0);
  await loja.selectOption(lojaDelivery.id);
  await expect(p.locator('[name=fonteLeitura],[name=conexao],[name=antesLeitura]')).toHaveCount(0);
  await p.locator('#financial-competencia').fill('2026-03');
  await aplicar(page).click();
  await expect(page).toHaveURL(u => u.pathname === caminho && u.searchParams.get('competencia') === '2026-03'
    && u.searchParams.get('loja') === lojaDelivery.id && !u.searchParams.has('fonteLeitura') && !u.searchParams.has('conexao'));
  await expect(page.locator('#leituras-api')).toContainText(lojaDelivery.nome);
  await abrirFiltro(page);
  await expect(loja).toHaveValue(lojaDelivery.id);
  await expect(p.locator('#financial-competencia')).toHaveValue('2026-03');
  await aplicar(page).click();
  await expect(filtro(page)).toBeFocused();
}

test.describe('Integrações do parceiro', () => {
  test.use({ storageState: sessaoDe('dono') });
  test('Analytics preserva a loja e o período ao aplicar', async ({ page }) => analytics(page, '/erp/integracoes'));
  test('Financeiro troca a loja sem herdar a conexão anterior', async ({ page }) => financeiro(page, '/erp/integracoes'));
});

test.describe('Perfil sem integrações', () => {
  test.use({ storageState: sessaoDe('proprio') });
  test('a URL com loja explícita não libera a consulta', async ({ page }) => {
    for (const tela of ['analytics', 'financial']) {
      await recusadaNoServidor(page, '/erp/integracoes/' + tela + '?loja=' + dados().alfa.lojaPenha.id);
    }
  });
});

test('Barney mantém o parceiro e separa a fila demonstrativa da consulta oficial', async ({ page, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('O ensaio exige ERP e banco locais.');
  }
  const db = new PrismaClient();
  const slug = 'e2e-filtro-' + randomUUID();
  let usuario;
  try {
    usuario = await prepararOperador(db);
    await entrarNoBarney(page, usuario);
    const base = '/rodolfo/integracoes/teste-casa-alfa';
    await analytics(page, base);
    await financeiro(page, base);
    const origem = await prepararOrigem(db, slug);
    const caminho = '/rodolfo/integracoes/' + slug + '/review';
    await abrir(page, caminho + '?loja=' + origem.loja.id);
    const p = await abrirFiltro(page);
    await expect(p.locator('#review-periodo-loja')).toHaveCount(0);
    await expect(p.locator('[type=submit]')).toHaveCount(1);
    await p.locator('#review-fila-loja').selectOption(origem.vizinha.id);
    await p.locator('#review-fila-estado').selectOption('RASCUNHO');
    await aplicar(page).click();
    await expect(page).toHaveURL(u => u.pathname === caminho && u.searchParams.get('estado') === 'RASCUNHO'
      && u.searchParams.get('loja') === origem.vizinha.id && !u.searchParams.has('avaliacao') && !u.searchParams.has('depois'));
    await abrirFiltro(page);
    await expect(p.locator('#review-fila-estado')).toHaveValue('RASCUNHO');
    await limpar(page, origem.vizinha.id, ['estado', 'depois', 'avaliacao']);
    expect(await origem.cliente.consultaPeriodoReviewTest.count()).toBe(0);
  } finally {
    const parceiros = await db.parceiroFlow.findMany({ where: { slug }, select: { id: true } });
    if (parceiros.length) await limparParceiros(db, await perfilDoBanco(db), parceiros.map(p => p.id));
    if (usuario) await db.user.deleteMany({ where: { id: usuario.id, email: usuario.email } });
    await db.$disconnect();
  }
});
