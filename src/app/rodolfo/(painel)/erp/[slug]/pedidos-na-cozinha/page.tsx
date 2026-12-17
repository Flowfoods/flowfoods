import { TelaPedidosNaCozinha } from '@/components/erp/telas/pedidos-na-cozinha';
import { Painel } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao, type ContextoDoParceiro } from '@/lib/erp/contexto';
import { lerFilaDaCozinha, type FilaDaCozinha } from '@/lib/erp/cozinha-pedidos';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { lerOperacaoCozinhaTest, solicitarComandoCozinhaTest, type AcaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';
import { mudarAcessoDaCozinha } from './actions';
import { ConfirmacaoDeAcesso } from './confirmacao-de-acesso';
import { AtualizarCozinha, OperacaoDoPedido } from './operacao-do-pedido';

export const dynamic = 'force-dynamic';

async function controlesDaCozinha(ctx: ContextoDoParceiro, fila: FilaDaCozinha) {
  if (!fila.ok || !fila.loja || fila.ambiente !== 'TEST' || !ctx.podeEscrever || !ctx.parceiro.homologacaoDeIntegracao) return null;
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
  const alvo = { lojaId: loja.id, pedidoId: pedido.id, estado: pedido.estado, revisao: pedido.revisao };
  const disponiveis = pedido.conflito ? [] : operacao?.acoes ?? [];

  // A página vincula a ação à revisão exibida. O servidor revalida o acesso e a situação do pedido a cada envio.
  async function solicitar(acao: AcaoCozinhaTest) {
    'use server';
    const atual = await exigirParceiro(slug);
    if (atual.sessao.userId !== userId || atual.parceiro.id !== parceiroId || !atual.podeEscrever ||
        !atual.parceiro.homologacaoDeIntegracao || !disponiveis.includes(acao)) {
      return { ok: false, mensagem: 'Ação indisponível. Atualize a cozinha e confira o pedido.' };
    }
    exigirPermissao(atual, 'kds.ver', { lojaId: alvo.lojaId });
    exigirPermissao(atual, 'integracao.ver', { lojaId: alvo.lojaId });
    return solicitarComandoCozinhaTest(atual, { ...alvo, acao });
  }

  const ultima = operacao?.comandos[0];
  return <OperacaoDoPedido key={[pedido.id, pedido.estado, pedido.revisao, ultima?.solicitadoEm.getTime(), ultima?.situacao, ...disponiveis].join('/')}
    loja={loja.nome} numero={pedido.numero} estado={pedido.estado} conflito={pedido.conflito}
    recente={Date.now() - pedido.criadoEm.getTime() < 60 * 60_000} operacao={operacao} solicitar={solicitar} />;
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
