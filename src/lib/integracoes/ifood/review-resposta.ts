import { z } from 'zod';
import type { ItemDaCaixaReviewTest } from '../core/caixa-review-campos';
import type { ChamadaIfood } from './http';
import { chamadaDaListagemReview, chamadaDoDetalheReview, conferirDetalheReview } from './review-leitura';
import { tamanhoDaRespostaReview } from './review-texto';

/**
 * Resposta oficial de Avaliações (Review v2) e os casos de erro pedidos na homologação. Só regras e formatos: nada aqui chama a rede.
 * O texto aprovado sai como foi escrito. O prazo de seis dias não é bloqueado aqui, porque o iFood pode mudá-lo por configuração.
 */
export const OPERACOES_REVIEW = ['RESPONDER', 'CONFLITO', 'CONFERIR', 'AUSENTE', 'LIMITE'] as const;
export type TipoOperacaoReview = (typeof OPERACOES_REVIEW)[number];
export type SituacaoOperacaoReview = 'PENDENTE' | 'ENVIANDO' | 'CONFIRMADA' | 'RECUSADA' | 'INCERTA' | 'BLOQUEADA';

/** O iFood recusa mais de 50 avaliações por página. A homologação pede a prova com 100. */
export const PAGINA_ACIMA_DO_LIMITE = 100;
export const AVALIACAO_INEXISTENTE = '00000000-0000-0000-0000-000000000000';

export function enviaRespostaReview(operacao: TipoOperacaoReview) {
  return operacao === 'RESPONDER' || operacao === 'CONFLITO';
}

/**
 * O conflito só pode ser provado numa avaliação já publicada e sem resposta da loja. Repetir o POST numa avaliação recém-respondida
 * editaria a resposta por até dez minutos.
 */
export function avaliacaoAceitaOperacao(operacao: TipoOperacaoReview,
  a: Pick<ItemDaCaixaReviewTest, 'status' | 'nota' | 'temRespostaDaLoja'>) {
  if (a.temRespostaDaLoja !== false) return false;
  if (operacao === 'CONFLITO') return a.status === 'PUBLISHED';
  return operacao === 'RESPONDER' && a.status === 'NOT_REPLIED' && a.nota !== null && a.nota >= 1 && a.nota < 5;
}

export function chamadaDaRespostaReview(entrada: { merchantId: string; reviewId: string; texto: string }): ChamadaIfood {
  if (!tamanhoDaRespostaReview(entrada.texto).valida) throw new Error('A resposta não tem o tamanho aceito pelo iFood.');
  const { caminho } = chamadaDoDetalheReview({ merchantId: entrada.merchantId, reviewId: entrada.reviewId });
  return { metodo: 'POST', familia: 'review', caminho: `${caminho}/answers`, corpo: { text: entrada.texto } };
}

/** A mesma consulta acima do limite e, depois, no tamanho aceito. A leitura comum continua sem admitir mais de 50. */
export function chamadasDoLimiteReview({ merchantId, de, ate }: { merchantId: string; de: string; ate: string }) {
  const parametros = { merchantId, de, ate, pagina: 1, tamanho: 50 };
  const aceita = chamadaDaListagemReview(parametros);
  return { parametros, aceita,
    acima: { ...aceita, consulta: { ...aceita.consulta, pageSize: String(PAGINA_ACIMA_DO_LIMITE) } } satisfies ChamadaIfood };
}

const respostasSchema = z.object({ replies: z.array(z.object({ from: z.string().nullish(), text: z.string().nullish() })) });
const semEspacos = (texto: string) => texto.replace(/\s+/g, ' ').trim();
export type LeituraDaResposta = 'encontrada' | 'sem-resposta' | 'outra-resposta' | 'leitura-indisponivel';

/** Procura no detalhe oficial a resposta da loja com o texto aprovado. Diferenças só de espaço não mudam o resultado. */
export function lerRespostaDaLojaReview(alvo: { merchantId: string; reviewId: string }, texto: string, dados: unknown): LeituraDaResposta {
  let detalhe;
  try { detalhe = conferirDetalheReview(alvo, dados); } catch { return 'leitura-indisponivel'; }
  const respostas = respostasSchema.safeParse(dados);
  if (detalhe.estado !== 'conferido' || !respostas.success) return 'leitura-indisponivel';
  const daLoja = respostas.data.replies.filter(r => r.from === 'MERCHANT');
  if (daLoja.some(r => semEspacos(r.text ?? '') === semEspacos(texto))) return 'encontrada';
  if (daLoja.length) return 'outra-resposta';
  return detalhe.avaliacao.temRespostaDaLoja === false ? 'sem-resposta' : 'leitura-indisponivel';
}

const motivosDaRecusa: Record<number, string> = {
  400: 'recusa-conferida', 401: 'acesso-recusado', 403: 'acesso-recusado', 404: 'avaliacao-ausente',
  409: 'conflito', 422: 'recusa-conferida', 429: 'limite-de-chamadas',
};

/**
 * O estado descreve o efeito no iFood. RECUSADA significa que nada foi publicado. INCERTA mantém a avaliação bloqueada para envio.
 * Numa resposta comum, o 409 pode indicar que outra resposta já entrou. No teste de conflito, a leitura seguinte prova que nada mudou.
 * HTTP 400 e 422 não identificam a causa. A releitura precisa confirmar os mesmos fatos e a ausência de resposta.
 */
export function desfechoDaRespostaReview(operacao: TipoOperacaoReview, http: number | null, leitura: LeituraDaResposta):
  { situacao: 'CONFIRMADA' | 'RECUSADA' | 'INCERTA'; motivo: string } {
  const aceita = http !== null && http >= 200 && http < 300;
  const recusa = http === null ? undefined : motivosDaRecusa[http];
  const temResposta = leitura === 'encontrada' || leitura === 'outra-resposta';
  if (recusa) {
    const exigeLeitura = http === 400 || http === 422 || http === 409;
    const semEfeito = exigeLeitura ? leitura === 'sem-resposta' && (http !== 409 || operacao === 'CONFLITO') : !temResposta;
    if (semEfeito) return { situacao: 'RECUSADA', motivo: recusa };
    return { situacao: 'INCERTA', motivo: temResposta ? 'recusa-com-resposta' : http === 409 ? recusa : 'recusa-sem-leitura' };
  }
  if (leitura === 'encontrada') return { situacao: 'CONFIRMADA', motivo: aceita ? 'resposta-confirmada' : 'resposta-encontrada' };
  return { situacao: 'INCERTA', motivo: leitura === 'outra-resposta' ? leitura : aceita ? 'aceita-sem-leitura' : 'sem-confirmacao' };
}
