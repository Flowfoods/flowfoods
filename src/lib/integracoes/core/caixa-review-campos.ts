import { z } from 'zod';

export const TAMANHO_PAGINA_CAIXA_REVIEW = 20;
export const itemDaCaixaReviewTest = z.strictObject({
  criadaEm: z.iso.datetime({ precision: 9 }),
  nota: z.int().min(1).max(5).nullable(),
  // UNKNOWN vem do iFood. Um status ausente ou fora do contrato continua como null no recibo.
  status: z.enum(['CREATED', 'NOT_REPLIED', 'REPLIED', 'PUBLISHED', 'INVALID', 'DISCARDED', 'UNKNOWN']).nullable(),
  visibilidade: z.enum(['PUBLIC', 'PRIVATE']).nullable(),
  versao: z.string().regex(/^[vV]?\d{1,2}(?:\.\d{1,2}){0,2}$/).nullable(),
  temRespostaDaLoja: z.boolean().nullable(),
});
export type ItemDaCaixaReviewTest = z.infer<typeof itemDaCaixaReviewTest>;
export const itensDaPaginaCaixaReviewTest = z.array(itemDaCaixaReviewTest).max(TAMANHO_PAGINA_CAIXA_REVIEW);
