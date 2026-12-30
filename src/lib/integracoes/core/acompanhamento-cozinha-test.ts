import type { JanelaEventsTest } from '@prisma/client';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import { mesmaOrigemOferta } from '../ifood/oferta-ficha';
import { ofertaDaReleitura } from './releitura-oferta-catalog-test';

// O acompanhamento automático só começa uma rodada se couber a posse inteira.
// O limite já inclui a rede (polling e ACK de até 20 s cada) e a gravação do recibo.
export const POSSE_RODADA_SEGUNDOS = 45;

type Situacao = 'AGUARDANDO' | 'ATIVO' | 'INTERROMPIDO' | 'ENCERRADO';
type Origem = Pick<JanelaEventsTest, 'conexaoId' | 'appId'>;
type Alvo = Pick<JanelaEventsTest, 'ofertaId' | 'conexaoId' | 'appId' | 'lojaId' | 'marcaId' | 'merchantId' | 'usuarioId'> & {
  acompanhamentoPedidoId: string;
  acompanharAte: Date;
  situacao: Situacao;
};

export function chaveDaJanela(parceiroId: string, conexaoId: string, appId: string) {
  return JSON.stringify(['janela-events-test', parceiroId, conexaoId, appId]);
}

/**
 * Só continua a cadeia iniciada pela janela manual que importou o pedido comandado.
 * Outra janela manual, falha ou posse interrompida encerram essa cadeia. A janela pode
 * vencer antes da 10ª leitura pelo tempo de rede. Só uma sequência íntegra continua,
 * sempre com o prazo absoluto da criação no iFood, inclusive após reentrega.
 */
async function alvoDaCozinha(tx: ClienteDoParceiro, janelaId: string | null, loteGravado = false, consulta?: Origem | string) {
  const consultaPedidoId = typeof consulta === 'string' ? consulta : null;
  const origem = typeof consulta === 'object' ? consulta : null;
  const [alvo] = await tx.sql<Alvo>`
    WITH candidatos AS (
    SELECT j."ofertaId",j."conexaoId",j."appId",j."lojaId",j."marcaId",j."merchantId",c."usuarioId",
      p.id AS "acompanhamentoPedidoId",p."criadoNoIfoodEm" + interval '60 minutes' AS "acompanharAte",
      ultima.id, ultima."solicitadoEm", ultima."concluidoEm", c."enviadoEm", c.id AS "comandoId",
      CASE
        WHEN p."criadoNoIfoodEm"<=clock_timestamp()-interval '60 minutes' OR p.estado IN ('CONCLUDED','CANCELLED')
          OR (NOT ${loteGravado} AND EXISTS (
            SELECT 1 FROM "IntegracaoEventoIfood" e
            WHERE e."parceiroId"=p."parceiroId" AND e."lojaId"=p."lojaId" AND e.ambiente=p.ambiente
              AND e."merchantId"=p."merchantId" AND e."pedidoId"=p."pedidoExternoId"
              AND (e.categoria='FOOD' OR e.categoria IS NULL) AND e."codigoCompleto" IN ('CONCLUDED','CANCELLED')
          )) THEN 'ENCERRADO'
        WHEN ultima.estado='ABERTA' AND ultima."limiteEm">clock_timestamp()
          AND (ultima.posse IS NULL OR ultima."expiraEm">clock_timestamp()) THEN 'ATIVO'
        WHEN ultima.estado IN ('COM_EVENTOS','SEM_EVENTOS') OR (
          ((ultima.estado='ABERTA' AND ultima."limiteEm"<=clock_timestamp())
            OR (ultima.estado='EXPIRADA' AND ultima."concluidoEm"<=clock_timestamp()))
          AND ultima."acompanhamentoPedidoId" IS NOT NULL AND ultima.posse IS NULL AND ultima.tentativas>0
          AND ultima.tentativas=ultima."rodadasConfirmadas" AND ultima."httpPolling" IN (200,204)
          AND ultima.ack IN ('aceito','sem-lote-disponivel')
        ) THEN 'AGUARDANDO'
        ELSE 'INTERROMPIDO' END AS situacao
    FROM "ComandoCozinhaTest" c
    JOIN "PedidoVenda" p ON p.id=c."pedidoId" AND p."parceiroId"=c."parceiroId" AND p.ambiente='TEST'
      AND (p."lojaId",p."conexaoId",p."appId",p."merchantId")=(c."lojaId",c."conexaoId",c."appId",c."merchantId")
    JOIN "LiberacaoDeModulo" l ON l."parceiroId"=p."parceiroId" AND l.modulo='pedidos-na-cozinha' AND l.liberado
    JOIN "IntegracaoEventoIfoodAck" a ON a."parceiroId"=p."parceiroId" AND a."appId"=p."appId" AND a."eventoInternoId"=p."eventoInternoId"
    JOIN "ImportacaoRecebimentoJanelaTest" i ON i."parceiroId"=p."parceiroId" AND i."recebimentoId"=a.id
      AND i.estado IN ('IMPORTADO','JA_IMPORTADO') AND i."concluidoEm"<=c."enviadoEm"
    JOIN "JanelaEventsTest" j ON j.id=i."janelaId" AND j."parceiroId"=p."parceiroId" AND j.estado='COM_EVENTOS'
      AND j."importarPedidos" AND j."acompanhamentoPedidoId" IS NULL
      AND (j."lojaId",j."conexaoId",j."appId",j."merchantId")=(p."lojaId",p."conexaoId",p."appId",p."merchantId")
    JOIN LATERAL (
      SELECT x.* FROM "JanelaEventsTest" x
      WHERE x."parceiroId"=j."parceiroId" AND x."conexaoId"=j."conexaoId" AND x."appId"=j."appId"
      ORDER BY x."solicitadoEm" DESC,x.id DESC LIMIT 1
    ) ultima ON ultima.id=j.id OR (ultima."acompanhamentoPedidoId" IS NOT NULL AND ultima."ofertaId"=j."ofertaId"
      AND ultima."lojaId"=j."lojaId" AND ultima."merchantId"=j."merchantId" AND ultima."marcaId" IS NOT DISTINCT FROM j."marcaId"
      AND ultima."usuarioId"=c."usuarioId"
      -- O polling é da loja. Compartilhar o resultado apenas entre pedidos que
      -- vieram juntos na última janela manual, nunca entre janelas sucessivas.
      AND NOT EXISTS (
        SELECT 1 FROM "JanelaEventsTest" m WHERE m."parceiroId"=j."parceiroId"
          AND m."conexaoId"=j."conexaoId" AND m."appId"=j."appId" AND m."acompanhamentoPedidoId" IS NULL
          AND (m."solicitadoEm",m.id)>(j."solicitadoEm",j.id)
      )
      AND (ultima."acompanhamentoPedidoId"=p.id OR EXISTS (
        SELECT 1 FROM "PedidoVenda" outro
        JOIN "IntegracaoEventoIfoodAck" r ON r."parceiroId"=outro."parceiroId" AND r."appId"=outro."appId"
          AND r."eventoInternoId"=outro."eventoInternoId" AND r."ackAceitoEm" IS NOT NULL
        JOIN "ImportacaoRecebimentoJanelaTest" ir ON ir."parceiroId"=r."parceiroId" AND ir."recebimentoId"=r.id
          AND ir."janelaId"=j.id AND ir.estado IN ('IMPORTADO','JA_IMPORTADO')
        WHERE outro."parceiroId"=j."parceiroId" AND outro.id=ultima."acompanhamentoPedidoId" AND outro.ambiente='TEST'
          AND (outro."lojaId",outro."conexaoId",outro."appId",outro."merchantId")=(j."lojaId",j."conexaoId",j."appId",j."merchantId")
      )))
    WHERE c."parceiroId"=${tx.parceiroId} AND c.acao<>'MOTIVOS' AND c.situacao IN ('ENVIANDO','ACEITO','INCERTO')
      -- Durante uma rodada só o pedido que a abriu pode validar sua posse.
      AND (${janelaId}::text IS NULL OR ultima."acompanhamentoPedidoId"=p.id)
      AND (${origem?.conexaoId ?? null}::text IS NULL OR (c."conexaoId",c."appId")=(${origem?.conexaoId ?? null},${origem?.appId ?? null}))
      AND CASE WHEN ${consultaPedidoId}::text IS NULL THEN c."solicitadoEm">statement_timestamp()-interval '60 minutes'
               ELSE c."pedidoId"=${consultaPedidoId} END
      AND (p.revisao,p."detalheSha256")=(c.revisao,c."detalheSha256")
      AND c."enviadoEm" BETWEEN p."criadoNoIfoodEm" AND clock_timestamp()
      -- A reentrega de PLACED deixa o ACK original pendente até o envio desta rodada.
      AND CASE WHEN ${loteGravado} THEN erp_operador_cozinha_test_ativo(c."usuarioId")
               ELSE erp_origem_cozinha_test_ativa(p.id,c."usuarioId") END
    )
    SELECT "ofertaId","conexaoId","appId","lojaId","marcaId","merchantId","usuarioId","acompanhamentoPedidoId","acompanharAte",situacao
    FROM candidatos
    WHERE CASE
      WHEN ${consultaPedidoId}::text IS NOT NULL THEN true
      WHEN ${origem !== null} THEN situacao IN ('ATIVO','AGUARDANDO')
      WHEN ${janelaId}::text IS NULL THEN situacao='AGUARDANDO' AND "concluidoEm"<=clock_timestamp()-interval '30 seconds'
        AND "acompanharAte">clock_timestamp()+make_interval(secs => ${POSSE_RODADA_SEGUNDOS})
      ELSE id=${janelaId} AND situacao='ATIVO' END
    ORDER BY "solicitadoEm","enviadoEm" DESC,"comandoId" LIMIT 1`;
  return alvo ?? null;
}

/** Usa a mesma trava, fila e posse das solicitações manuais. Nunca solicita Orders. */
export async function abrirAcompanhamentoCozinha(tx: ClienteDoParceiro) {
  const alvo = await alvoDaCozinha(tx, null);
  if (!alvo) return;
  const chave = chaveDaJanela(tx.parceiroId, alvo.conexaoId, alvo.appId);
  const [trava] = await tx.sql<{ obtida: boolean }>`SELECT pg_try_advisory_xact_lock(hashtextextended(${chave},0)) AS obtida`;
  if (!trava.obtida) return;
  const vigente = await alvoDaCozinha(tx, null);
  if (!vigente || !mesmaOrigemOferta(alvo, vigente) || alvo.acompanhamentoPedidoId !== vigente.acompanhamentoPedidoId) return;
  const oferta = await ofertaDaReleitura(tx, vigente.ofertaId);
  if (!oferta?.atual || !mesmaOrigemOferta(vigente, oferta)) return;
  const { acompanharAte, situacao, ...dados } = vigente;
  if (situacao !== 'AGUARDANDO') return;
  const janela = await tx.janelaEventsTest.create({ data: { ...dados, parceiroId: tx.parceiroId, importarPedidos: false } });
  return { ...janela, acompanharAte };
}

export async function prazoAcompanhamentoCozinha(tx: ClienteDoParceiro, janelaId: string, pedidoId: string, loteGravado = false) {
  const alvo = await alvoDaCozinha(tx, janelaId, loteGravado);
  return alvo?.acompanhamentoPedidoId === pedidoId ? alvo.acompanharAte : null;
}

export async function cozinhaAcompanhaOrigem(tx: ClienteDoParceiro, origem: Origem) {
  return !!await alvoDaCozinha(tx, null, false, origem);
}

/** A cozinha lê a mesma decisão do worker, inclusive enquanto aguarda os 30 s entre janelas. */
export async function situacaoAcompanhamentoCozinha(tx: ClienteDoParceiro, pedidoId: string): Promise<Situacao | null> {
  const alvo = await alvoDaCozinha(tx, null, false, pedidoId);
  if (!alvo) {
    const enviado = await tx.comandoCozinhaTest.findFirst({ where: {
      pedidoId, acao: { not: 'MOTIVOS' }, enviadoEm: { not: null }, situacao: { in: ['ENVIANDO','ACEITO','INCERTO'] },
    }, select: { id: true } });
    return enviado ? 'INTERROMPIDO' : null;
  }
  if (alvo.situacao === 'ENCERRADO') return 'ENCERRADO';
  const oferta = await ofertaDaReleitura(tx, alvo.ofertaId);
  return oferta?.atual && mesmaOrigemOferta(alvo, oferta) ? alvo.situacao : 'INTERROMPIDO';
}
