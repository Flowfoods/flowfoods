import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import type { PrismaClient } from '@prisma/client';
import { expect } from '@playwright/test';
import { encerrarSessao, entrarComSenha, gravarPreferenciaDeAjuda } from '@/lib/erp/credenciais';
import { doParceiro } from '@/lib/erp/tenant';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ligarConexao, mudarModulo, prepararModulo } from '@/lib/integracoes/core/conexoes';
import { comPosseAnalytics } from '@/lib/integracoes/core/posse-analytics';
import { registrarDonoAnalytics } from '@/lib/integracoes/core/controle-analytics';
import { agendarJanela, criarRepositorioAnalytics } from '@/lib/integracoes/ifood/pipeline-repositorio';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';

export const DIA = '2026-10-19';
export const DIA_VAZIO = '2026-10-15';
export const DIA_SO_DA_SEGUNDA = '2026-10-14';
/** A dona da rede entra com um e-mail derivado do da gerente; a limpeza apaga as duas pessoas. */
export const emailDaDona = (email: string) => 'dona-' + email;
const AUTOR = 'QA local de Consultoria';
const appDeTeste = 'a6e97da2-6ef7-4775-a5ab-5bc2fc48cec3';

function grupo(salesChannel: string, orderStatus: string, count: number, gmv: number, semEntrega: number | null) {
  return {
    groupByKey: { value: { orderStatus, salesChannel, category: 'FOOD', deliveredBy: 'IFOOD_DELIVERY' }, count },
    gmv: { sum: gmv }, gmvWithoutDelivery: { sum: semEntrega }, netDeliveryFee: { sum: 0 },
    paymentTotalValue: { sum: gmv }, benefitByTypePartnerTotalValue: { sum: 0 }, refundedTotalValue: { sum: 0 },
  };
}

export async function prepararMarcas(db: PrismaClient, slug: string, email: string, senha: string, senhaDaAdministracao: string) {
  const p = await db.parceiroFlow.create({ data: { slug, nome: 'Parceiro sintético de Consultoria', status: 'ATIVO' } });
  const tx = doParceiro(p.id, db);
  const criarLoja = (nome: string) => tx.loja.create({ data: { parceiroId: p.id, nome, slug: randomUUID() } });
  const loja = await criarLoja('Loja de teste'), vizinha = await criarLoja('Loja vizinha');
  const senhaHash = await hash(senha, 8);
  // Administração com o mesmo e-mail da gerente e senha própria: pela porta única, cada senha abre só o seu ambiente.
  await db.user.create({ data: { email, senhaHash: await hash(senhaDaAdministracao, 8) } });
  const gerente = await db.usuarioErp.create({ data: { email, nome: 'Gerente sintética', senhaHash, senhaDefinidaEm: new Date() } });
  await db.acessoParceiro.create({ data: { usuarioId: gerente.id, parceiroId: p.id, perfilBase: 'GERENTE',
    redeInteira: false, lojaIds: [loja.id], permissoesExtras: ['consultoria.ver', 'integracao.ver', 'faturamento.ver'] } });
  // A dona alcança a rede inteira: abre as duas lojas do recorte quando a marca da vizinha entra nele.
  const dona = await db.usuarioErp.create({ data: { email: emailDaDona(email), nome: 'Dona sintética', senhaHash, senhaDefinidaEm: new Date() } });
  await db.acessoParceiro.create({ data: { usuarioId: dona.id, parceiroId: p.id, perfilBase: 'DONO', redeInteira: true } });
  // As duas já desligaram as dicas no primeiro acesso: o card da tela não abre sozinho nem rola a página no meio da jornada.
  for (const [quem, entrada] of [['gerente', email], ['dona', emailDaDona(email)]] as const) {
    const sessao = await entrarComSenha({ email: entrada, senha, ip: '127.0.0.1' }, { base: db });
    if (!sessao.ok) throw new Error(`Não foi possível iniciar a sessão de preparação da ${quem}.`);
    try {
      const resposta = await gravarPreferenciaDeAjuda(sessao.token, { tipo: 'dicas', ligadas: false }, { base: db });
      if (!resposta.ok) throw new Error(`A escolha de dicas da ${quem} não foi gravada.`);
    } finally {
      await encerrarSessao(sessao.token, { base: db });
    }
  }
  const app =await db.integracaoApp.upsert({
    where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'PRODUCAO', clientId: appDeTeste } }, update: {},
    create: { nome: AUTOR, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'BI', clientId: appDeTeste,
      nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET', modulos: ['ANALYTICS'], estadoHomologacao: 'HOMOLOGADO', criadoPorNome: AUTOR },
  });
  /**
   * Vitrine sintética com o vínculo de marca gravado na conexão (o do Barney). Sem `marcaId`, nasce uma marca com o nome da
   * vitrine; com ele, a vitrine reaproveita a marca de outra, como a mesma marca comercial em mais de uma loja.
   */
  async function origem(lojaId: string, nome: string, marcaId?: string) {
    const marca = marcaId ?? (await tx.marca.create({ data: { parceiroId: p.id, nome } })).id;
    const c = await ligarConexao(tx, { provedor: 'IFOOD', ambiente: 'PRODUCAO', lojaId, marcaId: marca,
      idExterno: randomUUID(), nomeExterno: nome }, { nome: AUTOR });
    if (!c.ok) throw new Error('A origem sintética não foi criada.');
    const m = await prepararModulo(tx, c.id, app.id, 'ANALYTICS', AUTOR);
    if (!m.ok) throw new Error('O módulo sintético não foi preparado.');
    for (const acao of ['solicitar', 'autorizar', 'ativar'] as const) expect(await mudarModulo(tx, m.id, acao, AUTOR)).toMatchObject({ ok: true });
    return { id: c.id, moduloId: m.id, nome, marcaId: marca };
  }
  const principal = await origem(loja.id, 'Marca Norte'), segunda = await origem(loja.id, 'Marca Sul');
  const idAppAvaliacoes = '00000000-0000-4000-8000-000000000085';
  const avaliacoes = await db.integracaoApp.upsert({
    where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'PRODUCAO', clientId: idAppAvaliacoes } }, update: {},
    create: { nome: 'Avaliações sintéticas da Consultoria', provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'AVALIACOES',
      clientId: idAppAvaliacoes, nomeDoSegredo: 'IFOOD_REVIEW_CLIENT_SECRET', modulos: ['REVIEW'], estadoHomologacao: 'HOMOLOGADO', criadoPorNome: AUTOR },
  });
  const review = await prepararModulo(tx, segunda.id, avaliacoes.id, 'REVIEW', AUTOR);
  if (!review.ok) throw new Error('A origem de avaliações da segunda marca não foi preparada.');
  for (const acao of ['solicitar', 'autorizar'] as const) expect(await mudarModulo(tx, review.id, acao, AUTOR)).toMatchObject({ ok: true });
  // A vitrine da loja vizinha é da mesma marca comercial da Marca Sul (vínculo da conexão, não o nome): a Marca Sul existe nas
  // duas lojas, e a Marca Norte só na primeira.
  const restrita = await origem(loja.id, 'Marca reservada'), externa = await origem(vizinha.id, 'Marca da loja vizinha', segunda.marcaId);
  expect(await mudarLiberacao(tx, 'integracao', true, AUTOR)).toMatchObject({ ok: true });
  const publicado = await comPosseAnalytics(process.env.DATABASE_URL!, async posse => {
    await registrarDonoAnalytics(posse);
    const repositorio = criarRepositorioAnalytics(tx, posse, () => true);
    async function publicar(moduloId: string, dia: string, grupos: ReturnType<typeof grupo>[], revisao = false) {
      await agendarJanela(tx, { moduloId, dia, ciclo: revisao ? '2026-10-21' : '2026-10-20',
        tipo: revisao ? 'REVISAO' : 'D1', fuso: 'America/Sao_Paulo', unidade: 'REAL' });
      const tarefa = await repositorio.adquirir();
      if (!tarefa || tarefa.moduloId !== moduloId || tarefa.identidade.dia !== dia) throw new Error('Janela sintética de outra origem ou dia.');
      await repositorio.salvarPagina(tarefa, { pagina: 1, http: 200, requestId: 'consulta-sintetica',
        corpoOriginal: JSON.stringify({ data: grupos, currentPage: 1, size: grupos.length, totalItems: grupos.length, totalPages: grupos.length ? 1 : 0 }) });
      expect(await repositorio.publicar(tarefa)).toBe(grupos.length ? 'publicada' : 'vazia');
    }
    // A marca da loja vizinha tem leitura própria (cem vezes a principal): ao trocar de loja, os números mudam por inteiro.
    for (const [fonte, multiplicador] of [[principal, 1], [segunda, 10], [externa, 100]] as const) {
      for (const [indice, dia] of ['2026-10-16', '2026-10-17', '2026-10-18', DIA, DIA_VAZIO].entries()) {
        const pedidos = (indice + 1) * multiplicador;
        if (dia === DIA && fonte === principal) {
          await publicar(fonte.moduloId, dia, [grupo('IFOOD', 'CONCLUDED', 2, 22.22, 19)]);
          // O valor do cancelado aparece no canal, mas não pode compor o GMV nem o ticket dos concluídos.
          await publicar(fonte.moduloId, dia, [grupo('IFOOD', 'CONCLUDED', 2, 20, 18),
            grupo('EMBEDDED_UBER', 'CONCLUDED', 1, 15.75, 14), grupo('IFOOD', 'CANCELLED', 1, 7.90, null)], true);
        } else {
          await publicar(fonte.moduloId, dia, dia === DIA_VAZIO ? [] : [grupo('IFOOD', 'CONCLUDED', pedidos, 10 * pedidos, 10 * pedidos)]);
        }
      }
    }
    // Só a Marca Sul tem leitura em 14/10: no período com esse dia, uma vitrine fecha o total e a outra fica sem dado.
    await publicar(segunda.moduloId, DIA_SO_DA_SEGUNDA, [grupo('IFOOD', 'CONCLUDED', 5, 50, 50)]);
    return true;
  });
  expect(publicado).toBe(true);
  return { loja, vizinha, principal, segunda, restrita, externa };
}

export async function limparMarcas(db: PrismaClient, slug: string, email: string) {
  const parceiro = await db.parceiroFlow.findUnique({ where: { slug } });
  if (parceiro) {
    const where = { parceiroId: parceiro.id };
    await db.$transaction([db.sessaoErp.deleteMany({ where }), db.acessoParceiro.deleteMany({ where })]);
    await limparParceiros(db, await perfilDoBanco(db), [parceiro.id]);
  }
  await db.usuarioErp.deleteMany({ where: { email: { in: [email, emailDaDona(email)] } } });
  await db.user.deleteMany({ where: { email } });
}
