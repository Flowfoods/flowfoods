import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { checkVioladoDe, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import {
  avaliacaoAceitaOperacao, enviaRespostaReview, OPERACOES_REVIEW, type SituacaoOperacaoReview, type TipoOperacaoReview,
} from '../ifood/review-resposta';
import { LIMITES_DA_RESPOSTA_REVIEW as limites, tamanhoDaRespostaReview } from '../ifood/review-texto';
import { identidadeDoCaso, lerRascunhoDoCaso, permiteCasoReview, selecionarAvaliacao, versaoDosFatos, type AlvoCasoReview } from './caso-review-test';
import { margemReview, origemDoPeriodoReview, podeVerReviewTest, prazoAtivoDaOrigem, travarReviewDaLoja } from './consulta-periodo-review-test';
import { clienteOficial } from './gestao-catalog-test';

type Ambiente = Readonly<Record<string, string | undefined>>;
type Resposta = { ok: boolean; mensagem: string };

/**
 * Desligado por padrão. O resumo fixa parceiro, loja, aplicativo, merchant e a única pessoa autorizada, sem copiar os identificadores
 * para o painel de implantação. Vale para a tela, para o pedido e, de novo, antes de cada chamada do worker.
 */
export function destinoReviewTeste(env: Ambiente, parceiroId: string, origem: { lojaId: string; appId: string; merchantId: string }, usuarioId: string) {
  const alvo = env.IFOOD_REVIEW_TEST_ALVO;
  if (!alvo || !usuarioId) return false;
  const identidade = JSON.stringify([parceiroId, origem.lojaId, origem.appId, origem.merchantId, usuarioId]);
  return alvo === 'sha256:' + createHash('sha256').update(identidade).digest('hex');
}

/** Só para o texto do histórico: diz se o envio está liberado para esta pessoa nesta loja. */
export async function envioReviewLiberado(ctx: ContextoDoParceiro, lojaId: string, env: Ambiente = process.env) {
  if (!env.IFOOD_REVIEW_TEST_ALVO || !podeVerReviewTest(ctx, lojaId)) return false;
  const origem = await ctx.cliente.transacao(tx => origemDoPeriodoReview(tx, lojaId), { relatorio: {} });
  return origem !== null && destinoReviewTeste(env, ctx.cliente.parceiroId, origem, ctx.sessao.userId);
}

const chamadasSchema = z.array(z.object({
  etapa: z.enum(['ACESSO', 'LOJA', 'DETALHE', 'RESPOSTA', 'RELEITURA', 'INEXISTENTE', 'ACIMA_DO_LIMITE', 'NO_LIMITE']),
  metodo: z.string().max(8), http: z.int().nullable(), inicio: z.iso.datetime(), ms: z.int().nonnegative(), requestId: z.string().max(128).nullable(),
}));
const campos = { id: true, operacao: true, situacao: true, motivo: true, http: true, revisao: true, solicitadoEm: true, concluidoEm: true, chamadas: true } as const;

async function lerOperacoes(tx: ClienteDoParceiro, sugestaoId: string, autorAvulso?: string) {
  const linhas = await tx.operacaoReviewTest.findMany({
    where: { sugestaoId, ...(autorAvulso !== undefined && { leituraAvulsa: true, usuarioId: autorAvulso }) },
    select: campos, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], take: 50,
  });
  return linhas.map(l => ({ ...l, operacao: l.operacao as TipoOperacaoReview, situacao: l.situacao as SituacaoOperacaoReview,
    chamadas: chamadasSchema.catch([]).parse(l.chamadas) }));
}
export type OperacaoRegistradaReview = Awaited<ReturnType<typeof lerOperacoes>>[number];

type FatoDaOperacao = { id: string; sugestaoId: string; operacao: TipoOperacaoReview; revisao: number | null; situacao: SituacaoOperacaoReview; vencida: boolean };
/**
 * O que decide os botões: a operação em curso na loja inteira e o envio desta avaliação, sem o limite do histórico da tela.
 * O prazo vale mesmo com o worker parado. O pedido vencido já aparece encerrado, e o próximo pedido grava esse encerramento.
 * A margem protege a última reserva e o resultado da chamada iniciada dentro do prazo.
 */
async function lerFatos(tx: ClienteDoParceiro, lojaId: string, sugestaoId: string) {
  const linhas = await tx.sql<FatoDaOperacao>`SELECT id,"sugestaoId",operacao,revisao,situacao,
      COALESCE(CASE situacao WHEN 'PENDENTE' THEN "limiteEm"<=clock_timestamp()-
          (CASE WHEN posse IS NULL THEN ${margemReview.reserva} ELSE ${margemReview.comPosse} END)*interval '1 second'
        WHEN 'ENVIANDO' THEN "enviadoEm"<=clock_timestamp()-${margemReview.aposEnvio}*interval '1 second' END,false) AS vencida
    FROM "OperacaoReviewTest" WHERE "parceiroId"=${tx.parceiroId} AND "lojaId"=${lojaId} AND (situacao IN ('PENDENTE','ENVIANDO')
      OR ("sugestaoId"=${sugestaoId} AND (operacao IN ('RESPONDER','CONFLITO') AND situacao IN ('CONFIRMADA','INCERTA')
        OR operacao='CONFERIR' AND situacao='CONFIRMADA')))`;
  return linhas.map(l => l.vencida ? { ...l, situacao: l.situacao === 'ENVIANDO' ? 'INCERTA' as const : 'BLOQUEADA' as const } : l);
}

/** Encerra no banco o que passou do prazo. O que já tinha a reserva do envio fica sem confirmação e não libera outro. */
export async function encerrarOperacoesVencidas(cliente: ClienteDoParceiro) {
  await cliente.sql`UPDATE "OperacaoReviewTest" SET situacao=CASE WHEN "enviadoEm" IS NULL THEN 'BLOQUEADA' ELSE 'INCERTA' END,
    motivo='prazo-encerrado',"concluidoEm"=clock_timestamp(),posse=NULL
    WHERE "parceiroId"=${cliente.parceiroId} AND ((situacao='PENDENTE' AND "limiteEm"<=clock_timestamp()-
        (CASE WHEN posse IS NULL THEN ${margemReview.reserva} ELSE ${margemReview.comPosse} END)*interval '1 second')
      OR (situacao='ENVIANDO' AND "enviadoEm"<=clock_timestamp()-${margemReview.aposEnvio}*interval '1 second')) RETURNING id`;
}

/** Mesma trava na tela, na solicitação e antes do POST. A sugestão identifica a avaliação em todos os recibos. */
export async function bloqueioPorRecusaReview(tx: ClienteDoParceiro, sugestaoId: string, operacao: string, texto: string) {
  const recusas = await tx.sql<{ operacao: string; http: number; motivo: string; texto: string }>`
    SELECT o.operacao,o.http,o.motivo,v.texto FROM "OperacaoReviewTest" o
    JOIN "ReviewSugestaoRevisao" v ON v."parceiroId"=o."parceiroId" AND v."sugestaoId"=o."sugestaoId" AND v.numero=o.revisao
    WHERE o."parceiroId"=${tx.parceiroId} AND o."sugestaoId"=${sugestaoId} AND o.operacao IN ('RESPONDER','CONFLITO')
      AND o.situacao='RECUSADA' AND o.http IN (400,409,422)`;
  // Antes de recusa-conferida, RESPONDER podia gravar texto-recusado até com detalhe inválido ou indisponível.
  // Um GET 200 no histórico também não prova que os fatos e a ausência de resposta foram validados.
  if (recusas.some(r => r.http === 409 ? r.operacao !== 'CONFLITO' || r.motivo !== 'conflito'
    : r.operacao === 'RESPONDER' && r.motivo !== 'recusa-conferida'))
    return 'O recibo anterior não comprova a releitura da avaliação. Novo envio bloqueado.';
  if (operacao === 'CONFLITO' && recusas.some(r => r.operacao === 'CONFLITO' && r.http === 409))
    return 'Conflito já conferido nesta avaliação. Novo teste bloqueado.';
  if (recusas.some(r => r.http !== 409 && r.texto.trim() === texto.trim()))
    return 'O iFood recusou o envio. Confira o motivo antes de revisar e aprovar outra redação.';
  return null;
}

export function ehLeituraAvulsaReview(operacao: string): operacao is 'AUSENTE' | 'LIMITE' {
  return operacao === 'AUSENTE' || operacao === 'LIMITE';
}

/** Um destino configurado nunca cai no modo avulso por falha de autorização. */
async function conferirOperacoes(ctx: ContextoDoParceiro, tx: ClienteDoParceiro, alvo: AlvoCasoReview, env: Ambiente, bloquear: boolean) {
  const leituraAvulsa = !env.IFOOD_REVIEW_TEST_ALVO;
  if (!('recibo' in alvo) || (leituraAvulsa && (!ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura || !ctx.sessao.userId))) return null;
  const origem = await origemDoPeriodoReview(tx, alvo.lojaId, bloquear);
  if (!origem || (!leituraAvulsa && !destinoReviewTeste(env, tx.parceiroId, origem, ctx.sessao.userId))) return null;
  const a = await selecionarAvaliacao(tx, alvo, bloquear);
  const caso = a && await tx.casoReview.findFirst({ where: identidadeDoCaso(alvo.lojaId, a), select: { sugestaoId: true } });
  if (!a || !caso) return null;
  if (leituraAvulsa) {
    const [regra] = await tx.sql<{ permitido: boolean }>`SELECT erp_autor_leitura_avulsa_review_test(
      ${alvo.lojaId},${alvo.recibo},${caso.sugestaoId},${ctx.sessao.userId}) AS permitido`;
    if (!regra?.permitido) return null;
  }
  const fatos = await lerFatos(tx, alvo.lojaId, caso.sugestaoId);
  const emAndamento = fatos.find(f => f.situacao === 'PENDENTE' || f.situacao === 'ENVIANDO');
  const emCurso = emAndamento !== undefined;
  const historico = (await lerOperacoes(tx, caso.sugestaoId, leituraAvulsa ? ctx.sessao.userId : undefined)).map(l => {
    const vencida = fatos.find(f => f.vencida && f.id === l.id);
    return vencida ? { ...l, situacao: vencida.situacao, motivo: 'prazo-encerrado' } : l;
  });
  const retomarEm = await prazoAtivoDaOrigem(tx, origem);
  const outraEmCurso = emAndamento && emAndamento.sugestaoId !== caso.sugestaoId;
  if (leituraAvulsa) {
    // Independente da redação e da aprovação. Nenhum texto ou recibo de envio integra esta autorização.
    const operacoes: TipoOperacaoReview[] = emCurso || retomarEm ? [] : ['AUSENTE', 'LIMITE'];
    const aviso = outraEmCurso ? 'Outra avaliação desta loja tem uma operação em andamento.' : null;
    return { origem, sugestaoId: caso.sugestaoId, operacoes, aviso, revisao: 0, texto: null, emCurso, retomarEm, historico, leituraAvulsa };
  }
  const editorial = await lerRascunhoDoCaso(tx, caso.sugestaoId);
  if (!editorial) return null;
  const { rascunho } = editorial;
  const daAvaliacao = fatos.filter(f => f.sugestaoId === caso.sugestaoId);
  const enviada = daAvaliacao.find(f => enviaRespostaReview(f.operacao) && f.situacao !== 'BLOQUEADA');
  const publicada = daAvaliacao.some(f => f.situacao === 'CONFIRMADA');
  const envio = (['RESPONDER', 'CONFLITO'] as const).find(o => avaliacaoAceitaOperacao(o, a.avaliacao)) ?? null;
  const tamanho = tamanhoDaRespostaReview(rascunho.texto);

  let aviso: string | null = null;
  if (outraEmCurso) aviso = 'Outra avaliação desta loja tem uma operação em andamento.';
  else if (publicada) aviso = 'A resposta está registrada no iFood. Novo envio bloqueado.';
  else if (enviada) aviso = emCurso ? null : 'O envio ficou sem confirmação. Confira por leitura. O ERP não repete o envio.';
  else if (!envio) aviso = 'O iFood não aceita resposta para esta avaliação.';
  else if (!tamanho.valida) aviso = `Resposta com ${tamanho.caracteres} caracteres. O iFood aceita de ${limites.minimo} a ${limites.maximo}. Envio bloqueado.`;
  else {
    aviso = await bloqueioPorRecusaReview(tx, caso.sugestaoId, envio, rascunho.texto);
    if (!aviso && (rascunho.estado !== 'APROVADA' || editorial.fatosVersao !== versaoDosFatos(a.avaliacao)))
      aviso = 'Aprove a revisão da resposta para liberar o envio.';
  }

  const operacoes: TipoOperacaoReview[] = emCurso || retomarEm ? [] : [
    ...(enviada && !publicada ? ['CONFERIR' as const] : envio && !aviso ? [envio] : []), 'AUSENTE', 'LIMITE'];
  // A conferência procura o texto que foi enviado, mesmo que exista uma edição posterior.
  const revisao = enviada?.revisao ?? rascunho.revisao;
  return { origem, sugestaoId: caso.sugestaoId, operacoes, aviso, revisao, texto: rascunho.texto, emCurso, retomarEm, historico, leituraAvulsa };
}

export async function lerOperacoesReviewTest(ctx: ContextoDoParceiro, alvo: AlvoCasoReview, env: Ambiente = process.env) {
  if (!permiteCasoReview(ctx, alvo) || !('recibo' in alvo)) return null;
  const atual = await ctx.cliente.transacao(tx => conferirOperacoes(ctx, tx, alvo, env, false), { repetivel: true, relatorio: {} });
  const clientId = atual && await clienteOficial(atual.origem.appId);
  if (!atual || !clientId) return null;
  const { origem, operacoes, aviso, revisao, emCurso, retomarEm, historico } = atual;
  const textoAprovado = operacoes.some(enviaRespostaReview) ? atual.texto : null;
  return { clientId, merchantId: origem.merchantId, operacoes, aviso, revisao, textoAprovado, emCurso, retomarEm, historico, leituraAvulsa: atual.leituraAvulsa };
}
export type PainelOperacoesReview = NonNullable<Awaited<ReturnType<typeof lerOperacoesReviewTest>>>;

/** Só registra o pedido. A chamada ao iFood é do worker, uma por vez, em até 90 segundos. */
export async function solicitarOperacaoReviewTest(ctx: ContextoDoParceiro, alvo: AlvoCasoReview,
  entrada: { operacao: TipoOperacaoReview; revisao: number; anterior: string | null; leituraAvulsa?: true }, env: Ambiente = process.env): Promise<Resposta> {
  const recusa = { ok: false, mensagem: 'Operação indisponível. Atualize a página e confira a avaliação e o último recibo.' };
  const { operacao, revisao, anterior } = entrada;
  const leituraAvulsa = entrada.leituraAvulsa === true;
  if (leituraAvulsa !== !env.IFOOD_REVIEW_TEST_ALVO || (leituraAvulsa && !ehLeituraAvulsaReview(operacao)) ||
      !permiteCasoReview(ctx, alvo) || !('recibo' in alvo) || !ctx.podeEscrever || ctx.bloqueio ||
      ctx.cliente.somenteLeitura || !OPERACOES_REVIEW.includes(operacao)) return recusa;
  try {
    return await ctx.cliente.transacao(async tx => {
      await travarReviewDaLoja(tx, alvo.lojaId);
      const atual = await conferirOperacoes(ctx, tx, alvo, env, true);
      // Uma aba antiga não envia outra versão do texto nem repete uma operação já concluída.
      if (!atual || atual.leituraAvulsa !== leituraAvulsa || atual.revisao !== revisao ||
          (atual.historico[0]?.id ?? null) !== anterior || !atual.operacoes.includes(operacao)) return recusa;
      await encerrarOperacoesVencidas(tx);
      await tx.operacaoReviewTest.create({ data: {
        parceiroId: tx.parceiroId, lojaId: alvo.lojaId, reciboId: alvo.recibo, sugestaoId: atual.sugestaoId, operacao, usuarioId: ctx.sessao.userId,
        leituraAvulsa, revisao: enviaRespostaReview(operacao) || operacao === 'CONFERIR' ? atual.revisao : null,
      } });
      return { ok: true, mensagem: 'Operação registrada. Aguarde o recibo do iFood.' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || ehErroDeUnicidade(erro) || erro instanceof ErroDeTenant) return recusa;
    throw erro;
  }
}
