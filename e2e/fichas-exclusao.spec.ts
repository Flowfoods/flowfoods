import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { custoPorCanal, salvarPrecos } from '@/lib/erp/canais';
import { cadastrarFicha, obterFicha } from '@/lib/erp/fichas';
import { doParceiro } from '@/lib/erp/tenant';
import { abrir, dados, fecharAjudaQuandoAbrir, recusadaNoServidor, sessaoDe } from './apoio';

test.describe('Remoção de ficha sem uso', () => {
  test.use({ storageState: sessaoDe('dono') });
  test('desativar preserva o par, reativar o devolve e excluir exige nova confirmação', async ({ page, baseURL }, info) => {
    for (const destino of [baseURL, process.env.DATABASE_URL]) {
      if (!destino || !['localhost', '127.0.0.1'].includes(new URL(destino).hostname)) throw new Error('Somente ERP local de teste.');
    }
    const db = new PrismaClient();
    try {
      const alfa = await db.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-alfa' } });
      const a = doParceiro(alfa.id, db);
      const controle = dados().alfa.ficha;
      const ingrediente = await a.fichaItem.findFirstOrThrow({ where: { fichaId: controle.id, insumoId: { not: null } } });
      const nome = 'Remoção ' + randomUUID().slice(0, 8);
      const ficha = await cadastrarFicha(a, { nome, tipo: 'PRATO', rendimento: '1',
        itens: [{ insumoId: ingrediente.insumoId!, quantidade: '1', unidade: 'un' }] }, { tipo: 'manter' }, 'Prova de exclusão');
      if (!ficha.ok) throw new Error('Não foi possível criar a ficha da prova.');
      const { id } = ficha;
      const canais = (await custoPorCanal(a, (await obterFicha(a, id))!))!;
      expect(await salvarPrecos(a, id, { impressao: canais.impressaoDosPrecos, custos: canais.impressaoDosCustos,
        precos: { IFOOD: '22,90' } })).toMatchObject({ ok: true });
      const produto = await a.produtoVenda.findFirstOrThrow({ where: { fichaId: id } });
      const rota = '/erp/fichas/' + id + '/remover';
      await fecharAjudaQuandoAbrir(page);
      await abrir(page, '/erp/fichas?q=' + encodeURIComponent(nome));
      const remover = page.getByRole('link', { name: 'Remover ' + nome, exact: true });
      await remover.click();
      const excluir = page.getByRole('button', { name: 'Excluir definitivamente', exact: true });
      await expect(excluir).toBeVisible();
      await expect(page.getByText('ID do produto de venda · ' + produto.id, { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Desativar ficha' }).click();
      await expect(page).toHaveURL(/feito=desativada/);
      await page.reload();
      expect((await a.fichaTecnica.findUniqueOrThrow({ where: { id } })).ativa).toBe(false);
      expect(await a.produtoVenda.findUnique({ where: { id: produto.id } })).toEqual(produto);
      await abrir(page, rota);
      await page.getByRole('link', { name: 'Reativar no detalhe' }).click();
      await page.getByRole('button', { name: 'Reativar ficha' }).click();
      await expect(page).toHaveURL(/feito=reativada/);
      expect((await a.fichaTecnica.findUniqueOrThrow({ where: { id } })).ativa).toBe(true);
      await abrir(page, rota);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await excluir.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath('exclusao-' + colorScheme + '.png'), animations: 'disabled' });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      }
      const campo = page.getByLabel('Digite o nome exato da ficha para confirmar');
      await campo.fill('Outro prato');
      await page.getByRole('checkbox', { name: /Confirmo a exclusão definitiva/ }).check();
      await excluir.click();
      await expect(page.getByText('Digite o nome da ficha exatamente como aparece acima.')).toBeVisible();
      expect(await a.fichaTecnica.count({ where: { id } })).toBe(1);
      await campo.fill(nome);
      if (info.project.name === 'desktop') await excluir.press('Enter');
      else await excluir.tap();
      await expect(page).toHaveURL(/feito=excluida/);
      await page.reload();
      await expect(page.locator('[data-aviso-de-salvo]')).toContainText('Ficha excluída definitivamente');
      await expect(remover).toHaveCount(0);
      expect(await a.fichaTecnica.count({ where: { id } })).toBe(0);
      expect(await a.produtoVenda.count({ where: { id: produto.id } })).toBe(0);
      expect(await a.fichaTecnica.count({ where: { id: controle.id } })).toBe(1);
      expect(await a.historicoAlteracao.count({ where: { entidadeId: { in: [id, produto.id] }, acao: 'EXCLUIU' } })).toBe(2);
    } finally {
      await db.$disconnect();
    }
  });
});

test.describe('Remoção sem permissão', () => {
  test.use({ storageState: sessaoDe('operador') });
  test('URL direta não oferece remoção ao operador', async ({ page }) => {
    await recusadaNoServidor(page, '/erp/fichas/' + dados().alfa.ficha.id + '/remover');
  });
});
