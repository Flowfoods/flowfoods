import { randomUUID } from 'node:crypto';
import type { EstadoImportacaoRecebimentoTest } from '@prisma/client';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import { ESTADOS_OPERACIONAIS_IFOOD } from '../ifood/pedido-venda-estados';
import type { RodadaJanelaEventsTest } from './janela-events-test';

/** Executada na transação da inbox. Só os eventos efetivamente recebidos nesta rodada participam. */
export async function enfileirarRecebimentosDaJanela(tx: ClienteDoParceiro, rodada: RodadaJanelaEventsTest, eventos: string[]) {
  const janela = await tx.janelaEventsTest.findFirst({ where: {
    id: rodada.id, importarPedidos: true, estado: 'ABERTA', posse: rodada.posse, expiraEm: { gt: new Date() },
  }, select: { id: true } });
  if (!janela) return;
  const recibos = await tx.integracaoEventoIfoodAck.findMany({ where: {
    appId: rodada.appId, eventoInternoId: { in: eventos }, evento: {
      ambiente: 'TEST', lojaId: rodada.lojaId, merchantId: rodada.merchantId,
      codigoCompleto: { in: [...ESTADOS_OPERACIONAIS_IFOOD] }, OR: [{ categoria: 'FOOD' }, { categoria: null }],
    },
  }, select: { id: true } });
  if (recibos.length) await tx.importacaoRecebimentoJanelaTest.createMany({ data: recibos.map(({ id }) => ({
    parceiroId: tx.parceiroId, janelaId: janela.id, recebimentoId: id, posseDaRodada: rodada.posse,
  })), skipDuplicates: true });
}

export type ReservaImportacaoTest = {
  id: string; janelaId: string; recebimentoId: string; tentativas: number; posse: string; expiraEm: Date;
  appId: string; lojaId: string; merchantId: string; conexaoId: string;
};

export async function reservarImportacaoDaJanela(cliente: ClienteDoParceiro): Promise<ReservaImportacaoTest | null> {
  return cliente.transacao(async tx => {
    await tx.sql`UPDATE "ImportacaoRecebimentoJanelaTest" SET estado='FALHA',"concluidoEm"=clock_timestamp(),posse=NULL,"expiraEm"=NULL
      WHERE "parceiroId"=${tx.parceiroId} AND estado='EM_EXECUCAO' AND tentativas=3 AND "expiraEm"<=clock_timestamp() RETURNING id`;
    const [reserva] = await tx.sql<ReservaImportacaoTest>`WITH candidata AS (
      SELECT i.id,j."appId",j."lojaId",j."merchantId",j."conexaoId"
      FROM "ImportacaoRecebimentoJanelaTest" i JOIN "JanelaEventsTest" j ON j.id=i."janelaId" AND j."parceiroId"=i."parceiroId"
      WHERE i."parceiroId"=${tx.parceiroId} AND i.tentativas<3 AND
        ((i.estado='PENDENTE' AND i."proximaEm"<=clock_timestamp()) OR (i.estado='EM_EXECUCAO' AND i."expiraEm"<=clock_timestamp()))
      ORDER BY i."proximaEm",i."criadoEm",i.id LIMIT 1 FOR UPDATE OF i SKIP LOCKED
    ) UPDATE "ImportacaoRecebimentoJanelaTest" i SET estado='EM_EXECUCAO',tentativas=i.tentativas+1,posse=${randomUUID()}::uuid,
        "expiraEm"=clock_timestamp()+interval '90 seconds'
      FROM candidata c WHERE c.id=i.id AND i."parceiroId"=${tx.parceiroId}
      RETURNING i.id,i."janelaId",i."recebimentoId",i.tentativas,i.posse,i."expiraEm",c."appId",c."lojaId",c."conexaoId",c."merchantId"`;
    return reserva ?? null;
  });
}

/** Fixa a posse, o vínculo da loja e a liberação KDS até o commit da transação em curso. */
export async function importacaoDaJanelaAutorizada(tx: ClienteDoParceiro, r: ReservaImportacaoTest): Promise<boolean> {
  const [resultado] = await tx.sql<{ autorizada: boolean }>`SELECT erp_importacao_janela_test_autorizada(${r.id},${r.posse}::uuid) AS autorizada`;
  return resultado?.autorizada === true;
}

export type DesfechoImportacao = { estado: Exclude<EstadoImportacaoRecebimentoTest,'EM_EXECUCAO'>; httpOrders: number | null;
  revisao?: number; esperaSegundos?: number };

export async function concluirImportacaoDaJanela(cliente: ClienteDoParceiro, r: ReservaImportacaoTest, resultado: DesfechoImportacao) {
  const estado = resultado.estado === 'PENDENTE' && r.tentativas >= 3 ? 'FALHA' : resultado.estado;
  const espera = resultado.esperaSegundos ?? 30;
  const linhas = await cliente.sql`UPDATE "ImportacaoRecebimentoJanelaTest" SET estado=${estado}::"EstadoImportacaoRecebimentoTest",
    "proximaEm"=CASE WHEN ${estado}='PENDENTE' THEN clock_timestamp()+make_interval(secs=>${espera}::double precision) ELSE "proximaEm" END,
    "concluidoEm"=CASE WHEN ${estado}='PENDENTE' THEN NULL ELSE clock_timestamp() END, posse=NULL,"expiraEm"=NULL,
    "httpOrders"=${resultado.httpOrders},revisao=${resultado.revisao ?? null}
    WHERE "parceiroId"=${cliente.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid AND "expiraEm">clock_timestamp() RETURNING id`;
  return linhas.length === 1;
}
