import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { ConsultaPeriodoReviewTest, PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { appPorId } from '../core/apps';
import { armazemDoBanco } from '../core/armazem-token';
import { integracaoIfoodAtiva } from '../core/cofre';
import { margemReview, mesmaOrigemReview, origemDoPeriodoReview, prazoAtivoDaOrigem } from '../core/consulta-periodo-review-test';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import { acompanharPaginacaoReview, chamadaDaListagemReview, chamadaDoResumoReview, conferirPaginaReviewDaLoja, conferirResumoReview, ErroContratoReview, itemDoReciboReviewTest } from './review-leitura';
import { transporteFetch } from './transporte';
import { processarUmaOperacaoReviewTest } from './worker-operacao-review-test';
import { lerRetryAfter } from './respostas';

type Tarefa = ConsultaPeriodoReviewTest & { posse: string; expiraEm: Date };
type Resultado = Pick<ConsultaPeriodoReviewTest, 'estado' | 'motivo' | 'cobertura' | 'paginas' | 'total' | 'distribuicao' | 'semNota' |
  'httpLista' | 'httpResumo' | 'totalResumo' | 'validasResumo' | 'notaResumo' | 'retomarEm' | 'httpMerchant'> & {
  itensCaixa?: ReturnType<typeof itemDoReciboReviewTest>[];
};
const vazio = (): Resultado => ({
  estado: 'INCONCLUSIVA', motivo: null, cobertura: null, paginas: 0, total: null, distribuicao: [],
  semNota: null, httpLista: null, httpResumo: null, totalResumo: null, validasResumo: null, notaResumo: null, retomarEm: null, httpMerchant: null
});
const indisponivel = ({ httpMerchant, httpLista, httpResumo, retomarEm }: Resultado): Resultado => ({
  ...vazio(), httpMerchant, httpLista, httpResumo, retomarEm, estado: 'INDISPONIVEL', motivo: 'A autorização da origem TEST não foi confirmada.'
});

// Os timestamps sem fuso da consulta usam UTC no Prisma, inclusive na comparação final da posse.
async function reservar(cliente: ClienteDoParceiro): Promise<Tarefa | null> {
  return cliente.transacao(async tx => {
    await tx.sql`UPDATE "ConsultaPeriodoReviewTest" SET estado='FALHA', "concluidoEm"=(clock_timestamp() AT TIME ZONE 'UTC'), posse=NULL,"expiraEm"=NULL,
      motivo='O worker foi interrompido antes de registrar o resultado.'
      WHERE "parceiroId"=${tx.parceiroId} AND estado='EM_EXECUCAO' AND "expiraEm"<=(clock_timestamp() AT TIME ZONE 'UTC') RETURNING id`;
    const [tarefa] = await tx.sql<Tarefa>`WITH candidata AS (
      SELECT id FROM "ConsultaPeriodoReviewTest" q WHERE q."parceiroId"=${tx.parceiroId} AND q.estado='PENDENTE'
        AND NOT EXISTS (SELECT 1 FROM "OperacaoReviewTest" o WHERE o."parceiroId"=q."parceiroId" AND o."lojaId"=q."lojaId"
          AND ((o.situacao='PENDENTE' AND o."limiteEm">clock_timestamp()-
              (CASE WHEN o.posse IS NULL THEN ${margemReview.reserva} ELSE ${margemReview.comPosse} END)*interval '1 second')
            OR (o.situacao='ENVIANDO' AND o."enviadoEm">clock_timestamp()-${margemReview.aposEnvio}*interval '1 second')))
      ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE "ConsultaPeriodoReviewTest" r SET estado='EM_EXECUCAO',posse=${randomUUID()}::uuid,"expiraEm"=(clock_timestamp() AT TIME ZONE 'UTC')+interval '5 minutes'
      FROM candidata c WHERE r."parceiroId"=${tx.parceiroId} AND r.id=c.id RETURNING r.*`;
    return tarefa ?? null;
  });
}

async function vigente(tx: ClienteDoParceiro, r: Tarefa, bloquear = false) {
  const [atual] = await tx.sql`SELECT id FROM "ConsultaPeriodoReviewTest" WHERE "parceiroId"=${tx.parceiroId} AND id=${r.id}
    AND estado='EM_EXECUCAO' AND posse=${r.posse}::uuid AND "expiraEm">(clock_timestamp() AT TIME ZONE 'UTC')`;
  return !!atual && mesmaOrigemReview(await origemDoPeriodoReview(tx, r.lojaId, bloquear), r);
}

async function conferir(r: Tarefa, cliente: ClienteDoParceiro, d: DependenciasMerchantTest, signal?: AbortSignal): Promise<Resultado> {
  const resultado = vazio();
  const alvo = { appId: r.appId, ambiente: 'TEST' as const, merchantId: r.merchantId };
  const lista = '/review/v2.0/merchants/' + r.merchantId + '/reviews';
  const resumo = '/review/v2.0/merchants/' + r.merchantId + '/summary';
  let credencial: string | undefined;
  let acessoNegado = false;
  let limitado = false;
  const deps: DependenciasMerchantTest = {
    ...d, repetirTokenAposLimite: false, transporte: async req => {
      const autorizada = await cliente.transacao(async tx => {
        if (!await vigente(tx, r)) return false;
        // O 429 de outra operação pode ter chegado depois da entrada desta consulta na fila.
        const prazo = await prazoAtivoDaOrigem(tx, r);
        if (prazo) {
          resultado.retomarEm = prazo;
          resultado.motivo = 'Consulta interrompida pelo prazo de espera de outra operação da loja.';
        }
        return !prazo;
      });
      const restante = r.expiraEm.getTime() - Date.now();
      if (!autorizada || signal?.aborted || restante <= 0 || limitado || resultado.motivo) throw new Error('Origem indisponível.');
      if (req.metodo === 'GET') {
        credencial ??= req.cabecalhos.Authorization;
        if (!credencial || credencial !== req.cabecalhos.Authorization) throw new Error('Credencial da prova Merchant mudou.');
      }
      const resposta = await d.transporte({ ...req, tempoMaximoMs: Math.min(restante, req.tempoMaximoMs) });
      if (resposta.status === 401 || resposta.status === 403) acessoNegado = true;
      const caminho = new URL(req.url).pathname;
      if (resposta.status === 429) {
        limitado = true;
        const prazo = lerRetryAfter(resposta.cabecalhos['retry-after'], Date.now());
        if (prazo.tipo === 'prazo') resultado.retomarEm = new Date(prazo.prazo.naoAntesDe);
      }
      if (req.metodo === 'GET' && caminho === '/merchant/v1.0/merchants') resultado.httpMerchant = resposta.status;
      if (req.metodo === 'GET' && caminho === lista) resultado.httpLista = resposta.status;
      if (req.metodo === 'GET' && caminho === resumo) resultado.httpResumo = resposta.status;
      return resposta;
    }
  };
  const falhaMerchant = (): Resultado => limitado
    ? {
      ...vazio(), retomarEm: resultado.retomarEm, httpMerchant: resultado.httpMerchant, httpLista: resultado.httpLista,
      motivo: resultado.httpMerchant === 429 ? 'O iFood limitou a confirmação da loja (HTTP 429).' : 'O iFood limitou a autenticação (HTTP 429).',
    }
    : indisponivel(resultado);
  const acesso = await confirmarMerchantTest(alvo, deps, 'ate-encontrar');
  if (resultado.motivo) return resultado;
  if (acesso.falha) return falhaMerchant();
  const itens = new Map<string, ReturnType<typeof itemDoReciboReviewTest>>();
  const distribuicao = [0, 0, 0, 0, 0];
  let semNota = 0, total: number | null = null;
  resultado.cobertura = 'PARCIAL';
  const parcial = (motivo: string) => ({ ...resultado, motivo });
  const tamanho = 50;
  const conferirNumeracao = acompanharPaginacaoReview(tamanho);
  for (let pagina = 1; pagina <= 20; pagina++) {
    const parametros = { merchantId: r.merchantId, de: r.inicioApi, ate: r.fimApi, tamanho, ordem: 'ASC' as const, pagina };
    const resposta = await acesso.cliente.chamar(chamadaDaListagemReview(parametros));
    if (resultado.motivo) return resultado;
    if (!resposta.ok || resposta.status !== 200) {
      if (acessoNegado) return indisponivel(resultado);
      if (resposta.status === null) return parcial('A consulta não confirmou uma resposta HTTP da listagem.');
      if (resposta.status === 200) return parcial('O corpo da listagem não pôde ser interpretado.');
      return parcial('O iFood não confirmou a listagem com HTTP 200.');
    }
    let recebida;
    try {
      recebida = conferirPaginaReviewDaLoja(parametros, resposta.dados);
      conferirNumeracao(pagina, recebida.paginaInformada);
    } catch (erro) {
      if (!(erro instanceof ErroContratoReview)) throw erro;
      return parcial(erro.message);
    }
    if (recebida.total === null || recebida.paginas === null) return parcial('A listagem não informou o total de avaliações ou o número de páginas.');
    if (total !== null && recebida.total !== total) return parcial('O total de avaliações mudou entre as páginas.');
    total = recebida.total;
    for (const item of recebida.avaliacoes) {
      if (itens.has(item.id)) return parcial('A listagem repetiu uma avaliação entre páginas.');
      itens.set(item.id, itemDoReciboReviewTest(item));
      if (item.nota === null) semNota++;
      else distribuicao[item.nota - 1]++;
    }
    resultado.paginas++;
    if (pagina >= recebida.paginas) break;
  }
  if (total === null || itens.size !== total) return parcial('As páginas conferidas não cobriram o total de avaliações informado.');
  // Fixa a prova da lista antes da última chamada; o limite do resumo não causa novas requisições.
  const confirmado = await confirmarMerchantTest(alvo, deps, 'ate-encontrar');
  if (resultado.motivo) return resultado;
  if (confirmado.falha || acessoNegado) return falhaMerchant();
  const oficial = await confirmado.cliente.chamar(chamadaDoResumoReview({ merchantId: r.merchantId }));
  if (resultado.motivo) return resultado;
  if (acessoNegado) return indisponivel(resultado);
  let resumoConferido = false;
  if (oficial.ok && oficial.status === 200) {
    try {
      const agregado = conferirResumoReview({ merchantId: r.merchantId }, oficial.dados);
      resultado.totalResumo = agregado.totalAvaliacoes;
      resultado.validasResumo = agregado.avaliacoesValidas;
      resultado.notaResumo = agregado.nota;
      resumoConferido = resultado.totalResumo !== null || resultado.validasResumo !== null || resultado.notaResumo !== null;
    } catch { /* Um resumo divergente não alimenta as métricas da loja. */ }
  }
  return {
    ...resultado, total, semNota, distribuicao, cobertura: 'COMPLETA',
    itensCaixa: [...itens.values()].sort((a, b) => b.criadaEm.localeCompare(a.criadaEm) || a.avaliacaoId.localeCompare(b.avaliacaoId)),
    estado: resumoConferido || resultado.httpResumo === 404 ? 'CONCLUIDA' : 'INCONCLUSIVA',
    motivo: resumoConferido ? null : 'O resumo oficial da loja está indisponível.'
  };
}

export async function processarUmaConsultaPeriodoReviewTest(parceiroId: string, d: DependenciasMerchantTest, banco?: PrismaClient, signal?: AbortSignal) {
  if (signal?.aborted || d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId, banco);
  const tarefa = await reservar(cliente);
  if (!tarefa) return;
  let desfecho: Resultado;
  try { desfecho = await conferir(tarefa, cliente, d, signal); }
  catch { desfecho = { ...vazio(), estado: 'FALHA', motivo: 'O worker não conseguiu confirmar a consulta.' }; }
  await cliente.transacao(async tx => {
    const vigenteNoRegistro = await vigente(tx, tarefa, true);
    await tx.consultaPeriodoReviewTest.updateMany({
      where: { id: tarefa.id, estado: 'EM_EXECUCAO', posse: tarefa.posse, expiraEm: { gt: new Date() } },
      data: { ...(vigenteNoRegistro ? desfecho : indisponivel(desfecho)), concluidoEm: new Date(), posse: null, expiraEm: null }
    });
  });
}

/** A paginação de Review segue em paralelo para manter o ritmo do polling de Events. */
export async function executarRotinaConsultaPeriodoReviewTest(signal: AbortSignal, aoFalhar: () => void) {
  let ultimo = '';
  while (!signal.aborted) {
    try {
      if (process.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva()) {
        const parceiro = await prisma.parceiroFlow.findFirst({
          where: { id: { gt: ultimo }, status: 'ATIVO', homologacaoDeIntegracao: true },
          select: { id: true }, orderBy: { id: 'asc' }
        });
        ultimo = parceiro?.id ?? '';
        if (parceiro) {
          const d = { env: process.env, buscarApp: appPorId, armazem: armazemDoBanco, transporte: transporteFetch };
          // A operação manual tem prazo curto e vem antes da consulta. Desligada, retorna sem tocar no banco. Uma falha nela não segura a consulta.
          await processarUmaOperacaoReviewTest(parceiro.id, { ...d, signal }).catch(aoFalhar);
          await processarUmaConsultaPeriodoReviewTest(parceiro.id, d, undefined, signal);
        }
      }
    } catch { aoFalhar(); }
    await esperar(5_000, undefined, { signal }).catch((erro: unknown) => { if (!signal.aborted) throw erro; });
  }
}
