import { createHash } from 'node:crypto';
import { z } from 'zod';
import { clienteComTransacaoPropria, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { conferirDetalhePedidoIfood } from './orders-detalhe';
import { compararObservacoesIfood, ESTADOS_OPERACIONAIS_IFOOD } from './pedido-venda-estados';

const interno = z.string().trim().min(1).max(128);
const uuid = z.guid().transform(id => id.toLowerCase());
const alvoSchema = z.strictObject({
  lojaId: interno, conexaoId: interno, appId: interno, ambiente: z.enum(['TEST', 'PRODUCAO']),
  merchantId: uuid, pedidoId: uuid, eventoId: z.string().regex(/^[A-Za-z0-9._~:-]+$/),
});
const observacao = { eventoId: true, criadoNoIfoodEm: true, codigoCompleto: true } as const;

export class ErroPedidoVendaIfood extends Error {
  constructor(public readonly codigo: 'ALVO' | 'CONFLITO', mensagem: string) {
    super(mensagem);
    this.name = 'ErroPedidoVendaIfood';
  }
}

type Resultado = { situacao: 'criado' | 'atualizado' | 'reentregue' | 'anterior'; pedidoId: string; revisao: number };
type RegistroDoWorker = {
  conferir: (tx: ClienteDoParceiro) => Promise<void>;
  concluir: (tx: ClienteDoParceiro, resultado: Resultado) => Promise<void>;
};

/** Compara a mesma projeção na importação e antes de comandar. A logística fica fora do hash legado. */
export function projetarPedidoVendaIfood(pedido: ReturnType<typeof conferirDetalhePedidoIfood>) {
  const cabecalho = {
    numeroExibicao: pedido.displayId ?? null, canal: pedido.salesChannel ?? null,
    modalidade: pedido.orderType, criadoNoIfoodEm: new Date(pedido.createdAt),
  };
  const itens = pedido.items.map(item => ({
    uniqueId: item.uniqueId, produtoExternoId: item.id, indice: item.index, nome: item.name,
    quantidade: item.quantity, unidade: item.unit ?? null,
    complementos: (item.options ?? []).map(o => ({
      nome: o.name, quantidade: o.quantity, grupo: o.groupName ?? null,
      personalizacoes: (o.customizations ?? []).map(c => ({ nome: c.name, quantidade: c.quantity })),
    })),
  })).sort((a, b) => a.uniqueId.localeCompare(b.uniqueId));
  const detalheSha256 = createHash('sha256').update(JSON.stringify([cabecalho, itens])).digest('hex');
  return { cabecalho, itens, detalheSha256 };
}

/** Hidrata só uma origem recebida pela inbox. O worker obtém o detalhe antes desta transação curta. */
export async function gravarPedidoVendaIfood(cliente: ClienteDoParceiro, entrada: unknown, detalhe: unknown,
  acompanhamento?: RegistroDoWorker): Promise<Resultado> {
  const escopo = alvoSchema.safeParse(entrada);
  if (!escopo.success || cliente.somenteLeitura || !clienteComTransacaoPropria(cliente)) {
    throw new ErroPedidoVendaIfood('ALVO', 'Origem do pedido ou contexto de escrita inválido.');
  }
  const { lojaId, conexaoId, appId, ambiente, merchantId, pedidoId: pedidoExternoId, eventoId } = escopo.data;
  const pedido = conferirDetalhePedidoIfood({ orderId: pedidoExternoId, merchantId, ambiente }, detalhe);
  const { cabecalho, itens, detalheSha256 } = projetarPedidoVendaIfood(pedido);
  const orderTiming = pedido.orderTiming, deliveredBy = pedido.delivery?.deliveredBy ?? null;
  const origem = { parceiroId: cliente.parceiroId, ambiente, merchantId, pedidoExternoId };

  return cliente.transacao(async tx => {
    const chave = JSON.stringify(['pedido-venda', origem]);
    await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave}, 0))::text AS trava`;
    await acompanhamento?.conferir(tx);
    const conexao = await tx.integracaoConexao.findFirst({ where: {
      id: conexaoId, lojaId, provedor: 'IFOOD', ambiente, idExterno: merchantId, estado: 'ATIVA', loja: { ativa: true },
    }, select: { id: true } });
    const evento = await tx.integracaoEventoIfood.findFirst({
      where: { lojaId, ambiente, merchantId, eventoId, pedidoId: pedidoExternoId, acks: { some: { appId } },
        codigoCompleto: { in: [...ESTADOS_OPERACIONAIS_IFOOD] }, OR: [{ categoria: null }, { categoria: 'FOOD' }] },
      select: { ...observacao, id: true },
    });
    if (!conexao || !evento) throw new ErroPedidoVendaIfood('ALVO', 'A origem ativa e o recebimento desse evento pelo app precisam estar confirmados.');

    const anterior = await tx.pedidoVenda.findUnique({
      where: { parceiroId_ambiente_merchantId_pedidoExternoId: origem },
      select: { id: true, lojaId: true, detalheSha256: true, revisao: true, criadoNoIfoodEm: true,
        orderTiming: true, deliveredBy: true,
        recebimento: { select: { evento: { select: observacao } } } },
    });
    const mudouDetalhe = anterior?.detalheSha256 !== detalheSha256;
    const mudouLogistica = anterior?.orderTiming != null &&
      (anterior.orderTiming !== orderTiming || anterior.deliveredBy !== deliveredBy);
    if (anterior) {
      if (anterior.lojaId !== lojaId || anterior.criadoNoIfoodEm.getTime() !== cabecalho.criadoNoIfoodEm.getTime()) {
        throw new ErroPedidoVendaIfood('CONFLITO', 'A identidade do pedido diverge do registro existente.');
      }
      const ordem = compararObservacoesIfood(evento, anterior.recebimento.evento);
      if (ordem === 'conflito' || (ordem === 'mesma' && (mudouDetalhe || mudouLogistica))) {
        throw new ErroPedidoVendaIfood('CONFLITO', 'A observação do pedido exige reconciliação com a origem.');
      }
      if (ordem === 'mesma' || ordem === 'anterior') {
        const resultado: Resultado = { situacao: ordem === 'mesma' ? 'reentregue' : 'anterior', pedidoId: anterior.id, revisao: anterior.revisao };
        await acompanhamento?.concluir(tx, resultado);
        return resultado;
      }
    }
    const atualizacao = {
      conexaoId, eventoInternoId: evento.id, appId, estado: evento.codigoCompleto, estadoEm: new Date(evento.criadoNoIfoodEm),
      numeroExibicao: cabecalho.numeroExibicao, canal: cabecalho.canal, modalidade: cabecalho.modalidade, detalheSha256,
      orderTiming, deliveredBy,
    };
    const select = { id: true, revisao: true } as const;
    const registro = anterior
      ? await tx.pedidoVenda.update({ where: { id: anterior.id }, data: { ...atualizacao, revisao: anterior.revisao + Number(mudouDetalhe || mudouLogistica) }, select })
      : await tx.pedidoVenda.create({ data: { ...origem, lojaId, ...atualizacao, criadoNoIfoodEm: cabecalho.criadoNoIfoodEm, revisao: 1 }, select });
    if (mudouDetalhe) {
      const pai = { parceiroId: tx.parceiroId, pedidoId: registro.id };
      // Chave primária estável por linha. A troca do conjunto ocorre inteira na transação do pedido.
      if (anterior) await tx.pedidoVendaItem.deleteMany({ where: pai });
      if (itens.length) await tx.pedidoVendaItem.createMany({ data: itens.map(item => ({ ...pai, ...item })) });
    }
    const resultado: Resultado = { situacao: anterior ? 'atualizado' : 'criado', pedidoId: registro.id, revisao: registro.revisao };
    await acompanhamento?.concluir(tx, resultado);
    return resultado;
  });
}
