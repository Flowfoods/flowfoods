import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { ConsultaMerchantTest, PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { appPorId } from '../core/apps';
import { armazemDoBanco } from '../core/armazem-token';
import { integracaoIfoodAtiva } from '../core/cofre';
import { encerrarConsultasMerchantVencidas, resultadoMerchantTest } from '../core/consulta-merchant-test';
import { concluirCiclo, referenciaPausaPendente, reservarCiclo, salvarBackupCiclo, vigenteCiclo } from '../core/ciclo-merchant-test';
import { executarCicloMerchantTest } from './executar-ciclo-merchant-test';
import { consultarPainelMerchantTest, type ResultadoPainelMerchantTest } from './consultar-painel-merchant-test';
import type { DependenciasMerchantTest } from './merchant-worker-test';
import { transporteFetch, type Transporte } from './transporte';

type Dependencias = DependenciasMerchantTest & { signal?: AbortSignal };
type Tarefa = ConsultaMerchantTest & { posse: string };

function ativo({ env, signal }: Pick<Dependencias, 'env' | 'signal'>) {
  return !signal?.aborted && env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(env);
}

function bloquear(motivo: string): ResultadoPainelMerchantTest {
  return { situacao: 'BLOQUEADA', motivo, resultado: null };
}

// Não há nova posse após falha do processo. Uma solicitação expirada só pode ser encerrada.
async function reservar(cliente: ClienteDoParceiro) {
  return cliente.transacao(async tx => {
    await encerrarConsultasMerchantVencidas(tx);
    const [tarefa] = await tx.sql<Tarefa>`UPDATE "ConsultaMerchantTest" SET posse=${randomUUID()}::uuid
      WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE' AND posse IS NULL AND id=(
        SELECT id FROM "ConsultaMerchantTest" WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE'
          AND posse IS NULL AND "limiteEm">clock_timestamp()
        ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) RETURNING *`;
    return tarefa;
  });
}

// O gatilho torna imutáveis os campos de origem. Revalidar a autorização fora do HTTP e antes de cada chamada.
async function vigente(cliente: ClienteDoParceiro, r: Tarefa) {
  const [atual] = await cliente.transacao(tx => tx.sql`SELECT id FROM "ConsultaMerchantTest" r
    WHERE r."parceiroId"=${cliente.parceiroId} AND r.id=${r.id} AND r.posse=${r.posse}::uuid
      AND r.situacao='PENDENTE' AND r."limiteEm">clock_timestamp() AND erp_consulta_merchant_test_valida(r)`);
  return !!atual;
}

async function consultar(cliente: ClienteDoParceiro, r: Tarefa, d: Dependencias) {
  if (!ativo(d) || !await vigente(cliente, r)) return bloquear('origem-indisponivel');
  let revogada = false;
  const transporte: Transporte = async pedido => {
    if (!ativo(d) || !await vigente(cliente, r)) revogada = true;
    const restante = r.limiteEm.getTime() - Date.now();
    if (revogada || restante <= 0 || !ativo(d)) {
      revogada = true;
      throw new Error('Leitura Merchant interrompida.');
    }
    return d.transporte({ ...pedido, tempoMaximoMs: Math.min(restante, pedido.tempoMaximoMs) });
  };
  const leitura = await consultarPainelMerchantTest({
    ambiente: 'TEST', parceiroId: r.parceiroId, lojaId: r.lojaId, appId: r.appId, conexaoId: r.conexaoId,
    merchantId: r.merchantId, marcaId: r.marcaId, marcaAtiva: true,
  }, { ...d, transporte, repetirTokenAposLimite: false,
    lerPausaPendente: () => referenciaPausaPendente(cliente, r) });
  return revogada ? bloquear('origem-indisponivel') : leitura;
}

async function concluir(cliente: ClienteDoParceiro, r: Tarefa, d: Dependencias, leitura: ResultadoPainelMerchantTest) {
  const resumo = resultadoMerchantTest(leitura.situacao, leitura.resultado);
  if (resumo && ativo(d)) {
    const [gravada] = await cliente.sql`UPDATE "ConsultaMerchantTest" r SET situacao=${leitura.situacao},
      posse=NULL, "concluidoEm"=clock_timestamp(), motivo=${leitura.motivo}, resultado=${JSON.stringify(resumo)}::jsonb
      WHERE r."parceiroId"=${cliente.parceiroId} AND r.id=${r.id} AND r.posse=${r.posse}::uuid
        AND r.situacao='PENDENTE' AND r."limiteEm">clock_timestamp() AND erp_consulta_merchant_test_valida(r)
      RETURNING id`;
    if (gravada) return;
  }
  const motivo = leitura.situacao === 'BLOQUEADA' ? leitura.motivo : !resumo ? 'recibo-invalido' : 'origem-indisponivel';
  await cliente.sql`UPDATE "ConsultaMerchantTest" SET situacao='BLOQUEADA', posse=NULL, "concluidoEm"=clock_timestamp(),
      motivo=CASE WHEN "limiteEm"<=clock_timestamp() THEN 'prazo-vencido' ELSE ${motivo} END
    WHERE "parceiroId"=${cliente.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid
      AND situacao='PENDENTE' RETURNING id`;
}

export async function processarUmaConsultaMerchantTest(parceiroId: string, d: Dependencias, banco?: PrismaClient) {
  if (!ativo(d)) return;
  const cliente = doParceiro(parceiroId, banco);
  const tarefa = await reservar(cliente);
  if (!tarefa) return;
  let resultado: ResultadoPainelMerchantTest;
  try { resultado = await consultar(cliente, tarefa, d); }
  catch { resultado = bloquear('consulta-interrompida'); }
  await concluir(cliente, tarefa, d, resultado);
}

/** Uma só posse, tanto no ensaio como na recuperação. A expiração nunca redispara uma escrita. */
export async function processarUmCicloMerchantTest(parceiroId: string, d: Dependencias, banco?: PrismaClient) {
  if (!ativo(d)) return;
  const cliente = doParceiro(parceiroId, banco);
  const r = await reservarCiclo(cliente);
  if (!r) return;
  let revogada = false;
  const transporte: Transporte = async pedido => {
    if (!ativo(d) || !await vigenteCiclo(cliente, r)) revogada = true;
    const restante = r.limiteEm.getTime() - Date.now();
    if (revogada || restante < 1000 || !ativo(d)) {
      revogada = true;
      throw new Error('Ciclo Merchant interrompido.');
    }
    return d.transporte({ ...pedido, tempoMaximoMs: Math.min(restante, pedido.tempoMaximoMs, 10_000) });
  };
  const resultado = await executarCicloMerchantTest({
    origem: { ambiente: 'TEST', parceiroId: r.parceiroId, lojaId: r.lojaId, appId: r.appId,
      conexaoId: r.conexaoId, merchantId: r.merchantId, marcaId: r.marcaId, marcaAtiva: true },
    acao: r.acao, dia: r.dia, conflito: r.conflito, backup: r.backup, historicoGrade: r.historicoGrade,
    salvar: b => salvarBackupCiclo(cliente, r, b),
  }, { ...d, transporte, repetirTokenAposLimite: false });
  await concluirCiclo(cliente, r, revogada || !ativo(d)
    ? { situacao: 'RECUPERAR', motivo: 'origem-indisponivel', passos: [] } : resultado);
}

/** Apenas filas locais são verificadas em segundo plano. Cada operação exige ação explícita do administrador. */
export async function executarRotinaMerchantTest(signal: AbortSignal, aoFalhar: () => void) {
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
          const d = { env: process.env, signal, buscarApp: appPorId, armazem: armazemDoBanco, transporte: transporteFetch };
          await processarUmCicloMerchantTest(parceiro.id, d);
          await processarUmaConsultaMerchantTest(parceiro.id, d);
        }
      }
    } catch { aoFalhar(); }
    await esperar(5_000, undefined, { signal }).catch((erro: unknown) => { if (!signal.aborted) throw erro; });
  }
}
