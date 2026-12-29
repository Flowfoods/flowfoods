import { z } from 'zod';

export const ACOES_COZINHA_TEST = ['CONFIRMAR', 'PREPARAR', 'PRONTO', 'DESPACHAR'] as const;
export type AcaoCozinhaTest = typeof ACOES_COZINHA_TEST[number];
export type AcaoDoFluxoTest = AcaoCozinhaTest | 'MOTIVOS' | 'CANCELAR';

export const esquemaMotivosCancelamentoTest = z.array(z.strictObject({
  codigo: z.string().regex(/^[0-9]{1,12}$/),
  descricao: z.string().min(1).max(240).regex(/^[^\p{Cc}]+$/u).refine(t => t.trim() === t),
})).max(100).refine(lista => new Set(lista.map(m => m.codigo)).size === lista.length);
export type MotivoCancelamentoTest = z.infer<typeof esquemaMotivosCancelamentoTest>[number];

const eventos = {
  CONFIRMAR: 'CONFIRMED',
  PREPARAR: 'PREPARATION_STARTED',
  PRONTO: 'READY_TO_PICKUP',
  DESPACHAR: 'DISPATCHED',
} as const;

export function eventoEsperadoCozinhaTest(acao: AcaoCozinhaTest) {
  return eventos[acao];
}

export interface PedidoCozinhaTest {
  estado: string;
  modalidade: string;
  criadoNoIfoodEm: Date;
  orderTiming?: string | null;
  deliveredBy?: string | null;
}

/** Somente a fase inicial de uma entrega imediata de homologação. */
export function podeConsultarCancelamentoTest(p: PedidoCozinhaTest, agora: Date) {
  return (p.estado === 'PLACED' || p.estado === 'CONFIRMED') && acoesCozinhaTest(p, agora).length > 0;
}

/** Ações manuais para o estado observado em Events. Pedidos sem logística conhecida ficam só para leitura. */
export function acoesCozinhaTest(p: PedidoCozinhaTest, agora: Date): AcaoCozinhaTest[] {
  if (p.modalidade !== 'DELIVERY' || p.orderTiming !== 'IMMEDIATE' ||
      (p.deliveredBy !== 'IFOOD' && p.deliveredBy !== 'MERCHANT')) return [];
  const idade = agora.getTime() - p.criadoNoIfoodEm.getTime();
  // O acompanhamento da cozinha TEST termina uma hora após a criação do pedido.
  if (!Number.isFinite(idade) || idade < 0 || idade >= 60 * 60_000) return [];

  switch (p.estado) {
    case 'PLACED': return idade < 8 * 60_000 ? ['CONFIRMAR'] : [];
    // O início de preparo é opcional no fluxo FOOD. O despacho próprio exige o evento de pronto.
    case 'CONFIRMED': return ['PREPARAR', 'PRONTO'];
    case 'PREPARATION_STARTED': return ['PRONTO'];
    case 'READY_TO_PICKUP': return p.deliveredBy === 'MERCHANT' ? ['DESPACHAR'] : [];
    default: return [];
  }
}
