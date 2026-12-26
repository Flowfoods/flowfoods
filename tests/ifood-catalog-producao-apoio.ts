import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { doParceiro } from '@/lib/erp/tenant';
import { limparParceiros, type PerfilDoBanco } from './erp-db-apoio';

const autor = 'QA sintético do catálogo';

/** Exclusivo das suítes com PostgreSQL local descartável, executadas em série. */
export async function criarAppCatalog(db: PrismaClient) {
  return db.integracaoApp.create({ data: {
    nome: autor, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'CATALOG', estadoHomologacao: 'HOMOLOGADO',
    clientId: randomUUID(), modulos: ['CATALOG'], nomeDoSegredo: 'IFOOD_CATALOG_CLIENT_SECRET', criadoPorNome: autor,
  } });
}

export async function criarLojaCatalog(db: PrismaClient, parceiros: string[]) {
  const { id: parceiroId } = await db.parceiroFlow.create({
    data: { nome: autor, slug: randomUUID(), status: 'ATIVO' },
  });
  parceiros.push(parceiroId);
  const cliente = doParceiro(parceiroId, db);
  const liberacao = await mudarLiberacao(cliente, 'integracao', true, autor);
  if (!liberacao.ok) throw new Error('Falha ao liberar Integração no cenário sintético.');
  const loja = await cliente.loja.create({ data: { parceiroId, nome: 'Unidade sintética', slug: randomUUID() } });
  return { parceiroId, cliente, lojaId: loja.id };
}

export async function criarVinculoCatalog(
  loja: Awaited<ReturnType<typeof criarLojaCatalog>>,
  app: Awaited<ReturnType<typeof criarAppCatalog>>,
  opcoes: { nomeMarca?: string; estado?: 'SOLICITADO' | 'AUTORIZADO' } = {},
) {
  const { cliente, parceiroId, lojaId } = loja;
  const marca = opcoes.nomeMarca
    ? await cliente.marca.create({ data: { parceiroId, nome: opcoes.nomeMarca } })
    : null;
  const conexao = await cliente.integracaoConexao.create({ data: {
    parceiroId, lojaId, marcaId: marca?.id ?? null, provedor: 'IFOOD', ambiente: 'PRODUCAO',
    idExterno: randomUUID(), nomeExterno: 'Vitrine sintética', criadoPorNome: autor,
  } });
  const estado = opcoes.estado ?? 'AUTORIZADO';
  const agora = new Date();
  const modulo = await cliente.integracaoConexaoModulo.create({ data: {
    parceiroId, conexaoId: conexao.id, appId: app.id, modulo: 'CATALOG', criadoPorNome: autor, estado,
    solicitadoEm: agora, autorizadoEm: estado === 'AUTORIZADO' ? agora : null,
  } });
  const alvo = {
    parceiroId, conexaoId: conexao.id, lojaId, marcaId: conexao.marcaId, merchantId: conexao.idExterno,
    appId: app.id, clientId: app.clientId,
  };
  return { alvo, modulo, conexao };
}

export async function limparCenarioCatalog(db: PrismaClient, perfil: PerfilDoBanco, parceiros: string[], appId?: string) {
  if (parceiros.length) await limparParceiros(db, perfil, parceiros);
  if (!appId) return;
  await db.$transaction(async tx => {
    await tx.$executeRaw`ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"`;
    await tx.integracaoApp.deleteMany({ where: { id: appId, categoria: 'CATALOG', criadoPorNome: autor } });
    await tx.$executeRaw`ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"`;
  });
}
