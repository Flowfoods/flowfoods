/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo; DECISOES 548): na lista de fichas, a Saúde abre fechada
 * numa linha com pratos prontos e o resumo de cada canal; abre ao tocar e o aparelho lembra a escolha DA PESSOA num cookie
 * que o servidor lê — a página já chega como a pessoa deixou. Outra pessoa no MESMO aparelho (mesmo cookie, outra sessão)
 * começa fechada, e quem abre o parceiro pelo Barney é outra pessoa (outra entrada), mesmo no mesmo aparelho. Quem
 * grava é a rota `POST .../fichas/saude` (204 com o cookie, a pessoa vem da sessão): uma ação do servidor faria o Next
 * montar a página inteira de novo a cada toque. Se a Saúde voltar a gravar por ação, `guardaSaude` não vê o pedido.
 * Voltar pelo histórico mostra a escolha de agora (o Next reaproveita a página guardada), sem pedir nada; a página
 * montada de novo na mesma URL (aqui, ao trocar o tema) com um toque ainda a caminho não desfaz o toque nem grava o
 * valor velho, e ir a uma ficha e voltar continua mostrando o que estava na tela; se outra pessoa entra por outra aba,
 * a próxima montagem desta aba mostra a Saúde dela; sem sessão, o toque não baixa a tela de entrar.
 */

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hash } from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { abrir, dados, fecharAjudaQuandoAbrir, sessaoDe } from './apoio';

test.use({ storageState: sessaoDe('dono') });

const saudeDa = (page: Page) => page.locator('details', { has: page.getByRole('heading', { name: 'Saúde do cardápio' }) });
/** O valor do cookie como o servidor o lê (o Next grava codificado: ":" e "|" viram %3A e %7C). */
const cookieDaSaude = async (contexto: BrowserContext) =>
  decodeURIComponent((await contexto.cookies()).find((c) => c.name === 'ff_saude')?.value ?? '');

/** O que o SERVIDOR entrega, antes de qualquer JavaScript: a Saúde aberta ou fechada como a pessoa deixou. */
async function chegaAberta(page: Page, caminho: string) {
  const html = await (await page.request.get(caminho)).text();
  const detalhes = html.match(/<details[^>]*>(?=(?:(?!<\/details>)[\s\S])*Saúde do cardápio)/)?.[0];
  expect(detalhes, `${caminho}: a Saúde está na resposta do servidor`).toBeTruthy();
  return /\sopen=""/.test(detalhes!);
}

/** O pedido que guarda a escolha: só a rota da Saúde, ao lado da lista (`<lista>/saude`). */
const guardaSaude = (page: Page, lista: string) =>
  page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `${lista}/saude`);

test('preço a definir em três canais leva a uma única ficha e o filtro pode ser removido', async ({ page }) => {
  const db = new PrismaClient();
  const canais = ['LOJA', 'DELIVERY_PROPRIO', 'IFOOD'] as const;
  const ids = canais.map(() => randomUUID());
  try {
    const { parceiroId } = await db.fichaTecnica.findUniqueOrThrow({
      where: { id: dados().alfa.ficha.id }, select: { parceiroId: true },
    });
    // A ficha sintética tem custo, mas nenhum preço. Guardar apenas os IDs criados neste teste.
    await db.canalConfig.createMany({
      data: canais.map((canal, i) => ({ id: ids[i], parceiroId, canal, metaCmvPadraoBp: 3000 })),
      skipDuplicates: true,
    });
    await fecharAjudaQuandoAbrir(page);
    await abrir(page, '/erp/fichas');
    const painel = saudeDa(page);
    await painel.locator('summary').press('Enter');
    await expect(painel.getByText('Definir o preço de 1 prato', { exact: true })).toBeVisible();
    const atalho = painel.getByRole('link', { name: 'Ver os sem preço', exact: true });
    await expect(atalho).toHaveAttribute('href', '/erp/fichas?preco=pendente');
    await atalho.click();
    await expect(page).toHaveURL(/\/erp\/fichas\?preco=pendente$/);
    await page.reload();
    const ficha = page.locator(`a[href^="/erp/fichas/${dados().alfa.ficha.id}?"]:visible`).first();
    await expect(ficha).toBeVisible();
    await expect(ficha).toHaveAttribute('href', /de=preco%3Dpendente/);
    await page.getByRole('button', { name: 'Filtro', exact: true }).click();
    const popup = page.getByRole('dialog', { name: 'Filtros' });
    await popup.getByRole('button', { name: /^Mais filtros/ }).click();
    await expect(popup.getByRole('checkbox', { name: /^Preço de venda a definir/ })).toBeChecked();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Remover Preço de venda a definir' }).click();
    await expect(page).toHaveURL(/\/erp\/fichas$/);
    await expect(painel).toBeVisible();
  } finally {
    await db.canalConfig.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  }
});

test('a saúde chega como a pessoa deixou neste aparelho; outra pessoa no mesmo aparelho começa fechada', async ({ page, browser, baseURL }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/fichas');
  const saude = saudeDa(page);
  await expect(saude).toHaveCount(1);
  await expect(saude).not.toHaveAttribute('open');
  // A linha fechada: pratos prontos e cada canal com as contas das barras (nunca "0 na meta").
  const linha = saude.locator('summary');
  await expect(linha).toContainText(/\d+ de \d+ pratos? prontos? · Loja: /);
  await expect(linha).toContainText('Delivery: ');
  await expect(linha).toContainText('iFood: ');
  await expect(linha).not.toContainText(/(?<![\d.])0\s(na\smeta|acima|sem\sdados)/);
  await expect(saude.getByText('Pratos prontos para decidir o preço', { exact: true })).toBeHidden();

  const guardou = guardaSaude(page, '/erp/fichas');
  await linha.click();
  await expect(saude).toHaveAttribute('open', '');
  // Guardou pela rota, com só a escolha no corpo (a pessoa vem da sessão), e a resposta é só o 204 (que não tem corpo; o
  // Chrome nem guarda o corpo de um pedido keepalive para o teste ler).
  const resposta = await guardou;
  expect(resposta.status()).toBe(204);
  expect(resposta.request().postDataJSON()).toEqual({ aberta: true });
  await expect(saude.getByText('Pratos prontos para decidir o preço', { exact: true })).toBeVisible();
  await expect(saude.getByText('Ocultar detalhes')).toBeVisible();
  // Sinal explícito de que a escolha foi guardada: o cookie do aparelho já tem esta pessoa, e só ela.
  await expect.poll(() => cookieDaSaude(page.context())).toMatch(/^erp:[\w-]+$/);
  const doDono = await cookieDaSaude(page.context());

  // Recarregar: o servidor já entrega aberta (nada de abrir depois de carregar).
  expect(await chegaAberta(page, '/erp/fichas')).toBe(true);
  await page.reload();
  await expect(saudeDa(page)).toHaveAttribute('open', '');

  // Mesmo aparelho (o cookie do dono), outra pessoa (sessão do gerente): começa fechada, já no servidor.
  const outro = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: sessaoDe('gerente') });
  await outro.addCookies((await page.context().cookies()).filter((c) => c.name === 'ff_saude'));
  const outraPagina = await outro.newPage();
  expect(await chegaAberta(outraPagina, '/erp/fichas')).toBe(false);
  await fecharAjudaQuandoAbrir(outraPagina);
  await abrir(outraPagina, '/erp/fichas');
  await expect(saudeDa(outraPagina)).not.toHaveAttribute('open');
  expect(await cookieDaSaude(outro)).toBe(doDono);
  await outro.close();

  // Fechar também fica lembrado: o dono sai do cookie e a página chega fechada.
  const fechou = guardaSaude(page, '/erp/fichas');
  await saudeDa(page).locator('summary').click();
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  expect((await fechou).request().postDataJSON()).toEqual({ aberta: false });
  await expect.poll(() => cookieDaSaude(page.context())).toBe('');
  expect(await chegaAberta(page, '/erp/fichas')).toBe(false);
  await page.reload();
  await expect(saudeDa(page)).not.toHaveAttribute('open');
});

test('um toque antes de a página terminar de carregar também fica guardado', async ({ page }) => {
  // Segura o JavaScript da página: a lista chega do servidor e o <details> já abre e fecha, mas o React ainda não está lá.
  let liberar!: () => void;
  const segura = new Promise<void>((r) => {
    liberar = r;
  });
  await page.route('**/_next/static/chunks/**/*.js', async (rota) => {
    await segura;
    await rota.continue();
  });
  await page.goto('/erp/fichas', { waitUntil: 'domcontentloaded' });
  const saude = saudeDa(page);
  await expect(saude).not.toHaveAttribute('open');
  await saude.locator('summary').click();
  await expect(saude).toHaveAttribute('open', '');

  // Ao carregar, a página confere como o <details> ficou e guarda a escolha.
  const guardou = guardaSaude(page, '/erp/fichas');
  liberar();
  const resposta = await guardou;
  expect(resposta.status()).toBe(204);
  expect(resposta.request().postDataJSON()).toEqual({ aberta: true });
  await expect.poll(() => cookieDaSaude(page.context())).toMatch(/^erp:[\w-]+$/);
  expect(await chegaAberta(page, '/erp/fichas')).toBe(true);
  await page.unroute('**/_next/static/chunks/**/*.js');

  // Depois de carregar, o toque segue o caminho normal (e deixa o aparelho como estava).
  await fecharAjudaQuandoAbrir(page);
  const fechou = guardaSaude(page, '/erp/fichas');
  await saude.locator('summary').click();
  expect((await fechou).request().postDataJSON()).toEqual({ aberta: false });
  await expect.poll(() => cookieDaSaude(page.context())).toBe('');
});

/** Todos os pedidos que guardam a Saúde nesta página, na ordem (o corpo de cada um). */
function pedidosDaSaude(page: Page, lista: string) {
  const corpos: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === `${lista}/saude`) corpos.push(r.postData() ?? '');
  });
  return corpos;
}

test('voltar pelo histórico mostra a escolha de agora, sem pedir nada', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  const pedidos = pedidosDaSaude(page, '/erp/fichas');
  const ficha = () => page.locator(`a[href="/erp/fichas/${dados().alfa.ficha.id}"]:visible`).first();
  const lista = (url: URL) => url.pathname === '/erp/fichas';

  // A página chegou fechada; a pessoa abre, vai a uma ficha e volta pelo navegador (no celular, o gesto de voltar).
  await abrir(page, '/erp/fichas');
  const guardou = guardaSaude(page, '/erp/fichas');
  await saudeDa(page).locator('summary').click();
  expect((await guardou).status()).toBe(204);
  await ficha().click();
  await expect(page).toHaveURL((url) => url.pathname === `/erp/fichas/${dados().alfa.ficha.id}`);
  await page.goBack();
  await expect(page).toHaveURL(lista);
  // O Next reaproveita a página de antes (que veio fechada), mas a Saúde aparece como a pessoa deixou.
  await expect(saudeDa(page)).toHaveAttribute('open', '');
  await expect(saudeDa(page).getByText('Pratos prontos para decidir o preço', { exact: true })).toBeVisible();

  // O contrário: a página chega aberta, a pessoa fecha, vai à ficha e volta: fechada.
  await page.reload();
  await expect(saudeDa(page)).toHaveAttribute('open', '');
  const fechou = guardaSaude(page, '/erp/fichas');
  await saudeDa(page).locator('summary').click();
  expect((await fechou).status()).toBe(204);
  await ficha().click();
  await expect(page).toHaveURL((url) => url.pathname === `/erp/fichas/${dados().alfa.ficha.id}`);
  await page.goBack();
  await expect(page).toHaveURL(lista);
  await expect(saudeDa(page)).not.toHaveAttribute('open');

  // Voltar não pediu nada: só os dois toques foram guardados, e o aparelho ficou com a última escolha.
  await expect.poll(() => cookieDaSaude(page.context())).toBe('');
  await page.waitForTimeout(500);
  expect(pedidos).toEqual([JSON.stringify({ aberta: true }), JSON.stringify({ aberta: false })]);
  expect(await chegaAberta(page, '/erp/fichas')).toBe(false);
});

test('página montada de novo na mesma URL com um toque ainda a caminho: fica como a pessoa deixou, sem gravar o valor velho', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  const pedidos = pedidosDaSaude(page, '/erp/fichas');
  await abrir(page, '/erp/fichas');
  const abriu = guardaSaude(page, '/erp/fichas');
  await saudeDa(page).locator('summary').click();
  expect((await abriu).status()).toBe(204);

  // O fechar fica no caminho (rede lenta) enquanto a página é montada de novo: trocar o tema faz o Next montar a mesma
  // URL sem trocar a Saúde, com o cookie de antes do toque (ainda "aberta").
  let soltar = () => {};
  const solto = new Promise<void>((ok) => (soltar = ok));
  await page.route('**/erp/fichas/saude', async (rota) => {
    await solto;
    await rota.continue();
  });
  await saudeDa(page).locator('summary').click();
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  const montou = page.waitForResponse(
    (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/erp/fichas' && r.request().headers()['rsc'] === '1',
  );
  // Ao rolar até Saúde, o menu fixo também oferece a conta. Use o botão original, identificado pelo cabeçalho.
  await page.getByRole('banner', { name: 'Identidade do sistema', exact: true }).getByRole('button', { name: /^Conta de / }).click();
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  await montou;
  await page.waitForTimeout(500);
  await expect(saudeDa(page)).not.toHaveAttribute('open');

  soltar();
  await expect.poll(() => cookieDaSaude(page.context())).toBe('');
  await page.waitForTimeout(500);
  await page.unroute('**/erp/fichas/saude');
  // Só os dois toques foram guardados, e o aparelho ficou com o último: fechada.
  expect(pedidos).toEqual([JSON.stringify({ aberta: true }), JSON.stringify({ aberta: false })]);
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  expect(await chegaAberta(page, '/erp/fichas')).toBe(false);

  // Ir a uma ficha e voltar: o Next reaproveita a página montada com o cookie de antes do fechar (aberta), mas a Saúde
  // mostra o que estava na tela, sem pedir nada.
  await page.locator(`a[href="/erp/fichas/${dados().alfa.ficha.id}"]:visible`).first().click();
  await page.waitForURL((url) => url.pathname === `/erp/fichas/${dados().alfa.ficha.id}`);
  await page.goBack();
  await page.waitForURL((url) => url.pathname === '/erp/fichas');
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  await page.waitForTimeout(500);
  expect(pedidos).toEqual([JSON.stringify({ aberta: true }), JSON.stringify({ aberta: false })]);
});

test('outra pessoa entra por outra aba: a próxima montagem desta aba mostra a Saúde dela, sem gravar nada', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  const pedidos = pedidosDaSaude(page, '/erp/fichas');
  await abrir(page, '/erp/fichas');
  const abriu = guardaSaude(page, '/erp/fichas');
  await saudeDa(page).locator('summary').click();
  expect((await abriu).status()).toBe(204);
  await expect.poll(() => cookieDaSaude(page.context())).toMatch(/^erp:[\w-]+$/);
  const doDono = await cookieDaSaude(page.context());

  // Em outra aba do mesmo navegador, o dono sai e o gerente entra: o aparelho passa a mandar a sessão do gerente.
  const { cookies } = JSON.parse(readFileSync(sessaoDe('gerente'), 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  await page.context().addCookies(cookies);

  // Nesta aba, a mesma URL é montada de novo (trocar o tema): a Saúde passa a ser a do gerente, que não a deixou aberta.
  const montou = page.waitForResponse(
    (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/erp/fichas' && r.request().headers()['rsc'] === '1',
  );
  await page.getByRole('banner', { name: 'Identidade do sistema', exact: true }).getByRole('button', { name: /^Conta de / }).click();
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  await montou;
  await expect(saudeDa(page)).not.toHaveAttribute('open');
  // Nada foi gravado em nome do gerente: só o toque do dono saiu, e o aparelho continua só com o dono.
  await page.waitForTimeout(500);
  expect(pedidos).toEqual([JSON.stringify({ aberta: true })]);
  expect(await cookieDaSaude(page.context())).toBe(doDono);
});

test('sem sessão, o toque não baixa a tela de entrar', async ({ page }) => {
  await fecharAjudaQuandoAbrir(page);
  await abrir(page, '/erp/fichas');
  // A sessão acaba com a página aberta (expirou, ou alguém saiu em outra aba).
  await page.context().clearCookies();
  // Só o que viria do desvio do próprio pedido da Saúde. Sem sessão, outros pedidos da página também vão para a tela de
  // entrar (os links pré-carregados e o card de ajuda); isso não é da Saúde. O Chrome registra o desvio mesmo sem
  // segui-lo, mas o cancela antes de qualquer resposta: o que conta é a tela de entrar não chegar.
  const entrar: string[] = [];
  page.on('response', (r) => {
    const origem = r.request().redirectedFrom();
    if (origem && new URL(origem.url()).pathname === '/erp/fichas/saude') entrar.push(`${r.status()} ${r.url()}`);
  });
  const guardou = guardaSaude(page, '/erp/fichas');
  await saudeDa(page).locator('summary').click();
  await expect(saudeDa(page)).toHaveAttribute('open', '');
  // O middleware desvia para a tela de entrar antes da rota; o navegador não segue o desvio.
  expect((await guardou).status()).toBe(307);
  await page.waitForTimeout(500);
  expect(entrar).toEqual([]);
  expect(await cookieDaSaude(page.context())).toBe('');
});

test('pelo Barney, quem abre o parceiro é outra pessoa: a escolha do dono no mesmo aparelho não vale para ela', async ({ browser, baseURL, page }) => {
  const db = new PrismaClient();
  const email = `${randomUUID()}@example.invalid`;
  const senha = randomUUID();
  const { isMobile, hasTouch } = test.info().project.use;
  // Aparelho limpo DE VERDADE: sem isto o contexto herda o `storageState` do dono (test.use) e a entrada na
  // administração encerra a sessão do dono no banco (porta única, aparelho compartilhado), derrubando outros testes.
  const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch, storageState: { cookies: [], origins: [] } });
  try {
    const { parceiro } = await db.loja.findUniqueOrThrow({ where: { id: dados().alfa.lojaPenha.id }, select: { parceiro: { select: { slug: true } } } });
    await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
    const admin = await contexto.newPage();
    await test.step('Entrar na administração', async () => {
      await admin.goto('/rodolfo/login');
      await admin.locator('#email').fill(email);
      await admin.locator('#senha').fill(senha);
      await admin.getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(admin).toHaveURL((url) => url.pathname === '/rodolfo', { timeout: 15_000 });
    });
    // O dono já deixou a Saúde aberta neste aparelho (o cookie é dele: "erp:<id>").
    const { id: donoId } = await db.usuarioErp.findUniqueOrThrow({ where: { email: dados().emails.dono }, select: { id: true } });
    await contexto.addCookies([{ name: 'ff_saude', value: `erp:${donoId}`, url: baseURL! }]);

    const caminho = `/rodolfo/erp/${parceiro.slug}/fichas`;
    expect(await chegaAberta(admin, caminho)).toBe(false);
    await fecharAjudaQuandoAbrir(admin);
    await abrir(admin, caminho);
    const saude = saudeDa(admin);
    await expect(saude).not.toHaveAttribute('open');
    const guardou = guardaSaude(admin, caminho);
    await saude.locator('summary').click();
    await expect(saude).toHaveAttribute('open', '');
    expect((await guardou).status()).toBe(204);
    // A administração entra na frente, como outra pessoa; a escolha do dono continua guardada.
    await expect.poll(() => cookieDaSaude(contexto)).toMatch(new RegExp(`^barney:[\\w-]+\\|erp:${donoId}$`));
    expect(await chegaAberta(admin, caminho)).toBe(true);
    // A sessão do dono (outro aparelho) continua viva: o servidor ainda entrega a lista com a Saúde (fechada: neste
    // aparelho do dono ninguém a abriu). Se esta entrada a tivesse encerrado, a resposta seria a tela de entrar.
    expect(await chegaAberta(page, '/erp/fichas')).toBe(false);
  } finally {
    await contexto.close();
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
