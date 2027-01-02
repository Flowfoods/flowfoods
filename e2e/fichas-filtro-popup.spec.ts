/** Ficha Técnica · a busca e o pop-up compartilham só os filtros aplicados na URL. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, dados, fecharAjudaQuandoAbrir, sessaoDe } from './apoio';

const lista = '/erp/fichas';
const filtro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const busca = (page: Page) => page.getByRole('searchbox', { name: 'Buscar ficha pelo nome', exact: true });
const buscar = (page: Page) => page.locator('form').filter({ has: busca(page) }).getByRole('button', { name: 'Buscar', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const mais = (p: Locator) => p.getByRole('button', { name: /^Mais filtros/ });

test.beforeEach(async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
});

async function abrirFiltros(page: Page) {
  await filtro(page).click();
  const p = janela(page);
  await expect(p).toBeVisible();
  // O diálogo começa em escala 0,98. A medida do alvo de toque é a do fim da animação.
  await p.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
  return p;
}

async function alvoDe44(alvo: Locator) {
  await expect(alvo).toBeVisible();
  const caixa = await alvo.boundingBox();
  expect(caixa?.width ?? 0, 'largura de ' + alvo).toBeGreaterThanOrEqual(44);
  expect(caixa?.height ?? 0, 'altura de ' + alvo).toBeGreaterThanOrEqual(44);
}

const metas = ['IFOOD-semDados', 'LOJA-acima'];
const faixas = ['DELIVERY_PROPRIO-critico', 'IFOOD-naoOfertado'];
function conferirPares(page: Page) {
  const query = new URL(page.url()).searchParams;
  expect(query.getAll('cmv').sort()).toEqual(metas);
  expect(query.getAll('faixaCmv').sort()).toEqual(faixas);
  expect(query.has('pagina')).toBe(false);
}

test.describe('Dono · filtros da lista de fichas', () => {
  test.use({ storageState: sessaoDe('dono') });

  test('um botão contornado abre os controles. Escape fecha uma camada por vez e descarta o rascunho', async ({ page }) => {
    await abrir(page, lista);
    const antes = page.url();
    await expect(busca(page)).toBeVisible();
    await expect(buscar(page)).toBeVisible();
    await expect(page.locator('#filtros-secao, #filtros-subsecao, #fichas-tipo, #fichas-situacao')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Mais filtros|Nova seção|Nova subseção|Aplicar filtros)/ })).toHaveCount(0);
    await expect(filtro(page)).toHaveCount(1);
    await expect(filtro(page)).toHaveAttribute('aria-expanded', 'false');
    const painel = await page.evaluate(() => {
      const amostra = document.createElement('span');
      amostra.className = 'bg-painel border border-linha-forte';
      document.querySelector('.ff-app')!.appendChild(amostra);
      const estilo = getComputedStyle(amostra);
      const cor = { fundo: estilo.backgroundColor, contorno: estilo.borderColor };
      amostra.remove();
      return cor;
    });
    await expect(filtro(page)).toHaveCSS('background-color', painel.fundo);
    await expect(filtro(page)).toHaveCSS('border-color', painel.contorno);
    await expect(filtro(page)).toHaveCSS('border-top-width', '1px');
    await expect(filtro(page).locator('svg')).toHaveCount(0);
    const p = await abrirFiltros(page);
    await expect(p.getByRole('searchbox')).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Buscar', exact: true })).toHaveCount(0);
    await expect(p.getByLabel('Situação', { exact: true })).toHaveValue('ativas');
    await expect(p.getByRole('combobox', { name: 'Subseção', exact: true })).toBeDisabled();
    const secao = p.getByRole('combobox', { name: 'Seção', exact: true });
    await secao.click();
    await expect(secao).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(secao).toHaveAttribute('aria-expanded', 'false');
    await expect(secao).toBeFocused();

    const nova = p.getByRole('button', { name: 'Nova seção', exact: true });
    const novaSubsecao = p.getByRole('button', { name: 'Nova subseção', exact: true });
    await expect(novaSubsecao).toBeVisible();
    await expect(novaSubsecao).toBeDisabled();
    await p.getByLabel('Tipo', { exact: true }).selectOption('PRATO');
    await nova.click();
    const criacao = page.getByRole('dialog', { name: 'Nova seção', exact: true });
    await expect(criacao).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(criacao).toBeHidden();
    await expect(nova).toBeFocused();
    await expect(p.getByLabel('Tipo', { exact: true })).toHaveValue('PRATO');
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(filtro(page)).toBeFocused();
    expect(page.url()).toBe(antes);
    await abrirFiltros(page);
    await expect(p.getByLabel('Tipo', { exact: true })).toHaveValue('');
    await expect(limpar(p)).toHaveCount(0);
  });

  test('o período permanece após nova leitura e a curva aguarda vendas por item', async ({ page }) => {
    await abrir(page, lista);
    const indicadores = page.getByRole('region', { name: 'Indicadores das fichas' });
    for (const nome of ['CMV Teórico · iFood', 'Distribuição dos faróis', 'Saúde das fichas', 'Vendas no período', 'Curva ABC · faturamento']) {
      await expect(indicadores.getByText(nome, { exact: true })).toBeVisible();
    }
    await expect(indicadores).toContainText('C10');
    await expect(indicadores).not.toContainText('R$');
    await filtro(page).press('Enter');
    const p = janela(page);
    const de = p.getByLabel('De', { exact: true });
    const ate = p.getByLabel('Até', { exact: true });
    await expect(p.getByRole('combobox', { name: 'Curva ABC' })).toBeDisabled();
    await de.fill('2026-12-15');
    await ate.fill('2026-12-01');
    await aplicar(p).click();
    await expect(p).toBeVisible();
    await ate.fill('2026-12-30');
    await aplicar(p).click();
    await page.waitForURL(u => u.searchParams.get('vendasDe') === '2026-12-15' && u.searchParams.get('vendasAte') === '2026-12-30');
    await page.reload();
    await expect(page.getByText('Vendas iFood · 15/12/2026 a 30/12/2026')).toBeVisible();
    await indicadores.getByRole('link', { name: /Saúde das fichas/ }).click();
    await page.waitForURL(u => u.searchParams.get('tipo') === 'PRATO' && u.searchParams.get('vendasAte') === '2026-12-30');
    await abrirFiltros(page);
    await expect(de).toHaveValue('2026-12-15');
    await expect(ate).toHaveValue('2026-12-30');
    await de.fill('2026-12-01');
    await ate.fill('');
    const descartar = p.getByRole('button', { name: 'Descartar alterações', exact: true });
    await descartar.click();
    await expect(de).toHaveValue('2026-12-15');
    await expect(ate).toHaveValue('2026-12-30');
    await expect(descartar).toHaveCount(0);
    await expect(p.getByLabel('Situação', { exact: true })).toBeFocused();
  });

  test('o GET conserva pares de meta e faixa na busca, ignora alterações descartadas e limpa sem perder o nome', async ({ page }) => {
    await abrir(page, lista);
    const p = await abrirFiltros(page);
    await mais(p).click();
    for (const [titulo, nome, valores] of [['Comparação com a meta', 'cmv', metas], ['Faixa do farol', 'faixaCmv', faixas]] as const) {
      const resumo = p.locator('summary').filter({ hasText: titulo });
      await resumo.click();
      for (const valor of valores) await p.locator('input[name="' + nome + '"][value="' + valor + '"]').check();
      await resumo.click();
    }
    await aplicar(p).click();
    await page.waitForURL(u => u.searchParams.has('cmv'));
    await expect(p).toBeHidden();
    conferirPares(page);
    await abrirFiltros(page);
    if (await mais(p).getAttribute('aria-expanded') === 'false') await mais(p).click();
    await expect(p.locator('input[name="cmv"]:checked')).toHaveCount(2);
    await expect(p.locator('input[name="faixaCmv"]:checked')).toHaveCount(2);
    await p.getByLabel('Tipo', { exact: true }).selectOption('PRATO');
    await page.keyboard.press('Escape');
    await expect(filtro(page)).toBeFocused();
    const nome = dados().alfa.ficha.nome;
    await busca(page).fill(nome);
    await buscar(page).click();
    await page.waitForURL(u => u.searchParams.get('q') === nome);
    conferirPares(page);
    expect(new URL(page.url()).searchParams.get('tipo') || '').toBe('');
    await busca(page).fill('Rascunho sem buscar');
    await abrirFiltros(page);
    await limpar(p).click();
    await page.waitForURL(u => !u.searchParams.has('cmv'));
    await expect(p).toBeHidden();
    expect([...new URL(page.url()).searchParams]).toEqual([['q', nome]]);
    await expect(busca(page)).toHaveValue(nome);
    await expect(page.getByText(nome, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

  test('a 320, 390 e 430 px o formulário cabe na tela e mantém alvos de 44 px', async ({ page }) => {
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      await abrir(page, lista + '?tipo=PRATO');
      const semRolagem = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      expect(await semRolagem(), width + ' px, lista').toBe(true);
      for (const alvo of [busca(page), buscar(page), filtro(page)]) await alvoDe44(alvo);
      const p = await abrirFiltros(page);
      await expect(aplicar(p)).toBeInViewport();
      for (const rotulo of ['Seção', 'Subseção', 'Tipo', 'Situação']) await alvoDe44(p.getByLabel(rotulo, { exact: true }));
      for (const alvo of [mais(p), aplicar(p), limpar(p), p.getByRole('button', { name: 'Fechar', exact: true }),
        p.getByRole('button', { name: 'Nova seção' }), p.getByRole('button', { name: 'Nova subseção' })]) await alvoDe44(alvo);
      await mais(p).click();
      await alvoDe44(p.locator('label').filter({ hasText: 'Só custo incompleto' }));
      await expect(aplicar(p)).toBeInViewport();
      expect(await semRolagem(), width + ' px, aberto').toBe(true);
      expect(await p.evaluate(el => {
        const caixa = el.getBoundingClientRect();
        return caixa.left >= 0 && caixa.right <= innerWidth && [el, ...el.querySelectorAll('form')].every(x => x.scrollWidth <= x.clientWidth);
      }), width + ' px, janela e formulário').toBe(true);
      // Um controle pode ter foco e ainda estar atrás do rodapé fixo. Use Tab sem rolar até o alvo pelo Playwright.
      const resumos = p.locator('#fichas-mais-filtros summary');
      await expect(resumos).toHaveCount(2);
      for (const resumo of await resumos.all()) await resumo.press('Enter');
      await expect(p.locator('#fichas-mais-filtros details[open]')).toHaveCount(2);
      await resumos.first().focus();
      const passos = p.locator('#fichas-mais-filtros details[open] :is(summary, input[type="checkbox"])');
      const total = await passos.count();
      expect(total).toBeGreaterThan(2);
      for (let i = 1; i < total; i++) {
        await page.keyboard.press('Tab');
        const campo = passos.nth(i);
        await expect(campo).toBeFocused();
        expect(await campo.evaluate(el => {
          const caixa = el.getBoundingClientRect();
          const centro = document.elementFromPoint(caixa.left + caixa.width / 2, caixa.top + caixa.height / 2);
          return centro !== null && el.contains(centro);
        }), `${width} px, foco visível no passo ${i}`).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(p).toBeHidden();
    }
  });
});

test.describe('Perfil próprio · só consulta fichas', () => {
  test.use({ storageState: sessaoDe('proprio') });

  test('um link antigo não libera custos, CMV ou gestão e a busca não reenvia critérios restritos', async ({ page }) => {
    await abrir(page, lista + '?tipo=PRATO&custo=incompleto&preco=pendente&cmv=LOJA-acima&faixaCmv=DELIVERY_PROPRIO-critico&vendasDe=2026-12-01&vendasAte=2026-12-30');
    const restritos = page.locator('[name="preco"], [name="custo"], [name="cmv"], [name="faixaCmv"], [name="vendasDe"], [name="vendasAte"]');
    await expect(page.getByRole('region', { name: 'Indicadores das fichas' })).toHaveCount(0);
    await expect(restritos).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Remover (Meta:|Faixa:|Só custo|Preço de venda a definir)/ })).toHaveCount(0);
    const p = await abrirFiltros(page);
    await expect(p.getByLabel('Tipo', { exact: true })).toHaveValue('PRATO');
    await expect(p.getByRole('button', { name: /^(Mais filtros|Nova seção|Nova subseção)/ })).toHaveCount(0);
    await expect(p).not.toContainText(/Custo|CMV|Faixa do farol/i);
    await expect(restritos).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(filtro(page)).toBeFocused();
    const nome = dados().alfa.ficha.nome;
    await busca(page).fill(nome);
    await buscar(page).click();
    await page.waitForURL(u => u.searchParams.get('q') === nome);
    const query = new URL(page.url()).searchParams;
    expect(query.get('tipo')).toBe('PRATO');
    for (const chave of ['custo', 'preco', 'cmv', 'faixaCmv', 'vendasDe', 'vendasAte']) expect(query.has(chave), chave).toBe(false);
  });
});
