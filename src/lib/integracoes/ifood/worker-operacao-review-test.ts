import { randomUUID } from 'node:crypto';
import type { OperacaoReviewTest, PrismaClient } from '@prisma/client';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { integracaoIfoodAtiva } from '../core/cofre';
import { origemDoPeriodoReview, prazoAtivoDaOrigem, travarReviewDaLoja } from '../core/consulta-periodo-review-test';
import { bloqueioPorRecusaReview, destinoReviewTeste, ehLeituraAvulsaReview, encerrarOperacoesVencidas } from '../core/operacao-review-test';
import type { DependenciasMerchantTest } from './merchant-worker-test';
import { executarOperacaoReview, type AlvoOperacaoReview, type DependenciasOperacaoReview, type ResultadoOperacaoReview } from './review-operacao-test';
import type { TipoOperacaoReview } from './review-resposta';

type Dependencias = DependenciasMerchantTest & Pick<DependenciasOperacaoReview, 'aguardar' | 'signal'>;

async function reservar(cliente: ClienteDoParceiro, comAlvo: boolean) {
  const [tarefa] = await cliente.sql<OperacaoReviewTest>`UPDATE "OperacaoReviewTest" SET posse=${randomUUID()}::uuid
    WHERE "parceiroId"=${cliente.parceiroId} AND id=(
      SELECT id FROM "OperacaoReviewTest" WHERE "parceiroId"=${cliente.parceiroId} AND situacao='PENDENTE'
        AND (${comAlvo} OR ("leituraAvulsa" AND operacao IN ('AUSENTE','LIMITE')))
        AND posse IS NULL AND "limiteEm">clock_timestamp()
      ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING *`;
  return tarefa;
}

/** A releitura exige a mesma posse do envio e nunca volta à etapa que autoriza o POST. */
async function revalidar(cliente: ClienteDoParceiro, r: OperacaoReviewTest, env: Dependencias['env'],
  etapa: 'consulta' | 'enviar' | 'reler' = 'consulta'): Promise<AlvoOperacaoReview | null> {
  if (r.leituraAvulsa && (etapa !== 'consulta' || !!env.IFOOD_REVIEW_TEST_ALVO ||
      !ehLeituraAvulsaReview(r.operacao) || r.revisao !== null || r.enviadoEm !== null)) return null;
  return cliente.transacao(async tx => {
    await travarReviewDaLoja(tx, r.lojaId);
    const origem = await origemDoPeriodoReview(tx, r.lojaId, true);
    if (!origem || (!r.leituraAvulsa && !destinoReviewTeste(env, tx.parceiroId, origem, r.usuarioId)) ||
        await prazoAtivoDaOrigem(tx, origem)) return null;
    const [alvo] = await tx.sql<Pick<AlvoOperacaoReview, 'avaliacaoId' | 'de' | 'ate' | 'texto' | 'fatosVersao'>>`
      SELECT c."avaliacaoRef" AS "avaliacaoId",q."inicioApi" AS de,q."fimApi" AS ate,v.texto,v."fatosVersao"
      FROM "OperacaoReviewTest" o
      JOIN "CasoReview" c ON c."parceiroId"=o."parceiroId" AND c."sugestaoId"=o."sugestaoId"
      JOIN "ConsultaPeriodoReviewTest" q ON q."parceiroId"=o."parceiroId" AND q.id=o."reciboId"
      LEFT JOIN "ReviewSugestaoRevisao" v ON v."parceiroId"=o."parceiroId" AND v."sugestaoId"=o."sugestaoId" AND v.numero=o.revisao
      WHERE o."parceiroId"=${tx.parceiroId} AND o.id=${r.id} AND o.posse=${r.posse}::uuid
        AND o."leituraAvulsa"=${r.leituraAvulsa} AND o.operacao=${r.operacao} AND o."usuarioId"=${r.usuarioId}
        AND (NOT o."leituraAvulsa" OR erp_autor_leitura_avulsa_review_test(o."lojaId",o."reciboId",o."sugestaoId",o."usuarioId"))
        AND CASE WHEN ${etapa === 'reler'} THEN o.situacao='ENVIANDO' AND o."enviadoEm">clock_timestamp()-interval '90 seconds'
          ELSE o.situacao='PENDENTE' AND o."limiteEm">clock_timestamp() END
        AND erp_operacao_review_test_valida(o.operacao,o."lojaId",o."reciboId",o."sugestaoId",o.revisao,o."usuarioId")`;
    if (!alvo) return null;
    if (etapa === 'enviar') {
      if (alvo.texto === null || await bloqueioPorRecusaReview(tx, r.sugestaoId, r.operacao, alvo.texto)) return null;
      const linhas = await tx.sql`UPDATE "OperacaoReviewTest" SET situacao='ENVIANDO',"enviadoEm"=clock_timestamp()
        WHERE "parceiroId"=${tx.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid AND situacao='PENDENTE'
          AND "limiteEm">clock_timestamp() RETURNING id`;
      if (!linhas.length) return null;
    }
    return { ...alvo, operacao: r.operacao as TipoOperacaoReview, appId: origem.appId, merchantId: origem.merchantId };
  });
}

async function executar(cliente: ClienteDoParceiro, r: OperacaoReviewTest, d: Dependencias) {
  let resultado: ResultadoOperacaoReview = { situacao: 'BLOQUEADA', motivo: 'origem-indisponivel', http: null, chamadas: [], retomarEm: null };
  try {
    const alvo = await revalidar(cliente, r, d.env);
    if (alvo) resultado = await executarOperacaoReview(alvo, { ...d,
      confirmar: async aposEnvio => Boolean(await revalidar(cliente, r, d.env, aposEnvio ? 'reler' : 'consulta')),
      antesDeEnviar: async () => !r.leituraAvulsa && Boolean(await revalidar(cliente, r, d.env, 'enviar')),
    });
  } catch {
    // O banco distingue uma interrupção antes do envio de uma resposta perdida depois do commit.
  }
  await cliente.sql`UPDATE "OperacaoReviewTest" SET
    situacao=CASE WHEN operacao NOT IN ('RESPONDER','CONFLITO') THEN ${resultado.situacao}
      WHEN "enviadoEm" IS NULL THEN 'BLOQUEADA' WHEN ${resultado.situacao}='BLOQUEADA' THEN 'INCERTA' ELSE ${resultado.situacao} END,
    motivo=${resultado.motivo},http=${resultado.http}::integer,chamadas=${JSON.stringify(resultado.chamadas)}::jsonb,
    "retomarEm"=${resultado.retomarEm}::timestamptz,"concluidoEm"=clock_timestamp(),posse=NULL
    WHERE "parceiroId"=${cliente.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid
      AND situacao IN ('PENDENTE','ENVIANDO') RETURNING id`;
}

/** Sem alvo de envio, o worker só pode assumir as leituras autorizadas individualmente. */
export async function processarUmaOperacaoReviewTest(parceiroId: string, d: Dependencias, banco?: PrismaClient) {
  if (d.signal?.aborted || d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const comAlvo = !!d.env.IFOOD_REVIEW_TEST_ALVO;
  const cliente = doParceiro(parceiroId, banco);
  const pendencias = await cliente.sql`SELECT id FROM "OperacaoReviewTest" WHERE "parceiroId"=${parceiroId}
    AND situacao IN ('PENDENTE','ENVIANDO') AND (${comAlvo} OR ("leituraAvulsa" AND operacao IN ('AUSENTE','LIMITE'))) LIMIT 1`;
  if (!pendencias.length) return;
  await encerrarOperacoesVencidas(cliente);
  const tarefa = await reservar(cliente, comAlvo);
  if (tarefa) await executar(cliente, tarefa, d);
}
