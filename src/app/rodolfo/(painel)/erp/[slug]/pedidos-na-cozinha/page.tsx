import { createHash } from 'node:crypto';
import { TelaPedidosNaCozinha } from '@/components/erp/telas/pedidos-na-cozinha';
import { Painel } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao, type ContextoDoParceiro } from '@/lib/erp/contexto';
import { lerFilaDaCozinha, type FilaDaCozinha } from '@/lib/erp/cozinha-pedidos';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { lerOperacaoCozinhaTest, solicitarComandoCozinhaTest, type AcaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';
import { ACOES_COZINHA_TEST } from '@/lib/integracoes/ifood/cozinha-regras-test';
import { mudarAcessoDaCozinha } from './actions';
import { ConfirmacaoDeAcesso } from './confirmacao-de-acesso';
import { AtualizarCozinha, OperacaoDoPedido } from './operacao-do-pedido';

export const dynamic = 'force-dynamic';

const indisponivel = () => ({ ok: false, mensagem: 'Ação indisponível. Atualize a cozinha e confira o pedido.' });

async function conferirOperador(origem: { slug: string; userId: string; parceiroId: string; lojaId: string }) {
  const atual = await exigirParceiro(origem.slug);
  if (atual.alcance.nivel !== 'FLOWFOODS' || atual.sessao.userId !== origem.userId ||
      atual.parceiro.id !== origem.parceiroId || atual.cliente.parceiroId !== origem.parceiroId ||
      !atual.podeEscrever || !atual.parceiro.homologacaoDeIntegracao) return null;
  exigirPermissao(atual, 'kds.ver', { lojaId: origem.lojaId });
  exigirPermissao(atual, 'integracao.ver', { lojaId: origem.lojaId });
  return await moduloLiberado(atual.cliente, 'pedidos-na-cozinha') ? atual : null;
}

async function controlesDaCozinha(ctx: ContextoDoParceiro, fila: FilaDaCozinha) {
  if (!fila.ok || !fila.loja || fila.ambiente !== 'TEST' || !ctx.podeEscrever || !ctx.parceiro.homologacaoDeIntegracao ||
      ctx.alcance.nivel !== 'FLOWFOODS' || ctx.cliente.parceiroId !== ctx.parceiro.id) return null;
  const { loja, detalhe: pedido } = fila;
  if (!pedido) return <AtualizarCozinha />;
  const operacao = await lerOperacaoCozinhaTest(ctx, loja.id, pedido.id);
  if (operacao && (operacao.estado !== pedido.estado || operacao.revisao !== pedido.revisao)) {
    return <div className="mb-4 space-y-2">
      <p role="status">O pedido mudou. Aguarde a atualização para continuar.</p>
      <AtualizarCozinha />
    </div>;
  }
  const { slug, id: parceiroId } = ctx.parceiro;
  const { userId } = ctx.sessao;
  const origem = { slug, parceiroId, userId, lojaId: loja.id };
  const alvo = { lojaId: loja.id, pedidoId: pedido.id, estado: pedido.estado, revisao: pedido.revisao };
  const aberta = !pedido.conflito && !['CONCLUDED', 'CANCELLED'].includes(pedido.estado) && !operacao?.aviso &&
    !operacao?.comandos.some(c => c.situacao === 'PENDENTE' || c.situacao === 'ENVIANDO' ||
      (c.acao === 'CANCELAR' && (c.situacao === 'ACEITO' || c.situacao === 'INCERTO')));
  const disponiveis = aberta ? operacao?.acoes ?? [] : [];
  const cancelamento = operacao?.cancelamento;
  const consulta = cancelamento?.consulta;
  const elegivel = aberta && (pedido.estado === 'PLACED' || pedido.estado === 'CONFIRMED') &&
    !operacao?.comandos.some(c => c.acao !== 'MOTIVOS' && ['ACEITO', 'INCERTO', 'FALHA_CANCELAMENTO'].includes(c.situacao));
  const podeConsultar = elegivel && !!cancelamento?.podeConsultar && !consulta?.motivos.length;
  const consultaId = elegivel && operacao && consulta && consulta.expiraEm > operacao.agora && consulta.motivos.length
    ? consulta.id : null;
  const codigos = consulta?.motivos.map(m => m.codigo) ?? [];

  // A página vincula a ação à revisão exibida. O servidor revalida o acesso e a situação do pedido a cada envio.
  async function solicitar(acao: AcaoCozinhaTest) {
    'use server';
    if (!ACOES_COZINHA_TEST.includes(acao) || !disponiveis.includes(acao)) return indisponivel();
    const atual = await conferirOperador(origem);
    return atual ? solicitarComandoCozinhaTest(atual, { ...alvo, acao }) : indisponivel();
  }

  async function consultarMotivosAction() {
    'use server';
    if (!podeConsultar) return indisponivel();
    const atual = await conferirOperador(origem);
    return atual ? solicitarComandoCozinhaTest(atual, { ...alvo, acao: 'MOTIVOS' }) : indisponivel();
  }

  async function cancelarAction(codigo: string, confirmado: true) {
    'use server';
    if (!consultaId || confirmado !== true || typeof codigo !== 'string' || !codigo ||
        codigos.filter(c => c === codigo).length !== 1) return indisponivel();
    const atual = await conferirOperador(origem);
    if (!atual) return indisponivel();
    return solicitarComandoCozinhaTest(atual, {
      ...alvo, acao: 'CANCELAR', cancelamento: { consultaId, codigo, confirmado },
    });
  }

  const ultima = operacao?.comandos[0];
  // Atualizações de relógio preservam a escolha. Outra revisão, consulta ou operador nunca a herda.
  const chave = createHash('sha256').update(JSON.stringify([origem, alvo, consultaId, ultima?.solicitadoEm,
    ultima?.situacao, disponiveis, codigos])).digest('hex');
  const tela = operacao && { ...operacao, cancelamento: cancelamento && {
    podeConsultar, mensagem: cancelamento.mensagem,
    consulta: consultaId && consulta ? { expiraEm: consulta.expiraEm, motivos: consulta.motivos } : undefined,
  } };
  // O pedido ainda sem aceite pode iniciar o acompanhamento ao solicitar cancelamento.
  const fim = pedido.criadoEm.getTime() + 60 * 60_000;
  return <OperacaoDoPedido key={chave}
    loja={loja.nome} numero={pedido.numero} estado={pedido.estado} conflito={pedido.conflito}
    recente={Date.now() < fim} limiteAcompanhamento={operacao?.acompanharAte ?? new Date(fim)} operacao={tela} solicitar={solicitar}
    consultarMotivosAction={podeConsultar ? consultarMotivosAction : undefined}
    cancelarAction={consultaId ? cancelarAction : undefined} />;
}

export default async function CozinhaNoBarney(props: {
  params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  const filtros = await props.searchParams;
  const [liberado, fila] = await Promise.all([
    moduloLiberado(ctx.cliente, 'pedidos-na-cozinha'),
    lerFilaDaCozinha(ctx.cliente, ctx.alcance, {
      parceiroId: ctx.parceiro.id, homologacaoDeIntegracao: ctx.parceiro.homologacaoDeIntegracao,
    }, { loja: filtros.loja, pedido: filtros.pedido }),
  ]);
  const inicio = `/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}`;
  return <TelaPedidosNaCozinha fila={fila} base={`${inicio}/pedidos-na-cozinha`} inicio={inicio}
    controlesTest={liberado ? await controlesDaCozinha(ctx, fila) : null}
    administracao={<Painel titulo="Acesso à fila" subtitulo={ctx.parceiro.nome}>
      <p className="mb-3 text-sm">{liberado ? 'Consulta liberada para pessoas com acesso à cozinha nas suas lojas.' : 'Consulta bloqueada para este parceiro.'}</p>
      {ctx.podeEscrever && <ConfirmacaoDeAcesso key={ctx.parceiro.id} parceiro={ctx.parceiro.nome} liberar={!liberado}
        acao={mudarAcessoDaCozinha.bind(null, slug, !liberado)} />}
    </Painel>}
  />;
}
