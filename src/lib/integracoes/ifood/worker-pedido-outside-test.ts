import { randomUUID } from 'node:crypto';
import type { PedidoOutsideTest, PrismaClient } from '@prisma/client';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { integracaoIfoodAtiva } from '../core/cofre';
import { alvoOutsidePermitido } from '../core/alvo-outside-test';
import { etapaOutsideVigente } from '../core/pedido-outside-test';
import { ofertaDaReleitura } from '../core/releitura-oferta-catalog-test';
import { mesmaOrigemOferta } from './oferta-ficha';
import { DESTINO_OUTSIDE_TEST, versaoPontoOutside } from '../core/pedido-outside-ponto';
import type { DependenciasMerchantTest } from './merchant-worker-test';
import { consultarCotacaoShippingTest } from './shipping-cotacao-test';
import { conferirLojaOutsideTest, criarPedidoOutsideTest } from './shipping-outside-test';

type Tarefa = PedidoOutsideTest & { posse: string };
type Dependencias = DependenciasMerchantTest & { signal?: AbortSignal };

function ativo(d: Dependencias) {
  return !d.signal?.aborted && d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env);
}

async function proxima(cliente: ClienteDoParceiro) {
  return cliente.transacao(async tx => {
    // Uma reserva abandonada nunca volta à fila, mesmo se o resultado do POST se perder.
    await tx.sql`UPDATE "PedidoOutsideTest" SET situacao=CASE WHEN situacao='ENVIANDO' THEN 'INCERTO' ELSE 'BLOQUEADO' END,
      motivo='prazo-vencido',posse=NULL WHERE "parceiroId"=${tx.parceiroId}
      AND situacao IN ('COTANDO','SOLICITADO','ENVIANDO') AND "limiteEm"<=clock_timestamp()-
      CASE WHEN posse IS NULL THEN interval '0' ELSE interval '25 seconds' END RETURNING id`;
    const [r] = await tx.sql<Tarefa>`UPDATE "PedidoOutsideTest" SET posse=${randomUUID()}::uuid
      WHERE "parceiroId"=${tx.parceiroId} AND id=(SELECT id FROM "PedidoOutsideTest"
        WHERE "parceiroId"=${tx.parceiroId} AND situacao IN ('COTANDO','SOLICITADO') AND posse IS NULL
          AND "limiteEm">clock_timestamp() ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED)
      AND posse IS NULL RETURNING *`;
    return r;
  });
}

// A transação da verificação termina antes da rede. O marcador ENVIANDO deve ser durável antes do POST.
async function conferir(cliente: ClienteDoParceiro, r: Tarefa, enviar = false) {
  if (!alvoOutsidePermitido(r.lojaId, r.merchantId) || r.ponto !== versaoPontoOutside) return false;
  return cliente.transacao(async tx => {
    const [ok] = await tx.sql`SELECT id FROM "PedidoOutsideTest" p WHERE p."parceiroId"=${tx.parceiroId}
      AND p.id=${r.id} AND p.posse=${r.posse}::uuid AND p.situacao=${r.situacao} AND p."limiteEm">clock_timestamp()
      AND p.ponto=${r.ponto} AND p."appId"=${r.appId} AND p."lojaId"=${r.lojaId} AND p."usuarioId"=${r.usuarioId}
      AND p."merchantId"=${r.merchantId} AND p."conexaoId"=${r.conexaoId} AND p."moduloId"=${r.moduloId}
      AND p."cotacaoId" IS NOT DISTINCT FROM ${r.cotacaoId}::uuid AND p."janelaId" IS NOT DISTINCT FROM ${r.janelaId}::text
      AND erp_pedido_outside_valido(p,${r.situacao === 'SOLICITADO'}) FOR UPDATE OF p`;
    if (!ok || !enviar) return !!ok;
    const janela = r.janelaId && await tx.janelaEventsTest.findFirst({ where: { id: r.janelaId }, select: { ofertaId: true } });
    if (!janela || !await etapaOutsideVigente(tx, r)) return false;
    const oferta = await ofertaDaReleitura(tx, janela.ofertaId);
    if (!oferta?.atual || !mesmaOrigemOferta(r, oferta)) return false;
    const [salvo] = await tx.sql`UPDATE "PedidoOutsideTest" SET situacao='ENVIANDO'
      WHERE "parceiroId"=${tx.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid
        AND situacao='SOLICITADO' AND "limiteEm">clock_timestamp() RETURNING id`;
    return !!salvo;
  });
}

async function encerrar(cliente: ClienteDoParceiro, r: Tarefa, motivo: string, http: number | null = null) {
  await cliente.sql`UPDATE "PedidoOutsideTest" SET situacao=CASE WHEN situacao='ENVIANDO' THEN 'INCERTO' ELSE 'BLOQUEADO' END,
    posse=NULL,motivo=${motivo},http=${http}::int WHERE "parceiroId"=${cliente.parceiroId} AND id=${r.id}
    AND posse=${r.posse}::uuid AND situacao IN ('COTANDO','SOLICITADO','ENVIANDO') RETURNING id`;
}

export async function processarUmPedidoOutsideTest(parceiroId: string, d: Dependencias, banco?: PrismaClient) {
  if (!ativo(d)) return;
  const cliente = doParceiro(parceiroId, banco);
  const r = await proxima(cliente);
  if (!r) return;
  try {
    const alvo = { appId: r.appId, merchantId: r.merchantId };
    let envioReservado = false;
    const deps: DependenciasMerchantTest = {
      ...d, transporte: async p => {
        const post = p.metodo === 'POST' && p.url.includes('/shipping/');
        if (!ativo(d) || (post ? !envioReservado : !await conferir(cliente, r))) throw new Error('Origem não confirmada.');
        const restante = r.limiteEm.getTime() - Date.now();
        if (!ativo(d) || restante <= 0) throw new Error('Prazo vencido.');
        if (post) envioReservado = false;
        return d.transporte({ ...p, tempoMaximoMs: Math.min(p.tempoMaximoMs, restante) });
      }
    };
    if (!await conferir(cliente, r)) return encerrar(cliente, r, 'origem-indisponivel');
    if (r.situacao === 'COTANDO') {
      const loja = await conferirLojaOutsideTest(alvo, deps);
      if (!loja.ok) return encerrar(cliente, r, loja.motivo, loja.http);
      const { latitude, longitude } = DESTINO_OUTSIDE_TEST;
      const leitura = await consultarCotacaoShippingTest({ ...alvo, ambiente: 'TEST', latitude, longitude }, deps);
      if (!leitura.ok) return encerrar(cliente, r, leitura.motivo, leitura.http);
      const c = leitura.cotacao;
      if (!c.distanciaMetros) return encerrar(cliente, r, 'distancia-invalida', 200);
      if (!ativo(d)) return encerrar(cliente, r, 'origem-indisponivel');
      const [ok] = await cliente.sql`UPDATE "PedidoOutsideTest" SET situacao='COTADO',posse=NULL,http=200,
          "cotacaoId"=${c.id}::uuid,"criadaEm"=${c.criadaEm}::timestamptz,"expiraEm"=${c.expiraEm}::timestamptz,
          "distanciaMetros"=${c.distanciaMetros}::int,"minSegundos"=${c.minSegundos}::int,
          "maxSegundos"=${c.maxSegundos}::int,"liquidoCentavos"=${c.liquidoCentavos}::int
        WHERE "parceiroId"=${parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid
          AND situacao='COTANDO' AND "limiteEm">clock_timestamp() RETURNING id`;
      if (!ok) await encerrar(cliente, r, 'prazo-vencido');
      return;
    }
    if (r.situacao !== 'SOLICITADO' || !r.cotacaoId || !r.janelaId || !r.distanciaMetros || r.liquidoCentavos === null)
      return encerrar(cliente, r, 'pedido-invalido');
    const resposta = await criarPedidoOutsideTest({
      ...alvo, cotacaoId: r.cotacaoId, referencia: r.referencia,
      liquidoCentavos: r.liquidoCentavos, destino: DESTINO_OUTSIDE_TEST
    }, deps, async () => {
      envioReservado = ativo(d) && await conferir(cliente, r, true);
      return envioReservado;
    });
    if (!resposta.ok) return encerrar(cliente, r, resposta.motivo, resposta.http);
    // Não se marca um pedido como confirmado por 202. O painel projeta o evento do receptor da cozinha.
    await cliente.sql`UPDATE "PedidoOutsideTest" SET situacao='RECEBIDO',posse=NULL,http=202,
      "pedidoId"=${resposta.pedidoId}::uuid WHERE "parceiroId"=${parceiroId} AND id=${r.id}
        AND posse=${r.posse}::uuid AND situacao='ENVIANDO' RETURNING id`;
  } catch {
    await encerrar(cliente, r, 'operacao-interrompida');
  }
}
