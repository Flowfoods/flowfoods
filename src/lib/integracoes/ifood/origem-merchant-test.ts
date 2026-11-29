import type { PrismaClient } from '@prisma/client';
import { prisma, travarTenant } from '@/lib/db';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';

export interface OrigemMerchantTest {
  appId: string;
  conexaoId: string;
  lojaId: string;
  merchantId: string;
  marcaId: string | null;
  marcaAtiva: boolean;
  ambiente: 'TEST';
}

/** O vínculo MERCHANT vem do cadastro local. Cada comando também confere o grant no provedor. */
export async function comOrigemMerchantTest<T>(parceiroId: string, conexaoId: string, appId: string,
  ler: (tx: ClienteDoParceiro, origem: OrigemMerchantTest) => T | Promise<T>, banco?: PrismaClient): Promise<T | null> {
  const cadastro = banco ? travarTenant(banco) : prisma;
  const [parceiro, app] = await Promise.all([
    cadastro.parceiroFlow.findFirst({
      where: { id: parceiroId, status: 'ATIVO', homologacaoDeIntegracao: true }, select: { id: true },
    }),
    cadastro.integracaoApp.findFirst({
      where: { id: appId, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: { has: 'MERCHANT' } },
      select: { id: true },
    }),
  ]);
  if (!parceiro || !app) return null;
  return doParceiro(parceiro.id, banco, { somenteLeitura: true }).transacao(async tx => {
    const conexao = await tx.integracaoConexao.findFirst({
      where: { id: conexaoId, ambiente: 'TEST', provedor: 'IFOOD', estado: 'ATIVA', loja: { ativa: true },
        modulos: { some: { appId, modulo: 'MERCHANT', estado: { in: ['AUTORIZADO', 'ATIVO'] } } } },
      select: { id: true, lojaId: true, idExterno: true, marcaId: true, marca: { select: { ativa: true } } },
    });
    if (!conexao) return null;
    return ler(tx, { lojaId: conexao.lojaId, conexaoId: conexao.id, merchantId: conexao.idExterno,
      appId, ambiente: 'TEST', marcaId: conexao.marcaId, marcaAtiva: conexao.marca?.ativa ?? (conexao.marcaId === null) });
  }, { repetivel: true });
}
