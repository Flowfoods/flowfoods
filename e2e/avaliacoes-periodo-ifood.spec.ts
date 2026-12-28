import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { hash } from 'bcryptjs';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { doParceiro } from '@/lib/erp/tenant';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import type { DependenciasMerchantTest } from '@/lib/integracoes/ifood/merchant-worker-test';
import { ontemDoPainelAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { processarUmaConsultaPeriodoReviewTest } from '@/lib/integracoes/ifood/worker-consulta-periodo-review-test';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';
import { abrir } from './apoio';

test('Barney solicita avaliações somente para a loja escolhida e relê o resultado do worker', async ({ page, baseURL }) => {
  for (const destino of [baseURL, process.env.DATABASE_URL]) {
    if (!destino || !['localhost', '127.0.0.1'].includes(new URL(destino).hostname)) throw new Error('O cenário usa apenas o ERP local.');
  }
  const db = new PrismaClient(), slug = 'prova-review-' + randomUUID(), email = slug + '@example.invalid', senha = randomUUID();
  const central = '/rodolfo/integracoes/' + slug, rota = central + '/review';
  try {
    const { id: parceiroId } = await db.parceiroFlow.create({ data: { slug, nome: 'Parceiro de avaliações', status: 'ATIVO', homologacaoDeIntegracao: true } });
    const cliente = doParceiro(parceiroId, db), autor = 'Prova de avaliações';
    const loja = await cliente.loja.create({ data: { parceiroId, nome: 'Loja com avaliações', slug: randomUUID() } });
    const outra = await cliente.loja.create({ data: { parceiroId, nome: 'Loja sem origem', slug: randomUUID() } });
    await mudarLiberacao(cliente, 'integracao', true, autor);
    const clientId = '00000000-0000-4000-8000-000000000072';
    const app = await db.integracaoApp.upsert({ where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'TEST', clientId } },
      update: {}, create: { clientId, nome: 'Aplicativo de avaliações da fixture', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
        provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT', 'REVIEW'], criadoPorNome: autor } });
    const merchantId = randomUUID();
    const conexao = await ligarConexao(cliente, { lojaId: loja.id, provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchantId, nomeExterno: loja.nome }, { nome: autor });
    if (!conexao.ok) throw new Error('Falha ao preparar a conexão local.');
    await cliente.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: conexao.id, appId: app.id, modulo: 'REVIEW', estado: 'AUTORIZADO', criadoPorNome: autor } });
    await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
    await page.goto(rota);
    // Login unificado: sem sessão, o /rodolfo leva à porta única com a página pedida, e volta a ela depois de entrar.
    await expect(page).toHaveURL(url => url.pathname === '/entrar' && url.searchParams.get('callbackUrl') === rota);
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname + url.search === rota, { timeout: 12_000 });
    await abrir(page, central);
    const avaliacoes = page.getByRole('link', { name: 'Consultar avaliações do iFood TEST' });
    await expect(avaliacoes).toHaveAttribute('href', rota);
    // A remontagem após uma falha de hidratação pode desfazer a escolha antes do GET.
    const errosDaPagina: string[] = [];
    page.on('pageerror', erro => errosDaPagina.push(erro.name));
    await avaliacoes.click();
    const painel = page.locator('#avaliacoes-periodo');
    const pedir = painel.getByRole('button', { name: 'Solicitar consulta no iFood TEST' });
    const selecionar = async (id: string) => {
      const campo = painel.getByLabel('Loja das avaliações');
      await campo.selectOption(id);
      await painel.getByRole('button', { name: 'Ver consulta da loja' }).click();
      await expect(page).toHaveURL(url => url.pathname === rota && url.searchParams.get('loja') === id);
      await expect(campo).toHaveValue(id);
    };
    await expect(pedir).toHaveCount(0);
    await selecionar(outra.id);
    await expect(painel).toContainText('Consulta oficial indisponível para esta loja.');
    await expect(pedir).toHaveCount(0);
    const abrirPolitica = painel.getByText('Cadastrar política da loja', { exact: true });
    await expect(abrirPolitica).toHaveCount(0);
    await selecionar(loja.id);
    await expect(painel).toContainText('Nenhuma consulta de avaliações registrada');
    await expect(page.getByRole('link', { name: 'Abrir demonstração da Voz do Cliente' }))
      .toHaveAttribute('href', `/rodolfo/erp/${slug}/crm-clube/voz-do-cliente?loja=${loja.id}&exemplo=1`);
    await abrirPolitica.click();
    const politica = painel.getByRole('form', { name: 'Primeira política editorial da loja' });
    await politica.getByLabel('Tom de voz').fill('Objetivo');
    await politica.getByLabel('Limite editorial em caracteres').fill('250');
    await politica.getByLabel('Motivo do cadastro').fill('   ');
    await politica.getByRole('button', { name: 'Cadastrar política' }).click();
    await expect(politica.getByRole('status')).toContainText('Confira o tom');
    expect(errosDaPagina).toEqual([]);
    await expect(politica.getByLabel('Tom de voz')).toHaveValue('Objetivo');
    await politica.getByLabel('Motivo do cadastro').fill('Primeiro ensaio local');
    await politica.getByRole('button', { name: 'Cadastrar política' }).click();
    await expect(painel).toContainText('Política desta loja · Versão 1');
    await page.reload();
    await expect(painel).toContainText('Limite para aprovação interna · 250 caracteres');
    await expect(abrirPolitica).toHaveCount(0);
    await expect(painel).toContainText('Nenhuma consulta de avaliações registrada');
    const dia = ontemDoPainelAnalytics();
    await painel.getByLabel('Data inicial').fill(dia);
    await painel.getByLabel('Data final').fill(dia);
    await pedir.click();
    await expect(painel).toContainText('Aguardando consulta');
    await page.reload();
    await expect(pedir).toHaveCount(0);
    const reviews = [
      ...Array.from({ length: 18 }, () => ({ score: 4, status: 'CREATED', replies: [] })),
      { score: 5, status: 'NOT_REPLIED', replies: [{ from: 'MERCHANT' }] },
      { score: 3, status: 'CREATED', replies: [] },
      { score: null, replies: [{ from: null }] },
    ].map((dados, minuto) => ({ id: randomUUID(), merchantId, merchant: { id: merchantId },
      createdAt: `${dia}T15:${String(minuto).padStart(2, '0')}:00.000Z`, ...dados }));
    const respostas: Record<string, unknown> = {
      '/authentication/v1.0/oauth/token': { accessToken: 'token-sintetico', expiresIn: 3600 },
      [CAMINHO_DAS_LOJAS]: [{ id: merchantId }],
      [`/review/v2.0/merchants/${merchantId}/reviews`]: { page: 0, size: reviews.length, total: reviews.length, pageCount: 1, reviews },
    };
    const dependencias: DependenciasMerchantTest = {
      env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64), IFOOD_TEST_CLIENT_SECRET: 'fixture-local' },
      buscarApp: async id => id === app.id ? app : null, armazem: armazemEmMemoria(),
      transporte: async pedido => {
        const caminho = new URL(pedido.url).pathname;
        expect(Object.hasOwn(respostas, caminho)).toBe(true);
        return { status: 200, cabecalhos: {}, corpo: JSON.stringify(respostas[caminho]) };
      },
    };
    await processarUmaConsultaPeriodoReviewTest(parceiroId, dependencias, db);
    await painel.getByRole('button', { name: 'Atualizar andamento' }).click();
    await expect(painel).toContainText('Consulta concluída');
    await expect(painel).toContainText('Cobertura completa');
    await expect(painel.getByText('Média das avaliações com nota').locator('..').locator('dd')).toHaveText(['4,0', '20 avaliações com nota']);
    await expect(painel.getByText('Avaliações sem nota').locator('..').locator('dd')).toHaveText('1');
    const individuais = painel.getByRole('region', { name: 'Avaliações individuais' });
    await expect(individuais.getByRole('listitem')).toHaveCount(20);
    await expect(individuais.getByText('Sem nota informada')).toHaveCount(1);
    await expect(individuais.getByRole('listitem').filter({ hasText: 'Não respondida' })).toContainText('Com resposta');
    await expect(individuais.getByText('Sem resposta', { exact: true })).toHaveCount(18);
    await expect(individuais.getByText('Sem confirmação')).toHaveCount(1);
    const resumo = painel.getByRole('region', { name: 'Resumo oficial dos últimos três meses' });
    await expect(resumo).toContainText('O iFood desativou o resumo no ambiente de teste.');
    await expect(resumo).not.toContainText(/HTTP|Nota oficial/);
    await individuais.getByRole('link', { name: 'Próxima página' }).click();
    await expect(individuais).toContainText('Página 2 de 2');
    await expect(individuais.getByRole('listitem')).toHaveCount(1);
    await expect(individuais.locator('time')).toHaveAttribute('datetime', reviews[0].createdAt);
    await individuais.getByRole('link', { name: 'Página anterior' }).click();
    await expect(individuais).toContainText('Página 1 de 2');
    await expect(individuais.locator('time').first()).toHaveAttribute('datetime', reviews.at(-1)!.createdAt);
    await selecionar(outra.id);
    await expect(resumo).toHaveCount(0);
    await expect(painel).not.toContainText('20 avaliações com nota');
    await expect(individuais).toHaveCount(0);
    await selecionar(loja.id);
    await expect(painel).toContainText('Consulta concluída');
    await pedir.click();
    await expect(painel).toContainText('Aguardando consulta');
    await processarUmaConsultaPeriodoReviewTest(parceiroId, {
      ...dependencias,
      transporte: async pedido => new URL(pedido.url).pathname === CAMINHO_DAS_LOJAS
        ? { status: 429, cabecalhos: { 'retry-after': '3600' }, corpo: '' }
        : dependencias.transporte(pedido),
    }, db);
    await painel.getByRole('button', { name: 'Atualizar andamento' }).click();
    await expect(painel).toContainText('Confirmação da loja no iFood · HTTP 429');
    await expect(individuais).toHaveCount(0);
    await expect(painel).toContainText('Prazo do iFood para nova consulta');
    await expect(pedir).toHaveCount(0);
    await page.reload();
    await expect(painel.getByRole('button', { name: 'Atualizar andamento' })).toBeVisible();
    await expect(pedir).toHaveCount(0);
  } finally {
    const p = await db.parceiroFlow.findUnique({ where: { slug } });
    if (p) await limparParceiros(db, await perfilDoBanco(db), [p.id]);
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  }
});
