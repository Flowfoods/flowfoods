import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { prisma, travarTenant } from '@/lib/db';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { doParceiro } from '@/lib/erp/tenant';
import { lerIdDaLojaIfood } from '../core/campos';
import { appAceitaParecer } from '../core/homologacao-campos';
import type { PosseAnalytics } from '../core/posse-analytics';

export async function buscarOrigemFinancialProducao(
  { parceiroId, conexaoId }: { parceiroId: string; conexaoId: string }, banco?: PrismaClient,
) {
  const cadastro = banco ? travarTenant(banco) : prisma;
  const parceiro = await cadastro.parceiroFlow.findFirst({
    where: { id: parceiroId, status: 'ATIVO', homologacaoDeIntegracao: false }, select: { id: true },
  });
  if (!parceiro) return null;
  const vinculo = await doParceiro(parceiroId, banco, { somenteLeitura: true }).transacao(async tx => {
    if (!await moduloLiberado(tx, 'integracao')) return null;
    return tx.integracaoConexaoModulo.findFirst({
      where: { parceiroId, conexaoId, modulo: 'FINANCIAL', estado: { in: ['AUTORIZADO', 'ATIVO'] },
        conexao: { provedor: 'IFOOD', ambiente: 'PRODUCAO', estado: 'ATIVA', loja: { ativa: true },
          OR: [{ marcaId: null }, { marca: { ativa: true } }] } },
      select: { id: true, appId: true, autorizadoEm: true, atualizadoEm: true,
        conexao: { select: { idExterno: true, lojaId: true, marcaId: true,
          modulos: { where: { modulo: 'MERCHANT' }, select: { appId: true, estado: true } } } } },
    });
  }, { repetivel: true });
  if (!vinculo) return null;
  // Um bloqueio registrado para o preflight deste app também impede a consulta.
  if (vinculo.conexao.modulos.some(m => m.appId === vinculo.appId && ['PAUSADO', 'ERRO_PERMISSAO'].includes(m.estado))) return null;
  const app = await cadastro.integracaoApp.findFirst({
    where: { id: vinculo.appId, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'FINANCAS',
      estadoHomologacao: 'HOMOLOGADO', modulos: { hasEvery: ['FINANCIAL', 'MERCHANT'] } },
    select: { id: true, clientId: true, nomeDoSegredo: true, ambiente: true, categoria: true, modulos: true, atualizadoEm: true },
  });
  const merchantId = lerIdDaLojaIfood(vinculo.conexao.idExterno);
  if (!app || !appAceitaParecer(app) || app.nomeDoSegredo !== 'IFOOD_FIN_CLIENT_SECRET' || !merchantId) return null;
  return {
    merchantId, lojaId: vinculo.conexao.lojaId, marcaId: vinculo.conexao.marcaId,
    moduloId: vinculo.id, revisaoModulo: vinculo.atualizadoEm.getTime(), revisaoApp: app.atualizadoEm.getTime(),
    tokenDesde: Math.max((vinculo.autorizadoEm ?? vinculo.atualizadoEm).getTime(), app.atualizadoEm.getTime()),
    app: { id: app.id, clientId: app.clientId, nomeDoSegredo: app.nomeDoSegredo,
      ambiente: 'PRODUCAO' as const, homologacao: 'HOMOLOGADO' as const },
  };
}

type OrigemFinancial = NonNullable<Awaited<ReturnType<typeof buscarOrigemFinancialProducao>>>;
type EntradaApuracao = { parceiroId: string; conexaoId: string; competencia: string };

/** A conexão pode ser da própria loja. Nesse caso o recibo também deve ter marca nula. */
export function acessoApuracoesFinancial(lojaId: string, posse: Pick<PosseAnalytics, 'confirmar'>, banco?: PrismaClient) {
  return {
    async origem(entrada: EntradaApuracao) {
      if (!await posse.confirmar()) return null;
      const origem = await buscarOrigemFinancialProducao(entrada, banco);
      return origem?.lojaId === lojaId ? origem : null;
    },
    async recibo({ parceiroId, conexaoId, competencia }: EntradaApuracao, origem: OrigemFinancial) {
      if (origem.lojaId !== lojaId || !await posse.confirmar()) return null;
      const hash = createHash('sha256').update(JSON.stringify([parceiroId, conexaoId, origem.app.id, origem.merchantId])).digest('hex');
      return doParceiro(parceiroId, banco, { somenteLeitura: true }).integracaoEvidenciaEventosFinancial.findFirst({
        where: { parceiroId, lojaId, conexaoId, competencia, marcaId: origem.marcaId, moduloId: origem.moduloId,
          appId: origem.app.id, origemSha256: hash, revisaoApp: new Date(origem.revisaoApp), revisaoModulo: new Date(origem.revisaoModulo) },
        orderBy: [{ observadoEm: 'desc' }, { id: 'desc' }], select: { paginas: true, eventos: true },
      });
    },
  };
}
