import type { ComandoCozinhaTest } from '@prisma/client';
import { z } from 'zod';
import { esquemaMotivosCancelamentoTest, type MotivoCancelamentoTest } from '../ifood/cozinha-regras-test';

export type CancelamentoCozinhaTest = {
  podeConsultar: boolean;
  consulta?: { id: string; expiraEm: Date; motivos: MotivoCancelamentoTest[] };
  mensagem: string | null;
};

const escolha = z.strictObject({
  consultaId: z.string().min(1).max(128), codigo: z.string().min(1).max(12), confirmado: z.literal(true),
});

/** O texto vem sempre da lista oficial que o operador viu. */
export function conferirEscolhaCancelamentoTest(cancelamento: CancelamentoCozinhaTest | undefined, entrada: unknown) {
  const consulta = cancelamento?.consulta;
  const pedido = escolha.safeParse(entrada);
  if (!consulta || !pedido.success || pedido.data.consultaId !== consulta.id) return null;
  const selecionado = consulta.motivos.find(m => m.codigo === pedido.data.codigo);
  return selecionado ? { selecionado, consultaId: consulta.id, expiraEm: consulta.expiraEm } : null;
}

type Recibo = Pick<ComandoCozinhaTest, 'acao' | 'id' | 'usuarioId' | 'situacao' | 'concluidoEm' |
  'motivosCancelamento' | 'estadoObservado' | 'revisao' | 'detalheSha256'>;

/** A última ação do pedido marca a revisão. Uma tentativa de uso, mesmo
 * recusada, invalida a consulta para qualquer novo envio. */
export function opcoesCancelamentoTest(
  ultimo: Recibo | undefined, pedido: { revisao: number; detalheSha256: string }, estado: string,
  operador: string, agora: Date, limite: Date,
): CancelamentoCozinhaTest {
  const livre = { podeConsultar: true, mensagem: null };
  if (!ultimo || ultimo.acao !== 'MOTIVOS' || !ultimo.concluidoEm) return livre;
  const instante = ultimo.concluidoEm.getTime();
  const expiraEm = new Date(Math.min(instante + 120_000, limite.getTime()));
  if (agora < ultimo.concluidoEm || agora >= expiraEm) return livre;
  if (ultimo.situacao === 'CONSULTADO' && ultimo.usuarioId === operador &&
      ultimo.estadoObservado === estado && ultimo.revisao === pedido.revisao &&
      ultimo.detalheSha256 === pedido.detalheSha256) {
    const lista = esquemaMotivosCancelamentoTest.safeParse(ultimo.motivosCancelamento);
    if (lista.success && lista.data.length) {
      return { podeConsultar: false, consulta: { id: ultimo.id, motivos: lista.data, expiraEm }, mensagem: null };
    }
  }
  if (agora.getTime() >= instante + 30_000) return livre;
  return { podeConsultar: false, mensagem: 'Aguarde 30 segundos desde a última consulta para buscar os motivos novamente.' };
}
