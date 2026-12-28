import type { PrismaClient } from '@prisma/client';
import type { z } from 'zod';
import { prisma, travarTenant } from '@/lib/db';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { doParceiro } from '@/lib/erp/tenant';
import { REFERENCIA_CATALOG } from '../core/campos';
import { appAceitaParecer } from '../core/homologacao-campos';
import { alvoCatalogProducao, type AlvoCatalogProducao, type consumoCatalog } from './leitura-catalog-producao';

export type OrigemCatalog = z.infer<typeof consumoCatalog>['origem'];

/** Um vínculo direto com a loja exige marcaId nulo explícito. Cada vitrine mantém sua
 * própria conexão e seu UUID externo, mesmo quando várias pertencem à mesma unidade. */
export async function buscarOrigemCatalogProducao(
  destino: AlvoCatalogProducao, banco?: PrismaClient,
): Promise<OrigemCatalog | null> {
  const entrada = alvoCatalogProducao.safeParse(destino);
  if (!entrada.success) return null;
  const alvo = entrada.data;
  const { parceiroId, conexaoId, lojaId, marcaId, merchantId, appId, clientId } = alvo;
  const cadastro = banco ? travarTenant(banco) : prisma;
  const parceiro = await cadastro.parceiroFlow.findFirst({
    where: { id: parceiroId, status: 'ATIVO', homologacaoDeIntegracao: false }, select: { id: true },
  });
  if (!parceiro) return null;

  const vinculo = await doParceiro(parceiroId, banco, { somenteLeitura: true }).transacao(async tx => {
    if (!await moduloLiberado(tx, 'integracao')) return null;
    // O banco garante um único módulo vigente por parceiro, conexão e tipo de módulo.
    return tx.integracaoConexaoModulo.findFirst({
      where: {
        parceiroId, conexaoId, appId, modulo: 'CATALOG', estado: 'AUTORIZADO', encerradoEm: null,
        conexao: {
          provedor: 'IFOOD', ambiente: 'PRODUCAO', estado: 'ATIVA', idExterno: merchantId,
          lojaId, loja: { ativa: true }, marcaId, ...(marcaId === null ? {} : { marca: { ativa: true } }),
        },
      },
      select: {
        id: true, solicitadoEm: true, autorizadoEm: true, atualizadoEm: true,
        conexao: { select: { atualizadoEm: true } },
      },
    });
  }, { repetivel: true });
  if (!vinculo?.solicitadoEm || !vinculo.autorizadoEm || vinculo.solicitadoEm > vinculo.autorizadoEm) return null;

  const app = await cadastro.integracaoApp.findFirst({
    where: {
      id: appId, clientId, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'CATALOG', encerradoEm: null,
      estadoHomologacao: 'HOMOLOGADO', nomeDoSegredo: REFERENCIA_CATALOG,
    },
    select: { ambiente: true, categoria: true, modulos: true, atualizadoEm: true },
  });
  if (!app || !appAceitaParecer(app)) return null;
  return {
    alvo, provedor: 'IFOOD', ambiente: 'PRODUCAO', conexao: 'ATIVA',
    parceiroAtivo: true, lojaAtiva: true, marcaAtiva: marcaId === null ? null : true,
    homologacao: 'HOMOLOGADO', modulos: ['CATALOG'], nomeDoSegredo: REFERENCIA_CATALOG,
    moduloId: vinculo.id, modulo: 'CATALOG', estado: 'AUTORIZADO', autorizadoEm: vinculo.autorizadoEm.getTime(),
    revisaoApp: app.atualizadoEm.getTime(), revisaoModulo: vinculo.atualizadoEm.getTime(),
    revisaoConexao: vinculo.conexao.atualizadoEm.getTime(),
  };
}
