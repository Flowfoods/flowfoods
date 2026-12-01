import type { Prisma } from '@prisma/client';
import { mesmaOrigemOferta, origensDeOfertasFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import { conferirItensDaOferta } from './conferencia-oferta-itens';
import { moduloLiberado } from './liberacao';
import { pode, type Alcance } from './permissoes';
import type { ClienteDoParceiro } from './tenant';

const LIMITE_RECENTES = 30;
const cabecalho = { id: true, numeroExibicao: true, pedidoExternoId: true, criadoNoIfoodEm: true } as const;
type Cabecalho = Prisma.PedidoVendaGetPayload<{ select: typeof cabecalho }>;

function resumoPedido(p: Cabecalho) {
  return { id: p.id, numero: p.numeroExibicao ?? p.pedidoExternoId.slice(-8), criadoEm: p.criadoNoIfoodEm };
}

type Pedido = ReturnType<typeof resumoPedido>;
export type ConferenciaOfertaPedido = {
  origem: string;
  observadoEm: Date;
  revisaoOferta: number;
  pedidos: Pedido[];
  pedidoIndisponivel: boolean;
  comparacao: (Pedido & { revisaoPedido: number } & ReturnType<typeof conferirItensDaOferta>) | null;
};

/** Lê apenas a oferta salva e pedidos FOOD já importados da mesma origem TEST. */
export async function lerConferenciaOfertaPedido(
  cliente: ClienteDoParceiro, alcance: Alcance, lojaId: string, ofertaId: string, pedidoId?: string,
): Promise<ConferenciaOfertaPedido | null> {
  if (!lojaId || !ofertaId || !pode(alcance, 'fichas.ver', { lojaId }) || !pode(alcance, 'kds.ver', { lojaId })) return null;
  return await cliente.transacao(async tx => {
    if (!await moduloLiberado(tx, 'pedidos-na-cozinha')) return null;
    const oferta = await tx.ofertaCatalogFicha.findFirst({
      where: { lojaId, id: ofertaId, ambiente: 'TEST' },
      select: { lojaId: true, conexaoId: true, appId: true, merchantId: true, marcaId: true, itemId: true,
        itemContextoId: true, produtoPrincipalIfoodId: true, observadoEm: true, revisaoOferta: true },
    });
    if (!oferta) return null;
    const origem = (await origensDeOfertasFicha(tx, lojaId)).find(o => mesmaOrigemOferta(o, oferta));
    if (!origem) return null;
    // O importador valida FOOD no detalhe, mesmo quando o evento omite a categoria.
    const filtro: Prisma.PedidoVendaWhereInput = {
      parceiroId: tx.parceiroId, lojaId, ambiente: 'TEST', conexaoId: origem.conexaoId, appId: origem.appId,
      merchantId: origem.merchantId, recebimento: { evento: { OR: [{ categoria: 'FOOD' }, { categoria: null }] } },
    };
    const recentes = await tx.pedidoVenda.findMany({ where: filtro, select: cabecalho,
      orderBy: [{ criadoNoIfoodEm: 'desc' }, { id: 'desc' }], take: LIMITE_RECENTES });
    const pedidos = recentes.map(resumoPedido);
    const base = { origem: origem.origem, observadoEm: oferta.observadoEm, revisaoOferta: oferta.revisaoOferta, pedidos };
    if (pedidoId === undefined) return { ...base, pedidoIndisponivel: false, comparacao: null };
    const detalhe = pedidoId && pedidoId.length <= 128 ? await tx.pedidoVenda.findFirst({
      where: { ...filtro, id: pedidoId },
      select: { ...cabecalho, revisao: true, itens: { select: { produtoExternoId: true } } },
    }) : null;
    if (!detalhe) return { ...base, pedidoIndisponivel: true, comparacao: null };
    const selecionado = resumoPedido(detalhe);
    if (!pedidos.some(p => p.id === selecionado.id)) pedidos.push(selecionado);
    return { ...base, pedidoIndisponivel: false, comparacao: {
      ...selecionado, revisaoPedido: detalhe.revisao, ...conferirItensDaOferta(detalhe.itens, oferta),
    } };
  }, { repetivel: true, relatorio: {} });
}
