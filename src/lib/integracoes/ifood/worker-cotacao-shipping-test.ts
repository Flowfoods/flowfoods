import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { CotacaoShippingTest, PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { appPorId } from '../core/apps';
import { armazemDoBanco } from '../core/armazem-token';
import { integracaoIfoodAtiva } from '../core/cofre';
import { encerrarCotacoesVencidas, PONTO_SHIPPING_TEST } from '../core/cotacao-shipping-test';
import type { DependenciasMerchantTest } from './merchant-worker-test';
import { consultarCotacaoShippingTest } from './shipping-cotacao-test';
import { processarUmPedidoOutsideTest } from './worker-pedido-outside-test';
import { transporteFetch, type Transporte } from './transporte';

type Dependencias = DependenciasMerchantTest & { signal?: AbortSignal };
type Tarefa = CotacaoShippingTest & { posse: string };
type Resultado = Awaited<ReturnType<typeof consultarCotacaoShippingTest>>;

function ativo({ env, signal }: Pick<Dependencias, 'env' | 'signal'>) {
  return !signal?.aborted && env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(env);
}

/** Uma posse abandonada termina bloqueada. Nunca há nova tentativa da mesma solicitação. */
async function reservar(cliente: ClienteDoParceiro) {
  return cliente.transacao(async tx => {
    await encerrarCotacoesVencidas(tx);
    const [tarefa] = await tx.sql<Tarefa>`UPDATE "CotacaoShippingTest" SET posse=${randomUUID()}::uuid
      WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE' AND posse IS NULL AND id=(
        SELECT id FROM "CotacaoShippingTest" WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE'
          AND posse IS NULL AND "limiteEm">clock_timestamp()
        ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) RETURNING *`;
    return tarefa;
  });
}

async function vigente(cliente: ClienteDoParceiro, r: Tarefa) {
  // A função trava o vínculo durante a conferência local. A transação termina antes do HTTP.
  const [atual] = await cliente.transacao(tx => tx.sql`SELECT id FROM "CotacaoShippingTest" r
    WHERE r."parceiroId"=${cliente.parceiroId} AND r.id=${r.id} AND r.posse=${r.posse}::uuid
      AND r.situacao='PENDENTE' AND r."limiteEm">clock_timestamp() AND r.ponto=${PONTO_SHIPPING_TEST.id}
      AND r."appId"=${r.appId} AND r."merchantId"=${r.merchantId} AND r."lojaId"=${r.lojaId}
      AND r."conexaoId"=${r.conexaoId} AND r."moduloId"=${r.moduloId} AND r."usuarioId"=${r.usuarioId}
      AND r."marcaId" IS NOT DISTINCT FROM ${r.marcaId}::text AND erp_cotacao_shipping_test_valida(r)`);
  return !!atual;
}

async function consultar(cliente: ClienteDoParceiro, r: Tarefa, d: Dependencias): Promise<Resultado> {
  if (r.ponto !== PONTO_SHIPPING_TEST.id || !ativo(d) || !await vigente(cliente, r)) {
    return { ok: false, http: null, motivo: 'origem-indisponivel' };
  }
  let bloqueio: string | null = null;
  const transporte: Transporte = async pedido => {
    if (!bloqueio && (!ativo(d) || !await vigente(cliente, r))) bloqueio = 'origem-indisponivel';
    const restante = r.limiteEm.getTime() - Date.now();
    if (restante <= 0) bloqueio = 'prazo-vencido';
    if (bloqueio || !ativo(d)) throw new Error('Consulta Shipping TEST interrompida.');
    const resposta = await d.transporte({ ...pedido, tempoMaximoMs: Math.min(restante, pedido.tempoMaximoMs) });
    if (resposta.status === 401 || resposta.status === 403) bloqueio = 'sem-permissao';
    if (resposta.status === 429) bloqueio = 'limite-ifood';
    return resposta;
  };
  const resultado = await consultarCotacaoShippingTest({
    appId: r.appId, ambiente: 'TEST', merchantId: r.merchantId,
    latitude: PONTO_SHIPPING_TEST.latitude, longitude: PONTO_SHIPPING_TEST.longitude,
  }, { ...d, transporte });
  return bloqueio ? { ok: false, motivo: bloqueio, http: resultado.http } : resultado;
}

async function concluir(cliente: ClienteDoParceiro, r: Tarefa, d: Dependencias, resultado: Resultado) {
  // Publicação condicional na mesma instrução que revalida a origem, a posse, o prazo e a validade da cotação.
  if (resultado.ok && ativo(d)) {
    const c = resultado.cotacao;
    const [gravada] = await cliente.sql`UPDATE "CotacaoShippingTest" r SET situacao='COTADA', posse=NULL,
      "concluidoEm"=clock_timestamp(), http=200, motivo=NULL, "cotacaoId"=${c.id}::uuid,
      "criadaEm"=${c.criadaEm}::timestamptz, "expiraEm"=${c.expiraEm}::timestamptz,
      "distanciaMetros"=${c.distanciaMetros}::integer,"minSegundos"=${c.minSegundos}::integer,
      "maxSegundos"=${c.maxSegundos}::integer,"liquidoCentavos"=${c.liquidoCentavos}::integer
      WHERE r."parceiroId"=${cliente.parceiroId} AND r.id=${r.id} AND r.posse=${r.posse}::uuid
        AND r.situacao='PENDENTE' AND r."limiteEm">clock_timestamp() AND r.ponto=${PONTO_SHIPPING_TEST.id}
        AND r."appId"=${r.appId} AND r."merchantId"=${r.merchantId} AND r."lojaId"=${r.lojaId}
        AND r."conexaoId"=${r.conexaoId} AND r."moduloId"=${r.moduloId} AND r."usuarioId"=${r.usuarioId}
        AND r."marcaId" IS NOT DISTINCT FROM ${r.marcaId}::text AND erp_cotacao_shipping_test_valida(r)
        AND ${c.expiraEm}::timestamptz>clock_timestamp() RETURNING id`;
    if (gravada) return;
  }
  const motivo = resultado.ok ? 'origem-indisponivel' : resultado.motivo;
  await cliente.sql`UPDATE "CotacaoShippingTest" SET situacao='BLOQUEADA', posse=NULL,
    "concluidoEm"=clock_timestamp(), http=${resultado.http}::integer,
    motivo=CASE WHEN "limiteEm"<=clock_timestamp() THEN 'prazo-vencido' ELSE ${motivo} END
    WHERE "parceiroId"=${cliente.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid
      AND situacao='PENDENTE' RETURNING id`;
}

export async function processarUmaCotacaoShippingTest(parceiroId: string, d: Dependencias, banco?: PrismaClient) {
  if (!ativo(d)) return;
  const cliente = doParceiro(parceiroId, banco);
  const tarefa = await reservar(cliente);
  if (!tarefa) return;
  let resultado: Resultado;
  try { resultado = await consultar(cliente, tarefa, d); }
  catch { resultado = { ok: false, motivo: 'consulta-interrompida', http: null }; }
  await concluir(cliente, tarefa, d, resultado);
}

/** Roda separadamente da recepção de pedidos. Só consome solicitações explícitas de parceiros de homologação. */
export async function executarRotinaCotacaoShippingTest(signal: AbortSignal, aoFalhar: () => void) {
  let ultimo = '';
  while (!signal.aborted) {
    try {
      if (ativo({ env: process.env, signal })) {
        const parceiro = await prisma.parceiroFlow.findFirst({
          where: { id: { gt: ultimo }, status: 'ATIVO', homologacaoDeIntegracao: true },
          select: { id: true }, orderBy: { id: 'asc' },
        });
        ultimo = parceiro?.id ?? '';
        if (parceiro) {
          const dependencias = { env: process.env, signal, buscarApp: appPorId, armazem: armazemDoBanco, transporte: transporteFetch };
          await processarUmaCotacaoShippingTest(parceiro.id, dependencias);
          await processarUmPedidoOutsideTest(parceiro.id, dependencias);
        }
      }
    } catch { aoFalhar(); }
    await esperar(5_000, undefined, { signal }).catch((erro: unknown) => { if (!signal.aborted) throw erro; });
  }
}
