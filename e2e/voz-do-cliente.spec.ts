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

async function conferirVersoes(pagina: Page, tomEsperado: string, esperadas: { versao: number; texto: string; aprovada?: boolean }[]) {
  const caso = new URL(pagina.url()).searchParams.get('caso');
  expect(caso).toBeTruthy();
  await pagina.getByRole('link', { name: 'Ver versões do rascunho', exact: true }).click();
  await expect(pagina).toHaveURL(url => url.searchParams.get('caso') === caso && url.searchParams.get('versoes') === '1');
  await pagina.reload();
  const historico = pagina.getByRole('region', { name: 'Histórico de versões do rascunho', exact: true });
  await expect(historico.getByRole('heading', { level: 3 })).toHaveText(esperadas.map(({ versao }) => `Versão ${versao}`));
  for (const { versao, texto, aprovada } of esperadas) {
    const item = historico.getByRole('listitem').filter({ has: pagina.getByRole('heading', { name: `Versão ${versao}`, exact: true }) });
    await expect(item.getByText(texto, { exact: true })).toBeVisible();
    await expect(item.getByText('Revisão interna registrada', { exact: true })).toHaveCount(aprovada ? 1 : 0);
    if (!aprovada) await expect(item.getByText('Rascunho', { exact: true })).toBeVisible();
    await expect(item.getByText(/^Edição por .+ em /)).toBeVisible();
    await expect(item.getByText(/^Revisão por .+ em /)).toHaveCount(aprovada ? 1 : 0);
    await item.getByText('Política aplicada à versão · política 1', { exact: true }).click();
    await expect(item.getByText(tomEsperado, { exact: true })).toBeVisible();
  }
  await expect(campo(pagina)).toHaveCount(0);
  await expect(pagina.getByRole('button', { name: /enviar|publicar/i })).toHaveCount(0);
  await expect(pagina.getByRole('link', { name: /enviar|publicar/i })).toHaveCount(0);
  await pagina.getByRole('link', { name: 'Voltar ao caso', exact: true }).click();
  await expect(pagina).toHaveURL(url => url.searchParams.get('caso') === caso && !url.searchParams.has('versoes'));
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
    const conferirCasos = async (oficiais: number, demonstrativos: number) => {
      await expect(origem.cliente.casoReview.count({ where: { origem: 'IFOOD_TEST' } })).resolves.toBe(oficiais);
      await expect(origem.cliente.casoReview.count({ where: { origem: 'DEMONSTRACAO' } })).resolves.toBe(demonstrativos);
    };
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
    const conferirListaVazia = async () => {
      await expect(page.getByText('A consulta ao iFood não retornou avaliações para este período.', { exact: true })).toBeVisible();
      await expect(page.getByText('Avaliações recentes podem aparecer mais tarde. Consulte novamente incluindo a data da avaliação.', { exact: true })).toBeVisible();
    };
    const vazio = await origem.publicar([], null);
    await origem.cadastrarPoliticaOficial(origem.vizinha.id);
    await abrir(page, central);
    const politicaOficial = page.getByRole('region', { name: 'Política para rascunhos oficiais', exact: true });
    await conferirListaVazia();
    await expect(politicaOficial.getByText('Aguardando cadastro', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Abrir demonstração da Voz do Cliente' }).click();
    await expect(page.getByText('Demonstração · avaliação fictícia', { exact: true })).toBeVisible();
    await abrirCaso(page).click();
    const inicialDemoA = await campo(page).inputValue();
    // O HTML do caso já está disponível enquanto os scripts do Next ainda estão chegando.
    let liberar!: () => void;
    const espera = new Promise<void>(pronto => { liberar = pronto; });
    const scripts = /\/_next\/static\/.*\.js(?:\?|$)/;
    const atrasar = async (rota: import('@playwright/test').Route) => {
      await espera;
      await rota.fallback();
    };
    await page.route(scripts, atrasar);
    try {
      await page.reload({ waitUntil: 'commit' });
      await expect(page.getByText('Preparando o editor…', { exact: true })).toBeVisible();
      await expect(campo(page)).toBeDisabled();
      await expect(salvar(page)).toBeDisabled();
      await expect(aprovar(page)).toBeDisabled();
    } finally {
      liberar();
      await page.unroute(scripts, atrasar);
    }
    await expect(campo(page)).toBeEnabled();
    await expect(campo(page)).toHaveValue(inicialDemoA);
    await expect(aprovar(page)).toBeEnabled();
    await campo(page).fill('Alteração provisória que não deve ser salva.');
    await expect(aprovar(page)).toBeDisabled();
    await expect(salvar(page)).toBeEnabled();
    await campo(page).fill(inicialDemoA);
    await expect(salvar(page)).toBeDisabled();
    await expect(aprovar(page)).toBeEnabled();
    await abrir(page, central);
    await expect(politicaOficial.getByText('Aguardando cadastro', { exact: true })).toBeVisible();
    await origem.cadastrarPoliticaOficial(origem.loja.id);
    await page.reload();
    await expect(politicaOficial.getByText('Política desta loja · Versão 1', { exact: true })).toBeVisible();
    await expect(politicaOficial).toContainText(/Limite para aprovação interna\s*·\s*850 caracteres/);
    await conferirListaVazia();
    await conferirCasos(0, 1);
    await abrir(page, '/rodolfo/integracoes/' + slug + '/review?loja=' + origem.vizinha.id);
    await expect(page.getByText('Consulta oficial indisponível para esta loja.', { exact: true })).toBeVisible();
    await expect(politicaOficial).toHaveCount(0);

    const primeiro = await origem.publicar([origem.a, origem.b], vazio);
    await abrir(page, central);
    const urlA = await examinar(origem.a);
    const textoA = 'Agradecemos sua avaliação. O que podemos melhorar?';
    const textoB = 'Obrigado pelas cinco estrelas.';
    await abrirCaso(page).click();
    const inicialA = await campo(page).inputValue();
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
    await conferirCasos(2, 1);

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
    await conferirCasos(2, 1);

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
    await expect(campo(page)).toHaveValue(inicialDemoA);
    const demonstracaoA = 'Anotamos a sugestão do primeiro exemplo.';
    await editar(page, demonstracaoA);
    await page.getByRole('link', { name: 'Exemplo B', exact: true }).click();
    await expect(abrirCaso(page)).toBeVisible();
    await abrirCaso(page).click();
    const demonstracaoB = 'A segunda sugestão ficou com a equipe de atendimento.';
    const inicialDemoB = await campo(page).inputValue();
    await editar(page, demonstracaoB);
    await page.getByRole('link', { name: 'Exemplo A', exact: true }).click();
    await expect(campo(page)).toHaveValue(demonstracaoA);
    await conferirCasos(2, 2);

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
    await conferirVersoes(page, 'Cordial', [
      { versao: 3, texto: textoAtualA },
      { versao: 2, texto: textoA, aprovada: true },
      { versao: 1, texto: inicialA },
    ]);
    await page.getByRole('link', { name: 'Voltar ao histórico' }).click();
    await page.getByRole('listitem').filter({ hasText: 'Exemplo A' }).getByRole('link', { name: 'Abrir caso registrado' }).click();
    await expect(page.getByText(demonstracaoA, { exact: true })).toBeVisible();
    await conferirVersoes(page, 'Cordial e objetivo', [{ versao: 2, texto: demonstracaoA }, { versao: 1, texto: inicialDemoA }]);
    await page.getByRole('link', { name: 'Voltar ao histórico' }).click();
    await page.getByRole('listitem').filter({ hasText: 'Exemplo B' }).getByRole('link', { name: 'Abrir caso registrado' }).click();
    await expect(page.getByText(demonstracaoB, { exact: true })).toBeVisible();
    await conferirVersoes(page, 'Cordial e objetivo', [{ versao: 2, texto: demonstracaoB }, { versao: 1, texto: inicialDemoB }]);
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
    await conferirCasos(2, 2);
    expect(origem.leituras).toEqual({ lista: 4, resumo: 0 });
  } finally {
    await revisao.close();
    const parceiros = await db.parceiroFlow.findMany({ where: { slug: { in: [slug, slugVizinho] } }, select: { id: true } });
    await limparParceiros(db, await perfilDoBanco(db), parceiros.map(p => p.id));
    await db.user.deleteMany({ where: { email: { in: usuarios } } });
    await db.$disconnect();
  }
});
