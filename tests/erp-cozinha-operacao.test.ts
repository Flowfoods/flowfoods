import { createElement, type ComponentProps, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmacaoDeCancelamento, OperacaoDoPedido } from '@/app/rodolfo/(painel)/erp/[slug]/pedidos-na-cozinha/operacao-do-pedido';
import CozinhaNoBarney from '@/app/rodolfo/(painel)/erp/[slug]/pedidos-na-cozinha/page';
import type { OperacaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const servico = vi.hoisted(() => ({
  exigirParceiro: vi.fn(), exigirPermissao: vi.fn(), lerFilaDaCozinha: vi.fn(), moduloLiberado: vi.fn(),
  lerOperacaoCozinhaTest: vi.fn(), solicitarComandoCozinhaTest: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', () => servico);
vi.mock('@/lib/erp/cozinha-pedidos', () => servico);
vi.mock('@/lib/erp/liberacao', () => servico);
vi.mock('@/lib/integracoes/core/comando-cozinha-test', () => servico);

const agora = new Date('2026-12-17T16:03:10Z');
const operacao: OperacaoCozinhaTest = {
  estado: 'PLACED', revisao: 1, acoes: ['CONFIRMAR'], comandos: [], agora, prazoConfirmacao: new Date('2026-12-17T16:08:00Z'),
  acompanharAte: null, aviso: null,
};
const motivo = { codigo: '001', descricao: 'Motivo de teste' };
const consulta = {
  id: 'privado-consulta', expiraEm: new Date('2026-12-17T16:05:10Z'),
  motivos: [motivo, { codigo: '002', descricao: 'Outra opção' }],
};
const comConsulta: OperacaoCozinhaTest = {
  ...operacao, cancelamento: { podeConsultar: false, consulta, mensagem: null },
  comandos: [{ acao: 'MOTIVOS', situacao: 'CONSULTADO', solicitadoEm: agora, mensagem: 'Lista obtida.' }],
};
const antesDaConsulta: OperacaoCozinhaTest = { ...operacao, cancelamento: { podeConsultar: true, mensagem: null } };

function tela(estado: string, dados: OperacaoCozinhaTest | null, conflito = false) {
  const solicitar = vi.fn();
  const consultarMotivosAction = vi.fn();
  const cancelarAction = vi.fn();
  const html = renderToStaticMarkup(createElement(OperacaoDoPedido, {
    estado, conflito, recente: true, numero: '8512', loja: 'Loja de teste', operacao: dados && { ...dados, estado }, solicitar,
    limiteAcompanhamento: new Date('2026-12-17T17:00:00Z'),
    consultarMotivosAction, cancelarAction,
  }));
  expect(solicitar).not.toHaveBeenCalled();
  expect(consultarMotivosAction).not.toHaveBeenCalled();
  expect(cancelarAction).not.toHaveBeenCalled();
  return html;
}

describe('Pedido no Barney · iFood TEST', () => {
  it('separa a consulta do envio e exige escolha manual sem afetar o prazo de aceite', () => {
    const antes = tela('PLACED', antesDaConsulta);
    expect(antes).toContain('Consultar motivos de cancelamento');
    expect(antes).toContain('A consulta ao iFood não cancela o pedido.');
    expect(antes).not.toMatch(/<select|Solicitar cancelamento/);
    const depois = tela('PLACED', comConsulta);
    expect(depois).toContain('Consulta concluída');
    expect(depois).toContain('Restam 4:50');
    expect(depois).toContain('Aceitar pedido');
    expect(depois).toContain('13:05:10');
    expect(depois).toContain('001 · Motivo de teste');
    expect(depois).toContain('002 · Outra opção');
    expect(depois).toMatch(/<option value="" selected="">Escolha o motivo/);
    expect(depois).toMatch(/<button[^>]*disabled=""[^>]*>Solicitar cancelamento<\/button>/);
    expect(depois).not.toMatch(/privado-|Cancelamento confirmado/);
  });

  it('explica o efeito e exige ciência explícita do pedido e do motivo', () => {
    const marcar = vi.fn();
    const html = renderToStaticMarkup(createElement(ConfirmacaoDeCancelamento, {
      numero: '8512', motivo, marcar, ciente: false, limiteAcompanhamento: new Date('2026-12-17T17:00:00Z'),
    }));
    expect(html).toContain('todo o pedido de teste');
    expect(html).toContain('Aguarde o evento oficial');
    expect(html).toContain('001 · Motivo de teste');
    expect(html).toContain('pedido TEST 8512 pelo motivo 001');
    expect(html).toMatch(/<label[^>]*>[\s\S]*único receptor desta loja TEST até 17\/12\/2026, 14:00:00 \(Brasília\)[\s\S]*até 60 minutos desde a criação do pedido[\s\S]*<\/label>/);
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain('checked=');
    expect(marcar).not.toHaveBeenCalled();
  });

  it('trata o vencimento, a falta de motivos e a espera pela próxima consulta', () => {
    const vencida = tela('CONFIRMED', { ...comConsulta, agora: consulta.expiraEm });
    expect(vencida).toContain('A lista de motivos venceu');
    expect(vencida).not.toMatch(/<select|Solicitar cancelamento/);
    const espera = tela('PLACED', { ...operacao, cancelamento: { podeConsultar: false, mensagem: 'Aguarde 30 segundos.' } });
    expect(espera).toContain('Aguarde 30 segundos.');
    expect(espera).not.toMatch(/<select|Consultar motivos de cancelamento|Solicitar cancelamento/);
  });

  it.each(['DISPATCHED', 'PREPARATION_STARTED', 'CANCELLED', 'CONCLUDED'])('não permite cancelar no estado %s', estado => {
    expect(tela(estado, antesDaConsulta)).not.toContain('Consultar motivos de cancelamento');
    expect(tela(estado, comConsulta)).not.toMatch(/<select|Solicitar cancelamento/);
  });

  it.each([
    ['MOTIVOS', 'PENDENTE'], ['MOTIVOS', 'ENVIANDO'], ['CANCELAR', 'PENDENTE'], ['CANCELAR', 'ENVIANDO'],
    ['CANCELAR', 'ACEITO'], ['CANCELAR', 'INCERTO'],
  ] as const)('suspende os controles com %s em %s', (acao, situacao) => {
    const html = tela('PLACED', { ...comConsulta, comandos: [{
      acao, situacao, solicitadoEm: agora, mensagem: 'Aguarde.', motivoCancelamento: acao === 'CANCELAR' ? motivo : undefined,
    }] });
    expect(html).not.toMatch(/<select|Aceitar pedido|Cancelamento confirmado|<button[^>]*>Solicitar cancelamento/);
    expect(html).toContain('Aguarde.');
    if (acao === 'MOTIVOS') expect(html).toContain('Restam 4:50');
    else expect(html).toContain('001 · Motivo de teste');
  });

  it('reserva o resultado ao evento, mesmo se o pedido for concluído depois de solicitar cancelamento', () => {
    const html = tela('CONCLUDED', { ...operacao, comandos: [{
      acao: 'CANCELAR', situacao: 'ENCERRADO', solicitadoEm: agora, mensagem: 'Pedido encerrado.', motivoCancelamento: motivo,
    }] });
    expect(html).toContain('Conclusão confirmada pelo iFood.');
    expect(html).toContain('Pedido encerrado');
    expect(html).not.toMatch(/Cancelamento confirmado|Evento confirmado/);
  });

  it('uma falha de cancelamento não encerra o pedido nem libera outra solicitação', async () => {
    const falha: OperacaoCozinhaTest = { ...comConsulta, acoes: [], comandos: [{
      acao: 'CANCELAR', situacao: 'FALHA_CANCELAMENTO', solicitadoEm: agora,
      mensagem: 'O iFood informou uma falha. Não repita o envio.', motivoCancelamento: motivo,
    }] };
    const html = tela('CONFIRMED', falha);
    expect(html).toContain('Falha no cancelamento');
    expect(html).toContain('Não repita o envio.');
    expect(html).not.toMatch(/Cancelamento confirmado|Pedido encerrado|<select|<button[^>]*>Solicitar cancelamento/);
    expect(tela('CONFIRMED', { ...antesDaConsulta, comandos: falha.comandos })).not.toContain('Consultar motivos de cancelamento');
  });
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

  it('distingue tentativas da última janela de eventos do desfecho do pedido', () => {
    const html = tela('DISPATCHED', { ...operacao, acoes: [], aviso: 'O período de acompanhamento deste teste terminou.',
      ultimaJanela: { solicitadoEm: agora, estado: 'FALHA', tentativas: 2, rodadasConfirmadas: 1 } });
    expect(html).toContain('Última janela automática');
    expect(html).toContain('17/12/2026, 13:03:10');
    expect(html).toContain('Falha registrada');
    expect(html).toContain('1 de 2 tentativas com confirmação');
    expect(html).toContain('O período de acompanhamento deste teste terminou.');
    expect(html).not.toMatch(/Conclusão confirmada|Cancelamento confirmado|HTTP|ACK|Despachar pedido/);
    expect(tela('PLACED', operacao)).not.toContain('Última janela automática');
  });

  it('separa a confirmação de uma rodada da loja da conclusão de um pedido', () => {
    const html = tela('DISPATCHED', { ...operacao, acoes: [],
      ultimaJanela: { solicitadoEm: agora, estado: 'COM_EVENTOS', tentativas: 1, rodadasConfirmadas: 1 } });
    expect(html).toContain('Encerrada com eventos da loja');
    expect(html).toContain('1 de 1 tentativa com confirmação');
    expect(html).not.toMatch(/Conclusão confirmada|Cancelamento confirmado/);
  });

  it('reserva a conclusão e o cancelamento para o evento correspondente', () => {
    expect(tela('CONCLUDED', operacao)).toContain('Conclusão confirmada pelo iFood.');
    expect(tela('CANCELLED', operacao)).toContain('Cancelamento confirmado pelo iFood.');
    expect(tela('CANCELLED', operacao)).not.toContain('Aceitar pedido');
  });
});

const parceiro = { id: 'privado-parceiro', slug: 'teste', nome: 'Teste', homologacaoDeIntegracao: true };
const ctx = {
  parceiro, cliente: { parceiroId: parceiro.id }, alcance: { nivel: 'FLOWFOODS' },
  sessao: { userId: 'privado-operador' }, podeEscrever: true,
};
const loja = { id: 'privado-loja', nome: 'Loja fictícia' };
const detalhe = { id: 'privado-pedido', numero: '8512', estado: 'PLACED', revisao: 1, conflito: false, criadoEm: agora };
const fila = { ok: true, ambiente: 'TEST', loja, detalhe };
const alvo = { lojaId: loja.id, pedidoId: detalhe.id, revisao: 1, estado: 'PLACED' };
type Controle = ReactElement<ComponentProps<typeof OperacaoDoPedido>>;
async function abrir(dados: OperacaoCozinhaTest = comConsulta) {
  servico.lerOperacaoCozinhaTest.mockResolvedValue(dados);
  const pagina = await CozinhaNoBarney({ params: Promise.resolve({ slug: parceiro.slug }), searchParams: Promise.resolve({}) });
  return pagina.props.controlesTest as Controle;
}

describe('Ações da página de cozinha N1', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    servico.exigirParceiro.mockResolvedValue(ctx);
    servico.moduloLiberado.mockResolvedValue(true);
    servico.lerFilaDaCozinha.mockResolvedValue(fila);
    servico.solicitarComandoCozinhaTest.mockResolvedValue({ ok: true, mensagem: 'Solicitação registrada.' });
  });

  it.each([
    ['PLACED', null, '2026-12-17T17:03:10Z'],
    ['CONFIRMED', new Date('2026-12-17T17:00:00Z'), '2026-12-17T17:00:00Z'],
  ] as const)('informa o limite do receptor único ao cancelar em %s, sem reiniciar o prazo', async (estado, acompanharAte, fim) => {
    servico.lerFilaDaCozinha.mockResolvedValue({ ...fila, detalhe: { ...detalhe, estado } });
    const { props } = await abrir({ ...comConsulta, estado, acompanharAte });
    expect(props.cancelarAction).toBeDefined();
    expect(props.limiteAcompanhamento).toEqual(new Date(fim));
  });

  it('consulta motivos para uma única revisão sem permitir cancelamento antes do retorno', async () => {
    const { props } = await abrir(antesDaConsulta);
    expect(props.cancelarAction).toBeUndefined();
    expect(servico.solicitarComandoCozinhaTest).not.toHaveBeenCalled();
    expect((await props.consultarMotivosAction!()).ok).toBe(true);
    expect(servico.solicitarComandoCozinhaTest).toHaveBeenCalledExactlyOnceWith(ctx, { ...alvo, acao: 'MOTIVOS' });
    expect(servico.exigirPermissao).toHaveBeenCalledWith(ctx, 'kds.ver', { lojaId: loja.id });
    expect(servico.exigirPermissao).toHaveBeenCalledWith(ctx, 'integracao.ver', { lojaId: loja.id });
  });

  it('só envia o código escolhido na lista desta consulta e confirmado pelo operador', async () => {
    const { props } = await abrir();
    expect(props.consultarMotivosAction).toBeUndefined();
    expect(JSON.stringify(props)).not.toContain('privado-');
    const enviar = props.cancelarAction!;
    for (const codigo of ['1', '001 ', '003', 'Motivo de teste', '']) {
      expect((await enviar(codigo, true)).ok).toBe(false);
    }
    expect((await enviar('001', false as true)).ok).toBe(false);
    expect((await enviar('001', 'true' as unknown as true)).ok).toBe(false);
    expect((await props.solicitar('CANCELAR' as never)).ok).toBe(false);
    expect((await props.solicitar('MOTIVOS' as never)).ok).toBe(false);
    expect(servico.solicitarComandoCozinhaTest).not.toHaveBeenCalled();
    expect((await enviar('002', true)).ok).toBe(true);
    expect(servico.solicitarComandoCozinhaTest).toHaveBeenCalledExactlyOnceWith(ctx, {
      ...alvo, acao: 'CANCELAR', cancelamento: { consultaId: consulta.id, codigo: '002', confirmado: true },
    });
  });

  it('mantém a escolha na atualização de horário, mas não em outra consulta ou revisão', async () => {
    const original = await abrir();
    expect((await abrir({ ...comConsulta, agora: new Date(agora.getTime() + 5000) })).key).toBe(original.key);
    const outra = { ...consulta, id: 'privado-nova' };
    expect((await abrir({ ...comConsulta, cancelamento: { podeConsultar: false, mensagem: null, consulta: outra } })).key)
      .not.toBe(original.key);
    expect((await abrir({ ...comConsulta, agora: consulta.expiraEm })).props.cancelarAction).toBeUndefined();
    expect((await abrir({ ...comConsulta, revisao: 2 })).props.cancelarAction).toBeUndefined();
    servico.lerFilaDaCozinha.mockResolvedValue({ ...fila, detalhe: { ...detalhe, conflito: true } });
    expect((await abrir()).props.cancelarAction).toBeUndefined();
    expect(servico.solicitarComandoCozinhaTest).not.toHaveBeenCalled();
  });

  it('não oferece ações em produção, em nível de parceiro ou sem homologação de teste', async () => {
    servico.lerFilaDaCozinha.mockResolvedValue({ ...fila, ambiente: 'PRODUCAO' });
    expect(await abrir()).toBeNull();
    servico.lerFilaDaCozinha.mockResolvedValue(fila);
    for (const mudanca of [{ alcance: { nivel: 'REDE' } }, { parceiro: { ...parceiro, homologacaoDeIntegracao: false } }]) {
      servico.exigirParceiro.mockResolvedValue({ ...ctx, ...mudanca });
      expect(await abrir()).toBeNull();
    }
    expect(servico.lerOperacaoCozinhaTest).not.toHaveBeenCalled();
  });

  it('revalida identidade, parceria, liberação e escrita a cada envio, inclusive antes da consulta', async () => {
    const { consultarMotivosAction } = (await abrir(antesDaConsulta)).props;
    const { cancelarAction, solicitar } = (await abrir()).props;
    for (const mudanca of [
      { sessao: { userId: 'outro' } }, { parceiro: { ...parceiro, id: 'outro' } },
      { cliente: { parceiroId: 'outro' } }, { podeEscrever: false }, { alcance: { nivel: 'LOJA' } },
      { parceiro: { ...parceiro, homologacaoDeIntegracao: false } },
    ]) {
      servico.exigirParceiro.mockResolvedValue({ ...ctx, ...mudanca });
      expect((await consultarMotivosAction!()).ok).toBe(false);
      expect((await cancelarAction!('001', true)).ok).toBe(false);
      expect((await solicitar('CONFIRMAR')).ok).toBe(false);
    }
    servico.exigirParceiro.mockResolvedValue(ctx);
    servico.moduloLiberado.mockResolvedValue(false);
    expect((await cancelarAction!('001', true)).ok).toBe(false);
    expect(servico.solicitarComandoCozinhaTest).not.toHaveBeenCalled();
    servico.moduloLiberado.mockResolvedValue(true);
    expect((await solicitar('CONFIRMAR')).ok).toBe(true);
    expect(servico.solicitarComandoCozinhaTest).toHaveBeenCalledExactlyOnceWith(ctx, { ...alvo, acao: 'CONFIRMAR' });
  });
});
