import type { GestaoCatalogTest, Prisma } from '@prisma/client';
import { z } from 'zod';

// Contrato do recibo anterior à retomada. Uma chamada a mais, outra fase ou qualquer
// sinal de efeito (inclusive timeout) impede a retomada da escrita.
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

/** Só o servidor pode recuperar o lote autorizado. Nunca há uma terceira criação. */
export function dadosParaRetomada(historico: GestaoCatalogTest[]) {
  return historico.length === 1 ? semEnvio.safeParse(historico[0]).data?.dados : undefined;
}

const criacaoSemLeitura = z.object({
  etapa: z.literal(1), tentativa: z.literal(2), operacao: z.literal('CRIAR_CATEGORIA'), estado: z.literal('INCERTO'),
  iniciadoEm: z.date(), concluidoEm: z.date(),
  recibo: z.strictObject({
    mensagem: z.literal('Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.'),
    chamadas: z.tuple([
      leitura('lojas'), leitura('catálogos'), leitura('categorias'), leitura('itens da categoria'),
      leitura('conferir inventário'), leitura('revalidar catálogo'),
      leitura('criar categoria').extend({ metodo: z.literal('POST'), http: z.literal(201) }),
    ]),
  }),
});

const passagem = () => [
  leitura('categorias'), leitura('itens da categoria'), leitura('conferir inventário'),
  leitura('vendáveis'), leitura('itens da categoria'),
] as const;
const provaDeLeitura = z.strictObject({
  categoriaId: z.guid(),
  mensagem: z.literal('Categoria de teste confirmada por leitura, sem novo envio.'),
  chamadas: z.tuple([leitura('lojas'), leitura('catálogos'), ...passagem(), ...passagem(), leitura('revalidar catálogo')]),
});

function mesmoLote(linha: GestaoCatalogTest, primeira: GestaoCatalogTest, lote: string) {
  return linha.parceiroId === primeira.parceiroId && linha.ofertaId === primeira.ofertaId &&
    linha.conexaoId === primeira.conexaoId && linha.consultaSha256 === primeira.consultaSha256 &&
    linha.usuarioId === primeira.usuarioId && z.strictObject({ lote: z.literal(lote) }).safeParse(linha.dados).success;
}

/** A única solicitação elegível depois de um 201 sem releitura é uma consulta do mesmo lote. */
export function dadosParaConferencia(historico: GestaoCatalogTest[]) {
  if (historico.length !== 2) return;
  const [primeira, segunda] = historico;
  const dados = semEnvio.safeParse(primeira).data?.dados;
  if (dados && criacaoSemLeitura.safeParse(segunda).success && mesmoLote(segunda, primeira, dados.lote)) return dados;
}

/** Uma linha por etapa no plano. Todos os recibos continuam disponíveis no histórico. */
export function etapasVigentesCatalogTeste(historico: GestaoCatalogTest[]) {
  const [primeira, segunda, terceira] = historico;
  const retomada = segunda?.tentativa === 2;
  const conferencia = terceira?.tentativa === 3;
  if (retomada) {
    const anterior = semEnvio.safeParse(primeira).data;
    if (!anterior || segunda.etapa !== 1 || segunda.operacao !== primeira.operacao ||
        !mesmoLote(segunda, primeira, anterior.dados.lote)) return null;
  }
  if (conferencia) {
    const dados = dadosParaConferencia([primeira, segunda]);
    if (!dados || terceira.etapa !== 1 || terceira.operacao !== 'CONFERIR_CATEGORIA' ||
        !mesmoLote(terceira, primeira, dados.lote)) return null;
    if (terceira.estado === 'CONFIRMADO') {
      if (!terceira.iniciadoEm || !terceira.concluidoEm || !provaDeLeitura.safeParse(terceira.recibo).success) return null;
    } else if (historico.length !== 3) return null;
  }
  const inicio = conferencia ? 2 : retomada ? 1 : 0;
  const linhas = historico.slice(inicio);
  return linhas.every((l, i) => l.etapa === i + 1 && l.tentativa === (i === 0 ? inicio + 1 : 1) &&
    (l.operacao === 'CONFERIR_CATEGORIA') === (conferencia && i === 0)) ? linhas : null;
}
