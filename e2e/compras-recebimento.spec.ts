import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { rotuloDaNota } from '@/lib/erp/compra-campos';
import { abrir, recusadaNoServidor } from './apoio';
import { identidades, limparCompra, prepararCompra } from './compras-recebimento-apoio';

const base = '/erp/compras/pedidos';

test.use({ actionTimeout: 12_000, navigationTimeout: 15_000 });

async function entrar(page: Page, email: string, senha: string) {
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.locator('input[name="senha"]').fill(senha);
  await acionar(page, 'button', 'Entrar');
  await expect(page).toHaveURL(url => url.pathname === '/erp', { timeout: 15_000 });
}

async function verificarQuantidade(page: Page, rotulo: string, unidades: number) {
  const valor = page.locator('dt').filter({ hasText: new RegExp('^' + rotulo + '$') });
  await expect(valor.locator('..').locator('dd')).toHaveText(new RegExp('^' + unidades + '(?:\\s+un)?$'));
}

// O Chromium emulado mantém o campo focado ao rolar um formulário longo. No celular, use a superfície de toque.
async function acionar(page: Page, papel: 'button' | 'link', nome: string) {
  const controle = page.getByRole(papel, { name: nome, exact: true });
  await controle.scrollIntoViewIfNeeded();
  await expect(controle).toBeInViewport({ ratio: 1 });
  if (test.info().project.use.hasTouch) await controle.tap();
  else await controle.click();
}

async function entregar(page: Page, referencia: string, quantidade: number, notaId: string) {
  await page.getByRole('combobox', { name: 'Nota fiscal da entrega', exact: true }).selectOption(notaId);
  await page.getByLabel('Referência da entrega').fill(referencia);
  await page.getByLabel('Quantidade recebida 1', { exact: true }).fill(String(quantidade));
  await acionar(page, 'button', 'Registrar recebimento');
}

test('duas notas do mesmo pedido custeiam as próprias entregas e o reenvio conserva o estoque', async ({ page, browser, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('A prova exige ERP e banco locais.');
  }
  const db = new PrismaClient();
  const { slug, emails, senha } = identidades();
  try {
    const { cliente, loja, vizinha, insumo, fornecedor } = await test.step('Preparar a loja, a abertura e os acessos locais',
      () => prepararCompra(db, slug, emails, senha));
    const estoque = { lojaId: loja.id, insumoId: insumo.id };
    async function lerEstoque() {
      const saldo = await cliente.saldoEstoque.findFirstOrThrow({ where: estoque, select: { quantidadeMilesimos: true } });
      const movimentos = await cliente.movimentoEstoque.findMany({ where: estoque, orderBy: { saldoDepoisMilesimos: 'asc' },
        select: { id: true, recebimentoCompraItemId: true, notaId: true, tipo: true, quantidadeMilesimos: true,
          valorCentavos: true, saldoAntesMilesimos: true, saldoDepoisMilesimos: true } });
      return { saldo: saldo.quantidadeMilesimos, movimentos };
    }

    const caminho = await test.step('Criar o pedido de 10 unidades na loja do gerente', async () => {
      await entrar(page, emails[0], senha);
      await abrir(page, '/erp/compras');
      await acionar(page, 'link', 'Pedidos de compra');
      await acionar(page, 'link', 'Novo pedido');
      const lojas = page.getByLabel('Loja', { exact: true });
      await expect(lojas.getByRole('option', { name: vizinha.nome })).toHaveCount(0);
      await lojas.selectOption(loja.id);
      await page.getByLabel('Fornecedor', { exact: true }).selectOption(fornecedor.id);
      await page.getByLabel('Insumo 1', { exact: true }).selectOption(insumo.id);
      await page.getByLabel('Quantidade pedida 1', { exact: true }).fill('10');
      await acionar(page, 'button', 'Registrar pedido');
      await expect(page).toHaveURL(url => url.pathname.startsWith(base + '/') && url.pathname !== base + '/novo', { timeout: 15_000 });
      return new URL(page.url()).pathname;
    });
    const pedidoId = caminho.split('/').at(-1)!;

    const semEntrada = { saldo: 0, movimentos: [] };

    await test.step('Confirmar oito unidades sem movimentar estoque', async () => {
      await verificarQuantidade(page, 'Pedida', 10);
      await page.getByLabel('Quantidade confirmada 1', { exact: true }).fill('8');
      await acionar(page, 'button', 'Salvar confirmação');
      await verificarQuantidade(page, 'Confirmada', 8);
      expect(await lerEstoque()).toEqual(semEntrada);
    });

    // O mesmo rótulo abreviado (7501-1) tem duas identidades: número e série precisam continuar separados na tela.
    const notas = [
      { numero: '7501', serie: '1', unidades: 3, valor: '6,00', centavos: 600, faturadasNoPedido: 3, valorDaEntrega: 600 },
      { numero: '7501-1', serie: '', unidades: 5, valor: '15,00', centavos: 1500, faturadasNoPedido: 8, valorDaEntrega: 900 },
    ];
    const painelFiscal = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Notas da compra', exact: true }) });
    const selecionarNota = page.getByRole('combobox', { name: 'Nota fiscal da entrega', exact: true });
    for (const nota of notas) {
      await test.step(`Lançar a nota ${rotuloDaNota(nota)} do pedido sem movimentar o estoque`, async () => {
        await acionar(page, 'link', 'Lançar nota deste pedido');
        await expect(page).toHaveURL(url => url.pathname === '/erp/compras/nova' && url.searchParams.get('pedido') === pedidoId, { timeout: 15_000 });
        await expect(page.locator('[name="lojaId"]').first()).toHaveValue(loja.id);
        await expect(page.locator('[name="fornecedorId"]').first()).toHaveValue(fornecedor.id);
        await page.getByLabel('Número da nota', { exact: true }).fill(nota.numero);
        await page.getByLabel(/^Série/).fill(nota.serie);
        await page.getByLabel('Insumo do item 1', { exact: true }).selectOption(insumo.id);
        await page.locator('[name="item_quantidade"]').fill(String(nota.unidades));
        await page.getByLabel('Valor do item (R$)', { exact: true }).fill(nota.valor);
        await page.getByLabel('Total da nota', { exact: true }).fill(nota.valor);
        await acionar(page, 'button', 'Conferir o impacto');
        await expect(page.getByRole('button', { name: 'Conferir de novo', exact: true })).toBeVisible();
        expect(await lerEstoque()).toEqual(semEntrada);
        await acionar(page, 'button', 'Lançar nota');
        await expect(page).toHaveURL(url => url.pathname !== '/erp/compras/nova', { timeout: 15_000 });
        await abrir(page, caminho);
        await verificarQuantidade(page, 'Faturada', nota.faturadasNoPedido);
        expect(await lerEstoque()).toEqual(semEntrada);
        if (nota === notas[0]) {
          const opcao = selecionarNota.getByRole('option', { name: rotuloDaNota(nota), exact: true });
          await expect(opcao).toHaveJSProperty('selected', true);
        }
      });
    }
    const fiscais = await cliente.notaEntrada.findMany({ where: { pedidoCompraId: pedidoId, status: 'LANCADA' }, orderBy: { numero: 'asc' },
      select: { id: true, numero: true, serie: true, lojaId: true, fornecedorId: true, totalCentavos: true,
        itens: { select: { insumoId: true, quantidadeMilesimos: true } } } });
    expect(fiscais).toHaveLength(2);
    await expect(selecionarNota).toHaveValue('');
    await expect(selecionarNota.getByRole('option', { name: 'Sem nota fiscal nesta entrega', exact: true })).toHaveCount(1);
    for (const [i, fiscal] of fiscais.entries()) {
      const nota = notas[i];
      expect(fiscal).toMatchObject({ numero: nota.numero, serie: nota.serie, lojaId: loja.id, fornecedorId: fornecedor.id,
        totalCentavos: nota.centavos, itens: [{ insumoId: insumo.id, quantidadeMilesimos: nota.unidades * 1000 }] });
      const rotulo = rotuloDaNota(nota);
      await expect(painelFiscal.getByRole('link', { name: rotulo, exact: true })).toHaveAttribute('href', `/erp/compras/${fiscal.id}`);
      await expect(selecionarNota.getByRole('option', { name: rotulo, exact: true })).toHaveAttribute('value', fiscal.id);
    }

    const primeiraEntrega = await test.step('Receber a primeira entrega e reenviar a mesma referência', async () => {
      await entregar(page, 'REM-A', 3, fiscais[0].id);
      await verificarQuantidade(page, 'Recebida', 3);
      const primeiraEntrega = await lerEstoque();
      expect(primeiraEntrega.saldo).toBe(3000);
      expect(primeiraEntrega.movimentos).toHaveLength(1);
      await entregar(page, 'REM-A', 3, fiscais[0].id);
      await expect(page.getByText('Entrega já registrada. O estoque foi preservado.')).toBeVisible();
      await abrir(page, caminho);
      await verificarQuantidade(page, 'Recebida', 3);
      expect(await lerEstoque()).toEqual(primeiraEntrega);
      // A segunda nota ainda tem 5 livres: a recusa decorre da troca de documento na mesma referência.
      await entregar(page, 'REM-A', 3, fiscais[1].id);
      await expect(page.getByText(/referência.*(diferente|outro|outra|conflito)/i)).toBeVisible();
      expect(await lerEstoque()).toEqual(primeiraEntrega);
      return primeiraEntrega;
    });

    await test.step('Receber a segunda entrega e conferir as referências, valores e pendências', async () => {
      await entregar(page, 'REM-B', 3, fiscais[1].id);
      await verificarQuantidade(page, 'Recebida', 6);
      await verificarQuantidade(page, 'Sem confirmação', 2);
      await verificarQuantidade(page, 'Confirmada por receber', 2);
      await verificarQuantidade(page, 'Total por receber', 4);
      const duasEntregas = await lerEstoque();
      expect(duasEntregas.saldo).toBe(6000);
      expect(duasEntregas.movimentos).toHaveLength(2);
      expect(duasEntregas.movimentos[0]).toEqual(primeiraEntrega.movimentos[0]);
      await entregar(page, 'REM-B', 3, fiscais[1].id);
      await expect(page.getByText('Entrega já registrada. O estoque foi preservado.')).toBeVisible();
      expect(await lerEstoque()).toEqual(duasEntregas);
      const linha = await cliente.pedidoCompraItem.findFirstOrThrow({ where: { pedidoId, insumoId: insumo.id } });
      const recebimentos = await cliente.recebimentoCompra.findMany({ where: { pedidoId }, orderBy: { referencia: 'asc' },
        select: { referencia: true, notaEntradaId: true, itens: { select: { id: true, pedidoItemId: true, custoNotaId: true, quantidadeMilesimos: true } } } });
      expect(recebimentos.map(r => r.referencia)).toEqual(['REM-A', 'REM-B']);
      for (const [i, r] of recebimentos.entries()) {
        const rotulo = rotuloDaNota(notas[i]);
        const blocoFiscal = painelFiscal.getByRole('listitem').filter({ has: page.getByRole('link', { name: rotulo, exact: true }) });
        await expect(blocoFiscal).toContainText(`${notas[i].unidades} un faturadas · 3 un recebidas nesta nota`);
        const entrega = page.getByText(r.referencia, { exact: true }).locator('..');
        await expect(entrega.getByRole('link', { name: rotulo, exact: true })).toHaveAttribute('href', `/erp/compras/${fiscais[i].id}`);
        expect(r.notaEntradaId).toBe(fiscais[i].id);
        expect(r.itens).toHaveLength(1);
        expect(r.itens[0]).toMatchObject({ pedidoItemId: linha.id, custoNotaId: fiscais[i].id, quantidadeMilesimos: 3000 });
        expect(duasEntregas.movimentos[i]).toMatchObject({ recebimentoCompraItemId: r.itens[0].id, notaId: null,
          tipo: 'ENTRADA_COMPRA', quantidadeMilesimos: 3000, valorCentavos: notas[i].valorDaEntrega,
          saldoAntesMilesimos: 3000 * i, saldoDepoisMilesimos: 3000 * (i + 1) });
      }
      await entregar(page, 'REM-A', 4, fiscais[0].id);
      await expect(page.getByText(/referência.*(diferente|outro|outra|conflito)/i)).toBeVisible();
      await abrir(page, caminho);
      await verificarQuantidade(page, 'Recebida', 6);
      expect(await lerEstoque()).toEqual(duasEntregas);
    });

    const { isMobile, hasTouch } = test.info().project.use;
    for (const [i, mesmaLoja] of [[1, true], [2, false]] as const) {
      const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
      try {
        const outraPessoa = await contexto.newPage();
        await test.step(mesmaLoja ? 'Conferir o acesso de leitura na loja do pedido' : 'Recusar o pedido para a loja vizinha', async () => {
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
            const resposta = await outraPessoa.goto(caminho);
            expect(resposta?.status()).toBe(404);
            await expect(outraPessoa.getByText(insumo.nome, { exact: true })).toHaveCount(0);
            await expect(outraPessoa.getByRole('button', { name: 'Registrar recebimento' })).toHaveCount(0);
          }
        });
      } finally {
        await contexto.close();
      }
    }
  } finally {
    try { await limparCompra(db, slug, emails); }
    finally { await db.$disconnect(); }
  }
});
