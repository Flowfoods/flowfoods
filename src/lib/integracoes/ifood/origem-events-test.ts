import type { PrismaClient } from '@prisma/client';
import { comOrigemMerchantTest } from './origem-merchant-test';
import { doParceiro } from '@/lib/erp/tenant';
import type { AlvoPedidoTest } from './importar-pedido-test';
import { ESTADOS_OPERACIONAIS_IFOOD } from './pedido-venda-estados';

export type OrigemEventsTest = Omit<AlvoPedidoTest, 'eventoId' | 'pedidoId'>;

export async function resolverOrigemEventsTest(
  parceiroId: string, conexaoId: string, appId: string, banco?: PrismaClient,
): Promise<OrigemEventsTest | null> {
  return comOrigemMerchantTest(parceiroId, conexaoId, appId, (_tx, origem) => ({
    lojaId: origem.lojaId, conexaoId: origem.conexaoId, appId: origem.appId,
    merchantId: origem.merchantId, ambiente: origem.ambiente,
  }), banco);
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
