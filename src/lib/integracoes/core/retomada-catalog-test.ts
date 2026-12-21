import type { GestaoCatalogTest, Prisma } from '@prisma/client';
import { z } from 'zod';

// Contrato do recibo anterior à retomada. Uma chamada a mais, outra fase ou qualquer
// sinal de efeito (inclusive timeout) exige conferência fora deste fluxo.
const leitura = (etapa: string) => z.strictObject({
  metodo: z.literal('GET'), etapa: z.literal(etapa), http: z.literal(200), tentativa: z.literal(1),
  inicio: z.iso.datetime({ precision: 3 }), ms: z.int().nonnegative(), requestId: z.guid().nullable(),
});
const semEnvio = z.object({
  etapa: z.literal(1), tentativa: z.literal(1), operacao: z.literal('CRIAR_CATEGORIA'), estado: z.literal('FALHA'),
  iniciadoEm: z.date(), concluidoEm: z.date(),
  dados: z.strictObject({ lote: z.uuidv4() }),
  recibo: z.strictObject({
    mensagem: z.literal('Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.'),
    chamadas: z.tuple([leitura('lojas'), leitura('catálogos'), leitura('categorias'), leitura('itens da categoria')]),
  }),
});

export const ordemCatalogTeste: Prisma.GestaoCatalogTestOrderByWithRelationInput[] = [
  { etapa: 'asc' }, { tentativa: 'asc' },
];

/** Só o servidor pode recuperar o lote autorizado. Uma segunda falha encerra a sequência. */
export function dadosParaRetomada(historico: GestaoCatalogTest[]) {
  return historico.length === 1 ? semEnvio.safeParse(historico[0]).data?.dados : undefined;
}

/** O plano executa uma linha por etapa. A tentativa anterior permanece disponível no histórico. */
export function etapasVigentesCatalogTeste(historico: GestaoCatalogTest[]) {
  const [primeira, segunda] = historico;
  const retomada = segunda?.tentativa === 2;
  if (retomada) {
    const anterior = semEnvio.safeParse(primeira).data;
    if (!anterior || segunda.etapa !== 1 || segunda.operacao !== primeira.operacao ||
        segunda.parceiroId !== primeira.parceiroId || segunda.ofertaId !== primeira.ofertaId ||
        segunda.conexaoId !== primeira.conexaoId || segunda.consultaSha256 !== primeira.consultaSha256 ||
        segunda.usuarioId !== primeira.usuarioId ||
        !z.strictObject({ lote: z.literal(anterior.dados.lote) }).safeParse(segunda.dados).success) return null;
  }
  const linhas = retomada ? historico.slice(1) : historico;
  return linhas.every((l, i) => l.etapa === i + 1 && l.tentativa === (retomada && i === 0 ? 2 : 1)) ? linhas : null;
}
