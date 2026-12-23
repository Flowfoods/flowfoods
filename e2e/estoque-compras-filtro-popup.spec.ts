/** Decisão 551 · filtros das listas e dos relatórios. Somente massa local. */
import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, dados, sessaoDe } from './apoio';
import { identidades, limparCompra, prepararCompra } from './compras-recebimento-apoio';

const compras = '/erp/compras';
const periodo = () => '?' + new URLSearchParams(dados().periodo);
const filtro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await page.addLocatorHandler(page.locator('[data-ponto-de-ajuda]'), async card => {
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
  await p.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
  await expect(aplicar(p)).toBeInViewport();
  await expect(p.getByRole('searchbox')).toHaveCount(0);
  expect(await p.evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth + 1
      && [el, ...el.querySelectorAll('form')].every(e => e.scrollWidth <= e.clientWidth + 1);
  }), 'janela sem rolagem lateral').toBe(true);
  const campos = await p.locator('select:visible, input[type="text"]:visible, summary:visible').all();
  if (await limpar(p).count()) campos.push(limpar(p));
  for (const alvo of [botao, aplicar(p), p.getByRole('button', { name: 'Fechar', exact: true }), ...campos]) {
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

async function confirmar(page: Page, chave: string, valor: string) {
  await aplicar(janela(page)).click();
  await expect(page).toHaveURL(u => u.searchParams.get(chave) === valor);
  await expect(janela(page)).toBeHidden();
}

test.describe('Dono da rede', () => {
  test.use({ storageState: sessaoDe('dono') });

  test('notas e documentos mantêm a loja aplicada, descartam o rascunho e voltam à rede ao limpar', async ({ page }) => {
    const { lojaPenha, lojaDelivery } = dados().alfa;
    for (const [rota, prefixo] of [[compras, 'notas'], [compras + '/recebidas', 'docs']]) {
      await abrir(page, rota);
      const seletor = '#' + prefixo + '-loja';
      await expect(page.locator(seletor)).toHaveCount(0);
      const p = await abrirFiltros(page);
      for (const campo of ['fornecedor', 'situacao']) await expect(p.locator('#' + prefixo + '-' + campo)).toBeVisible();
      await p.locator(seletor).selectOption(lojaPenha.id);
      await confirmar(page, 'loja', lojaPenha.id);
      await abrirFiltros(page);
      await expect(p.locator(seletor)).toHaveValue(lojaPenha.id);
      await p.locator(seletor).selectOption(lojaDelivery.id);
      await descartar(page);
      await abrirFiltros(page);
      await expect(p.locator(seletor)).toHaveValue(lojaPenha.id);
      await limpar(p).click();
      await expect(page).toHaveURL(u => !u.searchParams.has('loja'));
      await expect(p).toBeHidden();
      await expect(filtro(page)).toBeFocused();
    }
  });

  test('atalhos de data alteram apenas o rascunho e conservam a loja escolhida, mesmo após data inválida', async ({ page }) => {
    const loja = dados().alfa.lojaPenha.id;
    for (const [rota, texto] of [
      ['/erp/estoque/relatorios/consumo', 'Hoje'],
      [compras + '/relatorios/periodo', 'Hoje'],
      [compras + '/relatorios/comparar-periodos', '7 dias × 7 dias antes'],
    ]) {
      await abrir(page, rota + periodo());
      const antes = page.url();
      const p = await abrirFiltros(page);
      const check = p.locator('input[type="checkbox"][name="loja"][value="' + loja + '"]');
      await p.locator('details summary').click();
      await check.check();
      const fim = p.locator('input[name="ate"]');
      const original = await fim.inputValue();
      await fim.fill('12/1');
      await expect(fim).not.toHaveAttribute('aria-invalid', 'true');
      await fim.press('Enter');
      await expect(fim).toHaveAttribute('aria-invalid', 'true');
      await expect(p.getByRole('alert')).toContainText('Data incompleta');
      expect(page.url()).toBe(antes);
      await fim.fill(original);
      await expect(fim).not.toHaveAttribute('aria-invalid', 'true');
      expect(await fim.evaluate(el => (el as HTMLInputElement).validity.valid)).toBe(true);
      const inicio = p.locator('input[name="de"]');
      await inicio.fill('31/02/2026');
      await inicio.press('Enter');
      await expect(p.getByRole('alert')).toContainText('não existe no calendário');
      expect(page.url()).toBe(antes);
      await inicio.blur();
      await expect(inicio).toHaveAttribute('aria-invalid', 'true');
      const atalho = p.getByRole('button', { name: texto, exact: true });
      await atalho.click();
      await expect(atalho).toHaveAttribute('aria-pressed', 'true');
      await expect(inicio).not.toHaveAttribute('aria-invalid', 'true');
      await expect(check).toBeChecked();
      expect(page.url()).toBe(antes);
      const data = await inicio.inputValue();
      await confirmar(page, 'loja', loja);
      await abrirFiltros(page);
      await expect(inicio).toHaveValue(data);
      await expect(check).toBeChecked();
      await descartar(page);
    }
  });

  test('buscar fornecedor conserva os filtros da lista e limpar mantém a busca aplicada', async ({ page }) => {
    await abrir(page, compras + '/fornecedores');
    const p = await abrirFiltros(page);
    await p.locator('#fornecedores-situacao').selectOption('todos');
    await p.locator('#fornecedores-cadastro').selectOption('a-completar');
    await confirmar(page, 'cadastro', 'a-completar');
    const busca = page.locator('#fornecedores-q');
    await busca.fill('Hortifruti');
    await busca.press('Enter');
    await expect(page).toHaveURL(u => u.searchParams.get('q') === 'Hortifruti' && u.searchParams.get('situacao') === 'todos'
      && u.searchParams.get('cadastro') === 'a-completar');
    await abrirFiltros(page);
    await limpar(p).click();
    await expect(page).toHaveURL(u => u.searchParams.get('q') === 'Hortifruti' && !u.searchParams.has('cadastro') && !u.searchParams.has('situacao'));
    await expect(busca).toHaveValue('Hortifruti');
    await expect(filtro(page)).toBeFocused();
  });

  for (const [nome, rota, prefixo, usaInsumo] of [
    ['Consumo', '/erp/estoque/relatorios/consumo', 'cons', false],
    ['Compras do período', compras + '/relatorios/periodo', 'rel', false],
    ['Histórico do insumo', compras + '/relatorios/insumo', 'rel', true],
    ['Comparar períodos', compras + '/relatorios/comparar-periodos', 'cmp', false],
    ['Comparar fornecedores', compras + '/relatorios/comparar-fornecedores', 'cmpf', true],
  ] as const) {
    test(nome + ' mantém o período e a seleção da loja ao reabrir o filtro', async ({ page }) => {
      const { lojaPenha, insumo } = dados().alfa;
      await abrir(page, rota + periodo() + (usaInsumo ? '&insumo=' + insumo.id : ''));
      await expect(page.locator('#' + prefixo + '-q')).toBeVisible();
      await expect(page.locator('#' + prefixo + '-de')).toHaveCount(0);
      const p = await abrirFiltros(page);
      const datas = p.locator('input[id^="' + prefixo + '-"]').and(p.locator('input[name="de"], input[name="ate"], input[name="de2"], input[name="ate2"]'));
      const valores = () => datas.evaluateAll(campos => campos.map(e => (e as HTMLInputElement).value));
      const antes = await valores();
      expect(antes.length).toBe(prefixo === 'cmp' ? 4 : 2);
      const loja = p.locator('input[type="checkbox"][name="loja"][value="' + lojaPenha.id + '"]');
      if (!await loja.isVisible()) await loja.locator('xpath=ancestor::details[1]').locator('summary').click();
      await loja.check();
      const botao = aplicar(p);
      await expect(botao).toBeInViewport({ ratio: 1 });
      expect(await botao.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }), 'Aplicar recebe o toque após expandir a lista de lojas').toBe(true);
      await confirmar(page, 'loja', lojaPenha.id);
      await abrirFiltros(page);
      expect(await valores()).toEqual(antes);
      await expect(loja).toBeChecked();
      if (usaInsumo) await expect(p.locator('#' + prefixo + '-insumo')).toHaveValue(insumo.id);
      await descartar(page);
    });
  }
});

test.describe('Uma loja autorizada', () => {
  test.use({ storageState: sessaoDe('gerente') });
  test('o filtro de notas e o relatório não oferecem a loja vizinha', async ({ page }) => {
    for (const rota of [compras, compras + '/relatorios/periodo' + periodo()]) {
      await abrir(page, rota);
      const p = await abrirFiltros(page);
      await expect(p.locator('[name="loja"][value="' + dados().alfa.lojaDelivery.id + '"], option[value="' + dados().alfa.lojaDelivery.id + '"]')).toHaveCount(0);
      await descartar(page);
    }
  });
});

test('filtrar saldo e planejar contagem não iniciam contagem nem alteram estoque', async ({ page, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('O ensaio exige ERP e banco locais.');
  }
  const db = new PrismaClient();
  const { slug, emails, senha } = identidades();
  try {
    const { cliente, loja, insumo } = await prepararCompra(db, slug, emails, senha);
    const estado = async () => ({
      contagens: await cliente.contagem.count({ where: { lojaId: loja.id } }),
      saldo: await cliente.saldoEstoque.findFirstOrThrow({ where: { lojaId: loja.id, insumoId: insumo.id }, select: { quantidadeMilesimos: true } }),
    });
    const inicial = await estado();
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill(emails[0]);
    await page.locator('input[name="senha"]').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(u => u.pathname === '/erp');
    const base = '/erp/estoque/' + loja.id;
    await abrir(page, base + '?q=Embalagem');
    const p = await abrirFiltros(page);
    await p.locator('select[name="saldo"]').selectOption('todos');
    await confirmar(page, 'saldo', 'todos');
    await expect(page.locator('#saldo-busca')).toHaveValue('Embalagem');
    await abrir(page, base + '/contagens/nova?insumo=' + insumo.id);
    await abrirFiltros(page);
    await expect(p.locator('input[name="insumo"]')).toHaveValue(insumo.id);
    await p.locator('select[name="quais"]').selectOption('todos');
    await expect(p.locator('input[name="insumo"]')).toHaveCount(0);
    await confirmar(page, 'quais', 'todos');
    expect(new URL(page.url()).searchParams.has('insumo')).toBe(false);
    await abrirFiltros(page);
    await expect(p.locator('select[name="quais"]')).toHaveValue('todos');
    await descartar(page);
    expect(await estado()).toEqual(inicial);
  } finally {
    await limparCompra(db, slug, emails);
    await db.$disconnect();
  }
});
