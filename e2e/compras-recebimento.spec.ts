import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { abrir, recusadaNoServidor } from './apoio';
import { identidades, limparCompra, prepararCompra } from './compras-recebimento-apoio';

const base = '/erp/compras/pedidos';

async function entrar(page: Page, email: string, senha: string) {
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.locator('input[name="senha"]').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/erp');
}

async function verificarQuantidade(page: Page, rotulo: string, unidades: number) {
  const valor = page.locator('dt').filter({ hasText: new RegExp('^' + rotulo + '$') });
  await expect(valor.locator('..').locator('dd')).toHaveText(new RegExp('^' + unidades + '(?:\\s+un)?$'));
}

async function entregar(page: Page, referencia: string, quantidade: number) {
  await page.getByLabel('Referência da entrega').fill(referencia);
  await page.getByLabel('Quantidade recebida 1', { exact: true }).fill(String(quantidade));
  await page.getByRole('button', { name: 'Registrar recebimento', exact: true }).click();
}

test('duas entregas de três preservam o efeito de cada conferência e os dois saldos pendentes do pedido', async ({ page, browser, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('A prova exige ERP e banco locais.');
  }
  const db = new PrismaClient();
  const { slug, emails, senha } = identidades();
  page.on('console', msg => { if (msg.text().startsWith('form-qa')) console.log(msg.text()); });
  await page.addInitScript(() => {
    for (const tipo of ['click', 'invalid', 'submit']) {
      document.addEventListener(tipo, event => {
        if (!location.pathname.includes('compras/pedidos/')) return;
        const el = event.target as HTMLElement;
        const form = el.closest('form');
        console.log('form-qa', tipo, el.tagName, el.id, el.className.toString().slice(0,100), el.closest('button')?.textContent,
          form?.querySelector('button[type=submit]')?.textContent, form && Array.from(form.querySelectorAll(':invalid')).map(e => e.id).join(','));
      }, true);
    }
  });
  try {
    const { cliente, loja, vizinha, insumo, fornecedor } = await prepararCompra(db, slug, emails, senha);
    const estoque = { lojaId: loja.id, insumoId: insumo.id };
    async function lerEstoque() {
      const saldo = await cliente.saldoEstoque.findFirstOrThrow({ where: estoque, select: { quantidadeMilesimos: true } });
      const movimentos = await cliente.movimentoEstoque.findMany({ where: estoque, orderBy: { saldoDepoisMilesimos: 'asc' },
        select: { id: true, recebimentoCompraItemId: true, notaId: true, tipo: true, quantidadeMilesimos: true,
          valorCentavos: true, saldoAntesMilesimos: true, saldoDepoisMilesimos: true } });
      return { saldo: saldo.quantidadeMilesimos, movimentos };
    }

    await entrar(page, emails[0], senha);
    await abrir(page, '/erp/compras');
    await page.getByRole('link', { name: 'Pedidos de compra', exact: true }).click();
    await page.getByRole('link', { name: 'Novo pedido', exact: true }).click();
    const lojas = page.getByLabel('Loja', { exact: true });
    await expect(lojas.getByRole('option', { name: vizinha.nome })).toHaveCount(0);
    await lojas.selectOption(loja.id);
    await page.getByLabel('Fornecedor', { exact: true }).selectOption(fornecedor.id);
    await page.getByLabel('Insumo 1', { exact: true }).selectOption(insumo.id);
    await page.getByLabel('Quantidade pedida 1', { exact: true }).fill('10');
    await page.getByRole('button', { name: 'Registrar pedido', exact: true }).click();
    await page.waitForURL(url => url.pathname.startsWith(base + '/') && url.pathname !== base + '/novo');
    const caminho = new URL(page.url()).pathname, pedidoId = caminho.split('/').at(-1)!;
    await verificarQuantidade(page, 'Pedida', 10);
    await page.getByLabel('Quantidade confirmada 1', { exact: true }).fill('8');
    console.log('form-qa botão antes', await page.getByRole('button', { name: 'Salvar confirmação', exact: true }).evaluate(b => {
      const r=b.getBoundingClientRect();return { form: b.closest('form')?.outerHTML.slice(0,100), x:r.x,y:r.y,scrollY };
    }));
    await page.getByRole('button', { name: 'Salvar confirmação', exact: true }).click();
    await verificarQuantidade(page, 'Confirmada', 8);
    const semEntrada = { saldo: 0, movimentos: [] };
    expect(await lerEstoque()).toEqual(semEntrada);

    await page.getByRole('link', { name: 'Lançar nota deste pedido', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/erp/compras/nova' && url.searchParams.get('pedido') === pedidoId);
    await expect(page.locator('[name="lojaId"]').first()).toHaveValue(loja.id);
    await expect(page.locator('[name="fornecedorId"]').first()).toHaveValue(fornecedor.id);
    await page.getByLabel('Número da nota', { exact: true }).fill('1008');
    await page.getByLabel('Insumo do item 1', { exact: true }).selectOption(insumo.id);
    await page.locator('[name="item_quantidade"]').fill('8');
    await page.getByLabel('Valor do item (R$)', { exact: true }).fill('16,00');
    await page.getByLabel('Total da nota', { exact: true }).fill('16,00');
    await page.getByRole('button', { name: 'Conferir o impacto', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Conferir de novo', exact: true })).toBeVisible();
    expect(await lerEstoque()).toEqual(semEntrada);
    await page.getByRole('button', { name: 'Lançar nota', exact: true }).click();
    await page.waitForURL(url => url.pathname !== '/erp/compras/nova');
    await abrir(page, caminho);
    await verificarQuantidade(page, 'Faturada', 8);
    expect(await cliente.notaEntrada.findMany({ where: { pedidoCompraId: pedidoId }, select: { lojaId: true, fornecedorId: true,
      itens: { select: { insumoId: true, quantidadeMilesimos: true } } } })).toEqual([
      { lojaId: loja.id, fornecedorId: fornecedor.id, itens: [{ insumoId: insumo.id, quantidadeMilesimos: 8000 }] },
    ]);
    expect(await lerEstoque()).toEqual(semEntrada);

    await entregar(page, 'REM-1', 3);
    await verificarQuantidade(page, 'Recebida', 3);
    const primeiraEntrega = await lerEstoque();
    expect(primeiraEntrega.saldo).toBe(3000);
    expect(primeiraEntrega.movimentos).toHaveLength(1);
    await entregar(page, 'REM-1', 3);
    await expect(page.getByText('Entrega já registrada. O estoque foi preservado.')).toBeVisible();
    await abrir(page, caminho);
    await verificarQuantidade(page, 'Recebida', 3);
    expect(await lerEstoque()).toEqual(primeiraEntrega);

    await entregar(page, 'REM-2', 3);
    await verificarQuantidade(page, 'Recebida', 6);
    await verificarQuantidade(page, 'Sem confirmação', 2);
    await verificarQuantidade(page, 'Confirmada por receber', 2);
    await verificarQuantidade(page, 'Total por receber', 4);
    const duasEntregas = await lerEstoque();
    expect(duasEntregas.saldo).toBe(6000);
    expect(duasEntregas.movimentos).toHaveLength(2);
    expect(duasEntregas.movimentos[0]).toEqual(primeiraEntrega.movimentos[0]);
    const linha = await cliente.pedidoCompraItem.findFirstOrThrow({ where: { pedidoId, insumoId: insumo.id } });
    const recebimentos = await cliente.recebimentoCompra.findMany({ where: { pedidoId }, orderBy: { referencia: 'asc' },
      select: { referencia: true, itens: { select: { id: true, pedidoItemId: true, quantidadeMilesimos: true } } } });
    expect(recebimentos.map(r => r.referencia)).toEqual(['REM-1', 'REM-2']);
    for (const [i, r] of recebimentos.entries()) {
      expect(r.itens).toHaveLength(1);
      expect(r.itens[0]).toMatchObject({ pedidoItemId: linha.id, quantidadeMilesimos: 3000 });
      expect(duasEntregas.movimentos[i]).toMatchObject({ recebimentoCompraItemId: r.itens[0].id, notaId: null,
        tipo: 'ENTRADA_COMPRA', quantidadeMilesimos: 3000, valorCentavos: 600,
        saldoAntesMilesimos: 3000 * i, saldoDepoisMilesimos: 3000 * (i + 1) });
    }
    await entregar(page, 'REM-1', 4);
    await expect(page.getByText(/referência.*(diferente|outro|outra|conflito)/i)).toBeVisible();
    await abrir(page, caminho);
    await verificarQuantidade(page, 'Recebida', 6);
    expect(await lerEstoque()).toEqual(duasEntregas);

    const { isMobile, hasTouch } = test.info().project.use;
    for (const [i, mesmaLoja] of [[1, true], [2, false]] as const) {
      const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
      try {
        const outraPessoa = await contexto.newPage();
        await entrar(outraPessoa, emails[i], senha);
        if (mesmaLoja) {
          await abrir(outraPessoa, caminho);
          await verificarQuantidade(outraPessoa, 'Recebida', 6);
          await expect(outraPessoa.getByRole('button', { name: 'Registrar recebimento' })).toHaveCount(0);
          await expect(outraPessoa.getByRole('button', { name: 'Salvar confirmação' })).toHaveCount(0);
          await expect(outraPessoa.getByRole('link', { name: 'Lançar nota deste pedido' })).toHaveCount(0);
          await recusadaNoServidor(outraPessoa, base + '/novo');
        } else {
          await abrir(outraPessoa, base);
          await expect(outraPessoa.getByText(fornecedor.nome, { exact: true })).toHaveCount(0);
          await outraPessoa.goto(caminho);
          await expect(outraPessoa.getByRole('heading', { name: /página não encontrada/i })).toBeVisible();
          await expect(outraPessoa.getByText(insumo.nome, { exact: true })).toHaveCount(0);
          await expect(outraPessoa.getByRole('button', { name: 'Registrar recebimento' })).toHaveCount(0);
        }
      } finally {
        await contexto.close();
      }
    }
  } finally {
    try { await limparCompra(db, slug, emails); }
    finally { await db.$disconnect(); }
  }
});
