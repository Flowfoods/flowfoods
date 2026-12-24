import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DIA, DIA_VAZIO, emailDaDona, limparMarcas, prepararMarcas } from './consultoria-marcas-apoio';

const rota = '/erp/consultoria-delivery';
// Só na captura: a barra do topo e as abas do celular ficam por cima da seção quando ela é mais alta que a tela.
const semMolduraFixa = 'header.ff-material, [data-barra-de-abas], .fixed.bg-acento { visibility: hidden !important; }';

async function acionar(controle: Locator) {
  await controle.scrollIntoViewIfNeeded();
  await expect(controle).toBeInViewport({ ratio: 1 });
  if (test.info().project.use.hasTouch) await controle.tap();
  else await controle.click();
}

async function entrar(page: Page, caminho: '/entrar' | '/rodolfo/login', email: string, senha: string) {
  await test.step(`Entrar pelo formulário de ${caminho}`, async () => {
    await page.goto(caminho);
    const usuario = page.locator('#email'), campoSenha = page.locator('#senha');
    await usuario.fill(email);
    await campoSenha.fill(senha);
    await expect(usuario).toHaveValue(email);
    await acionar(page.getByRole('button', { name: 'Entrar', exact: true }));
    // Login unificado: /rodolfo/login encaminha para a porta única (/entrar) com a página pedida; o destino final
    // continua sendo o ambiente da conta.
    const destino = caminho === '/entrar' ? '/erp' : '/rodolfo';
    await expect(page).toHaveURL(url => url.pathname === destino, { timeout: 12_000 });
  });
}

const horaPaulista = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const resumoDoHistorico = (page: Page) => page.locator('summary').filter({ hasText: 'Histórico de publicações' });

/** Do pedido ao dinheiro sem Financeiro autorizado na massa: etapas separadas, nenhum valor em reais e a conferência da superfície. */
async function conferirDinheiro(tela: Page, vitrines: string[], conferencia: string) {
  const bloco = tela.locator('#mesa-dinheiro');
  await expect(bloco.getByRole('heading', { name: 'Do pedido ao dinheiro' })).toBeVisible();
  await expect(bloco.getByText('Financeiro não ativo', { exact: true })).toBeVisible();
  await expect(bloco.getByRole('list', { name: 'Coleta do Financeiro por vitrine' }).getByRole('listitem'))
    .toHaveText(vitrines.map(v => `${v}: Financeiro não ativo nesta vitrine; sem autorização da origem, não há coleta.`));
  await expect(bloco.getByText('Não verificado', { exact: true })).toBeVisible();
  await expect(bloco.getByText('Sem extrato conferido', { exact: true })).toBeVisible();
  expect(await bloco.innerText()).not.toContain('R$');
  await expect(bloco.getByRole('link', { name: 'Abrir conferência financeira' })).toHaveAttribute('href', conferencia);
}

async function conferirPapel(page: Page, arquivo: string, esperados: string[], ausentes: string[]) {
  const imprimir = page.getByRole('button', { name: 'Imprimir ou salvar em PDF' });
  await expect(imprimir).toBeVisible();
  await page.evaluate(() => {
    const imprimirNativo = window.print;
    window.print = () => { document.body.dataset.impressaoSolicitada = 'sim'; window.print = imprimirNativo; };
  });
  await acionar(imprimir);
  await expect(page.locator('body')).toHaveAttribute('data-impressao-solicitada', 'sim');
  await page.emulateMedia({ media: 'print' });
  try {
    const texto = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    for (const campo of esperados) expect(texto).toContain(campo);
    for (const campo of ausentes) expect(texto).not.toContain(campo);
    expect(texto).not.toMatch(/Acesso à prévia|Salvar acesso do parceiro|Confirmo a alteração de acesso do parceiro|Comparar períodos|Produtos × CMV|Histórico de publicações|Imprimir ou salvar|Marca reservada|Marca da loja vizinha/);
    await expect(imprimir).toBeHidden();
    const pdf = await page.pdf({ path: test.info().outputPath(arquivo), preferCSSPageSize: true });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd()).toMatch(/%%EOF$/);
  } finally {
    await page.emulateMedia({ media: 'screen' });
  }
}

async function conferirHistorico(page: Page, esperadas: { geracao: string; concluidos: string; gmv: string; cancelados: string }[]) {
  const tabela = page.getByRole('table', { name: 'Versões publicadas da marca no dia' });
  await expect(tabela).toBeHidden();
  await acionar(resumoDoHistorico(page));
  const linhas = tabela.locator('tbody tr');
  await expect(linhas).toHaveCount(esperadas.length);
  for (const [indice, versao] of esperadas.entries()) {
    const linha = linhas.nth(indice), instante = linha.locator('time');
    const iso = await instante.getAttribute('datetime');
    expect(iso).toBeTruthy();
    await expect(linha.getByRole('rowheader')).toHaveText(versao.geracao);
    await expect(linha.getByRole('cell')).toHaveText([horaPaulista.format(new Date(iso!)), versao.concluidos, versao.gmv, versao.cancelados]);
  }
}

test('o gerente seleciona uma das marcas liberadas na mesma loja, no dia ou na comparação, e a dona troca de loja e vê a rede no período, também por marca', async ({ page, browser, baseURL }) => {
  for (const url of [process.env.DATABASE_URL, baseURL]) {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('A prova exige ERP e banco locais.');
  }
  const id = randomUUID(), slug = 'qa-marcas-' + id, email = id + '@example.invalid', senha = randomUUID();
  // Login unificado: mesmo e-mail com a mesma senha abre ERP e administração juntos. A administração tem senha própria para
  // a gerente entrar só no ERP, e a prova de que ela não alcança o Barney continuar valendo.
  const senhaDaAdministracao = randomUUID();
  const db = new PrismaClient();
  const { isMobile, hasTouch } = test.info().project.use;
  const contexto = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
  // Uma ação que não avançou aponta o controle e a página antes de consumir o tempo da jornada inteira.
  for (const navegador of [page.context(), contexto]) {
    navegador.setDefaultTimeout(12_000);
    navegador.setDefaultNavigationTimeout(15_000);
  }
  const where = { id: 'IFOOD_ANALYTICS' };
  const controle = await db.integracaoControle.findUniqueOrThrow({ where,
    select: { pausada: true, donoAtual: true, bloqueadaAte: true, proximaChamadaEm: true } });
  try {
    await db.integracaoControle.update({ where, data: { pausada: false, bloqueadaAte: null, proximaChamadaEm: null } });
    const { loja, vizinha, principal, segunda, restrita, externa } = await test.step('Preparar as lojas, marcas e leituras locais',
      () => prepararMarcas(db, slug, email, senha, senhaDaAdministracao));
    const admin = await contexto.newPage();
    await entrar(admin, '/rodolfo/login', email, senhaDaAdministracao);
    await admin.goto(`/rodolfo/erp/${slug}/consultoria-delivery`);
    const recorte = admin.getByRole('combobox', { name: 'Loja e origem Analytics' });
    const confirmar = admin.getByRole('checkbox', { name: 'Confirmo a alteração de acesso do parceiro', exact: true });
    const salvar = admin.getByRole('button', { name: 'Salvar acesso do parceiro' });
    const resumoAcesso = admin.locator('[data-resumo-acesso]');
    async function confirmarMudanca(botao: Locator) {
      await expect(botao).toBeDisabled();
      await expect(confirmar).toHaveAttribute('name', 'confirmarAcesso');
      await expect(confirmar).toHaveAttribute('value', 'sim');
      await expect(confirmar).not.toBeChecked();
      await acionar(confirmar);
      await expect(confirmar).toBeChecked();
      await expect(botao).toBeEnabled();
    }
    await expect(confirmar).toHaveCount(0);
    await recorte.selectOption(principal.id);
    const liberar = admin.getByRole('button', { name: 'Liberar prévia' });
    await confirmarMudanca(liberar);
    await acionar(liberar);
    await expect(admin.getByText('Liberada para a origem selecionada')).toBeVisible();

    await entrar(page, '/entrar', email, senha);
    await page.goto(`${rota}?dia=${DIA}`);
    const seletor = page.getByRole('combobox', { name: 'Marca para consultar' });
    const pedidosDoDia = page.locator('dt', { hasText: /^Pedidos$/ }).locator('..').locator('dd');
    const conferirVozDaMarca = async (situacao: 'Sem vínculo habilitado' | 'Aguardando publicação') => {
      await expect(page.getByRole('heading', { name: 'Voz do Cliente', exact: true })).toBeVisible();
      await expect(page.getByText(situacao, { exact: true })).toBeVisible();
      await expect(page.getByText(situacao === 'Sem vínculo habilitado'
        ? 'O módulo Avaliações do iFood ainda não tem vínculo habilitado no ERP para esta marca.'
        : 'O vínculo de Avaliações está habilitado. A fonte ainda não tem avaliações de produção publicadas no ERP.')).toBeVisible();
      await expect(page.getByRole('link', { name: /demonstração da Voz do Cliente|Acompanhar na Voz do Cliente/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Abrir caso e criar rascunho' })).toHaveCount(0);
    };
    const tabelaDeCanais = (tela: Page) => tela.getByRole('table', { name: 'Pedidos por canal e situação' });
    const conferirPrincipal = async (tela: Page) => {
      const tabela = tabelaDeCanais(tela);
      const linha = (canal: string, situacao: string) => tabela.getByRole('row')
        .filter({ has: tela.getByRole('rowheader', { name: canal, exact: true }) })
        .filter({ has: tela.getByRole('cell', { name: situacao, exact: true }) });
      await expect(tabela.getByRole('row')).toHaveCount(4);
      await expect(linha('iFood', 'Concluídos').getByRole('cell')).toHaveText(['Concluídos', '2', 'R$ 20,00', 'R$ 18,00']);
      await expect(linha('EMBEDDED_UBER', 'Concluídos').getByRole('cell')).toHaveText(['Concluídos', '1', 'R$ 15,75', 'R$ 14,00']);
      await expect(linha('iFood', 'Cancelados').getByRole('cell')).toHaveText(['Cancelados', '1', 'R$ 7,90', 'Sem dado']);
      await conferirHistorico(tela, [{ geracao: '2', concluidos: '3', gmv: 'R$ 35,75', cancelados: '1' }, { geracao: '1', concluidos: '2', gmv: 'R$ 22,22', cancelados: '0' }]);
    };
    await expect(pedidosDoDia).toHaveText('4');
    await expect(seletor).toHaveCount(0);
    await conferirVozDaMarca('Sem vínculo habilitado');
    await conferirPrincipal(page);
    await admin.goto(`/rodolfo/erp/${slug}/consultoria-delivery?dia=${DIA}`);
    await conferirPrincipal(admin);
    await expect(admin.locator('#consultoria-mesa').getByText(/^Parceiro sintético de Consultoria › Loja de teste › 1 de 1 vitrine liberada/)).toBeVisible();
    await conferirDinheiro(admin, ['Marca Norte'],
      `/rodolfo/integracoes/${slug}/financial?${new URLSearchParams({ loja: loja.id, competencia: DIA.slice(0, 7), conexao: principal.id })}`);
    if (test.info().project.name === 'desktop') {
      await conferirPapel(admin, 'barney-diario.pdf', ['Consultoria de Delivery', 'Marca Norte', '19/10/2026',
        'America/Sao_Paulo', '1/1 fontes com leitura no dia', 'R$ 35,75', 'EMBEDDED_UBER', 'Sem dado'], ['Marca Sul', 'R$ 400,00']);
    }

    const liberacoes = admin.getByRole('group', { name: 'Outras marcas desta loja' });
    const deOutrasLojas = admin.getByRole('group', { name: 'Marcas de outras lojas' });
    await expect(liberacoes.getByRole('checkbox', { name: new RegExp(externa.nome) })).toHaveCount(0);
    await expect(deOutrasLojas.getByRole('checkbox', { name: new RegExp(externa.nome) })).not.toBeChecked();
    const outraMarca = liberacoes.getByRole('checkbox', { name: new RegExp(segunda.nome) });
    await expect(outraMarca).not.toBeChecked();
    await acionar(outraMarca);
    await expect(outraMarca).toBeChecked();
    await confirmarMudanca(salvar);
    await acionar(salvar);
    await expect(admin.getByText('Liberada para 2 origens da mesma loja')).toBeVisible();
    await page.reload();
    await expect(seletor).toHaveValue(principal.id);
    await expect(seletor.getByRole('option')).toHaveCount(2);
    expect(await seletor.locator('option').evaluateAll(opcoes => opcoes.map(o => o.getAttribute('value')).sort())).toEqual([principal.id, segunda.id].sort());
    await test.step('Fechar o dia das duas marcas, abrir a origem e manter a seleção ao trocar a marca', async () => {
      const mesa = page.locator('#consultoria-mesa');
      const total = mesa.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Total das vitrines incluídas' }) });
      // A Marca Norte tem releitura publicada que mudou o dia: soma a versão atual e mostra a anterior para comparação.
      await expect(mesa.getByText('Diferença a explicar', { exact: true })).toBeVisible();
      await expect(mesa.getByText(/Releitura publicada \(geração 2\)\. Antes, na geração 1: 2 concluídos, R\$\s22,22 de GMV, 0 cancelados\./)).toBeVisible();
      await expect(total.getByRole('cell')).toHaveText(['43', 'R$ 435,75', '1']);
      await expect(mesa.getByText(/^Parceiro sintético de Consultoria › Loja de teste › 2 de 2 vitrines liberadas/)).toBeVisible();
      const financeiro = (conexao?: string) => `/erp/integracoes/financial?${new URLSearchParams({
        loja: loja.id, competencia: DIA.slice(0, 7), ...(conexao && { conexao }) })}`;
      await conferirDinheiro(page, ['Marca Norte', 'Marca Sul'], financeiro());
      const concluidos = mesa.locator('summary').filter({ hasText: /^Concluídos/ });
      await acionar(concluidos);
      const composicao = mesa.getByRole('list', { name: 'Composição de Concluídos' });
      await expect(composicao.getByRole('listitem')).toHaveText(['Marca Norte3', 'Marca Sul40']);
      await acionar(mesa.getByRole('checkbox', { name: 'Marca Sul' }));
      await acionar(mesa.getByRole('button', { name: 'Atualizar fechamento' }));
      await expect(page).toHaveURL(url => url.searchParams.get('loja') === loja.id && url.searchParams.get('fonte') === principal.id
        && url.searchParams.getAll('vitrines').join() === principal.id && url.searchParams.get('dia') === DIA);
      await expect(total.getByRole('cell')).toHaveText(['3', 'R$ 35,75', '1']);
      await expect(mesa.getByText('+40 concluídos · +R$ 400,00 de GMV · +0 cancelados')).toBeVisible();
      await conferirDinheiro(page, ['Marca Norte'], financeiro(principal.id));
      await expect(mesa.getByRole('checkbox', { name: 'Marca Sul' })).not.toBeChecked();
      await test.step('Abrir e fechar a origem do GMV de uma só vitrine sem perder o recorte da gerente', async () => {
        const antes = page.url();
        const gmv = mesa.locator('summary').filter({ hasText: /^GMV dos concluídos/ });
        const origem = gmv.locator('..');
        const composicaoGmv = origem.getByRole('list', { name: 'Composição de GMV dos concluídos' });
        const ultima = await resumoDoHistorico(page).locator('..').locator('time').first().getAttribute('datetime');
        expect(ultima).toBeTruthy();
        await expect(gmv.getByText('R$ 35,75', { exact: true })).toBeVisible();
        await acionar(gmv);
        await expect(composicaoGmv.getByRole('listitem')).toHaveText(['Marca NorteR$ 35,75']);
        await expect(origem.locator('dd')).toHaveText([
          'GMV com entrega dos pedidos concluídos, informado pelo iFood Analytics. Não é repasse nem crédito.',
          `Dia fechado ${DIA.split('-').reverse().join('/')} · America/Sao_Paulo`,
          /^2 liberadas · 1 incluídas? · 1 com leitura$/,
          horaPaulista.format(new Date(ultima!)),
        ]);
        await acionar(gmv);
        await expect(composicaoGmv).toBeHidden();
        await expect(page).toHaveURL(antes);
        await expect(mesa.getByLabel('Dia do fechamento')).toHaveValue(DIA);
        await expect(seletor).toHaveValue(principal.id);
        await expect(mesa.getByRole('checkbox', { name: 'Marca Norte' })).toBeChecked();
        await expect(mesa.getByRole('checkbox', { name: 'Marca Sul' })).not.toBeChecked();
        await expect(total.getByRole('cell')).toHaveText(['3', 'R$ 35,75', '1']);
        const diario = page.locator('#consultoria-relatorio-diario');
        await expect(diario.locator('dt', { hasText: /^Ticket dos concluídos$/ }).locator('..').locator('dd')).toHaveText('R$ 11,92');
      });
      await seletor.selectOption(segunda.id);
      await acionar(page.getByRole('button', { name: 'Ver marca' }));
      await expect(page).toHaveURL(url => url.searchParams.get('fonte') === segunda.id && url.searchParams.getAll('vitrines').join() === principal.id);
      await expect(total.getByRole('cell')).toHaveText(['3', 'R$ 35,75', '1']);
      await expect(pedidosDoDia).toHaveText('40');
      await test.step('Consultar a Sul não troca a origem do GMV do fechamento da Norte', async () => {
        const antes = page.url();
        const gmv = mesa.locator('summary').filter({ hasText: /^GMV dos concluídos/ });
        await acionar(gmv);
        const composicaoGmv = mesa.getByRole('list', { name: 'Composição de GMV dos concluídos' });
        await expect(composicaoGmv.getByRole('listitem')).toHaveText(['Marca NorteR$ 35,75']);
        await acionar(gmv);
        await expect(composicaoGmv).toBeHidden();
        await expect(page).toHaveURL(antes);
        await expect(seletor).toHaveValue(segunda.id);
        await expect(mesa.getByLabel('Dia do fechamento')).toHaveValue(DIA);
      });
      await page.goto(`${rota}?${new URLSearchParams({ dia: DIA, loja: loja.id, fonte: principal.id, vitrines: restrita.id })}`);
      await expect(page.getByText(/não está incluída no recorte liberado/i)).toBeVisible();
      await expect(page.locator('#consultoria-mesa')).toHaveCount(0);
      await page.goto(`${rota}?dia=${DIA}`);
      await expect(seletor).toHaveValue(principal.id);
    });
    const trocar = async (idFonte: string) => {
      await test.step('Confirmar a marca consultada na URL e no seletor', async () => {
        await seletor.selectOption(idFonte);
        await acionar(page.getByRole('button', { name: 'Ver marca' }));
        await expect(page).toHaveURL(url => url.pathname === rota && url.searchParams.get('fonte') === idFonte);
        await expect(seletor).toHaveValue(idFonte);
      });
    };
    await trocar(segunda.id);
    await conferirVozDaMarca('Aguardando publicação');
    expect(new URL(page.url()).searchParams.get('dia')).toBe(DIA);
    await expect(pedidosDoDia).toHaveText('40');
    await expect(tabelaDeCanais(page).getByRole('row')).toHaveCount(2);
    await expect(tabelaDeCanais(page).getByRole('cell')).toHaveText(['Concluídos', '40', 'R$ 400,00', 'R$ 400,00']);
    await conferirHistorico(page, [{ geracao: '1', concluidos: '40', gmv: 'R$ 400,00', cancelados: '0' }]);
    if (test.info().project.name === 'desktop') {
      await conferirPapel(page, 'erp-diario.pdf', ['Consultoria de Delivery', 'Marca Sul', 'Loja de teste',
        '19/10/2026', '1/1 fontes com leitura no dia', 'R$ 400,00', 'Concluídos 40', 'Cancelados 0'], ['Marca Norte', 'R$ 35,75']);
    }

    const periodo = page.getByRole('form', { name: 'Comparar períodos' });
    await periodo.getByLabel('De', { exact: true }).fill('2026-10-18');
    await periodo.getByLabel('Até', { exact: true }).fill(DIA);
    await acionar(periodo.getByRole('button', { name: 'Comparar períodos' }));
    const tabela = page.getByRole('table', { name: 'Indicadores dos dois períodos da mesma origem' });
    const linha = tabela.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Pedidos', exact: true }) });
    await expect(linha.getByRole('cell')).toHaveText(['70', '30']);
    await expect(tabelaDeCanais(page)).toHaveCount(0);
    await expect(resumoDoHistorico(page)).toHaveCount(0);
    // A loja no período soma as vitrines incluídas; a seleção é a mesma da mesa do dia e não muda a marca aberta.
    const lojaNoPeriodo = page.locator('#consultoria-loja-periodo');
    const totalDaLoja = (indicador: string) => lojaNoPeriodo.getByRole('table', { name: 'Totais da loja nos dois períodos' }).getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name: indicador, exact: true }) }).getByRole('cell');
    const diasDaLoja = lojaNoPeriodo.getByRole('table', { name: /^Dia a dia do período selecionado/ }).locator('tbody tr');
    // Por vitrine: um grupo por vitrine incluída, com a linha do período selecionado e a do anterior.
    const porVitrine = lojaNoPeriodo.getByRole('table', { name: /^Por vitrine/ });
    const daVitrine = (nome: string) => porVitrine.locator('tbody').filter({ hasText: nome });
    const conferirVitrine = async (nome: string, selecionado: string[], anterior: string[]) => {
      const linhas = daVitrine(nome).getByRole('row');
      await expect(linhas).toHaveCount(2);
      await expect(linhas.nth(0).getByRole('cell')).toHaveText(selecionado);
      await expect(linhas.nth(1).getByRole('cell')).toHaveText(anterior);
    };
    const abrirNoPeriodo = (nome: string) => lojaNoPeriodo.getByRole('link', { name: `Abrir no período · ${nome}` });
    const hrefDaMarca = (fonte: string, inicio: string, fim: string, vitrines: string[]) =>
      `${rota}?${new URLSearchParams([['loja', loja.id], ['fonte', fonte], ['inicio', inicio], ['fim', fim], ...vitrines.map(v => ['vitrines', v])])}`;
    await test.step('Ver quanto cada vitrine fez no período, com a marca aberta indicada', async () => {
      await expect(lojaNoPeriodo.getByRole('heading', { name: 'Por vitrine' })).toBeVisible();
      await expect(porVitrine.locator('tbody')).toHaveCount(2);
      await conferirVitrine('Marca Norte', ['2 de 2 dias com leitura', '6', 'R$ 65,75', '1'], ['2 de 2 dias com leitura', '3', 'R$ 30,00', '0']);
      await conferirVitrine('Marca Sul', ['2 de 2 dias com leitura', '70', 'R$ 700,00', '0'], ['2 de 2 dias com leitura', '30', 'R$ 300,00', '0']);
      // A marca aberta abaixo é a Marca Sul: sem link para ela; a outra abre no mesmo período, com todas incluídas.
      await expect(daVitrine('Marca Sul').getByText('Aberta abaixo', { exact: true })).toBeVisible();
      await expect(daVitrine('Marca Sul').getByRole('link')).toHaveCount(0);
      await expect(abrirNoPeriodo('Marca Norte')).toHaveAttribute('href', hrefDaMarca(principal.id, '2026-10-18', DIA, []));
      await expect(lojaNoPeriodo.getByText(/^Fora da soma/)).toHaveCount(0);
    });
    await test.step('Somar a loja no período e retirar uma vitrine do total', async () => {
      await expect(lojaNoPeriodo.getByRole('heading', { name: 'Loja no período' })).toBeVisible();
      await expect(lojaNoPeriodo.getByText('Parceiro sintético de Consultoria › Loja de teste › 2 de 2 vitrines · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
      await expect(lojaNoPeriodo.getByText('2 de 2 dias com todas as vitrines lidas')).toHaveCount(2);
      await expect(totalDaLoja('Concluídos')).toHaveText(['76', '33']);
      await expect(totalDaLoja('GMV de pedidos concluídos')).toHaveText(['R$ 765,75', 'R$ 330,00']);
      await expect(totalDaLoja('Cancelados')).toHaveText(['1', '0']);
      await expect(lojaNoPeriodo.getByRole('img', { name: /^GMV concluído por dia/ })).toBeVisible();
      await expect(diasDaLoja).toHaveCount(2);
      await expect(diasDaLoja.nth(1).getByRole('rowheader')).toHaveText('seg 19/10');
      await expect(diasDaLoja.nth(1).getByRole('cell')).toHaveText(['2 de 2', '43', 'R$ 435,75', '1']);
      const marcaSul = lojaNoPeriodo.getByRole('checkbox', { name: 'Marca Sul' });
      await expect(marcaSul).toBeChecked();
      await acionar(marcaSul);
      await acionar(lojaNoPeriodo.getByRole('button', { name: 'Atualizar vitrines' }));
      await expect(page).toHaveURL(url => url.searchParams.getAll('vitrines').join() === principal.id && url.searchParams.get('fonte') === segunda.id &&
        url.searchParams.get('inicio') === '2026-10-18' && url.searchParams.get('fim') === DIA);
      await expect(lojaNoPeriodo.getByText(/› 1 de 2 vitrines ·/)).toBeVisible();
      await expect(totalDaLoja('Concluídos')).toHaveText(['6', '3']);
      await expect(totalDaLoja('GMV de pedidos concluídos')).toHaveText(['R$ 65,75', 'R$ 30,00']);
      await expect(totalDaLoja('Cancelados')).toHaveText(['1', '0']);
      await expect(diasDaLoja.nth(1).getByRole('cell')).toHaveText(['1 de 1', '3', 'R$ 35,75', '1']);
      await expect(lojaNoPeriodo.getByRole('checkbox', { name: 'Marca Sul' })).not.toBeChecked();
      await expect(linha.getByRole('cell')).toHaveText(['70', '30']);
      // A vitrine retirada sai da tabela e aparece fora da soma; a marca aberta continua a Marca Sul.
      await expect(porVitrine.locator('tbody')).toHaveCount(1);
      await conferirVitrine('Marca Norte', ['2 de 2 dias com leitura', '6', 'R$ 65,75', '1'], ['2 de 2 dias com leitura', '3', 'R$ 30,00', '0']);
      await expect(lojaNoPeriodo.getByText('Fora da soma: Marca Sul.', { exact: true })).toBeVisible();
    });
    await test.step('Abrir a Marca Norte pelo Por vitrine, mantendo período e seleção', async () => {
      const abrir = abrirNoPeriodo('Marca Norte');
      await expect(abrir).toHaveAttribute('href', hrefDaMarca(principal.id, '2026-10-18', DIA, [principal.id]));
      await acionar(abrir);
      await expect(page).toHaveURL(url => url.pathname === rota && url.searchParams.get('fonte') === principal.id);
      await expect(seletor).toHaveValue(principal.id);
      await expect(daVitrine('Marca Norte').getByText('Aberta abaixo', { exact: true })).toBeVisible();
      await expect(abrirNoPeriodo('Marca Norte')).toHaveCount(0);
    });
    const filtros = new URL(page.url()).searchParams;
    expect([filtros.get('inicio'), filtros.get('fim'), filtros.get('loja')]).toEqual(['2026-10-18', DIA, loja.id]);
    expect(filtros.getAll('vitrines')).toEqual([principal.id]);
    await expect(linha.getByRole('cell')).toHaveText(['7', '3']);
    await expect(totalDaLoja('Concluídos')).toHaveText(['6', '3']);
    await acionar(page.getByRole('link', { name: 'Consultar o último dia do período' }));
    await expect(pedidosDoDia).toHaveText('4');
    await expect(seletor).toHaveValue(principal.id);
    await test.step('Voltar ao dia com a mesma seleção de vitrines na mesa', async () => {
      await expect(page).toHaveURL(url => url.searchParams.get('dia') === DIA && url.searchParams.getAll('vitrines').join() === principal.id);
      const mesa = page.locator('#consultoria-mesa');
      await expect(mesa.getByRole('checkbox', { name: 'Marca Sul' })).not.toBeChecked();
      await expect(mesa.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Total das vitrines incluídas' }) }).getByRole('cell'))
        .toHaveText(['3', 'R$ 35,75', '1']);
      await expect(lojaNoPeriodo).toHaveCount(0);
    });
    await test.step('Período com um dia sem leitura: sem dado na loja, nunca zero', async () => {
      await page.goto(`${rota}?${new URLSearchParams({ inicio: '2026-10-14', fim: DIA_VAZIO, loja: loja.id, fonte: principal.id })}`);
      await expect(totalDaLoja('Concluídos')).toHaveText(['Cobertura incompleta', 'Cobertura incompleta']);
      await expect(lojaNoPeriodo.getByText('Sem cobertura', { exact: true })).toHaveCount(1);
      await expect(diasDaLoja.nth(0).getByRole('cell')).toHaveText([/^1 de 2\s*Sem leitura: Marca Norte$/, 'Sem dado', 'Sem dado', 'Sem dado']);
      // Zero confirmado pelo iFood em todas as vitrines é número; o dia sem leitura, não.
      await expect(diasDaLoja.nth(1).getByRole('cell')).toHaveText(['2 de 2', '0', 'R$ 0,00', '0']);
      // Por vitrine: a Marca Sul leu os dois dias e tem total; a Marca Norte, sem leitura em 14/10, fica sem dado.
      await conferirVitrine('Marca Norte', ['1 de 2 dias com leitura', 'Sem dado', 'Sem dado', 'Sem dado'],
        ['0 de 2 dias com leitura', 'Sem dado', 'Sem dado', 'Sem dado']);
      await conferirVitrine('Marca Sul', ['2 de 2 dias com leitura', '5', 'R$ 50,00', '0'],
        ['0 de 2 dias com leitura', 'Sem dado', 'Sem dado', 'Sem dado']);
      await expect(abrirNoPeriodo('Marca Sul')).toHaveAttribute('href', hrefDaMarca(segunda.id, '2026-10-14', DIA_VAZIO, []));
    });

    const verDia = (dia: string) => page.goto(`${rota}?${new URLSearchParams({ dia, loja: loja.id, fonte: principal.id })}`);
    await verDia(DIA_VAZIO);
    await expect(page.getByText('O iFood confirmou zero pedidos para esta marca no dia.')).toBeVisible();
    await expect(tabelaDeCanais(page)).toHaveCount(0);
    await conferirHistorico(page, [{ geracao: '1', concluidos: '0', gmv: 'R$ 0,00', cancelados: '0' }]);
    await verDia('2026-10-14');
    await expect(page.getByText('A distribuição desta marca por canal e situação está indisponível para o dia.')).toBeVisible();
    await expect(tabelaDeCanais(page)).toHaveCount(0);
    await acionar(resumoDoHistorico(page));
    await expect(page.getByText('Nenhuma publicação registrada para esta marca no dia.')).toBeVisible();
    if (test.info().project.name === 'desktop') {
      await conferirPapel(page, 'erp-sem-leitura.pdf', ['Marca Norte', '14/10/2026', 'Sem publicação confirmada',
        '0/1 fontes com leitura no dia', 'indisponível para o dia'], ['R$ 0,00', 'R$ 35,75', 'Marca Sul']);
    }
    await expect(page.getByRole('table', { name: 'Versões publicadas da marca no dia' })).toHaveCount(0);

    for (const [lojaId, fonteId] of [[loja.id, restrita.id], [vizinha.id, principal.id], [vizinha.id, externa.id]]) {
      await page.goto(`${rota}?${new URLSearchParams({ inicio: '2026-10-18', fim: DIA, loja: lojaId, fonte: fonteId })}`);
      await expect(page.getByText(/não está incluída no recorte liberado/i)).toBeVisible();
      await expect(tabela).toHaveCount(0);
      await expect(seletor).toHaveCount(0);
      await page.goto(`${rota}?${new URLSearchParams({ dia: DIA, loja: lojaId, fonte: fonteId })}`);
      await expect(page.getByText(/não está incluída no recorte liberado/i)).toBeVisible();
      await expect(tabelaDeCanais(page)).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Voz do Cliente', exact: true })).toHaveCount(0);
      await expect(resumoDoHistorico(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Imprimir ou salvar em PDF' })).toHaveCount(0);
    }
    await test.step('Trocar a origem alerta sobre as marcas que saem e uma nova edição exige outra confirmação', async () => {
      const consulta = new URLSearchParams({ dia: DIA, loja: loja.id, fonte: principal.id });
      await admin.goto(`/rodolfo/erp/${slug}/consultoria-delivery?${consulta}`);
      await expect(recorte).toHaveValue(principal.id);
      await expect(outraMarca).toBeChecked();
      await expect(confirmar).toHaveCount(0);
      await expect(salvar).toBeDisabled();
      await expect(deOutrasLojas.getByText('Cada loja do recorte abre separada na Consultoria, com as próprias marcas.')).toBeVisible();
      const antes = admin.url();
      await recorte.selectOption(segunda.id);
      await expect(resumoAcesso).toBeVisible();
      await expect(resumoAcesso).toContainText('Saem da prévia');
      await expect(resumoAcesso).toContainText(principal.nome);
      await confirmarMudanca(salvar);
      // Mudar uma adicional não pode aproveitar a confirmação que valia para outra seleção.
      await acionar(liberacoes.getByRole('checkbox', { name: new RegExp(restrita.nome) }));
      await expect(confirmar).not.toBeChecked();
      await expect(salvar).toBeDisabled();
      await confirmarMudanca(salvar);
      await recorte.selectOption(externa.id);
      await expect(confirmar).not.toBeChecked();
      await expect(salvar).toBeDisabled();
      await expect(liberacoes).toHaveCount(0);
      await expect(deOutrasLojas.getByRole('checkbox')).toHaveCount(3);
      for (const caixa of await deOutrasLojas.getByRole('checkbox').all()) await expect(caixa).not.toBeChecked();
      await expect(resumoAcesso).toContainText('Saem da prévia');
      for (const origem of [principal, segunda]) await expect(resumoAcesso).toContainText(origem.nome);
      if (isMobile) {
        const tamanho = admin.viewportSize()!;
        await admin.setViewportSize({ width: 320, height: tamanho.height });
        try {
          await recorte.focus();
          await expect(recorte).toBeFocused();
          await expect(recorte).toHaveValue(externa.id);
          await expect.poll(() => recorte.evaluate(el => {
            const campo = el.getBoundingClientRect();
            return campo.left >= 0 && campo.right <= document.documentElement.clientWidth && campo.height >= 44;
          })).toBe(true);
          await expect.poll(() => admin.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await expect.poll(() => resumoAcesso.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        } finally {
          await admin.setViewportSize(tamanho);
        }
      }
      // Sem salvar, a consulta continua disponível com a principal e a adicional originais.
      await expect(admin).toHaveURL(antes);
      await admin.reload();
      await expect(admin).toHaveURL(antes);
      await expect(recorte).toHaveValue(principal.id);
      await expect(outraMarca).toBeChecked();
      await expect(confirmar).toHaveCount(0);
      await expect(salvar).toBeDisabled();
      await expect(admin.locator('#consultoria-mesa').getByText(/2 de 2 vitrines liberadas/)).toBeVisible();
    });
    await test.step('Liberar no Barney a marca de outra loja do parceiro', async () => {
      const daVizinha = deOutrasLojas.getByRole('checkbox', { name: new RegExp(externa.nome) });
      await expect(daVizinha).not.toBeChecked();
      await acionar(daVizinha);
      await confirmarMudanca(salvar);
      await acionar(salvar);
      await expect(admin.getByText('Liberada para 3 origens em 2 lojas')).toBeVisible();
      // No Barney (nível 1) a mesma tela já oferece as duas lojas, a da principal primeiro.
      await expect(admin.getByRole('combobox', { name: 'Loja para consultar' }).locator('option')).toHaveText(['Loja de teste', 'Loja vizinha']);
    });
    await test.step('A gerente só da primeira loja não vê a troca de loja', async () => {
      await page.goto(`${rota}?dia=${DIA}`);
      await expect(pedidosDoDia).toHaveText('4');
      await expect(page.locator('#consultoria-mesa').getByText(/^Parceiro sintético de Consultoria › Loja de teste › 2 de 2 vitrines liberadas/)).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Loja para consultar' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Ver loja' })).toHaveCount(0);
      // Nada da loja vizinha na Consultoria da gerente. O cabeçalho fica de fora: a "Marca no cabeçalho" lista as marcas do
      // parceiro (a Marca é do parceiro, não da loja; decisões 535/536) e a primeira depende da ordenação do banco.
      // Na falha, a mensagem traz o elemento encontrado.
      await expect.poll(() => page.locator('main#conteudo').getByText(/vizinha/i)
        .evaluateAll(els => els.map(e => e.outerHTML.slice(0, 500))), { timeout: 5_000 }).toEqual([]);
    });
    await test.step('A gerente só da primeira loja não vê a rede no período nem o filtro de marca da rede', async () => {
      // Nem com a marca da rede na URL: para quem não tem a rede, o filtro não vale e a loja soma as suas vitrines.
      await page.goto(`${rota}?${new URLSearchParams({ inicio: '2026-10-18', fim: DIA, marca: segunda.marcaId })}`);
      const daGerente = page.locator('#consultoria-loja-periodo');
      await expect(daGerente.getByText(/^Parceiro sintético de Consultoria › Loja de teste › 2 de 2 vitrines/)).toBeVisible();
      await expect(daGerente.getByRole('table', { name: 'Totais da loja nos dois períodos' }).getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: 'Concluídos', exact: true }) }).getByRole('cell')).toHaveText(['76', '33']);
      await expect(page.locator('#consultoria-rede-periodo')).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Marca na rede' })).toHaveCount(0);
      await expect(page.locator('main#conteudo input[name="marca"]')).toHaveCount(0);
      // Só o conteúdo: o cabeçalho lista as marcas do parceiro (ver a conferência acima).
      await expect(page.locator('main#conteudo').getByText(/Rede no período|Abrir loja|vizinha/i)).toHaveCount(0);
    });

    const contextoDaDona = await browser.newContext({ baseURL, viewport: page.viewportSize(), isMobile, hasTouch });
    try {
      contextoDaDona.setDefaultTimeout(12_000);
      contextoDaDona.setDefaultNavigationTimeout(15_000);
      const dona = await contextoDaDona.newPage();
      await entrar(dona, '/entrar', emailDaDona(email), senha);
      await dona.goto(`${rota}?dia=${DIA}`);
      const lojaParaConsultar = dona.getByRole('combobox', { name: 'Loja para consultar' });
      const verLoja = dona.getByRole('button', { name: 'Ver loja' });
      const marcaDaDona = dona.getByRole('combobox', { name: 'Marca para consultar' });
      const pedidosDaDona = dona.locator('dt', { hasText: /^Pedidos$/ }).locator('..').locator('dd');
      const mesaDaDona = dona.locator('#consultoria-mesa');
      const totalDaMesa = mesaDaDona.getByRole('row').filter({ has: dona.getByRole('rowheader', { name: 'Total das vitrines incluídas' }) }).getByRole('cell');
      const lojaDaDonaNoPeriodo = dona.locator('#consultoria-loja-periodo');
      const totalDaLojaDaDona = (indicador: string) => lojaDaDonaNoPeriodo.getByRole('table', { name: 'Totais da loja nos dois períodos' }).getByRole('row')
        .filter({ has: dona.getByRole('rowheader', { name: indicador, exact: true }) }).getByRole('cell');
      await test.step('A dona abre a loja da principal e vê as duas lojas do recorte', async () => {
        await expect(lojaParaConsultar).toHaveValue(loja.id);
        await expect(lojaParaConsultar.locator('option')).toHaveText(['Loja de teste', 'Loja vizinha']);
        await expect(marcaDaDona).toHaveValue(principal.id);
        await expect(pedidosDaDona).toHaveText('4');
        await expect(totalDaMesa).toHaveText(['43', 'R$ 435,75', '1']);
        // A troca de loja vem antes da mesa do dia, e o toque tem pelo menos 44 px no celular e no tablet.
        const [troca, mesa] = await Promise.all([lojaParaConsultar.boundingBox(), mesaDaDona.boundingBox()]);
        expect(troca!.y).toBeLessThan(mesa!.y);
        if (hasTouch) {
          for (const alvo of [lojaParaConsultar, verLoja]) expect((await alvo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      });
      await test.step('Trocar para a loja vizinha no mesmo dia e ver os números dela', async () => {
        await lojaParaConsultar.selectOption(vizinha.id);
        await acionar(verLoja);
        await expect(dona).toHaveURL(url => url.pathname === rota && url.searchParams.get('loja') === vizinha.id &&
          url.searchParams.get('dia') === DIA && !url.searchParams.has('fonte') && !url.searchParams.has('vitrines'));
        await expect(lojaParaConsultar).toHaveValue(vizinha.id);
        await expect(mesaDaDona.getByText(/^Parceiro sintético de Consultoria › Loja vizinha › 1 de 1 vitrine liberada/)).toBeVisible();
        await expect(totalDaMesa).toHaveText(['400', 'R$ 4.000,00', '0']);
        await expect(pedidosDaDona).toHaveText('400');
        // Uma marca só nesta loja: sem seleção de marca, e nada da outra loja na mesa nem na Visão geral (o cabeçalho do ERP é da rede).
        // A vitrine da vizinha é da Marca Sul, marca comercial que a outra loja também tem: o rótulo traz a marca e o nome da
        // vitrine, e as vitrines da outra loja ("Marca Norte" e "Marca Sul") não aparecem.
        await expect(marcaDaDona).toHaveCount(0);
        const visaoGeral = dona.locator('#consultoria-relatorio-diario');
        await expect(visaoGeral.getByText('Marca Sul · Marca da loja vizinha', { exact: true })).toBeVisible();
        for (const area of [mesaDaDona, visaoGeral]) {
          await expect(area.getByText(/Marca Norte/)).toHaveCount(0);
          await expect(area.getByText('Marca Sul', { exact: true })).toHaveCount(0);
        }
        await conferirDinheiro(dona, ['Marca Sul · Marca da loja vizinha'],
          `/erp/integracoes/financial?${new URLSearchParams({ loja: vizinha.id, competencia: DIA.slice(0, 7), conexao: externa.id })}`);
        await lojaParaConsultar.scrollIntoViewIfNeeded();
        for (const colorScheme of ['light', 'dark'] as const) {
          await dona.emulateMedia({ colorScheme });
          // A troca de tema anima as cores: a captura espera as transições terminarem.
          await dona.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)));
          await dona.screenshot({ path: test.info().outputPath(`troca-de-loja-${colorScheme === 'light' ? 'claro' : 'escuro'}.png`) });
        }
        await dona.emulateMedia({ colorScheme: null });
      });
      await test.step('No período, trocar de loja mantém o intervalo e volta à loja da principal', async () => {
        const periodo = dona.getByRole('form', { name: 'Comparar períodos' });
        await periodo.getByLabel('De', { exact: true }).fill('2026-10-18');
        await periodo.getByLabel('Até', { exact: true }).fill(DIA);
        await acionar(periodo.getByRole('button', { name: 'Comparar períodos' }));
        const noIntervalo = (url: URL, lojaId: string) => url.searchParams.get('loja') === lojaId &&
          url.searchParams.get('inicio') === '2026-10-18' && url.searchParams.get('fim') === DIA && !url.searchParams.has('dia');
        await expect(dona).toHaveURL(url => noIntervalo(url, vizinha.id));
        await expect(lojaDaDonaNoPeriodo.getByText('Parceiro sintético de Consultoria › Loja vizinha › 1 de 1 vitrine · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
        await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['700', '300']);
        await expect(totalDaLojaDaDona('GMV de pedidos concluídos')).toHaveText(['R$ 7.000,00', 'R$ 3.000,00']);
        await expect(lojaParaConsultar).toHaveValue(vizinha.id);
        await lojaParaConsultar.selectOption(loja.id);
        await acionar(verLoja);
        await expect(dona).toHaveURL(url => noIntervalo(url, loja.id) && !url.searchParams.has('fonte') && !url.searchParams.has('vitrines'));
        await expect(lojaParaConsultar).toHaveValue(loja.id);
        await expect(marcaDaDona).toHaveValue(principal.id);
        await expect(lojaDaDonaNoPeriodo.getByText('Parceiro sintético de Consultoria › Loja de teste › 2 de 2 vitrines · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
        await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['76', '33']);
        await expect(totalDaLojaDaDona('GMV de pedidos concluídos')).toHaveText(['R$ 765,75', 'R$ 330,00']);
      });
      await test.step('Rede no período: as duas lojas somadas, abrir a vizinha pelo link e voltar', async () => {
        const rede = dona.locator('#consultoria-rede-periodo');
        const totalDaRede = (periodo: string, rotulo: string) => rede.getByRole('region', { name: periodo, exact: true })
          .locator('dt', { hasText: new RegExp(`^${rotulo}$`) }).locator('..').locator('dd');
        const porLoja = rede.getByRole('table', { name: /^Por loja/ });
        const daLoja = (nome: string) => porLoja.locator('tbody').filter({ hasText: nome });
        const conferirLoja = async (nome: string, selecionado: string[], anterior: string[]) => {
          const linhas = daLoja(nome).getByRole('row');
          await expect(linhas).toHaveCount(2);
          await expect(linhas.nth(0).getByRole('cell')).toHaveText(selecionado);
          await expect(linhas.nth(1).getByRole('cell')).toHaveText(anterior);
        };
        const abrirLoja = (nome: string) => porLoja.getByRole('link', { name: `Abrir loja · ${nome}` });
        const hrefDaLoja = (lojaId: string) => `${rota}?${new URLSearchParams({ loja: lojaId, inicio: '2026-10-18', fim: DIA })}`;
        const conferirRede = async (aberta: string, outra: { nome: string; id: string }) => {
          await expect(rede.getByRole('heading', { name: 'Rede no período', exact: true })).toBeVisible();
          await expect(rede.getByText('Parceiro sintético de Consultoria › 2 lojas · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
          // Acima da loja aberta: a rede é o contexto, a loja é o detalhe.
          const [caixaDaRede, caixaDaLoja] = await Promise.all([rede.boundingBox(), lojaDaDonaNoPeriodo.boundingBox()]);
          expect(caixaDaRede!.y + caixaDaRede!.height).toBeLessThanOrEqual(caixaDaLoja!.y);
          await expect(rede.getByText('2 de 2 dias com número em todas as lojas')).toHaveCount(2);
          await expect(totalDaRede('Período selecionado', 'GMV de pedidos concluídos')).toHaveText('R$ 7.765,75');
          await expect(totalDaRede('Período selecionado', 'Pedidos concluídos')).toHaveText('776');
          await expect(totalDaRede('Período selecionado', 'Cancelados')).toHaveText('1');
          await expect(totalDaRede('Período anterior', 'GMV de pedidos concluídos')).toHaveText('R$ 3.330,00');
          await expect(totalDaRede('Período anterior', 'Pedidos concluídos')).toHaveText('333');
          await expect(totalDaRede('Período anterior', 'Cancelados')).toHaveText('0');
          // A barra de cada loja tem o valor escrito ao lado; sem participação nem variação.
          await expect(rede.getByRole('list', { name: 'GMV concluído por loja · 18/10/2026 a 19/10/2026' }).getByRole('listitem'))
            .toHaveText([/^Loja de teste.*R\$ 765,75$/, /^Loja vizinha.*R\$ 7\.000,00$/]);
          expect(await rede.innerText()).not.toMatch(/%|Variação|Participação/);
          await conferirLoja('Loja de teste', ['2 de 2 dias com número', '76', 'R$ 765,75', '1'], ['2 de 2 dias com número', '33', 'R$ 330,00', '0']);
          await conferirLoja('Loja vizinha', ['2 de 2 dias com número', '700', 'R$ 7.000,00', '0'], ['2 de 2 dias com número', '300', 'R$ 3.000,00', '0']);
          await expect(daLoja(aberta).getByText('Aberta abaixo', { exact: true })).toBeVisible();
          await expect(daLoja(aberta).getByRole('link')).toHaveCount(0);
          await expect(abrirLoja(outra.nome)).toHaveAttribute('href', hrefDaLoja(outra.id));
          const dias = rede.getByRole('table', { name: /^Dia a dia da rede no período selecionado/ }).locator('tbody tr');
          await expect(dias).toHaveCount(2);
          await expect(dias.nth(0).getByRole('rowheader')).toHaveText('dom 18/10');
          await expect(dias.nth(0).getByRole('cell')).toHaveText(['2 de 2', '333', 'R$ 3.330,00', '0']);
          await expect(dias.nth(1).getByRole('cell')).toHaveText(['2 de 2', '443', 'R$ 4.435,75', '1']);
          // As duas lojas ativas do parceiro estão na Consultoria: nada fora da soma.
          await expect(rede.getByRole('heading', { name: 'Fora da Consultoria' })).toHaveCount(0);
        };
        await conferirRede('Loja de teste', { nome: 'Loja vizinha', id: vizinha.id });
        // No celular, a tabela por loja rola de lado dentro da própria região; a página não.
        expect(await dona.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        const regiao = rede.getByRole('region', { name: 'Por loja nos dois períodos' });
        expect(await regiao.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(test.info().project.name === 'celular');
        if (hasTouch) expect((await abrirLoja('Loja vizinha').boundingBox())!.height).toBeGreaterThanOrEqual(44);
        const projeto = test.info().project.name;
        if (projeto !== 'tablet') {
          for (const colorScheme of ['light', 'dark'] as const) {
            await dona.emulateMedia({ colorScheme });
            await dona.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)));
            await rede.screenshot({ path: test.info().outputPath(`rede-no-periodo-${projeto}-${colorScheme === 'light' ? 'claro' : 'escuro'}.png`), style: semMolduraFixa });
          }
          if (projeto === 'celular') {
            // A tabela por loja rolada até os últimos números, como a pessoa vê ao arrastar de lado.
            await regiao.evaluate(el => { el.scrollLeft = el.scrollWidth; });
            await regiao.screenshot({ path: test.info().outputPath('rede-no-periodo-celular-escuro-por-loja-rolada.png'), style: semMolduraFixa });
            await regiao.evaluate(el => { el.scrollLeft = 0; });
          }
          await dona.emulateMedia({ colorScheme: null });
        }

        await acionar(abrirLoja('Loja vizinha'));
        await expect(dona).toHaveURL(url => url.pathname === rota && url.searchParams.get('loja') === vizinha.id &&
          url.searchParams.get('inicio') === '2026-10-18' && url.searchParams.get('fim') === DIA &&
          !url.searchParams.has('fonte') && !url.searchParams.has('vitrines') && !url.searchParams.has('dia'));
        await expect(lojaParaConsultar).toHaveValue(vizinha.id);
        await expect(lojaDaDonaNoPeriodo.getByText('Parceiro sintético de Consultoria › Loja vizinha › 1 de 1 vitrine · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
        // A mesma rede, agora com a vizinha aberta abaixo.
        await conferirRede('Loja vizinha', { nome: 'Loja de teste', id: loja.id });

        await acionar(abrirLoja('Loja de teste'));
        await expect(dona).toHaveURL(url => url.searchParams.get('loja') === loja.id && url.searchParams.get('inicio') === '2026-10-18' &&
          url.searchParams.get('fim') === DIA && !url.searchParams.has('fonte') && !url.searchParams.has('vitrines'));
        await expect(lojaParaConsultar).toHaveValue(loja.id);
        await expect(marcaDaDona).toHaveValue(principal.id);
        await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['76', '33']);
        await expect(daLoja('Loja de teste').getByText('Aberta abaixo', { exact: true })).toBeVisible();
      });
      await test.step('Por marca na rede: só as lojas e vitrines da marca, que segue ao abrir loja e trocar marca ou loja', async () => {
        const projeto = test.info().project.name;
        const rede = dona.locator('#consultoria-rede-periodo');
        const marcaNaRede = rede.getByRole('combobox', { name: 'Marca na rede' });
        const atualizarRede = rede.getByRole('button', { name: 'Atualizar rede' });
        const titulo = (nome: string) => rede.getByRole('heading', { name: nome, exact: true });
        const totalDaRede = (periodo: string, rotulo: string) => rede.getByRole('region', { name: periodo, exact: true })
          .locator('dt', { hasText: new RegExp(`^${rotulo}$`) }).locator('..').locator('dd');
        const conferirTotais = async (selecionado: [string, string, string], anterior: [string, string, string]) => {
          for (const [periodo, valores] of [['Período selecionado', selecionado], ['Período anterior', anterior]] as const) {
            for (const [indice, rotulo] of ['GMV de pedidos concluídos', 'Pedidos concluídos', 'Cancelados'].entries()) {
              await expect(totalDaRede(periodo, rotulo)).toHaveText(valores[indice]);
            }
          }
        };
        const porLoja = rede.getByRole('table', { name: /^Por loja/ });
        const daLoja = (nome: string) => porLoja.locator('tbody').filter({ hasText: nome });
        // Com a marca, cada loja diz quais vitrines dela entram na soma.
        const conferirLoja = async (nome: string, vitrines: string, selecionado: string[], anterior: string[]) => {
          await expect(daLoja(nome).getByText(vitrines, { exact: true })).toBeVisible();
          const linhas = daLoja(nome).getByRole('row');
          await expect(linhas).toHaveCount(2);
          await expect(linhas.nth(0).getByRole('cell')).toHaveText(selecionado);
          await expect(linhas.nth(1).getByRole('cell')).toHaveText(anterior);
        };
        const dias = rede.getByRole('table', { name: /^Dia a dia da rede no período selecionado/ }).locator('tbody tr');
        const abrirLoja = (nome: string) => porLoja.getByRole('link', { name: `Abrir loja · ${nome}` });
        const intervalo = { inicio: '2026-10-18', fim: DIA };
        // A marca e o período seguem; a loja aberta abaixo continua com a própria seleção.
        const naMarca = (url: URL, marcaId: string, lojaId: string) => url.pathname === rota && url.searchParams.get('marca') === marcaId &&
          url.searchParams.get('loja') === lojaId && url.searchParams.get('inicio') === intervalo.inicio &&
          url.searchParams.get('fim') === intervalo.fim && !url.searchParams.has('dia');
        // "Abrir loja" com a marca: a loja abre somando só a vitrine da marca nela, que é também a marca para consultar.
        const hrefNaMarca = (lojaId: string, vitrine: string, marcaId: string) => `${rota}?${new URLSearchParams([['loja', lojaId],
          ['fonte', vitrine], ['inicio', intervalo.inicio], ['fim', intervalo.fim], ['vitrines', vitrine], ['marca', marcaId]])}`;
        // Cada formulário do período que recarrega a página leva a marca escolhida; o da própria rede usa o seletor.
        const camposDaMarca = dona.locator('main#conteudo input[type="hidden"][name="marca"]');
        const conferirCamposDaMarca = async (marcaId: string, formularios: string[]) => {
          await expect(camposDaMarca).toHaveCount(formularios.length);
          const lidos = await camposDaMarca.evaluateAll(campos => campos.map(c => `${c.closest('form')?.getAttribute('aria-label')}: ${(c as HTMLInputElement).value}`));
          expect(lidos.sort()).toEqual(formularios.map(f => `${f}: ${marcaId}`).sort());
        };
        const capturar = async (nome: string) => {
          if (projeto === 'tablet') return;
          for (const colorScheme of ['light', 'dark'] as const) {
            await dona.emulateMedia({ colorScheme });
            await dona.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)));
            await rede.screenshot({ path: test.info().outputPath(`${nome}-${projeto}-${colorScheme === 'light' ? 'claro' : 'escuro'}.png`), style: semMolduraFixa });
          }
          await dona.emulateMedia({ colorScheme: null });
        };

        // Todas as marcas por padrão; cada marca com o número de lojas em que tem vitrine liberada.
        await expect(marcaNaRede).toHaveValue('');
        await expect(marcaNaRede.locator('option')).toHaveText(['Todas as marcas', 'Marca Norte · 1 loja', 'Marca Sul · 2 lojas']);
        await expect(camposDaMarca).toHaveCount(0);
        if (hasTouch) for (const alvo of [marcaNaRede, atualizarRede]) expect((await alvo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await marcaNaRede.selectOption(segunda.marcaId);
        await acionar(atualizarRede);
        await expect(dona).toHaveURL(url => naMarca(url, segunda.marcaId, loja.id) && url.searchParams.get('fonte') === principal.id &&
          !url.searchParams.has('vitrines'));
        await expect(marcaNaRede).toHaveValue(segunda.marcaId);
        await expect(titulo('Rede no período · Marca Sul')).toBeVisible();
        await expect(rede.getByText('Parceiro sintético de Consultoria › Marca Sul › 2 lojas · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
        await expect(rede.getByText(/^Cada loja entra só com as vitrines liberadas da marca Marca Sul,/)).toBeVisible();
        // Só a vitrine Marca Sul da Loja de teste e a vitrine da vizinha, que é da mesma marca: a Marca Norte fica fora.
        await conferirTotais(['R$ 7.700,00', '770', '0'], ['R$ 3.300,00', '330', '0']);
        await expect(rede.getByRole('list', { name: 'GMV concluído da marca Marca Sul por loja · 18/10/2026 a 19/10/2026' }).getByRole('listitem'))
          .toHaveText([/^Loja de teste.*R\$ 700,00$/, /^Loja vizinha.*R\$ 7\.000,00$/]);
        await expect(porLoja.locator('tbody')).toHaveCount(2);
        await conferirLoja('Loja de teste', '1 vitrine da marca somada: Marca Sul',
          ['2 de 2 dias com número', '70', 'R$ 700,00', '0'], ['2 de 2 dias com número', '30', 'R$ 300,00', '0']);
        await conferirLoja('Loja vizinha', '1 vitrine da marca somada: Marca da loja vizinha',
          ['2 de 2 dias com número', '700', 'R$ 7.000,00', '0'], ['2 de 2 dias com número', '300', 'R$ 3.000,00', '0']);
        await expect(dias.nth(0).getByRole('cell')).toHaveText(['2 de 2', '330', 'R$ 3.300,00', '0']);
        await expect(dias.nth(1).getByRole('cell')).toHaveText(['2 de 2', '440', 'R$ 4.400,00', '0']);
        await expect(rede.getByRole('img', { name: /^GMV concluído por dia · Rede · Marca Sul · / })).toBeVisible();
        await expect(rede.getByRole('region', { name: 'Lojas sem a marca' })).toHaveCount(0);
        expect(await rede.innerText()).not.toMatch(/%|Variação|Participação/);
        await expect(daLoja('Loja de teste').getByText('Aberta abaixo', { exact: true })).toBeVisible();
        await expect(abrirLoja('Loja vizinha')).toHaveAttribute('href', hrefNaMarca(vizinha.id, externa.id, segunda.marcaId));
        // A loja aberta abaixo não muda com a marca da rede: continua somando as duas vitrines.
        await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['76', '33']);
        await expect(marcaDaDona).toHaveValue(principal.id);
        await conferirCamposDaMarca(segunda.marcaId, ['Consultar outra loja', 'Consultar outra marca', 'Comparar períodos', 'Vitrines da loja no período']);
        // O dia não tem rede: a volta ao último dia do período não leva a marca.
        await expect(dona.getByRole('link', { name: 'Consultar o último dia do período' })).not.toHaveAttribute('href', /marca=/);
        expect(await dona.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        const regiao = rede.getByRole('region', { name: 'Por loja nos dois períodos' });
        expect(await regiao.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(projeto === 'celular');
        await capturar('rede-por-marca');

        await test.step('Abrir a vizinha pela rede: a loja soma só a vitrine da marca, e a marca e o período seguem', async () => {
          await acionar(abrirLoja('Loja vizinha'));
          await expect(dona).toHaveURL(url => naMarca(url, segunda.marcaId, vizinha.id) && url.searchParams.get('fonte') === externa.id &&
            url.searchParams.getAll('vitrines').join() === externa.id);
          await expect(lojaParaConsultar).toHaveValue(vizinha.id);
          await expect(lojaDaDonaNoPeriodo.getByText('Parceiro sintético de Consultoria › Loja vizinha › 1 de 1 vitrine · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
          await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['700', '300']);
          await expect(marcaNaRede).toHaveValue(segunda.marcaId);
          await expect(titulo('Rede no período · Marca Sul')).toBeVisible();
          await expect(daLoja('Loja vizinha').getByText('Aberta abaixo', { exact: true })).toBeVisible();
          await expect(abrirLoja('Loja de teste')).toHaveAttribute('href', hrefNaMarca(loja.id, segunda.id, segunda.marcaId));
          // Uma vitrine só na vizinha: sem a marca para consultar nem a seleção de vitrines.
          await conferirCamposDaMarca(segunda.marcaId, ['Consultar outra loja', 'Comparar períodos']);
        });
        await test.step('Voltar à Loja de teste pela rede: só a vitrine Marca Sul no total, a Marca Norte fora da soma', async () => {
          await acionar(abrirLoja('Loja de teste'));
          await expect(dona).toHaveURL(url => naMarca(url, segunda.marcaId, loja.id) && url.searchParams.get('fonte') === segunda.id &&
            url.searchParams.getAll('vitrines').join() === segunda.id);
          await expect(lojaParaConsultar).toHaveValue(loja.id);
          await expect(marcaDaDona).toHaveValue(segunda.id);
          await expect(lojaDaDonaNoPeriodo.getByText(/› Loja de teste › 1 de 2 vitrines ·/)).toBeVisible();
          await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['70', '30']);
          await expect(totalDaLojaDaDona('GMV de pedidos concluídos')).toHaveText(['R$ 700,00', 'R$ 300,00']);
          await expect(lojaDaDonaNoPeriodo.getByText('Fora da soma: Marca Norte.', { exact: true })).toBeVisible();
          await expect(daLoja('Loja de teste').getByText('Aberta abaixo', { exact: true })).toBeVisible();
          await conferirCamposDaMarca(segunda.marcaId, ['Consultar outra loja', 'Consultar outra marca', 'Comparar períodos', 'Vitrines da loja no período']);
        });
        await test.step('Trocar a marca para consultar e a loja mantém a marca da rede', async () => {
          await marcaDaDona.selectOption(principal.id);
          await acionar(dona.getByRole('button', { name: 'Ver marca' }));
          await expect(dona).toHaveURL(url => naMarca(url, segunda.marcaId, loja.id) && url.searchParams.get('fonte') === principal.id &&
            url.searchParams.getAll('vitrines').join() === segunda.id);
          await expect(marcaDaDona).toHaveValue(principal.id);
          await expect(marcaNaRede).toHaveValue(segunda.marcaId);
          await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['70', '30']);
          // O link do Por vitrine também leva a marca da rede.
          await expect(lojaDaDonaNoPeriodo.getByRole('link', { name: 'Abrir no período · Marca Sul' }))
            .toHaveAttribute('href', hrefNaMarca(loja.id, segunda.id, segunda.marcaId));
          await lojaParaConsultar.selectOption(vizinha.id);
          await acionar(verLoja);
          await expect(dona).toHaveURL(url => naMarca(url, segunda.marcaId, vizinha.id) && !url.searchParams.has('fonte') && !url.searchParams.has('vitrines'));
          await expect(titulo('Rede no período · Marca Sul')).toBeVisible();
          await expect(lojaDaDonaNoPeriodo.getByText(/› Loja vizinha › 1 de 1 vitrine ·/)).toBeVisible();
        });
        await test.step('Marca que a vizinha não tem: a loja sem a marca fica fora da soma, pelo nome, nunca zero', async () => {
          await marcaNaRede.selectOption(principal.marcaId);
          await acionar(atualizarRede);
          await expect(dona).toHaveURL(url => naMarca(url, principal.marcaId, vizinha.id) && url.searchParams.get('fonte') === externa.id &&
            !url.searchParams.has('vitrines'));
          await expect(titulo('Rede no período · Marca Norte')).toBeVisible();
          await expect(rede.getByText('Parceiro sintético de Consultoria › Marca Norte › 1 loja · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
          const semAMarca = rede.getByRole('region', { name: 'Lojas sem a marca' });
          await expect(semAMarca.getByText('Esta loja da Consultoria não tem vitrine liberada da marca Marca Norte e fica fora da soma.')).toBeVisible();
          await expect(semAMarca.getByRole('listitem')).toHaveText(['Loja vizinha']);
          await conferirTotais(['R$ 65,75', '6', '1'], ['R$ 30,00', '3', '0']);
          await expect(rede.getByRole('list', { name: /^GMV concluído da marca Marca Norte por loja · / }).getByRole('listitem'))
            .toHaveText([/^Loja de teste.*R\$ 65,75$/]);
          await expect(porLoja.locator('tbody')).toHaveCount(1);
          await conferirLoja('Loja de teste', '1 vitrine da marca somada: Marca Norte',
            ['2 de 2 dias com número', '6', 'R$ 65,75', '1'], ['2 de 2 dias com número', '3', 'R$ 30,00', '0']);
          await expect(dias.nth(0).getByRole('cell')).toHaveText(['1 de 1', '3', 'R$ 30,00', '0']);
          await expect(dias.nth(1).getByRole('cell')).toHaveText(['1 de 1', '3', 'R$ 35,75', '1']);
          await expect(abrirLoja('Loja de teste')).toHaveAttribute('href', hrefNaMarca(loja.id, principal.id, principal.marcaId));
          await expect(rede.getByRole('heading', { name: 'Fora da Consultoria' })).toHaveCount(0);
          // A vizinha continua aberta abaixo, com os números dela.
          await expect(totalDaLojaDaDona('Concluídos')).toHaveText(['700', '300']);
          await capturar('rede-por-marca-sem-a-loja');
        });
        await test.step('Todas as marcas volta à soma das lojas com todas as vitrines', async () => {
          await marcaNaRede.selectOption({ label: 'Todas as marcas' });
          await acionar(atualizarRede);
          await expect(dona).toHaveURL(url => naMarca(url, '', vizinha.id));
          await expect(titulo('Rede no período')).toBeVisible();
          await expect(rede.getByText('Parceiro sintético de Consultoria › 2 lojas · iFood Analytics · Produção · America/Sao_Paulo')).toBeVisible();
          await conferirTotais(['R$ 7.765,75', '776', '1'], ['R$ 3.330,00', '333', '0']);
          await expect(marcaNaRede).toHaveValue('');
          await expect(camposDaMarca).toHaveCount(0);
        });
        await test.step('No dia, a marca da rede na URL não vale: sem rede, sem filtro e a mesa soma as vitrines', async () => {
          await dona.goto(`${rota}?${new URLSearchParams({ dia: DIA, loja: loja.id, marca: segunda.marcaId })}`);
          await expect(pedidosDaDona).toHaveText('4');
          await expect(totalDaMesa).toHaveText(['43', 'R$ 435,75', '1']);
          await expect(rede).toHaveCount(0);
          await expect(dona.getByRole('combobox', { name: 'Marca na rede' })).toHaveCount(0);
          await expect(camposDaMarca).toHaveCount(0);
        });
      });
    } finally {
      await contextoDaDona.close();
    }
    const pedida = '/rodolfo/erp/' + slug + '/crm-clube/voz-do-cliente?loja=' + loja.id + '&exemplo=1';
    await page.goto(pedida);
    // Sem sessão da administração, o /rodolfo leva à porta única com a página pedida.
    await expect(page).toHaveURL(url => url.pathname === '/entrar' && url.searchParams.get('callbackUrl') === pedida);
    await expect(page.getByLabel('Rascunho de resposta')).toHaveCount(0);
  } finally {
    await contexto.close();
    try { await limparMarcas(db, slug, email); }
    finally {
      await db.integracaoControle.update({ where, data: controle });
      await db.$disconnect();
    }
  }
});
