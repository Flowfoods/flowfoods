import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { hash } from 'bcryptjs';
import { gravarInventario } from '@/lib/integracoes/core/inventario-salvo';
import { executarComandoCatalogProducao } from '@/lib/integracoes/ifood/comando-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { consumirLeituraCatalog, identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from '../tests/ifood-catalog-producao-apoio';
import { perfilDoBanco } from '../tests/erp-db-apoio';
import { abrir, fecharAjudaQuandoAbrir } from './apoio';

test('Cardápio · criar, reler, desvincular e vincular pelo detalhe, sem duplicar a receita', async ({ page, baseURL }, info) => {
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
    const a = await autorizar();
    expect(await consumirLeituraCatalog(a, db)).not.toBeNull();
    const id = randomUUID(), productId = randomUUID(), itemContextId = randomUUID(), status = 'AVAILABLE';
    const nome = 'Risoto de teste', descricao = 'Descrição recebida da oferta local';
    const item = { id, productId, type: 'DEFAULT', categoryId: 'pratos', status, price: { value: 21.9 },
      contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId }] };
    expect(await gravarInventario(origem, a.autorizacaoId, { catalogoId: 'cardapio', grupoId: null,
      categorias: [{ id: 'pratos', nome: 'Pratos', status, itens: [{ id, nome: null, produtoId: productId,
        itemContextoId: itemContextId, status, codigoExterno: null, nomeProduto: nome }] }] }, db)).toBe(true);
    const chamadas: string[] = [];
    const simularCaptura = async (pasta: string) => {
      const products = [{ id: productId, name: nome, description: descricao, imagePath: pasta + '/prato.png' }];
      const b = await autorizar();
      return executarComandoCatalogProducao(['--parceiro', parceiroId, '--autorizacao', b.autorizacaoId], {
        env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', DATABASE_URL: url,
          INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'teste-local' },
        importarInventario: true, detalhado: true,
        transporte: async p => {
          chamadas.push(p.url);
          const resposta = p.metodo === 'POST' && p.url.endsWith('/oauth/token') ? { accessToken: 'exemplo', expiresIn: 3600 }
            : p.url.endsWith('/catalogs') ? [{ catalogId: 'cardapio', context: ['DEFAULT'], status, modifiedAt: 1 }]
            : p.url.endsWith('/categories?includeItems=false') ? [{ id: 'pratos', name: 'Pratos', status, itemsCount: 1 }]
            : p.url.endsWith('/categories/pratos/items') ? { categoryId: 'pratos', items: [item], products }
            : p.url.endsWith('/items/' + id + '/flat') ? { item, products, options: [], optionGroups: [] } : null;
          return { status: resposta ? 200 : 400, cabecalhos: {}, corpo: JSON.stringify(resposta) };
        },
      });
    };
    // V1 deve continuar legível, sem liberar edição ou expor a referência recusada.
    const bloqueada = await simularCaptura(randomUUID());
    expect(bloqueada).toMatchObject({ codigo: 1, recibo: { estado: 'INCONCLUSIVA', etapa: 'itens', consultas: 3,
      regra: 'origem', campo: 'imagePath', conflito: 'pasta-imagem', posicaoImagem: 'produto', causaImagem: 'pasta-inicial' } });
    expect(chamadas).toHaveLength(4);
    expect(await cliente.detalheCatalogProducao.count()).toBe(0);
    const { slug } = await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } });
    await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
    const base = '/rodolfo/erp/' + slug + '/fichas';
    const rota = base + '/integrado';
    await fecharAjudaQuandoAbrir(page);
    await page.goto(rota);
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === rota, { timeout: 30000 });
    const botao = (name: string) => page.getByRole('button', { name, exact: true });
    const abrirOferta = () => page.getByRole('button', { name: /Risoto de teste/ }).first().click();
    const captura = (nome: string) => page.screenshot({ path: info.outputPath(nome + '.png'), animations: 'disabled', caret: 'initial' });
    await abrirOferta();
    const aviso = page.getByText(/é necessária uma captura detalhada/);
    await expect(aviso).toBeVisible();
    await expect(aviso).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.gi-detalhe .gi-anel')).toHaveCSS('width', '88px');
    await expect(botao('Criar ficha')).toHaveCount(0);
    await expect(botao('Vincular ficha')).toHaveCount(0);
    await expect(page.getByText(descricao, { exact: true })).toHaveCount(0);
    await captura('v1-bloqueada');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Risoto de teste/ }).first()).toBeFocused();
    // Outra autorização exclusivamente sintética. A referência própria não inclui os bytes.
    const ciclo = await simularCaptura(alvo.merchantId);
    expect(ciclo.codigo).toBe(0);
    expect(await cliente.detalheCatalogProducao.count()).toBe(1);
    await abrir(page, rota);
    const busca = page.getByRole('searchbox', { name: 'Buscar produto ou complemento' });
    await busca.fill('Sem correspondência');
    await expect(page.getByText('Nenhum resultado para este recorte.')).toBeVisible();
    await botao('Limpar').click();
    await expect(busca).toHaveValue('');
    const categoria = page.getByRole('navigation', { name: 'Categorias do cardápio' }).getByRole('button', { name: /Pratos/ });
    await categoria.click();
    await expect(categoria).toHaveAttribute('aria-pressed', 'true');
    const cartao = page.locator('.gi-card .gi-foto');
    await expect(cartao).toHaveCount(1);
    const chave = await cartao.getAttribute('data-chave');
    expect(chave).toBeTruthy();
    expect(await cartao.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(104);
    await captura('grade-sem-foto');
    await botao('Tabela').click();
    await expect(page.locator('.gi-tabela .gi-foto')).toHaveAttribute('data-chave', chave!);
    await expect(page.locator('.gi-tabela .gi-anel')).toHaveCSS('width', '40px');
    await expect(categoria).toHaveAttribute('aria-pressed', 'true');
    await captura('tabela-sem-foto');
    await botao('Grade').click();
    await abrirOferta();
    await expect(page.getByText(/Não há cópia validada/)).toBeVisible();
    await expect(page.getByText(descricao, { exact: true })).toBeVisible();
    await expect(page.getByText(/Preço iFood.*21,90/)).toBeVisible();
    await botao('Criar ficha').click();
    await page.locator('[name="gramas"]').fill('0');
    await page.locator('[name="composicao"]').fill('Arroz e abóbora');
    await page.locator('[name="confirma"]').check();
    await botao('Confirmar no ERP').click();
    await expect(page.getByText(/Informe a porção/)).toBeVisible();
    await page.locator('[name="gramas"]').fill('350');
    await captura('criar');
    await botao('Confirmar no ERP').click();
    const link = page.getByRole('link', { name: 'Abrir ficha em nova aba' });
    await expect(link).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'A imagem do iFood não foi copiada' })).toBeVisible();
    const ficha = await cliente.fichaTecnica.findFirstOrThrow();
    expect(ficha).toMatchObject({ nome, descricao });
    await expect(link).toHaveAttribute('href', base + '/' + ficha.id);
    await captura('criada');
    await abrir(page, base + '/' + ficha.id);
    await expect(page.getByRole('heading', { name: nome, exact: true }).first()).toBeVisible();
    await abrir(page, rota);
    await botao('Tabela').click();
    await abrirOferta();
    await botao('Desvincular').click();
    await page.locator('[name="motivo"]').fill('Revisão de laboratório');
    await botao('Confirmar no ERP').click();
    await expect(botao('Criar ficha')).toBeVisible();
    await expect(botao('Desvincular')).toHaveCount(0);
    // Nova captura em memória da mesma oferta. Uma remoção concluída não
    // pode virar vínculo em revisão nem exigir que se remova duas vezes.
    expect((await simularCaptura(alvo.merchantId)).codigo).toBe(0);
    expect(await cliente.detalheCatalogProducao.count()).toBe(2);
    expect(await cliente.ocorrenciaCatalogFicha.count()).toBe(2);
    expect(await cliente.fichaTecnica.count()).toBe(1);
    await abrir(page, rota);
    await abrirOferta();
    await botao('Vincular ficha').scrollIntoViewIfNeeded();
    await captura('apos-desvinculo-nova-captura');
    await expect(botao('Criar ficha')).toBeVisible();
    await expect(botao('Desvincular')).toHaveCount(0);
    await botao('Vincular ficha').click();
    await page.getByRole('combobox', { name: 'Ficha técnica', exact: true }).selectOption(ficha.id);
    await botao('Cancelar').click();
    await botao('Criar ficha').click();
    await expect(page.locator('[name="gramas"]')).toHaveValue('');
    await expect(page.locator('[name="composicao"]')).toHaveValue('');
    await botao('Cancelar').click();
    await botao('Vincular ficha').click();
    await page.getByRole('combobox', { name: 'Ficha técnica', exact: true }).selectOption(ficha.id);
    await page.locator('[name="confirma"]').check();
    await botao('Confirmar no ERP').click();
    await expect(link).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'A imagem do iFood não foi copiada' })).toBeVisible();
    await abrir(page, rota);
    await abrirOferta();
    await expect(link).toHaveAttribute('href', base + '/' + ficha.id);
    await expect(page.getByText(/Não há cópia validada/)).toBeVisible();
    await captura('revinculada');
    await page.keyboard.press('Escape');
    await expect(page.locator('.gi-cobertura time')).toHaveCount(1);
    await expect(page.locator('.gi-cobertura')).toContainText('1 de 1 vitrine');
    await abrir(page, base + '/disponibilidade');
    const cadastrado = page.getByRole('listitem').filter({ hasText: nome });
    await expect(cadastrado).toContainText('Ativo no cadastro');
    await expect(cadastrado).toContainText('Disponível para venda agora?');
    await expect(cadastrado).toContainText('Sem confirmação');
    await expect(page.getByRole('button', { name: /^(Pausar|Reativar|Desbloquear)/ })).toHaveCount(0);
    await abrir(page, base + '/canais');
    await expect(page.getByText(/Captura de .*1 de 1 vitrine/)).toBeVisible();
    await expect(page.getByText(/Revise a ficha e a composição desta oferta/)).toBeVisible();
    const canais = page.getByRole('table', { name: /^Canais de venda:/ });
    await expect(canais.getByText('Não configurada', { exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        async function conferirCanais(leitura: string) {
          const medidas = await canais.evaluate(tabela => {
            const painel = tabela.closest('section')!.getBoundingClientRect();
            const caixa = tabela.getBoundingClientRect();
            const cabe = caixa.left >= painel.left - 1 && caixa.right <= painel.right + 1 &&
              document.documentElement.scrollWidth <= window.innerWidth + 1;
            // Uma tabela fixa pode caber e ainda deixar o texto ou o selo invadir outra coluna.
            const excedentes = [...tabela.querySelectorAll<HTMLElement>('th, td, th span, td span')]
              .filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
              .map(el => [el.tagName, el.clientWidth, el.scrollWidth]);
            return { cabe, excedentes, painel: [painel.left, painel.right], tabela: [caixa.left, caixa.right],
              pagina: document.documentElement.scrollWidth, janela: window.innerWidth };
          });
          const contexto = `Canais de venda a ${width} px em ${colorScheme} · ${leitura} · ${JSON.stringify(medidas)}`;
          expect(medidas.cabe, contexto).toBe(true);
          expect(medidas.excedentes, contexto).toEqual([]);
        }
        await conferirCanais('fonte do sistema');
        // A fonte do sistema muda entre plataformas. Exercitar texto mais largo
        // independentemente das fontes instaladas e sem modificar a tabela original.
        const amplo = await page.addStyleTag({ content: 'table, table * { letter-spacing: 0.12em !important }' });
        try {
          await conferirCanais('espaçamento ampliado');
        } finally {
          await amplo.evaluate(el => {
            if (!(el instanceof HTMLStyleElement)) throw new Error('Estilo de teste não identificado.');
            el.remove();
          });
        }
      }
    }
    expect(await cliente.fichaTecnica.count()).toBe(1);
    expect(await cliente.produtoVenda.count()).toBe(0);
    expect(await cliente.ocorrenciaCatalogFicha.count()).toBe(3);
    expect(chamadas).toHaveLength(14);
    expect(externos).toEqual([]);
  } finally {
    await page.close();
    await limparCenarioCatalog(db, await perfilDoBanco(db), parceiros, appId);
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
