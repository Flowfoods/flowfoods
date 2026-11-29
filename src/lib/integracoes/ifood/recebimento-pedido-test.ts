import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import type { RecebimentoParaOrders } from './importar-pedido-test';
import { compararObservacoesIfood, ESTADOS_OPERACIONAIS_IFOOD } from './pedido-venda-estados';

export async function resolverRecebimentoPedidoTest(parceiroId: string, recebimentoId: string): Promise<RecebimentoParaOrders> {
  const parceiro = await prisma.parceiroFlow.findFirst({
    where: { id: parceiroId, status: 'ATIVO', homologacaoDeIntegracao: true }, select: { id: true },
  });
  if (!parceiro) return { situacao: 'indisponivel' };
  return doParceiro(parceiro.id).transacao(async tx => {
    const recebimento = await tx.integracaoEventoIfoodAck.findFirst({
      where: { id: recebimentoId, evento: { ambiente: 'TEST', codigoCompleto: { in: [...ESTADOS_OPERACIONAIS_IFOOD] },
        conexao: { provedor: 'IFOOD', estado: 'ATIVA', ambiente: 'TEST', loja: { ativa: true } } } },
      select: { appId: true, evento: { select: { eventoId: true, codigoCompleto: true, pedidoId: true, merchantId: true,
        lojaId: true, conexaoId: true, criadoNoIfoodEm: true, conexao: { select: { idExterno: true } } } } },
    });
    if (!recebimento) return { situacao: 'indisponivel' };
    const { appId, evento } = recebimento;
    if (evento.conexao.idExterno !== evento.merchantId) return { situacao: 'indisponivel' };
    const pedido = await tx.pedidoVenda.findFirst({
      where: { ambiente: 'TEST', merchantId: evento.merchantId, pedidoExternoId: evento.pedidoId },
      select: { lojaId: true, revisao: true,
        recebimento: { select: { evento: { select: { eventoId: true, codigoCompleto: true, criadoNoIfoodEm: true } } } } },
    });
    if (pedido) {
      if (pedido.lojaId !== evento.lojaId) return { situacao: 'indisponivel' };
      const ordem = compararObservacoesIfood(evento, pedido.recebimento.evento);
      if (ordem === 'conflito') return { situacao: 'indisponivel' };
      if (ordem !== 'posterior') return { situacao: 'ja-processado', revisao: pedido.revisao };
    }
    // A janela de pedidos encerrados começa no desfecho observado. Um PLACED agendado pode ser mais antigo.
    const encerramentos = await tx.integracaoEventoIfood.findMany({
      where: { lojaId: evento.lojaId, ambiente: 'TEST', merchantId: evento.merchantId, pedidoId: evento.pedidoId,
        codigoCompleto: { in: ['CONCLUDED', 'CANCELLED'] } }, select: { criadoNoIfoodEm: true },
    });
    const agora = Date.now();
    if (Date.parse(evento.criadoNoIfoodEm) > agora || encerramentos.some(e => agora - Date.parse(e.criadoNoIfoodEm) > 8 * 60 * 60 * 1000)) {
      return { situacao: 'fora-da-janela' };
    }
    return { situacao: 'consultar', alvo: { appId, ambiente: 'TEST', lojaId: evento.lojaId,
      conexaoId: evento.conexaoId, merchantId: evento.merchantId, eventoId: evento.eventoId, pedidoId: evento.pedidoId } };
  }, { repetivel: true });
}
