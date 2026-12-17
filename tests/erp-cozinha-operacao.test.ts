import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OperacaoDoPedido } from '@/app/rodolfo/(painel)/erp/[slug]/pedidos-na-cozinha/operacao-do-pedido';
import type { OperacaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const agora = new Date('2026-12-17T16:03:10Z');
const operacao: OperacaoCozinhaTest = {
  estado: 'PLACED', revisao: 1, acoes: ['CONFIRMAR'], comandos: [], agora, prazoConfirmacao: new Date('2026-12-17T16:08:00Z'),
  acompanharAte: null, aviso: null,
};

function tela(estado: string, dados: OperacaoCozinhaTest | null, conflito = false) {
  const solicitar = vi.fn();
  const html = renderToStaticMarkup(createElement(OperacaoDoPedido, {
    estado, conflito, recente: true, numero: '8512', loja: 'Loja de teste', operacao: dados && { ...dados, estado }, solicitar,
  }));
  expect(solicitar).not.toHaveBeenCalled();
  return html;
}

describe('Pedido no Barney · iFood TEST', () => {
  it('exibe o prazo do servidor em São Paulo e retira o aceite no instante limite', () => {
    const disponivel = tela('PLACED', operacao);
    expect(disponivel).toContain('Aceite até 13:08:00');
    expect(disponivel).toContain('Restam 4:50');
    expect(disponivel).toContain('Aceitar pedido');
    const expirado = tela('PLACED', { ...operacao, agora: operacao.prazoConfirmacao });
    expect(expirado).toContain('Prazo de aceite encerrado.');
    expect(expirado).not.toContain('Aceitar pedido');
  });

  it('preserva a leitura quando faltam dados da origem ou há conflito', () => {
    expect(tela('PLACED', null)).toContain('Somente consulta');
    expect(tela('PLACED', null)).toContain('Atualização a cada 5 s');
    expect(tela('PLACED', operacao, true)).not.toContain('Aceitar pedido');
    expect(tela('CONCLUDED', operacao, true)).not.toContain('Conclusão confirmada');
  });

  it.each([
    ['PENDENTE', 'Na fila'], ['ACEITO', 'Aguardando evento'], ['INCERTO', 'A conferir'], ['RECUSADO', 'Recusado'],
    ['BLOQUEADO', 'Bloqueado'], ['CONFIRMADO', 'Evento confirmado'],
  ] as const)('distingue o despacho %s da conclusão do pedido', (situacao, texto) => {
    const html = tela('READY_TO_PICKUP', { ...operacao, acoes: [],
      comandos: [{ acao: 'DESPACHAR', situacao, solicitadoEm: agora, mensagem: 'Mensagem do servidor' }],
    });
    expect(html).toContain(texto);
    expect(html).toContain('Mensagem do servidor');
    expect(html).not.toContain('Conclusão confirmada');
  });

  it('reserva a conclusão e o cancelamento para o evento correspondente', () => {
    expect(tela('CONCLUDED', operacao)).toContain('Conclusão confirmada pelo iFood.');
    expect(tela('CANCELLED', operacao)).toContain('Cancelamento confirmado pelo iFood.');
    expect(tela('CANCELLED', operacao)).not.toContain('Aceitar pedido');
  });
});
