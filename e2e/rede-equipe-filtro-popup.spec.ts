/** Decisão 551 · botão Filtro em Rede e Equipe (histórico de alterações e equipe), no ERP e na janela de módulo do Barney. Somente massa local. */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrir, fecharAjudaQuandoAbrir, sessaoDe } from './apoio';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

const janela = (page: Page) => page.getByRole('dialog', { name: 'Filtros', exact: true });
const aplicar = (p: Locator) => p.getByRole('button', { name: 'Aplicar filtros', exact: true });
const limpar = (p: Locator) => p.getByRole('link', { name: 'Limpar os filtros', exact: true });

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await fecharAjudaQuandoAbrir(page);
});

/** Abre o pop-up pelo botão Filtro de `onde` (a página ou a janela de módulo) e confere foco, largura e alvos de toque. */
async function abrirFiltros(page: Page, onde: Page | Locator = page) {
  const botao = onde.getByRole('button', { name: 'Filtro', exact: true });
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
    'pop-up sem rolagem lateral',
  ).toBe(true);
  const alvos = await p.locator('select:visible').all();
  if (await limpar(p).count()) alvos.push(limpar(p));
  for (const alvo of [botao, aplicar(p), p.getByRole('button', { name: 'Fechar', exact: true }), ...alvos]) {
    const caixa = await alvo.boundingBox();
    expect(caixa?.height ?? 0, 'altura de ' + alvo).toBeGreaterThanOrEqual(44);
    expect(caixa?.width ?? 0, 'largura de ' + alvo).toBeGreaterThanOrEqual(44);
  }
  return { p, botao };
}

test.describe('Dono da rede', () => {
  test.use({ storageState: sessaoDe('dono') });

  test('histórico de alterações: o tipo de registro vai pelo pop-up, Escape descarta e Limpar volta a Tudo', async ({ page }) => {
    await abrir(page, '/erp/historico');
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
    let { p, botao } = await abrirFiltros(page);
    await expect(limpar(p)).toHaveCount(0);
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.searchParams.get('entidade') === 'Loja');
    await expect(p).toBeHidden();
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    ({ p, botao } = await abrirFiltros(page));
    await p.locator('select[name="entidade"]').selectOption('Marca');
    const antes = page.url();
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    expect(page.url()).toBe(antes);
    ({ p } = await abrirFiltros(page));
    await expect(p.locator('select[name="entidade"]')).toHaveValue('Loja');
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.get('entidade'));
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
  });

  test('equipe: o título recebe o foco ao retirar o último setor sem pessoas associadas', async ({ page }) => {
    const titulo = page.getByRole('heading', { name: 'Pessoas com acesso', exact: true });
    for (const modo of ['limpar', 'aplicar']) {
      await abrir(page, '/erp/equipe?setor=COZINHA');
      const { p, botao } = await abrirFiltros(page);
      if (modo === 'limpar') {
        await limpar(p).press('Enter');
      } else {
        await p.getByLabel('Setor', { exact: true }).selectOption('');
        await aplicar(p).press('Enter');
      }
      await expect(page).toHaveURL((u) => u.pathname === '/erp/equipe' && !u.search);
      await expect(botao).toHaveCount(0);
      await expect(titulo).toBeFocused({ timeout: 2500 });
    }
  });

  test('histórico: voltar fecha a seleção em curso e avançar não reabre o filtro', async ({ page }) => {
    await abrir(page, '/erp/historico');
    const { p, botao } = await abrirFiltros(page);
    await p.getByLabel('Alterações de').selectOption('Loja');
    await aplicar(p).click();
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    await abrirFiltros(page);
    await p.getByLabel('Alterações de').selectOption('Marca');
    await page.goBack();
    await expect(page.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    await page.goForward();
    await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    await expect(p).toBeHidden();
  });

  test('equipe: o setor do link abre escolhido, Escape descarta, Aplicar e Limpar voltam a todos os setores', async ({ page }) => {
    await abrir(page, '/erp/equipe?setor=COZINHA');
    await expect(page.getByText('Setor: Cozinha', { exact: true })).toBeVisible();
    const nome = page.locator('#nova-pessoa input[name="nome"]');
    await nome.fill('Rascunho da equipe');
    let { p, botao } = await abrirFiltros(page);
    const setor = p.locator('select[name="setor"]');
    await expect(setor).toHaveValue('COZINHA');
    await setor.selectOption('');
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    expect(new URL(page.url()).searchParams.get('setor')).toBe('COZINHA');
    ({ p } = await abrirFiltros(page));
    await expect(setor).toHaveValue('COZINHA');
    await aplicar(p).click();
    await expect(p).toBeHidden();
    await expect(nome).toHaveValue('Rascunho da equipe');
    ({ p } = await abrirFiltros(page));
    await setor.selectOption('');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.get('setor'));
    await expect(p).toBeHidden();
    await expect(nome).toHaveValue('Rascunho da equipe');

    await abrir(page, '/erp/equipe?setor=COZINHA');
    ({ p } = await abrirFiltros(page));
    await limpar(p).click();
    await expect(page).toHaveURL((u) => !u.searchParams.has('setor'));
  });
});

test('Barney: na janela de módulo, o filtro do Histórico fica na janela e o Escape fecha só o pop-up', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((d) => !['localhost', '127.0.0.1'].includes(new URL(d).hostname))) {
    throw new Error('Use o servidor e o banco locais.');
  }
  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  try {
    await entrarNoBarney(page, usuario);
    // Um link direto de Equipe mantém a navegação em tela inteira. A janela nasce no início do parceiro.
    const modulo = await abrirEquipeNaJanela(page);
    await modulo.getByRole('link', { name: 'Ver o histórico completo', exact: true }).click();
    await expect(modulo).toBeVisible();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/erp/teste-casa-alfa/historico' && u.searchParams.get('entidade') === 'AcessoParceiro');
    await expect(modulo.getByText('Alterações de: Acessos', { exact: true })).toBeVisible();

    let { p, botao } = await abrirFiltros(page, modulo);
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await page.keyboard.press('Escape');
    await expect(p).toBeHidden();
    await expect(botao).toBeFocused();
    await expect(modulo).toBeVisible();
    expect(new URL(page.url()).searchParams.get('entidade')).toBe('AcessoParceiro');

    ({ p } = await abrirFiltros(page, modulo));
    await expect(p.locator('select[name="entidade"]')).toHaveValue('AcessoParceiro');
    await p.locator('select[name="entidade"]').selectOption('Loja');
    await aplicar(p).click();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/erp/teste-casa-alfa/historico' && u.searchParams.get('entidade') === 'Loja');
    await expect(p).toBeHidden();
    await expect(modulo).toBeVisible();
    await expect(modulo.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();

    ({ p } = await abrirFiltros(page, modulo));
    await limpar(p).click();
    await expect(page).toHaveURL((u) => u.pathname === '/rodolfo/erp/teste-casa-alfa/historico' && !u.searchParams.get('entidade'));
    await expect(p).toBeHidden();
    await expect(modulo).toBeVisible();
    await expect(modulo.getByText('Alterações de: Tudo', { exact: true })).toBeVisible();
  } finally {
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});

async function abrirEquipeNaJanela(page: Page) {
  await page.goto('/rodolfo/erp/teste-casa-alfa');
  await page.getByRole('link', { name: 'Rede e Equipe', exact: true }).last().click();
  const modulo = page.locator('dialog.ff-janela');
  await expect(modulo).toBeVisible();
  await modulo.getByRole('link', { name: 'Equipe', exact: true }).click();
  await expect(modulo.locator('#nova-pessoa input[name="nome"]')).toBeAttached();
  return modulo;
}

test('Barney: reaplicar o setor fecha só o filtro e a confirmação protege Nova pessoa ao aplicar e limpar', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((d) => !['localhost', '127.0.0.1'].includes(new URL(d).hostname))) {
    throw new Error('Use o servidor e o banco locais.');
  }
  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  const email = randomUUID() + '@example.invalid';
  try {
    const parceiro = await db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-alfa' } });
    const membro = await db.usuarioErp.create({ data: { nome: 'Cozinha de teste', email } });
    await db.acessoParceiro.create({ data: { usuarioId: membro.id, parceiroId: parceiro.id, perfilBase: 'OPERADOR', setores: ['COZINHA'] } });
    await entrarNoBarney(page, usuario);
    const modulo = await abrirEquipeNaJanela(page);
    const nome = modulo.locator('#nova-pessoa input[name="nome"]');
    const continuar = modulo.getByRole('button', { name: 'Continuar editando' });
    let { p } = await abrirFiltros(page, modulo);
    await p.getByLabel('Setor', { exact: true }).selectOption('COZINHA');
    await aplicar(p).click();
    await expect(p).toBeHidden();
    await expect(modulo.getByText('Setor: Cozinha', { exact: true })).toBeVisible();
    await nome.fill('Rascunho da equipe');
    ({ p } = await abrirFiltros(page, modulo));
    await aplicar(p).click();
    await expect(p).toBeHidden();
    await expect(continuar).toHaveCount(0);
    await expect(nome).toHaveValue('Rascunho da equipe');

    for (const modo of ['aplicar', 'limpar']) {
      ({ p } = await abrirFiltros(page, modulo));
      if (modo === 'aplicar') {
        await p.getByLabel('Setor', { exact: true }).selectOption('');
        await aplicar(p).click();
      } else {
        await limpar(p).click();
      }
      await expect(p).toBeHidden();
      await expect(continuar).toBeVisible();
      await expect(continuar).toBeFocused();
      await continuar.click();
      await expect(nome).toHaveValue('Rascunho da equipe');
      await expect(page).toHaveURL((u) => u.searchParams.get('setor') === 'COZINHA');
    }
  } finally {
    const membro = await db.usuarioErp.findUnique({ where: { email } });
    if (membro) {
      await db.acessoParceiro.deleteMany({ where: { usuarioId: membro.id } });
      await db.usuarioErp.delete({ where: { id: membro.id } });
    }
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});

/** Link direto e recarga abrem a tela inteira no Barney, sem a janela de módulo (impedimento de 23/12/2026). */
test.describe('Barney em tela inteira', () => {
  const BASE = '/rodolfo/erp/teste-casa-alfa';
  const nomeNovo = (page: Page) => page.locator('#nova-pessoa input[name="nome"]');
  const pergunta = (page: Page) => page.getByRole('dialog', { name: 'Há alteração não salva nesta tela', exact: true });
  const continuar = (page: Page) => pergunta(page).getByRole('button', { name: 'Continuar editando', exact: true });
  const descartar = (page: Page) => pergunta(page).getByRole('link', { name: 'Descartar e sair', exact: true });

  /** Entra no Barney com um operador só deste teste e uma pessoa da Cozinha na equipe; apaga os dois no fim. */
  async function comPessoaDaCozinha(page: Page, baseURL: string | undefined, roteiro: (tirarPessoa: () => Promise<void>, email: string) => Promise<void>) {
    if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some((d) => !['localhost', '127.0.0.1'].includes(new URL(d).hostname))) {
      throw new Error('Use o servidor e o banco locais.');
    }
    const db = new PrismaClient();
    const usuario = await prepararOperador(db);
    const email = randomUUID() + '@example.invalid';
    const tirarPessoa = async () => {
      const membro = await db.usuarioErp.findUnique({ where: { email } });
      if (!membro) return;
      await db.acessoParceiro.deleteMany({ where: { usuarioId: membro.id } });
      await db.usuarioErp.delete({ where: { id: membro.id } });
    };
    try {
      const parceiro = await db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-alfa' } });
      const membro = await db.usuarioErp.create({ data: { nome: 'Cozinha de teste', email } });
      await db.acessoParceiro.create({ data: { usuarioId: membro.id, parceiroId: parceiro.id, perfilBase: 'OPERADOR', setores: ['COZINHA'] } });
      await entrarNoBarney(page, usuario);
      await roteiro(tirarPessoa, email);
    } finally {
      await tirarPessoa();
      await db.auditLog.deleteMany({ where: { userId: usuario.id } });
      await db.user.delete({ where: { id: usuario.id } });
      await db.$disconnect();
    }
  }

  /** Guarda as confirmações do próprio navegador e recusa todas: a pessoa fica na página. */
  function confirmacoesDoNavegador(page: Page) {
    const vistas: string[] = [];
    page.on('dialog', async (d) => {
      vistas.push(d.type());
      await d.dismiss();
    });
    return vistas;
  }

  /** Marca o documento: se a página recarregar, a marca some. */
  async function marcar(page: Page) {
    await expect(page.locator('dialog.ff-janela')).toHaveCount(0);
    await page.evaluate(() => document.documentElement.setAttribute('data-mesma-pagina', ''));
  }
  const mesmaPagina = (page: Page) => expect(page.locator('html[data-mesma-pagina]')).toHaveCount(1);

  /** A carga que o filtro pediu: página nova, ainda em tela inteira, com a lista pedida e o foco de volta no botão, à vista. */
  async function filtrou(page: Page, rotulo: string) {
    await expect(page.locator('html[data-mesma-pagina]')).toHaveCount(0);
    await expect(page.getByText(rotulo, { exact: true })).toBeVisible();
    const botao = page.getByRole('button', { name: 'Filtro', exact: true });
    await expect(botao).toBeFocused();
    // A página já abre no botão, sem deslizar até ele: nesse meio-tempo, um toque cairia fora.
    expect(await botao.evaluate((b) => { const { top, bottom } = b.getBoundingClientRect(); return top >= 0 && bottom <= window.innerHeight; })).toBe(true);
    await marcar(page);
  }

  test('o filtro da Equipe pergunta antes de apagar o que foi digitado, e o foco volta ao botão', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const doNavegador = confirmacoesDoNavegador(page);
    await comPessoaDaCozinha(page, baseURL, async (tirarPessoa, email) => {
      let p: Locator, botao: Locator;
      const pedir = async (setor: string | 'limpar') => {
        ({ p, botao } = await abrirFiltros(page));
        if (setor === 'limpar') {
          await limpar(p).click();
        } else {
          await p.getByLabel('Setor', { exact: true }).selectOption(setor);
          await aplicar(p).click();
        }
      };
      const continuarEditando = async () => {
        await expect(p).toBeHidden();
        await expect(continuar(page)).toBeFocused();
        await continuar(page).click();
        await expect(pergunta(page)).toBeHidden();
        await expect(botao).toBeFocused();
        await mesmaPagina(page);
        // A página atrás volta a rolar.
        expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).not.toBe('hidden');
      };

      await abrir(page, BASE + '/equipe?ver=pessoas&setor=COZINHA');
      await marcar(page);
      const inicial = page.url();
      await nomeNovo(page).fill('Rascunho da equipe');
      const conservou = async () => {
        await expect(nomeNovo(page)).toHaveValue('Rascunho da equipe');
        await expect(page.getByText('Setor: Cozinha', { exact: true })).toBeVisible();
        expect(page.url()).toBe(inicial);
      };

      // A mesma seleção só fecha o pop-up, mesmo com a aba no endereço.
      await pedir('COZINHA');
      await expect(p!).toBeHidden();
      await expect(pergunta(page)).toBeHidden();
      await expect(botao!).toBeFocused();
      await mesmaPagina(page);
      await conservou();

      for (const setor of ['', 'limpar']) {
        await pedir(setor);
        await continuarEditando();
        await conservou();
      }

      // Descartar aplica o filtro, sem uma segunda pergunta. Sem nada digitado, aplicar e limpar vão direto.
      await pedir('');
      await descartar(page).click();
      await filtrou(page, 'Setor: Todos os setores');
      await expect(nomeNovo(page)).toHaveValue('');
      await pedir('COZINHA');
      await filtrou(page, 'Setor: Cozinha');
      await pedir('limpar');
      await filtrou(page, 'Setor: Todos os setores');

      // A edição de alguém da lista conta igual; salva, deixa de contar.
      const linha = page.getByRole('listitem').filter({ hasText: email });
      await linha.getByRole('button', { name: 'Editar acesso', exact: true }).click();
      const salao = linha.getByLabel('Salão', { exact: true });
      await salao.check({ force: true });
      await pedir('COZINHA');
      await continuarEditando();
      await expect(salao).toBeChecked();
      await linha.getByRole('button', { name: 'Salvar acesso', exact: true }).click();
      await expect(linha.getByText(/atualizado\. Vale a partir da próxima tela/)).toBeVisible();
      await pedir('COZINHA');
      await filtrou(page, 'Setor: Cozinha');
      expect(doNavegador).toEqual([]);

      // Sem ninguém no setor, Limpar tira o botão: o foco vai ao título da tela.
      await tirarPessoa();
      await abrir(page, BASE + '/equipe?setor=COZINHA');
      ({ p, botao } = await abrirFiltros(page));
      await limpar(p).press('Enter');
      await expect(page).toHaveURL((u) => !u.search);
      await expect(botao).toHaveCount(0);
      await expect(page.locator('#conteudo h1')).toBeFocused();
    });
  });

  test('o filtro do Histórico devolve o foco ao aplicar e ao limpar', async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await comPessoaDaCozinha(page, baseURL, async () => {
      await abrir(page, BASE + '/historico');
      await marcar(page);
      let { p } = await abrirFiltros(page);
      await p.getByLabel('Alterações de').selectOption('Loja');
      await aplicar(p).click();
      await filtrou(page, 'Alterações de: Lojas');
      ({ p } = await abrirFiltros(page));
      await limpar(p).click();
      await filtrou(page, 'Alterações de: Tudo');
      await page.goBack();
      await expect(page.getByText('Alterações de: Lojas', { exact: true })).toBeVisible();
    });
  });

  test('sair com alteração não salva pergunta antes; Continuar editando conserva tudo', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const doNavegador = confirmacoesDoNavegador(page);
    await comPessoaDaCozinha(page, baseURL, async () => {
      // Recarregar a janela de módulo abre a tela inteira, e o início fica logo antes dela no histórico do navegador.
      await abrirEquipeNaJanela(page);
      await page.reload();
      await expect(nomeNovo(page)).toBeVisible();
      await marcar(page);
      const endereco = page.url();
      await nomeNovo(page).click();
      await page.keyboard.type('Rascunho da equipe');
      const conservou = async (foco: Locator) => {
        await expect(pergunta(page)).toBeHidden();
        await expect(foco).toBeFocused();
        await expect(nomeNovo(page)).toHaveValue('Rascunho da equipe');
        expect(page.url()).toBe(endereco);
        await mesmaPagina(page);
      };

      const perfis = page.getByRole('navigation', { name: 'Equipe', exact: true }).getByRole('link', { name: /^Perfis/ });
      const inicio = page.getByRole('link', { name: /^FlowFoods — início/ });
      for (const [link, fechar] of [[perfis, 'Continuar'], [inicio, 'Escape']] as const) {
        await link.click();
        await expect(continuar(page)).toBeFocused();
        if (fechar === 'Escape') await page.keyboard.press('Escape');
        else await continuar(page).click();
        await conservou(link);
      }

      // A busca navega sem link; ao continuar, o foco vai para o que estava sendo digitado.
      await page.getByRole('button', { name: /^Buscar/ }).click();
      await page.getByRole('combobox', { name: /^Buscar telas/ }).fill('Lojas');
      await page.getByRole('option').first().click();
      await expect(continuar(page)).toBeFocused();
      await continuar(page).click();
      await conservou(nomeNovo(page));

      // O voltar do navegador, mesmo repetido.
      const tamanho = await page.evaluate(() => history.length);
      for (let vez = 0; vez < 2; vez++) {
        await page.evaluate(() => window.history.back());
        await expect(continuar(page)).toBeFocused();
        await continuar(page).click();
        await conservou(nomeNovo(page));
        expect(await page.evaluate(() => history.length)).toBe(tamanho);
      }

      // Recarregar: quem pergunta é o navegador.
      expect(doNavegador).toEqual([]);
      await page.evaluate(() => window.location.reload());
      await expect.poll(() => doNavegador).toEqual(['beforeunload']);
      await conservou(nomeNovo(page));

      // Descartar segue para o destino, sem uma segunda pergunta.
      await page.evaluate(() => window.history.back());
      await descartar(page).click();
      await expect(page).toHaveURL((u) => u.pathname === BASE);
      await expect(nomeNovo(page)).toHaveCount(0);
      expect(doNavegador).toEqual(['beforeunload']);
      expect(await page.evaluate(() => history.length)).toBe(tamanho);
      await page.evaluate(() => window.history.forward());
      await expect(page).toHaveURL(endereco);
      await expect(nomeNovo(page)).toHaveValue('');
    });
  });

  test('o cabeçalho já abre na altura final, antes de a marca chegar', async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await comPessoaDaCozinha(page, baseURL, async () => {
      let entregar = () => {};
      const segurar = new Promise<void>((r) => (entregar = r));
      // A marca vem por uma ação do servidor (POST) depois de a página abrir.
      await page.route('**' + BASE + '/equipe', async (rota) => {
        if (rota.request().method() === 'POST') await segurar;
        await rota.continue();
      });
      await page.goto(BASE + '/equipe');
      const cabecalho = page.getByRole('banner', { name: 'Identidade do sistema', exact: true });
      const altura = async () => (await cabecalho.boundingBox())!.height;
      await expect(cabecalho.getByText('Carregando marca…', { exact: true })).toBeVisible();
      const antes = await altura();
      entregar();
      const marca = cabecalho.getByRole('button', { name: /^Marca no cabeçalho/ });
      await expect(marca).toBeVisible();
      expect(await altura()).toBe(antes);
      // Só varia o texto renderizado da marca fictícia, sem alterar o cadastro.
      await marca.locator('.ff-marca-nome').evaluate((el) => { el.textContent = 'M'.repeat(80); });
      expect(await altura()).toBe(antes);
      expect(await marca.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    });
  });
});
