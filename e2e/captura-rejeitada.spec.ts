import { criarCapturaAnteriorComImagemLonga } from '../tests/erp-captura-invalida-apoio';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { hash } from 'bcryptjs';
import { criarAppCatalog, criarLojaCatalog, limparCenarioCatalog } from '../tests/ifood-catalog-producao-apoio';
import { perfilDoBanco } from '../tests/erp-db-apoio';
import { fecharAjudaQuandoAbrir } from './apoio';

test('Cardápio · V2 rejeitada não expõe o inventário anterior nem interrompe as três páginas', async ({ page, baseURL }, info) => {
  const url = process.env.DATABASE_URL;
  if (!url || !process.env.ERP_DB_TESTE ||
    new URL(url).host !== new URL(process.env.ERP_DB_TESTE).host || new URL(url).pathname !== '/ff' ||
    new URL(process.env.ERP_DB_TESTE).pathname !== '/ff' || process.env.NEXTAUTH_SECRET !== 'e2e-fixture-publica-nao-secreta') {
    throw Error('Exige ambiente E2E com banco descartável.');
  }
  for (const destino of [baseURL, url]) {
    if (!destino || !['localhost', '127.0.0.1'].includes(new URL(destino).hostname)) throw Error('Exige ERP e banco locais.');
  }
  page.setDefaultTimeout(15000);
  const db = new PrismaClient(), email = randomUUID() + '@example.invalid', senha = randomUUID();
  const parceiros: string[] = [];
  const externos: string[] = [];
  await page.route('**/*', route => {
    const host = new URL(route.request().url()).hostname;
    if (host && host !== new URL(baseURL!).hostname) { externos.push(host); return route.abort(); }
    return route.continue();
  });
  let appId: string | undefined;
  try {
    const app = await criarAppCatalog(db);
    appId = app.id;
    const loja = await criarLojaCatalog(db, parceiros);
    const { parceiroId, cliente } = loja;
    const { slug } = await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } });
    const { imagem, vitrine } = await criarCapturaAnteriorComImagemLonga(db, loja, app);
    expect(imagem).toHaveLength(121);
    await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
    const base = '/rodolfo/erp/' + slug + '/fichas';
    await fecharAjudaQuandoAbrir(page);
    await page.goto(base);
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === base, { timeout: 30000 });
    const erros: string[] = [];
    page.on('pageerror', e => erros.push(e.name));
    for (const rota of ['integrado', 'disponibilidade', 'canais']) {
      const resposta = await page.goto(base + '/' + rota + '?vitrine=' + vitrine);
      expect(resposta?.status()).toBe(200);
      const alerta = page.getByRole('alert').filter({ hasText: 'Captura indisponível' });
      await expect(alerta).toBeVisible();
      await expect(alerta).toContainText('Não foi possível validar');
      const html = await resposta!.text();
      for (const reservado of [imagem, 'Prato reservado', 'Categoria reservada']) expect(html.includes(reservado)).toBe(false);
      await expect(page.getByText(/Aguardando leitura do catálogo|Nenhum item nesta|Ainda não há captura/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^(Criar ficha|Vincular ficha|Conferir em lote|Usar sugestão|Consultar oferta|Pausar|Reativar)$/ })).toHaveCount(0);
      if (rota !== 'canais') {
        await page.getByRole('button', { name: /^Filtro/ }).click();
        await expect(page.locator('select[name="vitrine"]')).toBeVisible();
        await page.keyboard.press('Escape');
      } else await expect(page.locator('select[name="vitrine"]')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await alerta.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('rejeitada-' + rota + '.png'), animations: 'disabled' });
    }
    expect(await cliente.inventarioCatalogProducao.count()).toBe(2);
    expect(await cliente.detalheCatalogProducao.count()).toBe(1);
    expect(await cliente.autorizacaoLeituraCatalog.count()).toBe(2);
    expect(erros).toEqual([]);
    expect(externos).toEqual([]);
  } finally {
    await page.close();
    await limparCenarioCatalog(db, await perfilDoBanco(db), parceiros, appId);
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
