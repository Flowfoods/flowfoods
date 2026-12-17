import { randomUUID } from 'node:crypto';
import type { ComandoCozinhaTest, PrismaClient } from '@prisma/client';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { integracaoIfoodAtiva } from '../core/cofre';
import { conferirCozinhaTest, travarComandosCozinhaTest, type AcaoCozinhaTest } from '../core/comando-cozinha-test';
import { comPossePedidoIfoodTest, type PosseAnalytics } from '../core/posse-analytics';
import { enviarComandoCozinhaTest, type ResultadoComandoCozinhaTest } from './cozinha-comandos-test';
import type { DependenciasMerchantTest } from './merchant-worker-test';

async function reservar(cliente: ClienteDoParceiro) {
  const [tarefa] = await cliente.sql<ComandoCozinhaTest>`UPDATE "ComandoCozinhaTest" SET posse=${randomUUID()}::uuid
    WHERE "parceiroId"=${cliente.parceiroId} AND id=(
      SELECT id FROM "ComandoCozinhaTest" WHERE "parceiroId"=${cliente.parceiroId} AND situacao='PENDENTE'
        AND posse IS NULL AND "limiteEm">clock_timestamp()
      ORDER BY "limiteEm",id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING *`;
  return tarefa;
}

async function revalidar(cliente: ClienteDoParceiro, c: ComandoCozinhaTest, enviar = false) {
  return cliente.transacao(async tx => {
    await travarComandosCozinhaTest(tx, c.pedidoId);
    const atual = await conferirCozinhaTest(tx, c.usuarioId, c.lojaId, c.pedidoId, c.id);
    const acao = c.acao as AcaoCozinhaTest;
    if (!atual || atual.operacao.agora >= c.limiteEm || !atual.operacao.acoes.includes(acao)) return null;
    const { pedido: p, observado } = atual;
    if (p.revisao !== c.revisao || p.detalheSha256 !== c.detalheSha256 || observado.estado !== c.estadoObservado ||
        p.appId !== c.appId || p.conexaoId !== c.conexaoId || p.merchantId !== c.merchantId) return null;
    // Este commit antecede o único POST. A partir dele nem uma queda do worker autoriza reenviar.
    const linhas = enviar
      ? await tx.sql`UPDATE "ComandoCozinhaTest" SET situacao='ENVIANDO',"enviadoEm"=clock_timestamp()
          WHERE "parceiroId"=${tx.parceiroId} AND id=${c.id} AND posse=${c.posse}::uuid AND situacao='PENDENTE'
            AND "limiteEm">clock_timestamp() RETURNING id`
      : await tx.sql`SELECT id FROM "ComandoCozinhaTest" WHERE "parceiroId"=${tx.parceiroId} AND id=${c.id}
          AND posse=${c.posse}::uuid AND situacao='PENDENTE' AND "limiteEm">clock_timestamp()`;
    if (!linhas.length) return null;
    return { appId: p.appId, ambiente: 'TEST' as const, merchantId: p.merchantId, pedidoExternoId: p.pedidoExternoId,
      numeroExibicao: p.numeroExibicao, criadoNoIfoodEm: p.criadoNoIfoodEm, estado: observado.estado, modalidade: p.modalidade,
      orderTiming: p.orderTiming, deliveredBy: p.deliveredBy, detalheSha256: p.detalheSha256, acao };
  });
}

async function executar(cliente: ClienteDoParceiro, c: ComandoCozinhaTest, posse: PosseAnalytics, d: DependenciasMerchantTest) {
  let limitado = false;
  let resultado: ResultadoComandoCozinhaTest = { situacao: 'BLOQUEADO', http: null, motivo: 'origem-indisponivel' };
  try {
    const alvo = await revalidar(cliente, c);
    if (alvo) resultado = await enviarComandoCozinhaTest(alvo, {
      env: d.env, buscarApp: d.buscarApp, armazem: d.armazem,
      transporte: async req => {
        const resposta = await d.transporte(req);
        if (resposta.status === 429) limitado = true;
        return resposta;
      },
      confirmar: async () => await posse.confirmar() && Boolean(await revalidar(cliente, c)),
      antesDeEnviar: async () => await posse.confirmar() && Boolean(await revalidar(cliente, c, true)),
    });
  } catch {
    // O banco distingue uma interrupção antes do envio de uma resposta perdida após o commit.
  }
  const motivo = /^[a-z0-9-]{1,64}$/.test(resultado.motivo) ? resultado.motivo : 'falha';
  await cliente.sql`UPDATE "ComandoCozinhaTest" SET
    situacao=CASE WHEN "enviadoEm" IS NULL THEN 'BLOQUEADO' WHEN ${resultado.situacao}='BLOQUEADO' THEN 'INCERTO'
      ELSE ${resultado.situacao} END, motivo=${motivo}, http=${limitado ? 429 : resultado.http}::integer, "concluidoEm"=clock_timestamp(), posse=NULL
    WHERE "parceiroId"=${cliente.parceiroId} AND id=${c.id} AND posse=${c.posse}::uuid
      AND situacao IN ('PENDENTE','ENVIANDO') RETURNING id`;
}

/** Somente o worker da integração tem acesso à credencial. Compartilha a posse de Orders com a importação. */
export async function processarUmComandoCozinhaTest(parceiroId: string, d: DependenciasMerchantTest, banco?: PrismaClient) {
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId, banco);
  const pendencias = await cliente.sql`SELECT id FROM "ComandoCozinhaTest" WHERE "parceiroId"=${parceiroId}
    AND situacao IN ('PENDENTE','ENVIANDO') LIMIT 1`;
  if (!pendencias.length) return;
  await cliente.sql`UPDATE "ComandoCozinhaTest" SET situacao=CASE WHEN "enviadoEm" IS NULL THEN 'BLOQUEADO' ELSE 'INCERTO' END,
    motivo='prazo-encerrado',"concluidoEm"=clock_timestamp(),posse=NULL
    WHERE "parceiroId"=${parceiroId} AND ((situacao='PENDENTE' AND "limiteEm"<=clock_timestamp())
      OR (situacao='ENVIANDO' AND "enviadoEm"<=clock_timestamp()-interval '90 seconds')) RETURNING id`;
  await comPossePedidoIfoodTest(d.env.DATABASE_URL ?? '', async posse => {
    const tarefa = await reservar(cliente);
    if (tarefa) await executar(cliente, tarefa, posse, d);
  });
}
