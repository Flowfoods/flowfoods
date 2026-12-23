/**
 * Filtros de Insumos no botão Filtro com pop-up (decisão 551; pedido INS-FILTROS-POPUP de Rodolfo em 12/12/2026), no build real.
 *
 * O que só o navegador mostra:
 * - a lista abre sem o bloco de filtros; à vista ficam a busca e um botão vermelho escrito Filtro;
 * - o pop-up traz todos os filtros pedidos, com o texto de ajuda do Cadastro incompleto; Escape fecha sem mudar nada e
 *   devolve o foco ao botão;
 * - aplicar leva os filtros ao endereço (a ordem fica) e eles continuam valendo com o pop-up fechado, na busca e ao reabrir;
 *   Limpar, no pop-up, tira só os filtros dele (a busca fica);
 * - no celular (320, 390 e 430 px), nada rola de lado, os controles têm 44 px e o Aplicar filtros fica à vista com o pop-up aberto.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, fecharAjudaQuandoAbrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

const busca = (page: Page) => page.locator('form[role="search"][action="/erp/insumos"]');
const botaoFiltro = (page: Page) => page.getByRole('button', { name: 'Filtro', exact: true });
const popup = (page: Page) => page.getByRole('dialog', { name: 'Filtros' });
const naLista = (page: Page, nome: string) => page.getByText(nome, { exact: true }).filter({ visible: true });

/** A cor de ação do ERP (o vermelho do botão principal), como o navegador a pinta. */
const vermelhoDaAcao = (page: Page) =>
  page.evaluate(() => {
    const amostra = document.createElement('span');
    amostra.className = 'bg-acao';
    document.querySelector('.ff-app')!.appendChild(amostra);
    const cor = getComputedStyle(amostra).backgroundColor;
    amostra.remove();
    return cor;
  });

async function alvoDe44(controle: Locator, nome: string) {
  await expect(controle, nome).toBeVisible();
  const caixa = await controle.boundingBox();
  expect(caixa?.width ?? 0, nome + ': largura').toBeGreaterThanOrEqual(44);
  expect(caixa?.height ?? 0, `${nome}: altura`).toBeGreaterThanOrEqual(44);
}

test('a lista abre sem o bloco de filtros; o botão Filtro, vermelho, abre o pop-up com todos eles; Escape fecha sem mudar nada', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/insumos');
  // Nenhum filtro à vista: só a busca e o botão.
  for (const id of ['insumos-categoria', 'insumos-conservacao', 'insumos-tipo', 'insumos-situacao', 'insumos-marca']) {
    await expect(page.locator(`#${id}`), id).toHaveCount(0);
  }
  await expect(page.getByRole('checkbox', { name: 'Só sem custo' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Cadastro incompleto' })).toHaveCount(0);
  await expect(busca(page).getByRole('searchbox')).toBeVisible();
  await expect(busca(page).getByRole('button', { name: 'Buscar' })).toBeVisible();

  const filtro = botaoFiltro(page);
  await expect(filtro).toBeVisible();
  await expect(filtro).toHaveText('Filtro');
  await expect(filtro).toHaveAttribute('aria-expanded', 'false');
  expect(await filtro.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(await vermelhoDaAcao(page));

  await filtro.click();
  const p = popup(page);
  await expect(p).toBeVisible();
  await expect(filtro).toHaveAttribute('aria-expanded', 'true');
  // O que Rodolfo pediu dentro do pop-up, cada um com o seu texto padrão.
  const padroes: [string, string][] = [
    ['Categoria', 'Todas as categorias'],
    ['Conservação', 'Todas as conservações'],
    ['Tipo', 'Todos os tipos'],
    ['Situação', 'Ativos'],
    ['Marca de referência', 'Todas as marcas'],
  ];
  for (const [rotulo, texto] of padroes) {
    const campo = p.getByLabel(rotulo, { exact: true });
    await expect(campo, rotulo).toBeVisible();
    expect(await campo.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent), rotulo).toBe(texto);
  }
  await expect(p.getByRole('checkbox', { name: 'Só sem custo' })).not.toBeChecked();
  await expect(p.getByRole('checkbox', { name: 'Cadastro incompleto' })).not.toBeChecked();
  await expect(p.getByText(/^Cadastro incompleto: sem categoria/)).toBeVisible();
  await expect(p.getByRole('button', { name: 'Aplicar filtros' })).toBeVisible();
  // Sem filtro do pop-up valendo, não há o que limpar.
  await expect(p.getByRole('link', { name: 'Limpar os filtros' })).toHaveCount(0);

  const antes = page.url();
  await p.getByLabel('Tipo', { exact: true }).selectOption('EMBALAGEM');
  await page.keyboard.press('Escape');
  await expect(p).toBeHidden();
  await expect(filtro).toBeFocused();
  await expect(filtro).toHaveAttribute('aria-expanded', 'false');
  // Fechar sem aplicar não muda o endereço nem a lista.
  expect(page.url()).toBe(antes);
  await expect(naLista(page, 'Picles de pepino').first()).toBeVisible();
});

test('aplicar leva os filtros ao endereço; eles valem com o pop-up fechado, na busca e ao reabrir; Limpar tira só os do pop-up', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/insumos?ordem=custo&dir=desc');
  await botaoFiltro(page).click();
  await popup(page).getByLabel('Tipo', { exact: true }).selectOption('EMBALAGEM');
  await popup(page).getByRole('button', { name: 'Aplicar filtros' }).click();
  await page.waitForURL((u) => u.searchParams.get('tipo') === 'EMBALAGEM');

  let url = new URL(page.url());
  expect(url.searchParams.get('ordem')).toBe('custo');
  expect(url.searchParams.get('dir')).toBe('desc');
  expect(url.searchParams.has('pagina')).toBe(false);
  await expect(popup(page)).toBeHidden();
  await expect(naLista(page, 'Caixa kraft hambúrguer').first()).toBeVisible();
  await expect(naLista(page, 'Picles de pepino')).toHaveCount(0);
  const ativos = page.getByRole('group', { name: 'Filtros ativos' });
  await expect(ativos.getByRole('link', { name: /^Tipo: Embalagem/ })).toBeVisible();

  // A busca, fora do pop-up, leva junto o filtro que está valendo.
  await busca(page).getByRole('searchbox').fill('guardanapo');
  await busca(page).getByRole('button', { name: 'Buscar' }).click();
  await page.waitForURL((u) => u.searchParams.get('q') === 'guardanapo');
  url = new URL(page.url());
  expect(url.searchParams.get('tipo')).toBe('EMBALAGEM');
  expect(url.searchParams.get('ordem')).toBe('custo');
  expect(url.searchParams.get('dir')).toBe('desc');
  await expect(naLista(page, 'Guardanapo de papel').first()).toBeVisible();
  await expect(naLista(page, 'Caixa kraft hambúrguer')).toHaveCount(0);

  // Reaberto, o pop-up mostra o que está valendo; marcar mais um e aplicar soma ao que havia.
  await botaoFiltro(page).click();
  await expect(popup(page).getByLabel('Tipo', { exact: true })).toHaveValue('EMBALAGEM');
  await popup(page).getByRole('checkbox', { name: 'Cadastro incompleto' }).check();
  await popup(page).getByRole('button', { name: 'Aplicar filtros' }).click();
  await page.waitForURL((u) => u.searchParams.get('incompleto') === '1');
  url = new URL(page.url());
  expect(url.searchParams.get('q')).toBe('guardanapo');
  expect(url.searchParams.get('tipo')).toBe('EMBALAGEM');

  // Limpar, no pop-up, tira os filtros dele; a busca e a ordem ficam.
  await botaoFiltro(page).click();
  await popup(page).getByRole('link', { name: 'Limpar os filtros' }).press('Enter');
  await page.waitForURL((u) => !u.searchParams.has('tipo'));
  url = new URL(page.url());
  expect(url.searchParams.get('q')).toBe('guardanapo');
  expect(url.searchParams.get('ordem')).toBe('custo');
  expect(url.searchParams.get('dir')).toBe('desc');
  expect(url.searchParams.has('incompleto')).toBe(false);
  await expect(popup(page)).toBeHidden();
  await expect(botaoFiltro(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(busca(page)).toHaveCount(1);
  await expect(busca(page).getByRole('searchbox')).toHaveValue('guardanapo');
  await expect(busca(page).locator('input[name="tipo"]')).toHaveCount(0);
  // A busca já recebeu a nova URL. Dá para reabrir com o teclado sem procurar o botão outra vez.
  await expect(botaoFiltro(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(popup(page).getByLabel('Tipo', { exact: true })).toHaveValue('');
  await expect(popup(page).getByRole('checkbox', { name: 'Cadastro incompleto' })).not.toBeChecked();
  await page.goBack();
  await expect(busca(page).locator('input[name="tipo"]')).toHaveValue('EMBALAGEM');
  await expect(popup(page)).toBeHidden();
  await page.goForward();
  await expect(busca(page).locator('input[name="tipo"]')).toHaveCount(0);
  await expect(popup(page)).toBeHidden();
});

test('no celular, nada rola de lado, os controles têm 44 px e o Aplicar filtros fica à vista com o pop-up aberto', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Só o projeto do celular (390 px, toque).');
  await fecharAjudaQuandoAbrir(page);
  for (const largura of [390, 320, 430]) {
    await page.setViewportSize({ width: largura, height: largura === 320 ? 640 : 844 });
    await abrir(page, '/erp/insumos?tipo=EMBALAGEM');
    const semRolagemLateral = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(await semRolagemLateral(), `${largura} px, fechado`).toBe(true);
    // O texto de exemplo da busca aparece inteiro a partir de 360 px: o Filtro desce para a linha de baixo quando falta espaço.
    if (largura === 390) {
      const cabe = await busca(page)
        .getByRole('searchbox')
        .evaluate((el: HTMLInputElement) => {
          const cs = getComputedStyle(el);
          const medida = document.createElement('canvas').getContext('2d')!;
          medida.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const largo = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((s, k) => s - parseFloat(cs[k as 'paddingLeft']), el.getBoundingClientRect().width);
          return medida.measureText(el.placeholder).width <= largo;
        });
      expect(cabe, '390 px: o texto de exemplo da busca aparece inteiro').toBe(true);
    }
    await alvoDe44(busca(page).getByRole('searchbox'), `${largura} px · busca`);
    await alvoDe44(busca(page).getByRole('button', { name: 'Buscar' }), `${largura} px · Buscar`);
    await alvoDe44(botaoFiltro(page), `${largura} px · Filtro`);
    // O texto de seleção cresce para “Desmarcar”. A ajuda deve caber também nesse estado.
    const marcar = page.getByRole('button', { name: 'Marcar todos desta página', exact: true });
    const desmarcar = page.getByRole('button', { name: 'Desmarcar todos desta página', exact: true });
    await alvoDe44(marcar, `${largura} px · Marcar todos`);
    await marcar.click();
    await alvoDe44(desmarcar, `${largura} px · Desmarcar todos`);
    expect(await semRolagemLateral(), `${largura} px, seleção de todos`).toBe(true);
    await desmarcar.click();
    await expect(marcar).toBeVisible();
    expect(await semRolagemLateral(), `${largura} px, seleção limpa`).toBe(true);
    // O rodapé do pop-up não é barra fixa de salvar: abrir não tira a reserva da barra de Módulos nem mexe no conteúdo por baixo.
    const fundo = () =>
      page.evaluate(() => ({
        reserva: getComputedStyle(document.getElementById('conteudo')!).paddingBottom,
        barrasDeSalvar: document.querySelectorAll('[data-barra-fixa]').length,
      }));
    const antes = await fundo();

    await botaoFiltro(page).click();
    const p = popup(page);
    await expect(p).toBeVisible();
    // A entrada do diálogo começa em escala 0,98. Meça os alvos só quando ele atingir o tamanho final.
    await p.evaluate(async el => {
      await Promise.all(el.getAnimations().map(a => a.finished));
    });
    expect(await fundo(), `${largura} px: o conteúdo por baixo não mexe`).toEqual(antes);
    expect(antes.barrasDeSalvar).toBe(0);
    expect(await semRolagemLateral(), `${largura} px, aberto`).toBe(true);
    const caixa = await p.boundingBox();
    expect(caixa!.x, `${largura} px: pop-up dentro da tela`).toBeGreaterThanOrEqual(0);
    expect(caixa!.x + caixa!.width).toBeLessThanOrEqual(largura);
    // O rodapé fica preso embaixo do pop-up: Aplicar filtros aparece sem rolar, mesmo com os campos rolando.
    await expect(p.getByRole('button', { name: 'Aplicar filtros' })).toBeInViewport();
    await alvoDe44(p.getByRole('button', { name: 'Aplicar filtros' }), `${largura} px · Aplicar filtros`);
    await alvoDe44(p.getByRole('link', { name: 'Limpar os filtros' }), `${largura} px · Limpar`);
    await alvoDe44(p.getByRole('button', { name: 'Fechar' }), `${largura} px · Fechar`);
    for (const rotulo of ['Categoria', 'Conservação', 'Tipo', 'Situação', 'Marca de referência']) {
      await alvoDe44(p.getByLabel(rotulo, { exact: true }), `${largura} px · ${rotulo}`);
    }
    for (const nome of ['Só sem custo', 'Cadastro incompleto']) {
      const rotulo = p.locator('label').filter({ has: page.getByRole('checkbox', { name: nome, exact: true }) });
      await alvoDe44(rotulo, largura + ' px · ' + nome);
    }
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();

    const marca = 'W'.repeat(80);
    await abrir(page, '/erp/insumos?marca=' + marca);
    const ativos = page.getByRole('group', { name: 'Filtros ativos' });
    await expect(ativos.getByRole('link', { name: /^Marca:/ })).toContainText(marca);
    expect(await semRolagemLateral(), `${largura} px, marca sem espaços`).toBe(true);
  }
});
