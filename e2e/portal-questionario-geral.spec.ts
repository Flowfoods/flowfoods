import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { chaveDoRascunho } from '@/lib/portal/tela';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

async function cadastrarComModeloGeral(painel: Page, nome: string, baseURL: string) {
  await painel.goto('/rodolfo/portal');
  const questionario = painel.getByLabel('Questionário', { exact: true });
  await expect(questionario).toHaveValue('geral-v1');
  await expect(questionario.locator('option:checked')).toContainText('Diagnóstico inicial FlowFoods');

  const confirmarMarca = painel.getByRole('checkbox', { name: /confirmo que este cliente/i });
  await expect(confirmarMarca).toHaveCount(0);
  await questionario.selectOption('valentins');
  await expect(confirmarMarca).toBeVisible();
  await expect(confirmarMarca).not.toBeChecked();
  expect(await confirmarMarca.evaluate(el => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
  await questionario.selectOption('geral-v1');
  await expect(confirmarMarca).toHaveCount(0);

  await painel.getByLabel('Nome do cliente', { exact: true }).fill(nome);
  await painel.getByRole('button', { name: 'Cadastrar e gerar o link' }).click();
  await expect(painel.getByRole('heading', { level: 1, name: nome, exact: true })).toBeVisible();
  await expect(painel.getByRole('button', { name: 'Copiar link' })).toBeVisible();
  const codigo = painel.locator('code').filter({ hasText: /\/portal\/[a-f0-9]{32}\?convite=1$/ });
  const link = new URL(await codigo.innerText());
  expect(link.origin).toBe(new URL(baseURL).origin);
  const detalhes = painel.url();
  await painel.goto('/rodolfo/portal');
  const cartao = painel.locator('section').filter({ has: painel.getByRole('heading', { name: nome, exact: true }) });
  await expect(cartao.locator('code')).toHaveText(link.href);
  return { link: link.href, detalhes };
}

async function conferirPreviaWhatsApp(cliente: Page, link: string, nomeCliente: string, respostaPrivada: string) {
  const previa = await cliente.request.get(link, { headers: { 'User-Agent': 'WhatsApp/2.24.1.78 A' } });
  expect(previa.status()).toBe(200);
  const html = await previa.text();
  expect(html).not.toContain(respostaPrivada);
  const composta = await cliente.request.get(link, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; facebookexternalhit/1.1; +http://www.facebook.com/externalhit_uatext.php)' },
  });
  expect(composta.status()).toBe(200);
  const htmlComposto = await composta.text();
  expect(htmlComposto).not.toContain(nomeCliente);
  expect(htmlComposto).not.toContain(respostaPrivada);

  // Mensageiros leem o HTML entregue pelo servidor, antes da hidratação.
  const cabecalho = html.match(/<head\b[^>]*>[\s\S]*?<\/head>/i);
  if (!cabecalho) throw new Error('O convite não trouxe um head no HTML.');
  const metadados = await cliente.evaluate(fragmento => {
    const doc = new DOMParser().parseFromString(fragmento, 'text/html');
    const meta = (seletor: string) => doc.head.querySelector<HTMLMetaElement>(seletor)?.content;
    return {
      titulo: meta('meta[property="og:title"]'),
      descricao: meta('meta[property="og:description"]'),
      imagens: Array.from(doc.head.querySelectorAll<HTMLMetaElement>('meta[property="og:image"]'), el => el.content),
      tituloTwitter: meta('meta[name="twitter:title"]'),
      descricaoTwitter: meta('meta[name="twitter:description"]'),
      imagemTwitter: meta('meta[name="twitter:image"]'),
      url: meta('meta[property="og:url"]'),
      canonical: doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    };
  }, cabecalho[0]);
  expect(metadados.titulo).toBe('Preencha o formulário inicial | FlowFoods');
  expect(metadados.descricao).toMatch(/restaurante|negócio|operação|consultoria/i);
  expect(metadados.tituloTwitter).toBe(metadados.titulo);
  expect(metadados.descricaoTwitter).toBe(metadados.descricao);
  expect(metadados.imagens).toHaveLength(1);
  const imagem = new URL(metadados.imagens[0]);
  expect(imagem.pathname).toBe('/identidade/flowfoods-escuro.jpeg');
  expect(metadados.imagemTwitter).toBe(imagem.href);
  expect([new URL(link).host, 'consultoriaflowfoods.com.br']).toContain(imagem.host);
  for (const destino of [metadados.url, metadados.canonical]) {
    if (destino) {
      expect(new URL(destino, link).pathname).not.toBe('/');
      expect(destino).not.toContain(new URL(link).pathname);
    }
  }

  // O domínio público é fixo nos metadados. Verifica o mesmo recurso no build local.
  const arquivo = await cliente.request.get(new URL(imagem.pathname, link).href);
  expect(arquivo.status()).toBe(200);
  expect(arquivo.headers()['content-type']).toContain('image/jpeg');
  expect((await arquivo.body()).subarray(0, 3).toString('hex')).toBe('ffd8ff');
}

async function conferirAntesDaHidratacao(cliente: Page, link: string, chave: string) {
  const pergunta = cliente.getByPlaceholder('Sua resposta', { exact: true }).first();
  const scripts = /\/_next\/static\/.*\.js(?:\?|$)/;
  let liberar!: () => void;
  const espera = new Promise<void>(resolve => { liberar = resolve; });
  let retidos = 0;
  await cliente.route(scripts, async rota => {
    retidos++;
    await espera;
    await rota.continue();
  });
  try {
    await cliente.goto(link, { waitUntil: 'commit' });
    await expect(pergunta).toHaveJSProperty('readOnly', true);
    await expect.poll(() => retidos).toBeGreaterThan(0);
    // Neste documento, o aparelho recusa só a leitura do rascunho deste cliente.
    await cliente.evaluate(chave => {
      const ler = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, nome: string) {
        if (nome === chave) {
          document.documentElement.dataset.leituraRecusada = 'sim';
          throw new DOMException('Armazenamento indisponível', 'SecurityError');
        }
        return ler.call(this, nome);
      };
    }, chave);
  } finally {
    liberar();
  }
  // Não retirar a rota enquanto o navegador ainda está liberando os scripts retidos.
  await cliente.waitForLoadState('load');
  await cliente.unroute(scripts);
  await expect(pergunta).toBeEditable();
  await expect(cliente.locator('html')).toHaveAttribute('data-leitura-recusada', 'sim');
}

test('o cliente recebe o diagnóstico geral por link próprio e a resposta aparece no cadastro correto', async ({ page, browser, baseURL, isMobile, hasTouch }) => {
  test.setTimeout(90_000);
  if (!baseURL || !process.env.DATABASE_URL || [baseURL, process.env.DATABASE_URL].some(
    destino => !['localhost', '127.0.0.1'].includes(new URL(destino).hostname),
  )) throw new Error('Use o ERP e o banco locais para a prova do Portal.');

  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  const lote = randomUUID().slice(0, 8);
  const nomes = [`Restaurante Alfa ${lote}`, `Restaurante Beta ${lote}`];
  const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
  try {
    await entrarNoBarney(page, usuario);
    const alfa = await cadastrarComModeloGeral(page, nomes[0], baseURL);
    const beta = await cadastrarComModeloGeral(page, nomes[1], baseURL);
    expect(alfa.link).not.toBe(beta.link);

    const cliente = await contexto.newPage();
    const chaveBeta = chaveDoRascunho(new URL(beta.link).pathname.split('/').pop()!);
    await conferirAntesDaHidratacao(cliente, beta.link, chaveBeta);
    await cliente.goto(alfa.link);
    await expect(cliente.getByRole('heading', { level: 1, name: nomes[0], exact: true })).toBeVisible();
    await expect(cliente.locator('body')).not.toContainText(/valentin/i);
    const pergunta = cliente.getByPlaceholder('Sua resposta', { exact: true }).first();
    const resposta = 'Queremos reduzir o tempo de preparo nos finais de semana.';
    const salvo = cliente.waitForResponse(r => r.url().endsWith('/salvar') && r.request().method() === 'POST');
    await pergunta.fill(resposta);
    expect((await salvo).ok()).toBe(true);

    await cliente.goto(beta.link);
    await expect(cliente.getByRole('heading', { level: 1, name: nomes[1], exact: true })).toBeVisible();
    await expect(pergunta).toBeEditable();
    await expect(pergunta).toHaveValue('');
    const rascunho = 'Vamos rever o tempo de entrega.';
    await pergunta.evaluate((campo, { chave, texto }) => {
      const itemId = campo.id.replace(/^campo-/, '');
      localStorage.setItem(chave, JSON.stringify({ [itemId]: { t: texto, em: Date.now() } }));
    }, { chave: chaveBeta, texto: rascunho });
    await conferirPreviaWhatsApp(cliente, alfa.link, nomes[0], resposta);
    const linkAnterior = new URL(alfa.link);
    linkAnterior.search = '';
    await cliente.goto(linkAnterior.href);
    await expect(pergunta).toHaveValue(resposta);

    await page.goto(alfa.detalhes);
    await expect(page.getByText(resposta, { exact: true })).toBeVisible();
    await page.goto(beta.detalhes);
    await expect(page.getByText(resposta, { exact: true })).toHaveCount(0);

    const recuperado = cliente.waitForResponse(r => r.url().endsWith('/salvar') && r.request().method() === 'POST');
    await cliente.goto(beta.link);
    await expect(pergunta).toBeEditable();
    await expect(pergunta).toHaveValue(rascunho);
    expect((await recuperado).ok()).toBe(true);
    await page.reload();
    await expect(page.getByText(rascunho, { exact: true })).toBeVisible();
  } finally {
    await contexto.close();
    await db.portalCliente.deleteMany({ where: { nome: { in: nomes } } });
    await db.auditLog.deleteMany({ where: { userId: usuario.id } });
    await db.user.delete({ where: { id: usuario.id } });
    await db.$disconnect();
  }
});
