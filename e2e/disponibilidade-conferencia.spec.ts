import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { hash } from 'bcryptjs';
import { gravarInventario } from '@/lib/integracoes/core/inventario-salvo';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { consumirLeituraCatalog, identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from '../tests/ifood-catalog-producao-apoio';
import { perfilDoBanco } from '../tests/erp-db-apoio';
import { fecharAjudaQuandoAbrir } from './apoio';

test('Disponibilidade · histórico de cadastro e conferência em lote sem comandos', async ({ page, baseURL }, info) => {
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
    const { alvo, modulo } = await criarVinculoCatalog(loja, app);
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem) throw Error('Sem origem de laboratório.');
    const autorizar = async () => {
      const id = randomUUID();
      const pedido = { autorizacaoId: id, operacao: 'IMPORTAR_INVENTARIO', origem };
      await cliente.autorizacaoLeituraCatalog.create({ data: {
        id, parceiroId, moduloId: modulo.id, autorId: 'operador', origemSha256: identificarLeituraCatalog(pedido),
        expiraEm: new Date(Date.now() + 120000),
      } });
      return pedido;
    };
    const pratos = ['Risoto', 'Sopa de legumes', 'Batata', 'Batata', null].map(nomeProduto => ({
      nomeProduto, nome: null, id: randomUUID(), produtoId: randomUUID(), itemContextoId: randomUUID(), codigoExterno: null,
    }));
    const registrar = async (anterior: boolean) => {
      const a = await autorizar();
      expect(await consumirLeituraCatalog(a, db)).not.toBeNull();
      expect(await gravarInventario(origem, a.autorizacaoId, { catalogoId: 'cardapio', grupoId: null,
        categorias: [{ id: 'pratos', nome: 'Pratos', status: anterior ? 'UNAVAILABLE' : 'AVAILABLE',
          itens: pratos.map((p, i) => ({ ...p, status: !anterior && i === 0 ? 'UNAVAILABLE' : 'AVAILABLE' })) }] }, db)).toBe(true);
    };
    await registrar(true);
    await registrar(false);
    const { slug } = await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } });
    await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
    const rota = '/rodolfo/erp/' + slug + '/fichas/disponibilidade';
    await fecharAjudaQuandoAbrir(page);
    await page.goto(rota);
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === rota, { timeout: 30000 });

    const botao = (name: string) => page.getByRole('button', { name, exact: true });
    const painel = page.getByRole('region', { name: 'Conferência em lote' });
    const resumo = painel.getByRole('status');
    const historico = page.getByRole('list', { name: 'Capturas da vitrine' });
    const marcacoes = page.getByRole('checkbox', { name: /^Selecionar / });
    await expect(botao('Conferir em lote')).toBeVisible();
    await expect(marcacoes).toHaveCount(0);
    await page.locator('summary').filter({ hasText: 'Histórico de capturas' }).press('Enter');
    await expect(historico.locator('time')).toHaveCount(2);
    await expect(historico.getByRole('listitem').first().locator('dd')).toHaveText(['5', '1', '0', '0']);
    await expect(historico.getByRole('listitem').last().locator('dd')).toHaveText(['5', '0', '5', '0']);
    await expect(historico).not.toContainText('R$');
    await botao('Conferir em lote').press('Enter');
    await expect(resumo).toContainText('Selecionados: 0 de 5');
    await expect(resumo).toContainText('Impedidos no recorte: 3');
    await expect(marcacoes).toHaveCount(2);
    await expect(page.getByRole('checkbox', { name: /^Selecionar Item sem nome/ })).toHaveCount(0);
    await expect(page.getByText('Item sem nome', { exact: true })).toBeVisible();
    await expect(botao('Revisar seleção')).toBeDisabled();
    await page.getByRole('checkbox', { name: /^Selecionar Risoto/ }).press('Space');
    await expect(resumo).toContainText('Com restrição: 1');
    await botao('Selecionar recorte').click();
    await expect(resumo).toBeFocused();
    await expect(resumo).toContainText('Selecionados: 2 de 5');
    await expect(resumo).toContainText('Ativos no cadastro: 1');
    await botao('Desfazer').click();
    await expect(resumo).toContainText('Selecionados: 1 de 5');
    await botao('Revisar seleção').click();
    await expect(page.getByText('Sopa de legumes', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Risoto', { exact: true })).toBeVisible();
    await botao('Voltar ao recorte').click();
    await botao('Limpar seleção').click();
    await expect(resumo).toContainText('Selecionados: 0 de 5');
    await botao('Selecionar recorte').click();
    await page.getByRole('searchbox', { name: 'Buscar produto' }).fill('sopa');
    await expect(resumo).toContainText('Selecionados: 0 de 1');
    await expect(botao('Desfazer')).toBeDisabled();
    await expect(historico.getByRole('listitem').first().locator('dd')).toHaveText(['5', '1', '0', '0']);
    await botao('Selecionar recorte').click();
    await botao('Limpar').click();
    await expect(resumo).toContainText('Selecionados: 0 de 5');
    await botao('Sair da conferência').click();
    await expect(painel).toHaveCount(0);
    await botao('Conferir em lote').click();
    await botao('Selecionar recorte').click();
    await expect(page.getByRole('button', { name: /^(Pausar|Reativar|Desbloquear)/ })).toHaveCount(0);
    for (const colorScheme of ['light', 'dark'] as const) {
      if (info.project.name === 'celular') await page.setViewportSize({ width: 320, height: 844 });
      await page.emulateMedia({ colorScheme });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath('conferencia-' + colorScheme + '.png'), fullPage: true, animations: 'disabled' });
    }
    await page.reload();
    await expect(botao('Conferir em lote')).toBeVisible();
    await expect(painel).toHaveCount(0);
    await expect(marcacoes).toHaveCount(0);
    expect(await cliente.inventarioCatalogProducao.count()).toBe(2);
    expect(await cliente.autorizacaoLeituraCatalog.count()).toBe(2);
    expect(externos).toEqual([]);
  } finally {
    await page.close();
    await limparCenarioCatalog(db, await perfilDoBanco(db), parceiros, appId);
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
