import type { PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import type { RecebimentoParaOrders } from './importar-pedido-test';
import { compararObservacoesIfood, ESTADOS_OPERACIONAIS_IFOOD } from './pedido-venda-estados';

export async function resolverRecebimentoPedidoTest(parceiroId: string, recebimentoId: string, banco?: PrismaClient): Promise<RecebimentoParaOrders> {
  const consulta = {
    where: { id: parceiroId, status: 'ATIVO', homologacaoDeIntegracao: true }, select: { id: true },
  } as const;
  const parceiro = banco ? await banco.parceiroFlow.findFirst(consulta) : await prisma.parceiroFlow.findFirst(consulta);
  if (!parceiro) return { situacao: 'indisponivel' };
  return doParceiro(parceiro.id, banco).transacao(async tx => {
    const recebimento = await tx.integracaoEventoIfoodAck.findFirst({
      where: { id: recebimentoId, evento: { ambiente: 'TEST', codigoCompleto: { in: [...ESTADOS_OPERACIONAIS_IFOOD] },
        OR: [{ categoria: 'FOOD' }, { categoria: null }] } },
      select: { appId: true, evento: { select: { eventoId: true, codigoCompleto: true, pedidoId: true, merchantId: true,
        lojaId: true, criadoNoIfoodEm: true } } },
    });
    if (!recebimento) return { situacao: 'indisponivel' };
    const { appId, evento } = recebimento;
    const conexao = await tx.integracaoConexao.findFirst({
      where: { lojaId: evento.lojaId, provedor: 'IFOOD', ambiente: 'TEST', idExterno: evento.merchantId,
        estado: 'ATIVA', loja: { ativa: true } }, select: { id: true },
    });
    if (!conexao) return { situacao: 'indisponivel' };
    const pedido = await tx.pedidoVenda.findFirst({
      where: { ambiente: 'TEST', merchantId: evento.merchantId, pedidoExternoId: evento.pedidoId },
      select: { lojaId: true, revisao: true,
        recebimento: { select: { evento: { select: { eventoId: true, codigoCompleto: true, criadoNoIfoodEm: true } } } } },
    });
    if (pedido) {
      if (pedido.lojaId !== evento.lojaId) return { situacao: 'indisponivel' };
      const ordem = compararObservacoesIfood(evento, pedido.recebimento.evento);
      if (ordem === 'conflito') return { situacao: 'indisponivel' };
      // O detalhe de Orders é imutável. A fila acompanha as novas fases diretamente nos eventos da inbox.
      return { situacao: 'ja-processado', revisao: pedido.revisao };
    }
    // A janela de pedidos encerrados começa no desfecho observado. Um PLACED agendado pode ser mais antigo.
    const vinculo = await tx.integracaoConexaoModulo.findFirst({
      where: { conexaoId: conexao.id, appId, modulo: 'MERCHANT', estado: { in: ['AUTORIZADO', 'ATIVO'] } },
      select: { id: true },
    });
    if (!vinculo) return { situacao: 'indisponivel' };
    const encerramentos = await tx.integracaoEventoIfood.findMany({
      where: { lojaId: evento.lojaId, ambiente: 'TEST', merchantId: evento.merchantId, pedidoId: evento.pedidoId,
        codigoCompleto: { in: ['CONCLUDED', 'CANCELLED'] }, OR: [{ categoria: 'FOOD' }, { categoria: null }] }, select: { criadoNoIfoodEm: true },
    });
    const agora = Date.now();
    if (Date.parse(evento.criadoNoIfoodEm) > agora || encerramentos.some(e => agora - Date.parse(e.criadoNoIfoodEm) > 8 * 60 * 60 * 1000)) {
      return { situacao: 'fora-da-janela' };
    }
    return { situacao: 'consultar', alvo: { appId, ambiente: 'TEST', lojaId: evento.lojaId,
      conexaoId: conexao.id, merchantId: evento.merchantId, eventoId: evento.eventoId, pedidoId: evento.pedidoId } };
  }, { repetivel: true });
}
