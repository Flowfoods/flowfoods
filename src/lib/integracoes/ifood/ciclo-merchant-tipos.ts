import { createHash } from 'node:crypto';
import { z } from 'zod';
import { instante, type OrigemDaLeitura } from './merchant-recibo-test';
import { resumirValidacoesStatusMerchant } from './merchant-status';

// Lista fechada da homologação. O sufixo visível no ERP nunca autoriza uma loja.
export function alvoCiclo(lojaId: string, merchantId: string) {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(lojaId) &&
    createHash('sha256').update(lojaId + ':' + merchantId).digest('hex') ===
      '3d808ba0009897c56e7e7b1f09599525e506998dc02ec12175203a45560cfae3';
}

export const diaCiclo = z.enum(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']);
export const pedidoCiclo = z.discriminatedUnion('acao', [
  z.strictObject({ acao: z.literal('PAUSA'), dia: z.null(), conflito: z.boolean() }),
  z.strictObject({ acao: z.literal('GRADE'), dia: diaCiclo, conflito: z.boolean() }),
  z.strictObject({ acao: z.literal('RECUPERAR'), dia: z.null(), conflito: z.literal(false) }),
]);
export type PedidoCiclo = z.infer<typeof pedidoCiclo>;

const validacao = z.strictObject({ codigo: z.string().max(128), estado: z.string().max(32) }).refine(v => {
  const [filtrada] = resumirValidacoesStatusMerchant([{ code: v.codigo, state: v.estado }]);
  return filtrada?.codigo === v.codigo && filtrada?.estado === v.estado;
});
const passo = z.strictObject({
  em: instante,
  metodo: z.enum(['GET','POST','DELETE','PUT']),
  rota: z.enum(['LISTA','DETALHE','STATUS','PAUSAS','HORARIOS']),
  http: z.int().min(100).max(599).nullable(),
  disponivel: z.boolean().optional(),
  estado: z.enum(['OK','WARNING','ERROR','CLOSED','UNAVAILABLE']).optional(),
  validacoes: z.array(validacao).optional(),
  quantidade: z.int().nonnegative().optional(),
  turnos: z.array(z.strictObject({
    diaDaSemana: diaCiclo, inicioLocal: z.iso.time({ precision: 0 }), duracaoEmMinutos: z.int().positive(),
  })).optional(),
  conflito: z.boolean().optional(),
});
export const passosCiclo = z.array(passo).max(40);
export type PassoCiclo = z.infer<typeof passo>;
export type DesfechoCiclo = { situacao: 'CONFERIDO' | 'RECUPERAR' | 'FALHOU'; motivo: string | null };

export type ContextoCiclo = {
  origem: OrigemDaLeitura;
  dia: string | null;
  conflito: boolean;
  backup: unknown;
  historicoGrade?: unknown;
  salvar: (backup: unknown) => Promise<void>;
  chamar: (metodo: PassoCiclo['metodo'], caminho: string, corpo?: unknown, conflito?: boolean) =>
    Promise<{ http: number | null; ok: boolean; dados: unknown; sobreposicao: boolean }>;
};
