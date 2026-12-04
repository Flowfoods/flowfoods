import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';
import { abrir } from './apoio';
import { entrarNoBarney, prepararOperador, prepararOrigem } from './voz-do-cliente-apoio';

const abrirCaso = (pagina: Page) => pagina.getByRole('button', { name: 'Abrir caso e criar rascunho', exact: true });
const campo = (pagina: Page) => pagina.getByLabel('Rascunho de resposta', { exact: true });
const salvar = (pagina: Page) => pagina.getByRole('button', { name: 'Salvar nova versão', exact: true });
const aprovar = (pagina: Page) => pagina.getByRole('button', { name: 'Aprovar revisão interna', exact: true });

async function editar(pagina: Page, texto: string, versao = 2) {
  await campo(pagina).fill(texto);
  await salvar(pagina).click();
  await expect(pagina.getByText(new RegExp('^Versão ' + versao + ' · Edição por'))).toBeVisible();
  await pagina.reload();
  await expect(campo(pagina)).toHaveValue(texto);
}

test('cada avaliação mantém caso, rascunho e revisão próprios ao mudar a ordem da caixa e o contexto', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  for (const destino of [baseURL, process.env.DATABASE_URL]) {
    if (!destino || !['127.0.0.1', 'localhost'].includes(new URL(destino).hostname)) throw new Error('A prova usa apenas o ERP e o banco locais.');
  }
  const db = new PrismaClient();
  const slug = 'prova-voz-' + randomUUID(), slugVizinho = 'prova-voz-' + randomUUID();
  const usuarios: string[] = [];
  const revisao = await browser.newContext({ baseURL, viewport: page.viewportSize(), hasTouch: test.info().project.use.hasTouch, isMobile: test.info().project.use.isMobile });
  try {
    const origem = await prepararOrigem(db, slug);
    const segundo = await db.parceiroFlow.create({ data: { nome: 'Parceiro vizinho fictício', slug: slugVizinho, status: 'ATIVO' } });
    const editor = await prepararOperador(db); usuarios.push(editor.email);
    const revisor = await prepararOperador(db); usuarios.push(revisor.email);
    const outraPessoa = await revisao.newPage();
    await entrarNoBarney(page, editor);
    await entrarNoBarney(outraPessoa, revisor);
    const central = '/rodolfo/integracoes/' + slug + '/review?loja=' + origem.loja.id;
    const caixa = page.getByRole('region', { name: 'Avaliações individuais' });
    const examinar = async (avaliacao: { createdAt: string }) => {
      const linha = caixa.getByRole('listitem').filter({ has: page.locator('time[datetime="' + avaliacao.createdAt + '"]') });
      await linha.getByRole('link', { name: 'Acompanhar na Voz do Cliente' }).click();
      await expect(page).toHaveURL(url => url.pathname === '/rodolfo/erp/' + slug + '/crm-clube/voz-do-cliente');
      return new URL(page.url());
    };
    const primeiro = await origem.publicar([origem.a, origem.b], null);
    await abrir(page, central);
    const urlA = await examinar(origem.a);
    const textoA = 'Agradecemos sua avaliação. O que podemos melhorar?';
    const textoB = 'Obrigado pelas cinco estrelas.';
    await abrirCaso(page).click();
    await editar(page, textoA);
    await outraPessoa.goto(urlA.toString());
    await expect(campo(outraPessoa)).toHaveValue(textoA);
    await aprovar(outraPessoa).click();
    await expect(outraPessoa.getByText('Revisão interna aprovada', { exact: true })).toBeVisible();
    await abrir(page, central);
    const urlB = await examinar(origem.b);
    await expect(abrirCaso(page)).toBeVisible();
    await abrirCaso(page).click();
    await expect(campo(page)).not.toHaveValue(textoA);
    await editar(page, textoB);
    await expect(page.getByText('Revisão interna aprovada', { exact: true })).toHaveCount(0);
    await expect(origem.cliente.casoReview.count()).resolves.toBe(2);

    const novo = await origem.publicar([origem.c, origem.b, origem.a], primeiro);
    expect(novo).not.toBe(primeiro);
    await abrir(page, central);
    const novaUrlA = await examinar(origem.a);
    expect(novaUrlA.searchParams.get('item')).not.toBe(urlA.searchParams.get('item'));
    expect(novaUrlA.searchParams.get('recibo')).toBe(novo);
    await expect(campo(page)).toHaveValue(textoA);
    await expect(page.getByText('Revisão interna aprovada', { exact: true })).toBeVisible();
    await expect(abrirCaso(page)).toHaveCount(0);
    const textoAtualA = 'Obrigado por avaliar. Gostaríamos de ouvir suas sugestões.';
    await editar(page, textoAtualA, 3);
    await expect(page.getByText('Revisão interna aprovada', { exact: true })).toHaveCount(0);
    await abrir(page, central);
    const novaUrlB = await examinar(origem.b);
    expect(novaUrlB.searchParams.get('item')).not.toBe(urlB.searchParams.get('item'));
    await expect(campo(page)).toHaveValue(textoB);
    await expect(origem.cliente.casoReview.count()).resolves.toBe(2);

    // A URL de um item não transfere sua identidade para outra loja ou outro parceiro.
    const outraLoja = new URL(novaUrlB), outroParceiro = new URL(novaUrlB);
    outraLoja.searchParams.set('loja', origem.vizinha.id);
    outroParceiro.pathname = outroParceiro.pathname.replace(slug, segundo.slug);
    for (const endereco of [outraLoja, outroParceiro]) {
      await page.goto(endereco.toString());
      await expect(campo(page)).toHaveCount(0);
      await expect(abrirCaso(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(textoB);
    }
    await abrir(page, central);
    await page.getByRole('link', { name: 'Abrir demonstração da Voz do Cliente' }).click();
    await page.getByRole('link', { name: 'Exemplo A', exact: true }).click();
    await expect(page.getByText('Demonstração · avaliação fictícia', { exact: true })).toBeVisible();
    await abrirCaso(page).click();
    const demonstracaoA = 'Anotamos a sugestão do primeiro exemplo.';
    await editar(page, demonstracaoA);
    await page.getByRole('link', { name: 'Exemplo B', exact: true }).click();
    await expect(abrirCaso(page)).toBeVisible();
    await abrirCaso(page).click();
    const demonstracaoB = 'A segunda sugestão ficou com a equipe de atendimento.';
    await editar(page, demonstracaoB);
    await page.getByRole('link', { name: 'Exemplo A', exact: true }).click();
    await expect(campo(page)).toHaveValue(demonstracaoA);
    await expect(origem.cliente.casoReview.count()).resolves.toBe(4);

    // Um novo recibo deixa A fora da caixa atual, mas o operador ainda pode reencontrar seu caso.
    await origem.publicar([origem.b, origem.c], novo);
    const casoA = await origem.cliente.casoReview.findFirstOrThrow({
      where: { lojaId: origem.loja.id, origem: 'IFOOD_TEST', avaliacaoRef: origem.a.id }, select: { id: true },
    });
    await abrir(page, central);
    await page.getByRole('link', { name: 'Histórico de casos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Histórico de casos', exact: true })).toBeVisible();
    await page.locator('a[href*="caso=' + casoA.id + '"]').click();
    await expect(page).toHaveURL(url => url.searchParams.get('caso') === casoA.id);
    await expect(page.getByRole('heading', { name: 'Caso registrado', exact: true })).toBeVisible();
    const urlHistorica = new URL(page.url());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Caso registrado', exact: true })).toBeVisible();
    await expect(page.getByText(textoAtualA, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir avaliação atual' })).toHaveCount(0);
    await expect(campo(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Voltar ao histórico' }).click();
    await page.getByRole('listitem').filter({ hasText: 'Exemplo B' }).getByRole('link', { name: 'Abrir caso registrado' }).click();
    await expect(page.getByText(demonstracaoB, { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Abrir avaliação atual' }).click();
    await expect(campo(page)).toHaveValue(demonstracaoB);
    for (const destino of [outraLoja, outroParceiro]) {
      const endereco = new URL(urlHistorica);
      endereco.pathname = destino.pathname;
      endereco.searchParams.set('loja', destino.searchParams.get('loja')!);
      await page.goto(endereco.toString());
      await expect(page.getByRole('heading', { name: 'Caso registrado', exact: true })).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(textoAtualA);
    }
    await expect(origem.cliente.casoReview.count()).resolves.toBe(4);
    expect(origem.leituras).toEqual({ lista: 3, resumo: 3 });
  } finally {
    await revisao.close();
    const parceiros = await db.parceiroFlow.findMany({ where: { slug: { in: [slug, slugVizinho] } }, select: { id: true } });
    await limparParceiros(db, await perfilDoBanco(db), parceiros.map(p => p.id));
    await db.user.deleteMany({ where: { email: { in: usuarios } } });
    await db.$disconnect();
  }
});
