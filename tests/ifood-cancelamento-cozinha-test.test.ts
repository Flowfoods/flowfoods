import { describe, expect, it } from 'vitest';
import { conferirEscolhaCancelamentoTest, opcoesCancelamentoTest } from '@/lib/integracoes/core/cancelamento-cozinha-test';
import { esquemaMotivosCancelamentoTest, podeConsultarCancelamentoTest } from '@/lib/integracoes/ifood/cozinha-regras-test';

const data = (segundos: number) => new Date(Date.UTC(2026, 11, 29, 10, 0, segundos));
const base = { criadoNoIfoodEm: data(0), modalidade: 'DELIVERY', orderTiming: 'IMMEDIATE',
  deliveredBy: 'MERCHANT', estado: 'PLACED', revisao: 1, detalheSha256: 'a'.repeat(64) };
const motivo = { codigo: '501', descricao: 'Motivo de homologação' };
const recibo = { id: 'consulta', acao: 'MOTIVOS', usuarioId: 'operador', estadoObservado: base.estado,
  revisao: 1, detalheSha256: base.detalheSha256, concluidoEm: data(120), situacao: 'CONSULTADO',
  motivosCancelamento: [motivo] };
const selecao = { consultaId: recibo.id, codigo: motivo.codigo, confirmado: true };
const opcoes = (s: number, mudancas?: Partial<typeof recibo>, fim = 480) =>
  opcoesCancelamentoTest({ ...recibo, ...mudancas }, base, base.estado, 'operador', data(s), data(fim));

describe('cancelamento manual de entrega imediata TEST', () => {
  it('admite somente o início da entrega e respeita os prazos desde a criação', () => {
    expect(podeConsultarCancelamentoTest(base, data(479))).toBe(true);
    expect(podeConsultarCancelamentoTest(base, data(480))).toBe(false);
    expect(podeConsultarCancelamentoTest({ ...base, estado: 'CONFIRMED', deliveredBy: 'IFOOD' }, data(3599))).toBe(true);
    expect(podeConsultarCancelamentoTest({ ...base, estado: 'CONFIRMED' }, data(3600))).toBe(false);
    for (const alteracao of [{ orderTiming: 'SCHEDULED' }, { modalidade: 'TAKEOUT' }, { deliveredBy: null },
      ...['PREPARATION_STARTED', 'READY_TO_PICKUP', 'DISPATCHED', 'CANCELLED', 'CONCLUDED'].map(estado => ({ estado }))]) {
      expect(podeConsultarCancelamentoTest({ ...base, ...alteracao }, data(60))).toBe(false);
    }
  });

  it('exige decisão explícita, código e identidade da consulta. A descrição sempre vem do recibo', () => {
    const vigente = opcoes(121);
    expect(vigente.podeConsultar).toBe(false);
    expect(conferirEscolhaCancelamentoTest(vigente, selecao)).toEqual({
      selecionado: motivo, consultaId: recibo.id, expiraEm: data(240),
    });
    for (const dados of [undefined, null, {}, { ...selecao, confirmado: false }, { ...selecao, confirmado: 'true' },
      { ...selecao, consultaId: 'outra' }, { ...selecao, codigo: 501 }, { ...selecao, codigo: '502' },
      { ...selecao, descricao: 'Texto inventado' }]) {
      expect(conferirEscolhaCancelamentoTest(vigente, dados)).toBeNull();
    }
    expect(conferirEscolhaCancelamentoTest(undefined, selecao)).toBeNull();
  });

  it('rejeita recibo de outro operador, outra revisão, estado ou detalhe e consulta consumida', () => {
    for (const mudancas of [{ usuarioId: 'vizinho' }, { revisao: 2 }, { estadoObservado: 'CONFIRMED' },
      { detalheSha256: 'b'.repeat(64) }, { situacao: 'RECUSADO' }, { acao: 'CANCELAR' }]) {
      expect(conferirEscolhaCancelamentoTest(opcoes(130, mudancas), selecao)).toBeNull();
    }
  });

  it('expira em dois minutos ou no prazo anterior do pedido, sem aceitar hora futura', () => {
    expect(opcoes(239).consulta?.id).toBe(recibo.id);
    expect(opcoes(240)).toEqual({ podeConsultar: true, mensagem: null });
    expect(opcoes(130, {}, 140).consulta?.expiraEm).toEqual(data(140));
    expect(opcoes(140, {}, 140).consulta).toBeUndefined();
    expect(opcoes(119).consulta).toBeUndefined();
  });

  it('sem motivos utilizáveis, dá intervalo entre leituras e não libera envio', () => {
    for (const motivosCancelamento of [[], [motivo, motivo], [{ codigo: '', descricao: 'Inválido' }]]) {
      expect(opcoes(149, { motivosCancelamento }).podeConsultar).toBe(false);
      expect(opcoes(149, { motivosCancelamento }).consulta).toBeUndefined();
      expect(opcoes(150, { motivosCancelamento }).podeConsultar).toBe(true);
    }
  });

  it('limita e valida a projeção persistível dos motivos', () => {
    for (const lista of [[{ ...motivo, outro: 1 }], [{ ...motivo, codigo: '501x' }],
      [{ ...motivo, descricao: ' Motivo' }], [{ ...motivo, descricao: 'teste\ntexto' }],
      [{ ...motivo, descricao: 'a'.repeat(241) }], [motivo, { ...motivo, descricao: 'Outro' }],
      Array.from({ length: 101 }, (_, i) => ({ ...motivo, codigo: String(100 + i) }))]) {
      expect(esquemaMotivosCancelamentoTest.safeParse(lista).success).toBe(false);
    }
  });
});
