import type { PrismaClient } from '@prisma/client';
import { prisma, travarTenant } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import type { AlvoPedidoTest } from './importar-pedido-test';
import { ESTADOS_OPERACIONAIS_IFOOD } from './pedido-venda-estados';

export type OrigemEventsTest = Omit<AlvoPedidoTest, 'eventoId' | 'pedidoId'>;

export async function resolverOrigemEventsTest(
  parceiroId: string, conexaoId: string, appId: string, banco?: PrismaClient,
): Promise<OrigemEventsTest | null> {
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
  const cliente = doParceiro(parceiro.id, banco, { somenteLeitura: true });
  // MERCHANT é o vínculo cadastrado entre app e conexão. A execução confere o grant externo antes do polling.
  const conexao = await cliente.integracaoConexao.findFirst({
    where: {
      id: conexaoId, ambiente: 'TEST', provedor: 'IFOOD', estado: 'ATIVA', loja: { ativa: true },
      modulos: { some: { appId: app.id, modulo: 'MERCHANT', estado: { in: ['AUTORIZADO', 'ATIVO'] } } },
    },
    select: { id: true, lojaId: true, idExterno: true },
  });
  return conexao ? { lojaId: conexao.lojaId, conexaoId: conexao.id, appId: app.id, merchantId: conexao.idExterno, ambiente: 'TEST' } : null;
}

export async function listarRecebimentosEventsTest(
  parceiroId: string, alvo: OrigemEventsTest, eventoIds: readonly string[], banco?: PrismaClient,
): Promise<string[]> {
  if (!eventoIds.length || alvo.ambiente !== 'TEST') return [];
  const origem = await resolverOrigemEventsTest(parceiroId, alvo.conexaoId, alvo.appId, banco);
  if (!origem || origem.lojaId !== alvo.lojaId || origem.merchantId !== alvo.merchantId) return [];
  const cliente = doParceiro(parceiroId, banco, { somenteLeitura: true });
  // Uma reentrega após religar o mesmo merchant na mesma loja conserva a conexão original do evento.
  const recebimentos = await cliente.integracaoEventoIfoodAck.findMany({
    where: {
      appId: origem.appId, evento: {
        lojaId: origem.lojaId, ambiente: origem.ambiente, merchantId: origem.merchantId, eventoId: { in: [...eventoIds] },
        codigoCompleto: { in: [...ESTADOS_OPERACIONAIS_IFOOD] }, OR: [{ categoria: 'FOOD' }, { categoria: null }],
      },
    },
    select: { id: true }, orderBy: { id: 'asc' },
  });
  return recebimentos.map(recebimento => recebimento.id);
}
