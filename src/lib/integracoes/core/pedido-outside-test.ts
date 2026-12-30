import { createHash } from 'node:crypto';
import type { PedidoOutsideTest } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { cabecalho, comEstadoObservado } from '@/lib/erp/cozinha-pedidos';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { alvoOutsidePermitido } from './alvo-outside-test';
import { DESTINO_OUTSIDE_TEST, versaoPontoOutside } from './pedido-outside-ponto';

type Origem = Pick<PedidoOutsideTest, 'lojaId' | 'appId' | 'conexaoId' | 'moduloId' | 'marcaId' | 'merchantId'>;
const cenarios = ['A', 'B', 'C'] as const;
const ponto = DESTINO_OUTSIDE_TEST;
const destino = `${ponto.logradouro}, ${ponto.numero} · ${ponto.bairro}, ${ponto.cidade}/${ponto.uf} · CEP ${ponto.cep} (ponto aproximado de teste)`;

function permitido(ctx: ContextoDoParceiro, lojaId: string) {
  return typeof lojaId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(lojaId) && ctx.alcance.nivel === 'FLOWFOODS' &&
    ctx.parceiro.id === ctx.cliente.parceiroId && ctx.parceiro.homologacaoDeIntegracao && ctx.parceiro.status === 'ATIVO' &&
    !!ctx.sessao.userId && pode(ctx.alcance, 'integracao.ver', { lojaId }) && pode(ctx.alcance, 'kds.ver', { lojaId });
}

async function dados(tx: ClienteDoParceiro, loja: string, operador: string, bloquear: boolean) {
  const origens = await tx.sql<Origem>`SELECT * FROM erp_origens_cotacao_shipping_test(${loja},${operador},${bloquear})
    WHERE EXISTS (SELECT 1 FROM "LiberacaoDeModulo" WHERE "parceiroId"=${tx.parceiroId}
      AND modulo='pedidos-na-cozinha' AND liberado)`;
  const o = origens[0];
  if (origens.length !== 1 || !alvoOutsidePermitido(loja, o.merchantId)) return null;
  const registros = await tx.pedidoOutsideTest.findMany({ where: { merchantId: o.merchantId } });
  if (registros.some(r => r.appId !== o.appId || r.usuarioId !== operador || r.lojaId !== loja || r.conexaoId !== o.conexaoId ||
    r.moduloId !== o.moduloId || r.marcaId !== o.marcaId || r.ponto !== versaoPontoOutside)) return null;
  const [{ agora }] = await tx.sql<{ agora: Date }>`SELECT clock_timestamp() AS agora`;
  const janelas = await tx.sql<{ id: string }>`SELECT j.id FROM "JanelaEventsTest" j WHERE j."parceiroId"=${tx.parceiroId}
    AND j."conexaoId"=${o.conexaoId} AND j."appId"=${o.appId} AND j."merchantId"=${o.merchantId}
    AND j."lojaId"=${loja} AND j."usuarioId"=${operador} AND j."marcaId" IS NOT DISTINCT FROM ${o.marcaId}::text
    AND erp_janela_outside_disponivel(j) LIMIT 2`;
  const janela = janelas.length === 1 && !registros.some(r => r.janelaId === janelas[0].id) ? janelas[0].id : null;
  const lista = [];
  let anteriorEncerrado = true;
  for (const cenario of cenarios) {
    const r = registros.find(item => item.cenario === cenario);
    // O ID da criação só é conciliado com o detalhe TEST importado pelo receptor oficial da mesma loja.
    const venda = r?.pedidoId && r.situacao === 'RECEBIDO' ? await tx.pedidoVenda.findFirst({
      where: {
        lojaId: loja, conexaoId: o.conexaoId, appId: o.appId, ambiente: 'TEST', merchantId: o.merchantId,
        pedidoExternoId: r.pedidoId, canal: 'POS', modalidade: 'DELIVERY', orderTiming: 'IMMEDIATE'
      },
      select: cabecalho,
    }) : null;
    const [observado] = venda ? await comEstadoObservado(tx, [venda], loja, 'TEST') : [];
    const [confirmado] = observado && !observado.conflito && r?.pedidoId ? await tx.sql`
      SELECT e.id FROM "IntegracaoEventoIfood" e JOIN "IntegracaoEventoIfoodAck" a
        ON a."parceiroId"=e."parceiroId" AND a."eventoInternoId"=e.id AND a."appId"=${o.appId}
      WHERE e."parceiroId"=${tx.parceiroId} AND e."lojaId"=${loja} AND e."conexaoId"=${o.conexaoId}
        AND e."merchantId"=${o.merchantId} AND e."pedidoId"=${r.pedidoId} AND e.ambiente='TEST'
        AND e."codigoCompleto"=${observado.estado} AND (e.categoria IS NULL OR e.categoria='FOOD')
        AND a."ackAceitoEm" IS NOT NULL LIMIT 1` : [];
    const evento = confirmado ? observado.estado : null;
    const acao: 'COTAR' | 'CRIAR' | null = !anteriorEncerrado ? null : !r ? 'COTAR' :
      r.situacao === 'COTADO' && !!r.expiraEm && r.expiraEm.getTime() > agora.getTime() + 15_000 && janela ? 'CRIAR' : null;
    const anterior = createHash('sha256').update(JSON.stringify([tx.parceiroId, operador, loja, o.conexaoId, o.moduloId, o.appId,
    o.merchantId, o.marcaId, versaoPontoOutside, cenario, acao, r?.id, r?.cotacaoId, r?.liquidoCentavos, r?.expiraEm,
    acao === 'CRIAR' ? janela : null])).digest('hex');
    lista.push({
      cenario, anterior, acao, referencia: r?.referencia ?? null, situacao: r?.situacao ?? 'NOVO', http: r?.http ?? null,
      motivo: r?.motivo ?? null, expiraEm: r?.expiraEm ?? null, distanciaMetros: r?.distanciaMetros ?? null,
      liquidoCentavos: r?.liquidoCentavos ?? null, minSegundos: r?.minSegundos ?? null, maxSegundos: r?.maxSegundos ?? null,
      pedidoFinal: r?.pedidoId?.slice(-8) ?? null, evento
    });
    anteriorEncerrado = anteriorEncerrado && evento === (cenario === 'B' ? 'CANCELLED' : 'CONCLUDED');
  }
  return { o, janela, painel: { agora, merchantFinal: o.merchantId.slice(-4), destino, janelaAberta: !!janela, cenarios: lista } };
}

export async function etapaOutsideVigente(tx: ClienteDoParceiro, r: PedidoOutsideTest) {
  const atual = await dados(tx, r.lojaId, r.usuarioId, false);
  const lista = atual?.painel.cenarios;
  if (!lista || !lista.some(c => c.cenario === r.cenario && c.situacao === r.situacao)) return false;
  if (r.cenario === 'A') return true;
  if (lista[0].evento !== 'CONCLUDED') return false;
  return r.cenario === 'B' || (r.cenario === 'C' && lista[1].evento === 'CANCELLED');
}

export async function lerPedidosOutsideTest(ctx: ContextoDoParceiro, lojaId: string) {
  if (!permitido(ctx, lojaId)) return null;
  return ctx.cliente.transacao(async tx => (await dados(tx, lojaId, ctx.sessao.userId, false))?.painel ?? null,
    { repetivel: true, relatorio: {} });
}

export async function solicitarPedidoOutsideTest(ctx: ContextoDoParceiro, lojaId: string, cenario: string, acao: string, anterior: string) {
  const recusa = { ok: false, mensagem: 'Ação indisponível. Confira a loja, a janela de recepção e o recibo atual.' };
  if (!permitido(ctx, lojaId) || !ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura ||
    !cenarios.some(c => c === cenario) || !['COTAR', 'CRIAR'].includes(acao) || !anterior) return recusa;
  try {
    return await ctx.cliente.transacao(async tx => {
      const usuarioId = ctx.sessao.userId;
      const d = await dados(tx, lojaId, usuarioId, true);
      const atual = d?.painel.cenarios.find(l => l.cenario === cenario);
      if (!d || !atual || atual.acao !== acao || atual.anterior !== anterior) return recusa;
      if (acao === 'COTAR') {
        await tx.pedidoOutsideTest.create({
          data: {
            ...d.o, usuarioId, parceiroId: tx.parceiroId,
            ponto: versaoPontoOutside, cenario, referencia: ({ A: '8101', B: '8102', C: '8103' } as const)[atual.cenario]
          }
        });
        return { ok: true, mensagem: 'Cotação solicitada. A criação precisa de outra confirmação.' };
      }
      if (!d.janela) return recusa;
      const [aceita] = await tx.sql`UPDATE "PedidoOutsideTest" SET situacao='SOLICITADO',http=NULL,"janelaId"=${d.janela}
        WHERE "parceiroId"=${tx.parceiroId} AND "usuarioId"=${usuarioId} AND "lojaId"=${lojaId}
          AND "appId"=${d.o.appId} AND "merchantId"=${d.o.merchantId} AND cenario=${cenario}
          AND situacao='COTADO' RETURNING id`;
      return aceita ? { ok: true, mensagem: 'Criação autorizada. Confira o recibo e o evento da cozinha.' } : recusa;
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || ehErroDeUnicidade(erro) || erro instanceof ErroDeTenant) return recusa;
    throw erro;
  }
}
