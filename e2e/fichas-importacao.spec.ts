import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { doParceiro } from '@/lib/erp/tenant';
import { abrir, dados, fecharAjudaQuandoAbrir, recusadaNoServidor, sessaoDe } from './apoio';

test.describe('Fichas · importação por CSV no ERP local', () => {
  test.use({ storageState: sessaoDe('dono') });
  test('confere prévia, grava somente a linha válida e reconhece reimportação', async ({ page, baseURL }, info) => {
    for (const destino of [baseURL, process.env.DATABASE_URL]) {
      if (!destino || !['localhost', '127.0.0.1'].includes(new URL(destino).hostname)) throw new Error('Somente ERP local de teste.');
    }
    const banco = new PrismaClient();
    try {
      const grupo = await banco.parceiroFlow.findUniqueOrThrow({ where: { slug: 'teste-casa-alfa' } });
      const a = doParceiro(grupo.id, banco);
      const controle = dados().alfa.ficha.id;
      const nome = 'Prato CSV ' + randomUUID().slice(0, 8);
      const invalida = nome + ' incompleta';
      const csv = ['ficha;tipo;rende;insumo;quantidade;unidade',
        nome + ';prato;1;Pão brioche;1;un', invalida + ';prato;1;Insumo inexistente da massa;1;un'].join('\n');
      const contar = () => a.fichaTecnica.count({ where: { nome: { in: [nome, invalida] } } });
      const enviar = async () => {
        await page.getByLabel('Escolher arquivo', { exact: true }).setInputFiles({
          name: 'pratos.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
        });
        await page.getByRole('button', { name: 'Ver a prévia' }).click();
        await expect(page.getByText('Com erro, não entra', { exact: true })).toBeVisible({ timeout: 15000 });
      };
      await fecharAjudaQuandoAbrir(page);
      await abrir(page, '/erp/fichas');
      const cards = page.getByRole('region', { name: 'Indicadores das fichas' });
      await expect(cards).toContainText('C10');
      await expect(cards).not.toContainText('R$');
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        expect(await cards.evaluate(node => [node, ...node.querySelectorAll('.rounded-cartao')].every(x => x.scrollWidth <= x.clientWidth + 1))).toBe(true);
        await page.screenshot({ path: info.outputPath('lista-' + colorScheme + '.png'), fullPage: true, animations: 'disabled' });
      }
      await page.getByRole('link', { name: 'Importar planilha', exact: true }).first().click();
      await page.waitForURL(u => u.pathname === '/erp/fichas/importar');
      await enviar();
      await expect(page.getByText('Nova', { exact: true })).toBeVisible();
      expect(await contar()).toBe(0);
      await page.screenshot({ path: info.outputPath('previa.png'), fullPage: true, animations: 'disabled' });
      await page.getByRole('button', { name: 'Importar 1 ficha', exact: true }).click();
      await expect(page.getByText('Importação concluída.', { exact: true })).toBeVisible({ timeout: 15000 });
      await page.getByRole('link', { name: 'Ver as fichas', exact: true }).click();
      await page.waitForURL(u => u.pathname === '/erp/fichas');
      await page.reload();
      await expect(page.getByText(nome, { exact: true }).filter({ visible: true }).first()).toBeVisible();
      expect(await contar()).toBe(1);
      const gravada = await a.fichaTecnica.findFirstOrThrow({ where: { nome } });
      expect(await a.historicoAlteracao.count({ where: { entidadeId: gravada.id, acao: 'CRIOU' } })).toBe(1);
      await abrir(page, '/erp/fichas/importar');
      await enviar();
      await expect(page.getByText('Igual, fica como está', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Importar', exact: true })).toBeDisabled();
      expect(await contar()).toBe(1);
      expect(await a.fichaTecnica.count({ where: { id: controle } })).toBe(1);
    } finally {
      await banco.$disconnect();
    }
  });
});

test.describe('Fichas · acesso restrito à planilha', () => {
  test.use({ storageState: sessaoDe('proprio') });
  test('o perfil de consulta não pode abrir a importação por link direto', async ({ page }) => {
    await recusadaNoServidor(page, '/erp/fichas/importar');
  });
});
