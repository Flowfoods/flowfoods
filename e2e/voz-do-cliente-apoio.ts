import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { expect, type Page } from '@playwright/test';
import { hash } from 'bcryptjs';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { solicitarConsultaPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import { ontemDoPainelAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { versionarReviewPolitica } from '@/lib/integracoes/ifood/review-politica';
import { processarUmaConsultaPeriodoReviewTest } from '@/lib/integracoes/ifood/worker-consulta-periodo-review-test';

export async function prepararOperador(db: PrismaClient) {
  const email = randomUUID() + '@example.invalid', senha = randomUUID();
  const usuario = await db.user.create({ data: { email, senhaHash: await hash(senha, 8) } });
  return { email, senha, id: usuario.id };
}

export async function entrarNoBarney(page: Page, usuario: { email: string; senha: string }) {
  await page.goto('/rodolfo/login');
  await page.locator('#email').fill(usuario.email);
  await page.locator('#senha').fill(usuario.senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  // Login unificado: /rodolfo/login encaminha para a porta única (/entrar) antes do envio; espera sair das duas.
  await page.waitForURL(url => !['/rodolfo/login', '/entrar'].includes(url.pathname));
}

export async function prepararOrigem(db: PrismaClient, slug: string) {
  const parceiro = await db.parceiroFlow.create({ data: {
    nome: 'Parceiro fictício da Voz do Cliente', slug, status: 'ATIVO', homologacaoDeIntegracao: true,
  } });
  const cliente = doParceiro(parceiro.id, db);
  const criarLoja = (nome: string) => cliente.loja.create({ data: { parceiroId: parceiro.id, nome, slug: randomUUID() } });
  const loja = await criarLoja('Loja da avaliação'), vizinha = await criarLoja('Outra loja do mesmo parceiro');
  const sessao = { userId: 'fixture-voz', autorNome: 'Operação local de teste' };
  await mudarLiberacao(cliente, 'integracao', true, sessao.autorNome);
  const cadastrarPoliticaOficial = (lojaId: string) => versionarReviewPolitica(cliente, sessao, {
    lojaId, versaoEsperada: 0, motivo: 'Política para a jornada fictícia',
    conteudo: { tom: 'Cordial', assinatura: '', exemplos: [], restricoes: [], limiteEditorial: 850 },
  });
  const clientId = '00000000-0000-4000-8000-000000000084';
  const app = await db.integracaoApp.upsert({ where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'TEST', clientId } },
    update: {}, create: { nome: 'Aplicativo fictício de escuta', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', clientId,
      nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT', 'REVIEW'], criadoPorNome: sessao.autorNome } });
  const merchantId = randomUUID();
  const conexao = await ligarConexao(cliente, { provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchantId, nomeExterno: loja.nome, lojaId: loja.id }, { nome: sessao.autorNome });
  if (!conexao.ok) throw new Error('Não foi possível preparar a loja de teste.');
  await cliente.integracaoConexaoModulo.create({ data: { parceiroId: parceiro.id, conexaoId: conexao.id, appId: app.id, modulo: 'REVIEW', estado: 'AUTORIZADO', criadoPorNome: sessao.autorNome } });
  const dia = ontemDoPainelAnalytics();
  const criarAvaliacao = (hora: number, score: number) => ({
    id: randomUUID(), merchantId, score, createdAt: dia + 'T' + hora + ':00:00.000Z', status: 'CREATED', replies: [],
  });
  // O contrato da caixa aceita GUIDs 8-4-4-4-12 do provedor, inclusive fora da variante UUID do gerador local.
  const a = { ...criarAvaliacao(15, 2), id: '12345678-1234-1234-1234-123456789abc' };
  const b = criarAvaliacao(16, 5), c = criarAvaliacao(17, 3);
  const ctx = { cliente, parceiro, sessao, alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
  const leituras = { lista: 0, resumo: 0 };
  async function publicar(itens: typeof a[], anterior: string | null) {
    expect(await solicitarConsultaPeriodoReviewTest(ctx, { lojaId: loja.id, de: dia, ate: dia, anterior })).toMatchObject({ ok: true });
    await processarUmaConsultaPeriodoReviewTest(parceiro.id, {
      env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64), IFOOD_TEST_CLIENT_SECRET: 'fixture-local' },
      armazem: armazemEmMemoria(), buscarApp: async id => id === app.id ? app : null,
      transporte: async pedido => {
        const caminho = new URL(pedido.url).pathname;
        const json = (corpo: unknown) => ({ status: 200, cabecalhos: {}, corpo: JSON.stringify(corpo) });
        if (caminho === '/authentication/v1.0/oauth/token') return json({ accessToken: 'fixture-voz', expiresIn: 3600 });
        expect(pedido.metodo).toBe('GET');
        if (caminho === CAMINHO_DAS_LOJAS) return json([{ id: merchantId }]);
        if (caminho === '/review/v2.0/merchants/' + merchantId + '/reviews') {
          leituras.lista++;
          return json({ page: 1, size: 50, total: itens.length, pageCount: 1, reviews: itens });
        }
        expect(caminho).toBe('/review/v2.0/merchants/' + merchantId + '/summary');
        leituras.resumo++;
        throw new Error('O resumo está desativado no ambiente de teste.');
      },
    }, db);
    const recibo = await cliente.consultaPeriodoReviewTest.findFirstOrThrow({ where: { lojaId: loja.id }, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }] });
    expect(recibo).toMatchObject({ estado: 'CONCLUIDA', cobertura: 'COMPLETA', total: itens.length, httpResumo: null, notaResumo: null });
    return recibo.id;
  }
  return { loja, vizinha, a, b, c, publicar, leituras, cliente, cadastrarPoliticaOficial };
}
