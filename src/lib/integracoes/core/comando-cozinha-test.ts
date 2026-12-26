import type { JanelaEventsTest } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import { pode } from '@/lib/erp/permissoes';
import { cabecalho, comEstadoObservado } from '@/lib/erp/cozinha-pedidos';
import { ACOES_COZINHA_TEST, acoesCozinhaTest, eventoEsperadoCozinhaTest, type AcaoCozinhaTest } from '../ifood/cozinha-regras-test';
import { chaveDaJanela, situacaoAcompanhamentoCozinha } from './acompanhamento-cozinha-test';
import { mesmaOrigemOferta } from '../ifood/oferta-ficha';
import { contextoElegivelParaReleituraTest, ofertaDaReleitura } from './releitura-oferta-catalog-test';

export type { AcaoCozinhaTest };
const mensagens = {
  PENDENTE: 'Na fila de envio da cozinha.',
  ENVIANDO: 'Envio em andamento. Aguarde o retorno do iFood.',
  ACEITO: 'O iFood aceitou a solicitação. Aguardando o evento oficial.',
  CONFIRMADO: 'Evento confirmado pelo iFood.',
  INCERTO: 'O envio ficou sem confirmação. Confira os eventos antes de prosseguir. O sistema não repete o envio.',
  RECUSADO: 'O iFood recusou a solicitação. Confira o pedido antes de tentar novamente.',
  BLOQUEADO: 'O comando não foi enviado. Confira o prazo, o acesso e a situação do pedido.',
};
type Situacao = keyof typeof mensagens;
type ReciboDeJanela = Pick<JanelaEventsTest, 'estado' | 'solicitadoEm' | 'tentativas' | 'rodadasConfirmadas'>;
export type OperacaoCozinhaTest = {
  estado: string; revisao: number;
  ultimaJanela?: ReciboDeJanela | null;
  acoes: AcaoCozinhaTest[]; prazoConfirmacao: Date; agora: Date; acompanharAte: Date | null; aviso: string | null;
  comandos: { acao: AcaoCozinhaTest; situacao: Situacao; solicitadoEm: Date; mensagem: string }[];
};
type Entrada = { lojaId: string; pedidoId: string; revisao: number; estado: string; acao: AcaoCozinhaTest };

function elegivel(ctx: ContextoDoParceiro, lojaId: string, pedidoId: string) {
  return contextoElegivelParaReleituraTest(ctx, pedidoId) && typeof lojaId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(lojaId) && pode(ctx.alcance, 'kds.ver', { lojaId });
}

export async function travarComandosCozinhaTest(tx: ClienteDoParceiro, id: string) {
  await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${'cozinha-test:' + tx.parceiroId + ':' + id},0))::text`;
}

/** A mesma projeção da fila e a mesma origem são validadas na leitura, na solicitação e antes do POST. */
export async function conferirCozinhaTest(tx: ClienteDoParceiro, operador: string, lojaId: string, id: string, emExecucao?: string) {
  const [acesso] = await tx.sql<{ ativo: boolean }>`SELECT erp_origem_cozinha_test_ativa(${id},${operador}) AS ativo`;
  if (!acesso.ativo) return null;
  const pedido = await tx.pedidoVenda.findFirst({
    where: { id, lojaId, ambiente: 'TEST' },
    select: { ...cabecalho, lojaId: true, conexaoId: true, merchantId: true, appId: true, detalheSha256: true,
      criadoNoIfoodEm: true, modalidade: true, orderTiming: true, deliveredBy: true },
  });
  if (!pedido) return null;
  if (emExecucao) {
    const chave = chaveDaJanela(tx.parceiroId, pedido.conexaoId, pedido.appId);
    await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave},0))::text`;
  }
  const [observado] = await comEstadoObservado(tx, [pedido], lojaId, 'TEST');
  const registros = await tx.comandoCozinhaTest.findMany({ where: { pedidoId: id },
    select: { id: true, acao: true, situacao: true, solicitadoEm: true, enviadoEm: true, http: true, motivo: true },
    orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }] });
  const eventos = registros.length ? await tx.sql<{ codigo: string; instante: Date }>`
    SELECT e."codigoCompleto" AS codigo, max(e."criadoNoIfoodEm"::timestamptz) AS instante
    FROM "IntegracaoEventoIfood" e JOIN "IntegracaoEventoIfoodAck" a
      ON a."parceiroId"=e."parceiroId" AND a."eventoInternoId"=e.id AND a."appId"=${pedido.appId}
    WHERE e."parceiroId"=${tx.parceiroId} AND e."lojaId"=${lojaId} AND e."conexaoId"=${pedido.conexaoId}
      AND e.ambiente='TEST' AND e."merchantId"=${pedido.merchantId} AND e."pedidoId"=${pedido.pedidoExternoId}
      AND (e.categoria IS NULL OR e.categoria='FOOD') AND e."codigoCompleto" IN ('CONFIRMED','PREPARATION_STARTED','READY_TO_PICKUP','DISPATCHED')
    GROUP BY e."codigoCompleto"` : [];
  const acompanhamento = await situacaoAcompanhamentoCozinha(tx, id);
  if (!acompanhamento) {
    // O primeiro POST precisa conseguir iniciar a cadeia de Events da mesma janela de importação.
    const ultima = await tx.janelaEventsTest.findFirst({ where: { appId: pedido.appId, conexaoId: pedido.conexaoId },
      orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], select: { estado: true, acompanhamentoPedidoId: true,
        ofertaId: true, lojaId: true, marcaId: true, merchantId: true, appId: true, conexaoId: true,
        importacoes: { where: { estado: { in: ['IMPORTADO','JA_IMPORTADO'] }, recebimento: { pedidosVenda: { some: { id } } } },
          select: { id: true }, take: 1 } } });
    if (!ultima || ultima.estado !== 'COM_EVENTOS' || ultima.acompanhamentoPedidoId || !ultima.importacoes.length) return null;
    const oferta = await ofertaDaReleitura(tx, ultima.ofertaId);
    if (!oferta?.atual || !mesmaOrigemOferta(ultima, oferta)) return null;
  }
  const [{ agora }] = await tx.sql<{ agora: Date }>`SELECT clock_timestamp() AS agora`;
  const prazoConfirmacao = new Date(pedido.criadoNoIfoodEm.getTime() + 8 * 60_000);
  const fim = new Date(pedido.criadoNoIfoodEm.getTime() + 60 * 60_000);
  const terminal = ['CONCLUDED','CANCELLED'].includes(observado.estado);
  const pendente = registros.some(c => c.id !== emExecucao && ['PENDENTE','ENVIANDO'].includes(c.situacao));
  const comandos = registros.map(c => {
    const acao = c.acao as AcaoCozinhaTest;
    let situacao = c.situacao as Situacao;
    if (!observado.conflito && c.enviadoEm && ['ENVIANDO','ACEITO','INCERTO'].includes(c.situacao) &&
        eventos.some(e => e.codigo === eventoEsperadoCozinhaTest(acao) && e.instante >= c.solicitadoEm)) situacao = 'CONFIRMADO';
    const mensagem = c.http === 429 ? 'O iFood limitou as chamadas. Novos comandos estão suspensos para este pedido de teste.'
      : situacao === 'BLOQUEADO' && c.motivo === 'pedido-divergente'
      ? 'O detalhe atual do pedido diverge do registro da cozinha. Envio bloqueado.' : mensagens[situacao];
    return { acao, situacao, solicitadoEm: c.solicitadoEm, mensagem };
  });
  const aviso = observado.conflito ? 'Há eventos conflitantes. Confira o histórico do pedido.'
    : terminal ? 'Pedido encerrado pelo iFood.'
    : observado.estado === 'PLACED' && agora >= prazoConfirmacao ? 'O prazo de oito minutos para aceitar o pedido terminou.'
    : agora >= fim ? 'O período de acompanhamento deste teste terminou.'
    : acompanhamento === 'INTERROMPIDO' ? 'Acompanhamento interrompido. Confira os eventos e a conexão da loja antes de continuar.'
    : acompanhamento === 'ENCERRADO' ? 'Acompanhamento encerrado.'
    : registros.some(c => c.http === 429) ? 'Limite de chamadas atingido. Não repita os comandos neste teste.'
    : null;
  const acoes = aviso || pendente ? [] : acoesCozinhaTest({ ...pedido, estado: observado.estado }, agora)
    .filter(acao => !registros.some(c => c.id !== emExecucao && !['BLOQUEADO','RECUSADO'].includes(c.situacao) &&
      (c.acao === acao || (c.acao === 'PRONTO' && acao === 'PREPARAR') ||
        (c.acao === 'PREPARAR' && c.situacao === 'INCERTO' && observado.estado === 'CONFIRMED'))));
  const acompanharAte = !terminal && !observado.conflito && agora < fim &&
    (acompanhamento === 'AGUARDANDO' || acompanhamento === 'ATIVO') ? fim : null;
  const operacao: OperacaoCozinhaTest = { estado: observado.estado, revisao: observado.revisao,
    acoes, comandos, agora, prazoConfirmacao, acompanharAte, aviso };
  return { pedido, observado, operacao, fim };
}

// Histórico exclusivo da tela. Uma posse vencida pode conservar HTTP e ACK da rodada anterior.
// O horário de fechamento também pode ser só um prazo. Nenhum deles identifica a última consulta.
async function ultimaJanelaAutomatica(tx: ClienteDoParceiro, pedidoId: string, lojaId: string) {
  const [janela] = await tx.sql<ReciboDeJanela>`
    WITH ultima AS (
      SELECT * FROM "JanelaEventsTest"
      WHERE "parceiroId"=${tx.parceiroId} AND "acompanhamentoPedidoId"=${pedidoId}
      ORDER BY "solicitadoEm" DESC,id DESC LIMIT 1
    )
    SELECT u.estado,u."solicitadoEm",u.tentativas,u."rodadasConfirmadas"
    FROM ultima u
    JOIN "PedidoVenda" p ON p."parceiroId"=u."parceiroId" AND p.id=u."acompanhamentoPedidoId"
      AND (p."lojaId",p."conexaoId",p."appId",p."merchantId")=(u."lojaId",u."conexaoId",u."appId",u."merchantId")
    JOIN "IntegracaoConexao" c ON c."parceiroId"=p."parceiroId" AND c.id=p."conexaoId"
      AND c."marcaId" IS NOT DISTINCT FROM u."marcaId"
    JOIN "IntegracaoEventoIfoodAck" a ON a."parceiroId"=p."parceiroId" AND a."appId"=p."appId"
      AND a."eventoInternoId"=p."eventoInternoId" AND a."ackAceitoEm" IS NOT NULL
    JOIN "ImportacaoRecebimentoJanelaTest" i ON i."parceiroId"=a."parceiroId" AND i."recebimentoId"=a.id
      AND i.estado IN ('IMPORTADO','JA_IMPORTADO')
    JOIN "JanelaEventsTest" j ON j."parceiroId"=i."parceiroId" AND j.id=i."janelaId"
      AND j."importarPedidos" AND j.estado='COM_EVENTOS' AND j."acompanhamentoPedidoId" IS NULL
      AND (j."lojaId",j."conexaoId",j."appId",j."merchantId",j."ofertaId")=(u."lojaId",u."conexaoId",u."appId",u."merchantId",u."ofertaId")
      AND j."marcaId" IS NOT DISTINCT FROM u."marcaId"
    WHERE p."lojaId"=${lojaId} AND p.ambiente='TEST' AND NOT u."importarPedidos"
      AND EXISTS (
        SELECT 1 FROM "ComandoCozinhaTest" cmd
        WHERE cmd."parceiroId"=p."parceiroId" AND cmd."pedidoId"=p.id AND cmd."usuarioId"=u."usuarioId"
          AND cmd."enviadoEm" IS NOT NULL AND cmd.situacao IN ('ENVIANDO','ACEITO','INCERTO')
          AND (cmd.revisao,cmd."detalheSha256")=(p.revisao,p."detalheSha256")
      )
    LIMIT 1`;
  return janela ?? null;
}

export async function lerOperacaoCozinhaTest(ctx: ContextoDoParceiro, lojaId: string, pedidoId: string): Promise<OperacaoCozinhaTest | null> {
  if (!elegivel(ctx, lojaId, pedidoId)) return null;
  return ctx.cliente.transacao(async tx => {
    const atual = await conferirCozinhaTest(tx, ctx.sessao.userId, lojaId, pedidoId);
    if (!atual) return null;
    const ultimaJanela = atual.operacao.comandos.length ? await ultimaJanelaAutomatica(tx, pedidoId, lojaId) : null;
    return { ...atual.operacao, ultimaJanela };
  });
}

export async function solicitarComandoCozinhaTest(ctx: ContextoDoParceiro, entrada: Entrada): Promise<{ ok: boolean; mensagem: string }> {
  const recusa = { ok: false, mensagem: 'Ação indisponível. Atualize o pedido e confira o prazo e a situação no iFood.' };
  if (!elegivel(ctx, entrada.lojaId, entrada.pedidoId) || !ACOES_COZINHA_TEST.includes(entrada.acao)) return recusa;
  const { lojaId, pedidoId, acao, revisao } = entrada;
  const usuarioId = ctx.sessao.userId;
  try {
    return await ctx.cliente.transacao(async tx => {
      await travarComandosCozinhaTest(tx, pedidoId);
      const atual = await conferirCozinhaTest(tx, usuarioId, lojaId, pedidoId);
      if (!atual || atual.observado.estado !== entrada.estado || atual.pedido.revisao !== revisao ||
          !atual.operacao.acoes.includes(acao)) return recusa;
      const { appId, merchantId, conexaoId, detalheSha256 } = atual.pedido;
      const { agora, prazoConfirmacao } = atual.operacao;
      const limiteEm = new Date(Math.min(agora.getTime() + 90_000, (acao === 'CONFIRMAR' ? prazoConfirmacao : atual.fim).getTime()));
      await tx.comandoCozinhaTest.create({ data: { parceiroId: tx.parceiroId, usuarioId, pedidoId, lojaId, appId, merchantId,
        conexaoId, detalheSha256, revisao, estadoObservado: entrada.estado, acao, limiteEm } });
      return { ok: true, mensagem: 'Solicitação registrada. Aguarde a confirmação do iFood.' };
    });
  } catch { return { ok: false, mensagem: 'Não foi possível confirmar a solicitação. Atualize e confira o histórico antes de tentar de novo.' }; }
}
