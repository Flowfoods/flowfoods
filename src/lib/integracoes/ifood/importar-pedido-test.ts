import { z } from 'zod';
import { integracaoIfoodAtiva } from '../core/cofre';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';

export interface AlvoPedidoTest {
  appId: string;
  ambiente: 'TEST';
  merchantId: string;
  lojaId: string;
  conexaoId: string;
  eventoId: string;
  pedidoId: string;
}

export type RecebimentoParaOrders =
  | { situacao: 'consultar'; alvo: AlvoPedidoTest }
  | { situacao: 'ja-processado'; revisao: number }
  | { situacao: 'indisponivel' | 'fora-da-janela' };

interface Dependencias extends DependenciasMerchantTest {
  comPosse: <T>(executar: (confirmar: () => Promise<boolean>) => Promise<T>) => Promise<T | null>;
  resolver: (parceiroId: string, recebimentoId: string) => Promise<RecebimentoParaOrders>;
  gravar: (parceiroId: string, alvo: AlvoPedidoTest, detalhe: unknown) => Promise<{ situacao: string; revisao: number }>;
}

const idInterno = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const argumentos = z.strictObject({ '--parceiro': idInterno, '--recebimento': idInterno });

/** Um recebimento da inbox determina o app, a loja e o pedido. O operador não fornece UUIDs para o GET. */
export async function importarPedidoTest(args: readonly string[], d: Dependencias) {
  const entrada = args.length === 4 && argumentos.safeParse({ [args[0]]: args[1], [args[2]]: args[3] });
  if (!entrada || !entrada.success) return { codigo: 2, motivo: 'argumentos-invalidos' };
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) {
    return { codigo: 2, motivo: 'worker-inativo' };
  }
  const { '--parceiro': parceiroId, '--recebimento': recebimentoId } = entrada.data;
  const resultado = await d.comPosse(confirmar => importarRecebimento(parceiroId, recebimentoId, confirmar, d));
  return resultado ?? { codigo: 2, motivo: 'importacao-em-andamento' };
}

async function importarRecebimento(parceiroId: string, recebimentoId: string, confirmar: () => Promise<boolean>, d: Dependencias) {
  const recebimento = await d.resolver(parceiroId, recebimentoId);
  if (recebimento.situacao === 'ja-processado') return { codigo: 0, ...recebimento };
  if (recebimento.situacao !== 'consultar') return { codigo: 2, motivo: recebimento.situacao };
  const { alvo } = recebimento;
  if (!z.guid().safeParse(alvo.pedidoId).success) return { codigo: 2, motivo: 'origem-invalida' };
  const acesso = await confirmarMerchantTest(alvo, { ...d, transporte: async pedido => {
    if (!await confirmar()) throw new Error('A execução perdeu a posse da importação TEST.');
    return d.transporte(pedido);
  } });
  if (acesso.falha) return acesso.falha;
  const detalhe = await acesso.cliente.chamar({ metodo: 'GET', familia: 'orders', caminho: `/order/v1.0/orders/${alvo.pedidoId}` });
  if (!detalhe.ok || detalhe.status !== 200) return { codigo: 1, motivo: 'consulta-orders', http: detalhe.status };
  if (!await confirmar()) return { codigo: 1, motivo: 'posse-interrompida' };
  const { situacao, revisao } = await d.gravar(parceiroId, alvo, detalhe.dados);
  return { codigo: 0, situacao, revisao };
}
