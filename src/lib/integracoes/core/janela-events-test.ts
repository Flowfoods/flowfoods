import { randomUUID } from 'node:crypto';
import type { EstadoJanelaEventsTest, JanelaEventsTest } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { mesmaOrigemOferta } from '../ifood/oferta-ficha';
import { abrirAcompanhamentoCozinha, chaveDaJanela, cozinhaAcompanhaOrigem, POSSE_RODADA_SEGUNDOS,
  prazoAcompanhamentoCozinha } from './acompanhamento-cozinha-test';
import { contextoElegivelParaReleituraTest, ofertaDaReleitura } from './releitura-oferta-catalog-test';

export type { EstadoJanelaEventsTest } from '@prisma/client';
type Ack = 'aceito' | 'sem-lote-disponivel' | 'pendente' | 'inconclusivo';
export type ResumoJanelaEventsTest = Pick<JanelaEventsTest, 'id' | 'estado' | 'solicitadoEm' | 'limiteEm' |
  'concluidoEm' | 'tentativas' | 'rodadasConfirmadas' | 'novos' | 'reentregues' | 'httpPolling' |
  'disponivel' | 'estadoCanal' | 'statusMerchantEm' | 'importarPedidos'> & {
    ack: Ack | null;
    importacoes: Awaited<ReturnType<typeof contarImportacoesDaJanela>> | null;
  };
export type RodadaJanelaEventsTest = Pick<JanelaEventsTest, 'id' | 'ofertaId' | 'parceiroId' | 'conexaoId' |
  'appId' | 'lojaId' | 'marcaId' | 'merchantId' | 'tentativas' | 'limiteEm' | 'acompanhamentoPedidoId'> & { posse: string; expiraEm: Date };
export type ResultadoRodadaJanelaEventsTest = {
  situacao: 'OK' | 'FALHA'; novos: number; reentregues: number; ack: Ack | null; httpPolling: number | null;
};

function origem({ lojaId, conexaoId, appId, merchantId, marcaId }: NonNullable<Awaited<ReturnType<typeof ofertaDaReleitura>>>) {
  return { lojaId, conexaoId, appId, merchantId, marcaId };
}

const resumo = { id: true, estado: true, solicitadoEm: true, limiteEm: true, concluidoEm: true, tentativas: true,
  rodadasConfirmadas: true, novos: true, reentregues: true, ack: true, httpPolling: true,
  disponivel: true, estadoCanal: true, statusMerchantEm: true, importarPedidos: true } as const;

async function contarImportacoesDaJanela(tx: ClienteDoParceiro, janelaId: string) {
  const grupos = await tx.importacaoRecebimentoJanelaTest.groupBy({
    by: ['estado'], where: { janelaId }, _count: { _all: true }, orderBy: { estado: 'asc' },
  });
  return grupos.map(grupo => ({ estado: grupo.estado, quantidade: grupo._count._all }));
}

export async function lerJanelaEventsTest(ctx: ContextoDoParceiro, ofertaId: string):
Promise<ResumoJanelaEventsTest | 'SEM_SOLICITACAO' | null> {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const oferta = await ofertaDaReleitura(tx, ofertaId);
    if (!oferta?.atual) return null;
    const registro = await tx.janelaEventsTest.findFirst({ where: { ...origem(oferta), acompanhamentoPedidoId: null },
      orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], select: { ...resumo, expiraEm: true } });
    if (!registro) return 'SEM_SOLICITACAO';
    const { expiraEm, ack, ...campos } = registro;
    const importacoes = pode(ctx.alcance, 'kds.ver', { lojaId: oferta.lojaId }) && await moduloLiberado(tx, 'pedidos-na-cozinha')
      ? await contarImportacoesDaJanela(tx, registro.id) : null;
    const dados = { ...campos, importacoes };
    // Mostra o prazo real mesmo quando o worker está desligado. A página só lê.
    if (dados.estado === 'ABERTA') {
      const [{ agora }] = await tx.sql<{ agora: Date }>`SELECT clock_timestamp() AS agora`;
      if (expiraEm && expiraEm <= agora) return { ...dados, ack: ack as Ack | null, estado: 'FALHA', concluidoEm: expiraEm };
      if (dados.limiteEm <= agora) return { ...dados, ack: ack as Ack | null, estado: 'EXPIRADA', concluidoEm: dados.limiteEm };
    }
    return { ...dados, ack: ack as Ack | null };
  }, { repetivel: true, relatorio: {} });
}

// Uma posse vencida pode ter chegado ao iFood antes da interrupção. Não iniciar outra rodada nessa janela.
async function encerrarVencidas(tx: ClienteDoParceiro) {
  // A hora do pedido pode vencer antes dos cinco minutos da janela. Liberar
  // a origem sem esperar outro polling nem projetar a conclusão para o futuro.
  await tx.sql`UPDATE "JanelaEventsTest" j SET estado='EXPIRADA',
    "concluidoEm"=LEAST(j."limiteEm",p."criadoNoIfoodEm"+interval '60 minutes')
    FROM "PedidoVenda" p WHERE j."parceiroId"=${tx.parceiroId} AND j.estado='ABERTA' AND j.posse IS NULL
      AND p."parceiroId"=j."parceiroId" AND p.id=j."acompanhamentoPedidoId" AND p.ambiente='TEST'
      AND p."criadoNoIfoodEm"+interval '60 minutes'<=clock_timestamp() RETURNING j.id`;
  await tx.sql`UPDATE "JanelaEventsTest" SET estado=CASE WHEN posse IS NULL THEN 'EXPIRADA' ELSE 'FALHA' END::"EstadoJanelaEventsTest",
    "concluidoEm"=COALESCE("expiraEm","limiteEm"),posse=NULL,"expiraEm"=NULL,"posseAmostra"=NULL,"amostraAte"=NULL
    WHERE "parceiroId"=${tx.parceiroId} AND estado='ABERTA' AND ("limiteEm"<=clock_timestamp() OR "expiraEm"<=clock_timestamp())
    RETURNING id`;
}

type Pedido = { ok: true; estado: EstadoJanelaEventsTest } | { ok: false; mensagem: string };
const indisponivel: Pedido = { ok: false, mensagem: 'A janela exige uma oferta atual de homologação com origem TEST autorizada.' };

export async function solicitarJanelaEventsTest(ctx: ContextoDoParceiro, ofertaId: string, ultimoIdVisto: string | null): Promise<Pedido> {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId) ||
      (ultimoIdVisto !== null && (typeof ultimoIdVisto !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(ultimoIdVisto)))) return indisponivel;
  try {
    return await ctx.cliente.transacao(async tx => {
      const oferta = await ofertaDaReleitura(tx, ofertaId);
      if (!oferta?.atual) return indisponivel;
      const chave = chaveDaJanela(tx.parceiroId, oferta.conexaoId, oferta.appId);
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave},0))::text`;
      await encerrarVencidas(tx);
      const escopo = { appId: oferta.appId, conexaoId: oferta.conexaoId };
      const acompanhamento = await tx.janelaEventsTest.findFirst({ where: {
        ...escopo, estado: 'ABERTA', acompanhamentoPedidoId: { not: null },
      }, select: { id: true } });
      if (acompanhamento || await cozinhaAcompanhaOrigem(tx, escopo)) {
        return { ok: false, mensagem: 'A cozinha está acompanhando um pedido nesta loja. Aguarde o fim do acompanhamento.' };
      }
      const ultima = await tx.janelaEventsTest.findFirst({ where: { ...escopo, acompanhamentoPedidoId: null },
        orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }] });
      if (ultima?.estado === 'ABERTA') return mesmaOrigemOferta(ultima, oferta) ? { ok: true, estado: ultima.estado } : indisponivel;
      const idAtual = ultima && mesmaOrigemOferta(ultima, oferta) ? ultima.id : null;
      if (idAtual !== ultimoIdVisto) return { ok: false, mensagem: 'Atualize a página e confira o último resultado antes de abrir outra janela.' };
      const importarPedidos = pode(ctx.alcance, 'kds.ver', { lojaId: oferta.lojaId }) && await moduloLiberado(tx, 'pedidos-na-cozinha');
      await tx.janelaEventsTest.create({ data: { ...origem(oferta), parceiroId: tx.parceiroId, ofertaId, usuarioId: ctx.sessao.userId, importarPedidos } });
      return { ok: true, estado: 'ABERTA' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || erro instanceof ErroDeTenant) return indisponivel;
    throw erro;
  }
}

async function origemVigente(tx: ClienteDoParceiro, tarefa: Pick<RodadaJanelaEventsTest, 'ofertaId'|'lojaId'|'marcaId'|'appId'|'conexaoId'|'merchantId'>) {
  const atual = await ofertaDaReleitura(tx, tarefa.ofertaId);
  return !!atual?.atual && mesmaOrigemOferta(tarefa, atual);
}

class AberturaSemPrazo extends Error {}

export async function reservarRodadaJanelaEventsTest(cliente: ClienteDoParceiro): Promise<RodadaJanelaEventsTest | null> {
  return cliente.transacao(async tx => {
    await encerrarVencidas(tx);
    // Conserva os 30 s entre janelas, inclusive ao voltar de um acompanhamento a uma solicitação manual.
    // Filtrar antes do LIMIT evita que uma janela sem tempo bloqueie outra origem apta.
    const [aberta] = await tx.sql<RodadaJanelaEventsTest>`SELECT id,"parceiroId","ofertaId","conexaoId","appId","lojaId","marcaId","merchantId","acompanhamentoPedidoId"
      FROM "JanelaEventsTest" j WHERE j."parceiroId"=${tx.parceiroId} AND estado='ABERTA' AND posse IS NULL AND tentativas<10
        AND "proximaEm"<=clock_timestamp() AND "limiteEm">clock_timestamp()
        AND (j."acompanhamentoPedidoId" IS NULL OR EXISTS (
          SELECT 1 FROM "PedidoVenda" p WHERE p."parceiroId"=j."parceiroId" AND p.id=j."acompanhamentoPedidoId"
            AND LEAST(j."limiteEm",p."criadoNoIfoodEm"+interval '60 minutes')
              >clock_timestamp()+make_interval(secs => ${POSSE_RODADA_SEGUNDOS})))
        AND NOT EXISTS (
          SELECT 1 FROM "JanelaEventsTest" ant WHERE ant."parceiroId"=j."parceiroId"
            AND ant."conexaoId"=j."conexaoId" AND ant."appId"=j."appId" AND ant.tentativas>0
            AND ant."concluidoEm">clock_timestamp()-interval '30 seconds')
      ORDER BY "proximaEm","solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    const candidata = aberta ?? await abrirAcompanhamentoCozinha(tx);
    if (!candidata) return null;
    const ate = candidata.acompanhamentoPedidoId === null ? null
      : await prazoAcompanhamentoCozinha(tx, candidata.id, candidata.acompanhamentoPedidoId);
    if ((candidata.acompanhamentoPedidoId !== null && !ate) || !(await origemVigente(tx, candidata))) {
      await tx.janelaEventsTest.update({ where: { id: candidata.id }, data: { estado: 'FALHA', concluidoEm: new Date(), posseAmostra: null, amostraAte: null } });
      return null;
    }
    // Revalidar depois das travas e da leitura de permissões. Sem posse, uma janela
    // íntegra pode expirar normalmente e a cozinha pode continuar na janela seguinte.
    const [rodada] = await tx.sql<RodadaJanelaEventsTest>`UPDATE "JanelaEventsTest" SET posse=${randomUUID()}::uuid,
      "expiraEm"=LEAST("limiteEm",${ate}::timestamptz,clock_timestamp()+make_interval(secs => ${POSSE_RODADA_SEGUNDOS})),
      tentativas=tentativas+1,"posseAmostra"=NULL,"amostraAte"=NULL
      WHERE "parceiroId"=${tx.parceiroId} AND id=${candidata.id} AND "limiteEm">clock_timestamp()
        AND ("acompanhamentoPedidoId" IS NULL OR LEAST("limiteEm",${ate}::timestamptz)
          >clock_timestamp()+make_interval(secs => ${POSSE_RODADA_SEGUNDOS}))
      RETURNING id,"ofertaId","parceiroId","conexaoId","appId","lojaId","marcaId","merchantId","acompanhamentoPedidoId",tentativas,"limiteEm",posse,"expiraEm"`;
    // Se o prazo cruzou o limite durante a própria abertura, desfazer a criação
    // em vez de deixar uma janela vazia bloqueando a origem por cinco minutos.
    if (!aberta && !rodada) throw new AberturaSemPrazo();
    return rodada ?? null;
  }).catch(erro => {
    if (erro instanceof AberturaSemPrazo) return null;
    throw erro;
  });
}

export async function rodadaJanelaEventsTestVigente(cliente: ClienteDoParceiro, tarefa: RodadaJanelaEventsTest, loteGravado = false): Promise<boolean> {
  if (tarefa.parceiroId !== cliente.parceiroId) return false;
  return cliente.transacao(async tx => {
    const [dono] = await tx.sql<{ id: string }>`SELECT id FROM "JanelaEventsTest" WHERE "parceiroId"=${tx.parceiroId}
      AND id=${tarefa.id} AND "ofertaId"=${tarefa.ofertaId} AND estado='ABERTA' AND posse=${tarefa.posse}::uuid AND "expiraEm">clock_timestamp()
      AND "acompanhamentoPedidoId" IS NOT DISTINCT FROM ${tarefa.acompanhamentoPedidoId}::text`;
    return !!dono && await origemVigente(tx, tarefa) && (tarefa.acompanhamentoPedidoId === null ||
      !!await prazoAcompanhamentoCozinha(tx, tarefa.id, tarefa.acompanhamentoPedidoId, loteGravado));
  }, { repetivel: true });
}

export async function registrarRodadaJanelaEventsTest(cliente: ClienteDoParceiro, tarefa: RodadaJanelaEventsTest,
  resultado: ResultadoRodadaJanelaEventsTest): Promise<boolean> {
  if (tarefa.parceiroId !== cliente.parceiroId) return false;
  return cliente.transacao(async tx => {
    const { novos, reentregues, httpPolling, ack } = resultado;
    const comEventos = novos > 0 || reentregues > 0;
    const autorizada = await origemVigente(tx, tarefa) && (tarefa.acompanhamentoPedidoId === null ||
      !!await prazoAcompanhamentoCozinha(tx, tarefa.id, tarefa.acompanhamentoPedidoId, comEventos));
    const ok = autorizada && resultado.situacao === 'OK' && (httpPolling === 200 || httpPolling === 204) &&
      (ack === 'aceito' || (!comEventos && ack === 'sem-lote-disponivel'));
    let estado: EstadoJanelaEventsTest = 'FALHA';
    if (ok) estado = comEventos ? 'COM_EVENTOS' : tarefa.tentativas === 10 ? 'SEM_EVENTOS' : 'ABERTA';
    const podeMedir = ok && tarefa.acompanhamentoPedidoId === null && (tarefa.tentativas === 2 || (tarefa.tentativas === 1 && comEventos));
    const atualizados = await tx.sql`UPDATE "JanelaEventsTest" SET estado=${estado}::"EstadoJanelaEventsTest",
      "rodadasConfirmadas"="rodadasConfirmadas"+${ok ? 1 : 0}, novos=${novos}, reentregues=${reentregues},
      "httpPolling"=${httpPolling},ack=${ack},
      "posseAmostra"=CASE WHEN ${podeMedir} THEN posse END,"amostraAte"=CASE WHEN ${podeMedir} THEN "expiraEm" END,
      posse=NULL,"expiraEm"=NULL,
      "concluidoEm"=CASE WHEN ${estado}='ABERTA' THEN NULL ELSE clock_timestamp() END
      WHERE "parceiroId"=${tx.parceiroId} AND id=${tarefa.id} AND "ofertaId"=${tarefa.ofertaId} AND tentativas=${tarefa.tentativas}
        AND "acompanhamentoPedidoId" IS NOT DISTINCT FROM ${tarefa.acompanhamentoPedidoId}::text
        AND estado='ABERTA' AND posse=${tarefa.posse}::uuid AND "expiraEm">clock_timestamp()
      RETURNING id`;
    return atualizados.length === 1;
  });
}

/** A reserva auxiliar autoriza exclusivamente a leitura do canal após o commit do recibo de Events. */
export async function amostraMerchantJanelaEventsTestVigente(cliente: ClienteDoParceiro, tarefa: RodadaJanelaEventsTest) {
  if (tarefa.parceiroId !== cliente.parceiroId) return false;
  return cliente.transacao(async tx => {
    const [registro] = await tx.sql`SELECT id FROM "JanelaEventsTest" WHERE "parceiroId"=${tx.parceiroId}
      AND id=${tarefa.id} AND "ofertaId"=${tarefa.ofertaId} AND tentativas=${tarefa.tentativas}
      AND "posseAmostra"=${tarefa.posse}::uuid AND "amostraAte">clock_timestamp()`;
    return !!registro && await origemVigente(tx, tarefa);
  }, { repetivel: true });
}

export async function registrarAmostraMerchantJanelaEventsTest(cliente: ClienteDoParceiro, tarefa: RodadaJanelaEventsTest,
  amostra: { disponivel: boolean; estadoCanal: string }): Promise<boolean> {
  if (tarefa.parceiroId !== cliente.parceiroId) return false;
  return cliente.transacao(async tx => {
    if (!(await origemVigente(tx, tarefa))) return false;
    const atualizados = await tx.sql`UPDATE "JanelaEventsTest" SET disponivel=${amostra.disponivel},"estadoCanal"=${amostra.estadoCanal},
      "statusMerchantEm"=clock_timestamp(),"posseAmostra"=NULL,"amostraAte"=NULL
      WHERE "parceiroId"=${tx.parceiroId} AND id=${tarefa.id} AND "ofertaId"=${tarefa.ofertaId} AND tentativas=${tarefa.tentativas}
        AND "posseAmostra"=${tarefa.posse}::uuid AND "amostraAte">clock_timestamp() RETURNING id`;
    return atualizados.length === 1;
  });
}
