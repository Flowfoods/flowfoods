import { test, expect } from '@playwright/test';
import { abrir, fecharAjudaQuandoAbrir, recusadaNoServidor, sessaoDe } from './apoio';

test.describe('Cardápio · navegação do dono', () => {
  test.use({ storageState: sessaoDe('dono') });
  test('Fichas técnicas mantém a rota e a largura nos dois temas', async ({ page }, info) => {
    if (info.project.name === 'celular') await page.setViewportSize({ width: 320, height: 740 });
    await fecharAjudaQuandoAbrir(page);
    await abrir(page, '/erp/fichas');
    await expect(page.getByRole('heading', { name: 'Fichas técnicas', exact: true, level: 1 })).toBeVisible();
    const indicadores = page.getByRole('region', { name: 'Indicadores das fichas' });
    await expect(indicadores).toBeVisible();
    const leitura = await indicadores.ariaSnapshot();
    expect(leitura).toContain('Aguardando dados');
    expect(leitura).not.toContain('—');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({ path: info.outputPath('fichas-' + colorScheme + '.png'), animations: 'disabled' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  });
});


const telas = [
  ['integrado', 'Cardápio integrado'],
  ['disponibilidade', 'Disponibilidade'],
  ['engenharia', 'Engenharia de cardápio'],
] as const;

test.describe('Cardápio · rotas protegidas', () => {
  test.use({ storageState: sessaoDe('dono') });
  test('acesso pelo endereço e consulta de pausas preservada', async ({ page }, info) => {
    if (info.project.name === 'celular') await page.setViewportSize({ width: 320, height: 740 });
    await fecharAjudaQuandoAbrir(page);
    for (const [rota, titulo] of telas) {
      await abrir(page, '/erp/fichas/' + rota);
      await expect(page.getByRole('heading', { name: titulo, level: 1, exact: true })).toBeVisible();
      if (rota === 'disponibilidade') {
        await expect(page.getByRole('link', { name: 'Consultar itens pausados' })).toHaveAttribute('href', '/erp/integracoes/itens-pausados');
        await expect(page.getByText('Nenhuma vitrine disponível para consulta.', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: /^(Pausar|Reativar|Desbloquear|Enviar resumo)/ })).toHaveCount(0);
        await expect(page.getByText(/Ativos no cadastro|Em pausa ou com restrição|A confirmar/)).toHaveCount(0);
      }
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath(rota + '-' + colorScheme + '.png'), animations: 'disabled' });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
      }
    }
  });
});

test.describe('Cardápio · perfil com fichas sem integração', () => {
  test.use({ storageState: sessaoDe('proprio') });
  test('URL direta não amplia o acesso', async ({ page }) => {
    for (const [rota] of telas) await recusadaNoServidor(page, '/erp/fichas/' + rota);
  });
});
