/** Decisão 551. O operador, os contatos sem telefone e o questionário são exclusivos desta execução local. */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { QUESTIONARIO_PADRAO, questionario } from '@/lib/portal/questionario';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

async function alvoDeToque(alvo: Locator) {
  const caixa = await alvo.boundingBox();
  expect(caixa?.height ?? 0, String(alvo)).toBeGreaterThanOrEqual(44);
  expect(caixa?.width ?? 0, String(alvo)).toBeGreaterThanOrEqual(44);
}

async function conferirFiltros(page: Page, criterios: Record<string, string>, conferirLista: (filtrada: boolean) => Promise<void>) {
  const antes = new URL(page.url());
  const filtro = page.getByRole('button', { name: 'Filtro', exact: true });
  const janela = page.getByRole('dialog', { name: 'Filtros', exact: true });
  const aplicar = janela.getByRole('button', { name: 'Aplicar filtros', exact: true });
  const limpar = janela.getByRole('link', { name: 'Limpar os filtros', exact: true });
  const campos = Object.entries(criterios).map(([nome, valor]) => ({ seletor: `select[name="${nome}"]`, valor }));
  const abrir = async () => {
    await expect(filtro).toHaveCount(1);
    await expect(filtro).toHaveClass(/\bbg-acao\b/);
    await expect(filtro).toHaveAttribute('aria-expanded', 'false');
    for (const { seletor } of campos) await expect(page.locator(seletor)).toHaveCount(0);
    await filtro.click();
    await expect(janela).toBeVisible();
    await janela.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
    await expect(janela.getByRole('searchbox')).toHaveCount(0);
    await expect(janela.locator('select')).toHaveCount(campos.length);
  };
  const selecionar = async () => {
    for (const { seletor, valor } of campos) {
      const campo = janela.locator(seletor);
      await expect(campo).toHaveValue('');
      await campo.selectOption(valor);
    }
  };

  await conferirLista(false);
  await abrir();
  await expect(limpar).toHaveCount(0);
  await selecionar();
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  await expect(filtro).toBeFocused();
  await expect(page).toHaveURL(antes.href);
  await abrir();
  await selecionar();
  await aplicar.click();
  await expect(page).toHaveURL(url => url.pathname === antes.pathname && url.hash === antes.hash
    && url.searchParams.get('q') === antes.searchParams.get('q')
    && Object.entries(criterios).every(([nome, valor]) => url.searchParams.getAll(nome).join() === valor));
  await expect(janela).toBeHidden();
  await conferirLista(true);

  if (criterios.intencao === 'SEM') {
    const rascunho = page.getByRole('textbox', { name: 'Resposta', exact: true });
    await page.getByRole('button', { name: 'Responder', exact: true }).first().click();
    await rascunho.fill('Rascunho local, sem envio.');
    await abrir();
    await aplicar.click();
    await expect(janela).toBeHidden();
    await expect(rascunho).toHaveValue('Rascunho local, sem envio.');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  }

  await abrir();
  await expect(limpar).toBeVisible();
  for (const { seletor, valor } of campos) await expect(janela.locator(seletor)).toHaveValue(valor);
  const tamanho = page.viewportSize()!;
  const larguras = test.info().project.use.isMobile ? [430, 390, 320] : [tamanho.width];
  for (const width of larguras) {
    if (width !== page.viewportSize()?.width) await page.setViewportSize({ width, height: tamanho.height });
    await expect.poll(() => janela.evaluate(el => {
      const caixa = el.getBoundingClientRect();
      return caixa.left >= 0 && caixa.right <= innerWidth + 1 &&
        [document.documentElement, el, ...el.querySelectorAll('form')].every(n => n.scrollWidth <= n.clientWidth + 1);
    }), 'Página e filtro sem rolagem horizontal em ' + width + ' px').toBe(true);
    for (const alvo of [filtro, limpar, aplicar, ...campos.map(c => janela.locator(c.seletor))]) await alvoDeToque(alvo);
    await expect(aplicar).toBeInViewport({ ratio: 1 });
  }
  await limpar.click();
  await expect(janela).toBeHidden();
  await expect(page).toHaveURL(url => url.pathname === antes.pathname && url.hash === antes.hash
    && url.searchParams.toString() === antes.searchParams.toString());
  await expect(filtro).toBeFocused();
  await conferirLista(false);
  if (larguras.length > 1) await page.setViewportSize(tamanho);
}

test('Filtros do Barney em Leads, Inbox e itens do Portal preservam a consulta sem enviar ou gravar', async ({ page, baseURL }) => {
  for (const destino of [baseURL, process.env.DATABASE_URL]) {
    if (!destino || !['localhost', '127.0.0.1'].includes(new URL(destino).hostname)) throw new Error('Use a aplicação e o banco descartável locais.');
  }
  const db = new PrismaClient();
  const usuario = await prepararOperador(db);
  const lote = randomUUID(), slug = 'qa-filtros-' + lote;
  const q = 'Café & Chá ' + lote.slice(0, 8);
  const sem = 'Entrada sem classificação ' + lote.slice(0, 8), com = 'Entrada classificada ' + lote.slice(0, 8);
  const resposta = 'Resposta fictícia ' + lote.slice(0, 8);
  const lead = { lote };
  const mensagem = { lead };
  try {
    const entrada = (texto: string) => ({ direction: 'IN' as const, kind: 'TESTE', status: 'ENTREGUE' as const, dedupKey: randomUUID(), corpoRenderizado: texto });
    const [alvo, outroCanal, outroStatus] = await db.$transaction([
      db.lead.create({ data: { lote, nome: q + ' Alfa', canal: 'INSTAGRAM', status: 'NOVO', mensagens: { create: entrada(sem) } } }),
      db.lead.create({ data: { lote, nome: q + ' Beta', canal: 'VISITA', status: 'NOVO' } }),
      db.lead.create({ data: { lote, nome: q + ' Gama', canal: 'INSTAGRAM', status: 'RESPONDEU', mensagens: { create: {
        ...entrada(com), classificacao: { create: { intencao: 'PERGUNTA', confianca: 1 } },
      } } } }),
    ]);
    const pergunta = questionario(QUESTIONARIO_PADRAO)!.itens.find(i => i.tipo === 'PERGUNTA')!;
    const cliente = await db.portalCliente.create({ data: {
      slug, nome: 'Cliente de teste ' + lote.slice(0, 8), token: randomUUID().replaceAll('-', ''), questionario: QUESTIONARIO_PADRAO,
      respostas: { create: { itemId: pergunta.id, texto: resposta } },
    }, select: { id: true } });
    const estado = () => db.$transaction([
      db.lead.findMany({ where: lead, orderBy: { id: 'asc' }, select: { id: true, status: true, canal: true, atualizadoEm: true, _count: { select: { eventos: true } } } }),
      db.message.findMany({ where: mensagem, orderBy: { id: 'asc' }, select: { id: true, direction: true, status: true, tentativas: true, enviadaEm: true, classificacao: true } }),
      db.portalCliente.findUniqueOrThrow({ where: { id: cliente.id }, select: {
        ultimaAtividadeEm: true, finalizadoEm: true, avisoEnviadoEm: true, avisoErro: true, respostas: true, _count: { select: { arquivos: true } },
      } }),
    ]);
    const inicial = await estado();
    await entrarNoBarney(page, usuario);
    const bloqueadas: string[] = [];
    const origem = new URL(baseURL!).origin;
    await page.route('**/*', route => {
      const req = route.request(), local = new URL(req.url()).origin === origem;
      if (local && ['GET', 'HEAD'].includes(req.method())) return route.continue();
      bloqueadas.push(local ? req.method() : 'externa');
      return route.abort();
    });
    await test.step('Leads mantém o texto ao aplicar e limpar situação e canal', async () => {
      await page.goto('/rodolfo/leads?' + new URLSearchParams({ q }));
      await conferirFiltros(page, { status: 'NOVO', canal: 'INSTAGRAM' }, async ativa => {
        await expect(page.getByRole('searchbox', { name: 'Buscar leads' })).toHaveValue(q);
        await expect(page.locator(`a[href="/rodolfo/leads/${alvo.id}"]`)).toBeVisible();
        for (const outro of [outroCanal, outroStatus]) await expect(page.locator(`a[href="/rodolfo/leads/${outro.id}"]`)).toHaveCount(ativa ? 0 : 1);
      });
    });
    await test.step('Inbox mostra apenas as entradas sem classificação', async () => {
      await page.goto('/rodolfo/inbox');
      await conferirFiltros(page, { intencao: 'SEM' }, async ativa => {
        await expect(page.getByText(sem, { exact: true })).toBeVisible();
        await expect(page.getByText(com, { exact: true })).toHaveCount(ativa ? 0 : 1);
        await expect(page.getByRole('button', { name: 'Enviar resposta' })).toHaveCount(0);
      });
    });
    await test.step('Portal preserva #itens e oculta a resposta recebida ao selecionar pendências', async () => {
      await page.goto('/rodolfo/portal/' + cliente.id + '#itens');
      const itens = page.locator('#itens');
      await conferirFiltros(page, { estado: 'PENDENTE' }, async ativa => {
        await expect(itens.getByText(ativa ? /^Situação dos itens: Pendentes \(\d+\)$/ : /^Situação dos itens: Todos \(\d+\)$/)).toBeVisible();
        await expect(itens.getByText('Pendente', { exact: true }).first()).toBeVisible();
        await expect(itens.getByText(resposta, { exact: true })).toHaveCount(ativa ? 0 : 1);
      });
    });
    expect(bloqueadas).toEqual([]);
    expect(await estado()).toEqual(inicial);
  } finally {
    try {
      await db.$transaction([
        db.message.deleteMany({ where: mensagem }),
        db.lead.deleteMany({ where: lead }),
        db.portalCliente.deleteMany({ where: { slug } }),
        db.auditLog.deleteMany({ where: { userId: usuario.id } }),
        db.user.delete({ where: { id: usuario.id } }),
      ]);
    } finally { await db.$disconnect(); }
  }
});
