import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import type { PrismaClient } from '@prisma/client';
import { expect } from '@playwright/test';
import { doParceiro } from '@/lib/erp/tenant';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ligarConexao, mudarModulo, prepararModulo } from '@/lib/integracoes/core/conexoes';
import { comPosseAnalytics } from '@/lib/integracoes/core/posse-analytics';
import { registrarDonoAnalytics } from '@/lib/integracoes/core/controle-analytics';
import { agendarJanela, criarRepositorioAnalytics } from '@/lib/integracoes/ifood/pipeline-repositorio';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';

export const DIA = '2026-10-19';
const AUTOR = 'QA local de Consultoria';
const appDeTeste = 'a6e97da2-6ef7-4775-a5ab-5bc2fc48cec3';

export async function prepararMarcas(db: PrismaClient, slug: string, email: string, senha: string) {
  const p = await db.parceiroFlow.create({ data: { slug, nome: 'Parceiro sintético de Consultoria', status: 'ATIVO' } });
  const tx = doParceiro(p.id, db);
  const criarLoja = (nome: string) => tx.loja.create({ data: { parceiroId: p.id, nome, slug: randomUUID() } });
  const loja = await criarLoja('Loja de teste'), vizinha = await criarLoja('Loja vizinha');
  const senhaHash = await hash(senha, 8);
  await db.user.create({ data: { email, senhaHash } });
  const gerente = await db.usuarioErp.create({ data: { email, nome: 'Gerente sintética', senhaHash, senhaDefinidaEm: new Date() } });
  await db.acessoParceiro.create({ data: { usuarioId: gerente.id, parceiroId: p.id, perfilBase: 'GERENTE',
    redeInteira: false, lojaIds: [loja.id], permissoesExtras: ['consultoria.ver', 'integracao.ver', 'faturamento.ver'] } });
  const app = await db.integracaoApp.upsert({
    where: { provedor_ambiente_clientId: { provedor: 'IFOOD', ambiente: 'PRODUCAO', clientId: appDeTeste } }, update: {},
    create: { nome: AUTOR, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'BI', clientId: appDeTeste,
      nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET', modulos: ['ANALYTICS'], estadoHomologacao: 'HOMOLOGADO', criadoPorNome: AUTOR },
  });
  async function origem(lojaId: string, nome: string) {
    const marca = await tx.marca.create({ data: { parceiroId: p.id, nome } });
    const c = await ligarConexao(tx, { provedor: 'IFOOD', ambiente: 'PRODUCAO', lojaId, marcaId: marca.id,
      idExterno: randomUUID(), nomeExterno: nome }, { nome: AUTOR });
    if (!c.ok) throw new Error('A origem sintética não foi criada.');
    const m = await prepararModulo(tx, c.id, app.id, 'ANALYTICS', AUTOR);
    if (!m.ok) throw new Error('O módulo sintético não foi preparado.');
    for (const acao of ['solicitar', 'autorizar', 'ativar'] as const) expect(await mudarModulo(tx, m.id, acao, AUTOR)).toMatchObject({ ok: true });
    return { id: c.id, moduloId: m.id, nome };
  }
  const principal = await origem(loja.id, 'Marca Norte'), segunda = await origem(loja.id, 'Marca Sul');
  const restrita = await origem(loja.id, 'Marca reservada'), externa = await origem(vizinha.id, 'Marca da loja vizinha');
  expect(await mudarLiberacao(tx, 'integracao', true, AUTOR)).toMatchObject({ ok: true });
  const publicado = await comPosseAnalytics(process.env.DATABASE_URL!, async posse => {
    await registrarDonoAnalytics(posse);
    const repositorio = criarRepositorioAnalytics(tx, posse, () => true);
    for (const [fonte, multiplicador] of [[principal, 1], [segunda, 10]] as const) {
      for (const [indice, dia] of ['2026-10-16', '2026-10-17', '2026-10-18', DIA].entries()) {
        const pedidos = (indice + 1) * multiplicador;
        await agendarJanela(tx, { moduloId: fonte.moduloId, dia, ciclo: '2026-10-20', tipo: 'D1', fuso: 'America/Sao_Paulo', unidade: 'REAL' });
        const tarefa = await repositorio.adquirir();
        if (!tarefa || tarefa.moduloId !== fonte.moduloId) throw new Error('Janela sintética de outra origem.');
        const bucket = { groupByKey: { value: { orderStatus: 'CONCLUDED', salesChannel: 'IFOOD', category: 'FOOD', deliveredBy: 'IFOOD_DELIVERY' }, count: pedidos },
          gmv: { sum: 10 * pedidos }, gmvWithoutDelivery: { sum: 10 * pedidos }, netDeliveryFee: { sum: 0 }, paymentTotalValue: { sum: 10 * pedidos },
          benefitByTypePartnerTotalValue: { sum: 0 }, refundedTotalValue: { sum: 0 } };
        await repositorio.salvarPagina(tarefa, { pagina: 1, http: 200, requestId: 'consulta-sintetica',
          corpoOriginal: JSON.stringify({ data: [bucket], currentPage: 1, size: 1, totalItems: 1, totalPages: 1 }) });
        expect(await repositorio.publicar(tarefa)).toBe('publicada');
      }
    }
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
  await db.usuarioErp.deleteMany({ where: { email } });
  await db.user.deleteMany({ where: { email } });
}
