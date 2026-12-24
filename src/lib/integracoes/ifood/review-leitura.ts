import { z } from 'zod';
import { itemDaCaixaReviewTest } from '../core/caixa-review-campos';
import type { ChamadaIfood } from './http';
import { compararInstantes, lerInstante } from './instante-iso';

const TAMANHO_MAXIMO = 50;
export const guidReview = z.guid().transform(valor => valor.toLowerCase());
const instante = z.iso.datetime({ offset: true });
const contagem = z.int().nonnegative();
const texto = z.string().trim().min(1);

const listagemSchema = z.strictObject({
  merchantId: guidReview,
  de: instante,
  ate: instante,
  pagina: z.int().positive().default(1),
  tamanho: z.int().min(1).max(TAMANHO_MAXIMO).default(10),
  ordem: z.enum(['ASC', 'DESC']).default('DESC'),
});

const detalheSchema = z.strictObject({ merchantId: guidReview, reviewId: guidReview });
const resumoSchema = z.strictObject({ merchantId: guidReview });

const avaliacaoSchema = z.object({
  id: guidReview,
  createdAt: instante,
  score: z.number().nullish(),
  status: texto.nullish(),
  version: texto.nullish(),
  visibility: texto.nullish(),
  replies: z.array(z.object({ from: texto.nullish() })),
});

const referencia = z.object({ id: guidReview.nullish() }).nullish();
const lojaInformadaSchema = z.object({ merchantId: guidReview.nullish(), merchant: referencia });

// Mesmo um HTTP 200 pode trazer uma indicação de falha junto de uma contagem zero.
const respostaReviewSchema = lojaInformadaSchema.extend({
  success: z.literal(true).optional(),
  error: z.literal(false).nullish(),
  errors: z.array(z.unknown()).max(0).nullish(),
  errorType: z.null().optional(),
});

// A lista pode ter metadados válidos mesmo quando uma avaliação individual indica falha.
const itemListadoSchema = respostaReviewSchema.extend(avaliacaoSchema.shape);
const paginaSchema = respostaReviewSchema.extend({
  page: contagem,
  size: contagem,
  total: contagem.optional(),
  pageCount: contagem.optional(),
  reviews: z.array(itemListadoSchema).max(TAMANHO_MAXIMO),
});

const respostaDetalheSchema = itemListadoSchema.extend({
  merchant: z.object({ id: guidReview.optional() }).nullish(),
});
const vinculoSchema = z.object({ orderId: guidReview.nullish(), order: referencia });
const vinculosDaPaginaSchema = z.object({ reviews: z.array(vinculoSchema).max(TAMANHO_MAXIMO) });
const respostaResumoSchema = respostaReviewSchema.extend({
  totalReviewsCount: contagem.nullish(),
  validReviewsCount: contagem.nullish(),
  score: z.number().min(1).max(5).or(z.literal(0)).nullish(),
}).refine(dados => dados.totalReviewsCount !== undefined || dados.validReviewsCount !== undefined || dados.score !== undefined);

type CodigoContratoReview = 'PARAMETROS' | 'ESQUEMA' | 'PAGINACAO' | 'PERIODO' | 'IDENTIDADE' | 'DIVERGENCIA';

export class ErroContratoReview extends Error {
  constructor(public readonly codigo: CodigoContratoReview, mensagem: string) {
    super(mensagem);
    this.name = 'ErroContratoReview';
  }
}

function exigir(condicao: unknown, codigo: CodigoContratoReview, mensagem: string): asserts condicao {
  if (!condicao) throw new ErroContratoReview(codigo, mensagem);
}

function dataEmUtc(valor: ReturnType<typeof lerInstante>) {
  const utc = new Date(valor.milissegundos).toISOString();
  return `${utc.slice(0, -1)}${valor.fracaoDoMilissegundo}Z`;
}

function lerParametrosDaListagem(entrada: unknown) {
  const resultado = listagemSchema.safeParse(entrada);
  exigir(resultado.success, 'PARAMETROS', 'Parâmetros da listagem Review inválidos.');
  const dados = resultado.data;
  const inicio = lerInstante(dados.de);
  const fim = lerInstante(dados.ate);
  exigir(compararInstantes(inicio, fim) <= 0, 'PARAMETROS', 'O início da consulta precisa anteceder ou coincidir com o fim.');
  return { ...dados, inicio, fim };
}

function lerParametrosDoDetalhe(entrada: unknown) {
  const resultado = detalheSchema.safeParse(entrada);
  exigir(resultado.success, 'PARAMETROS', 'Parâmetros do detalhe Review inválidos.');
  return resultado.data;
}

function lerParametrosDoResumo(entrada: unknown) {
  const resultado = resumoSchema.safeParse(entrada);
  exigir(resultado.success, 'PARAMETROS', 'Parâmetros do resumo Review inválidos.');
  return resultado.data;
}

function caminhoDoMerchantReview(merchantId: string) {
  return `/review/v2.0/merchants/${merchantId}`;
}

function caminhoDasAvaliacoes(merchantId: string) {
  return `${caminhoDoMerchantReview(merchantId)}/reviews`;
}

export function chamadaDaListagemReview(entrada: unknown): ChamadaIfood {
  const { merchantId, inicio, fim, pagina, tamanho, ordem } = lerParametrosDaListagem(entrada);
  return {
    metodo: 'GET',
    familia: 'review',
    caminho: caminhoDasAvaliacoes(merchantId),
    consulta: {
      page: String(pagina), pageSize: String(tamanho), addCount: 'true',
      dateFrom: dataEmUtc(inicio), dateTo: dataEmUtc(fim), sort: ordem, sortBy: 'CREATED_AT',
    },
  };
}

export function chamadaDoDetalheReview(entrada: unknown): ChamadaIfood {
  const { merchantId, reviewId } = lerParametrosDoDetalhe(entrada);
  return { metodo: 'GET', familia: 'review', caminho: `${caminhoDasAvaliacoes(merchantId)}/${reviewId}` };
}

export function chamadaDoResumoReview(entrada: unknown): ChamadaIfood {
  const { merchantId } = lerParametrosDoResumo(entrada);
  return { metodo: 'GET', familia: 'review', caminho: `${caminhoDoMerchantReview(merchantId)}/summary` };
}

function projetarAvaliacao(avaliacao: z.infer<typeof avaliacaoSchema>) {
  const autores = avaliacao.replies.map(resposta => resposta.from);
  return {
    id: avaliacao.id,
    criadaEm: avaliacao.createdAt,
    nota: avaliacao.score ?? null,
    status: avaliacao.status ?? null,
    versao: avaliacao.version ?? null,
    visibilidade: avaliacao.visibility ?? null,
    temRespostaDaLoja: autores.includes('MERCHANT') ? true : autores.every(autor => autor === 'CUSTOMER') ? false : null,
  };
}

/** A chave oficial fica no recibo privado. A data UTC fixa mantém a ordem até os nanossegundos. */
export function itemDoReciboReviewTest(a: ReturnType<typeof projetarAvaliacao>) {
  const instante = lerInstante(a.criadaEm);
  const subMs = instante.fracaoDoMilissegundo.slice(0, 6).padEnd(6, '0');
  const criadaEm = new Date(instante.milissegundos).toISOString().replace(/Z$/, subMs + 'Z');
  return {
    avaliacaoId: a.id, criadaEm, nota: a.nota, temRespostaDaLoja: a.temRespostaDaLoja,
    status: itemDaCaixaReviewTest.shape.status.catch(null).parse(a.status),
    visibilidade: itemDaCaixaReviewTest.shape.visibilidade.catch(null).parse(a.visibilidade),
    versao: itemDaCaixaReviewTest.shape.versao.catch(null).parse(a.versao),
  };
}

type EstadoPaginaReview = 'observada' | 'contagem-incompleta' | 'vazia' | 'fora-das-paginas';

/** O primeiro retorno distingue a página numerada de 1 do deslocamento em itens iniciado em 0. */
export function acompanharPaginacaoReview(tamanho: number) {
  let proxima = 1;
  let formato: 'pagina' | 'offset' | undefined;
  return (solicitada: number, informada: number) => {
    formato ??= informada === 0 ? 'offset' : 'pagina';
    const esperada = formato === 'pagina' ? solicitada : (solicitada - 1) * tamanho;
    exigir(solicitada === proxima && informada === esperada, 'PAGINACAO', 'A numeração retornada não corresponde à sequência solicitada.');
    proxima++;
  };
}

function conferirContagem(consulta: z.infer<typeof listagemSchema>, dados: z.infer<typeof paginaSchema>): EstadoPaginaReview {
  const { reviews, size, total, pageCount } = dados;
  const quantidade = reviews.length;
  const { pagina, tamanho } = consulta;
  exigir(quantidade <= size && size <= tamanho, 'PAGINACAO', 'A quantidade recebida ou o tamanho informado diverge da consulta Review.');
  exigir(total === undefined || total >= quantidade, 'PAGINACAO', 'A resposta Review tem mais itens do que o total informado.');
  exigir(pageCount === undefined || pagina <= pageCount || quantidade === 0,
    'PAGINACAO', 'A resposta Review trouxe itens fora da contagem de páginas.');
  if (total === undefined || pageCount === undefined) return 'contagem-incompleta';

  exigir(pageCount === Math.ceil(total / tamanho) || (total === 0 && pageCount === 1),
    'PAGINACAO', 'O total e o número de páginas da resposta Review são incompatíveis.');
  if (total === 0 && pagina === 1) return 'vazia';
  if (pagina > pageCount) return 'fora-das-paginas';
  const esperados = Math.min(tamanho, total - (pagina - 1) * tamanho);
  exigir(quantidade === esperados, 'PAGINACAO', 'A quantidade recebida na página Review diverge da contagem.');
  return 'observada';
}

/** Preserva o campo page do provedor para conferir sua sequência separadamente da página solicitada. */
export function conferirPaginaReview(entrada: unknown, resposta: unknown) {
  const consulta = lerParametrosDaListagem(entrada);
  const resultado = paginaSchema.safeParse(resposta);
  exigir(resultado.success, 'ESQUEMA', 'Resposta da listagem Review fora do formato esperado.');
  const dados = resultado.data;
  conferirLojaInformada(consulta.merchantId, dados);
  const estado = conferirContagem(consulta, dados);
  const ids = new Set<string>();
  for (const avaliacao of dados.reviews) {
    conferirLojaInformada(consulta.merchantId, avaliacao);
    const quando = lerInstante(avaliacao.createdAt);
    exigir(compararInstantes(quando, consulta.inicio) >= 0 && compararInstantes(quando, consulta.fim) <= 0,
      'PERIODO', 'A listagem Review trouxe uma avaliação fora do período consultado.');
    exigir(!ids.has(avaliacao.id), 'IDENTIDADE', 'A listagem Review repetiu uma avaliação na mesma página.');
    ids.add(avaliacao.id);
  }
  return {
    estado,
    merchantIdSolicitado: consulta.merchantId,
    paginaSolicitada: consulta.pagina,
    paginaInformada: dados.page,
    tamanhoInformado: dados.size,
    total: dados.total ?? null,
    paginas: dados.pageCount ?? null,
    avaliacoes: dados.reviews.map(projetarAvaliacao),
  };
}

export function conferirDetalheReview(entrada: unknown, resposta: unknown) {
  const { merchantId, reviewId } = lerParametrosDoDetalhe(entrada);
  const resultado = respostaDetalheSchema.safeParse(resposta);
  exigir(resultado.success, 'ESQUEMA', 'Resposta do detalhe Review fora do formato esperado.');
  const dados = resultado.data;
  exigir(dados.id === reviewId, 'IDENTIDADE', 'O detalhe Review indica outra avaliação.');
  conferirLojaInformada(merchantId, dados);
  if (!dados.merchant?.id) return { estado: 'loja-nao-confirmada' } as const;
  return { estado: 'conferido', merchantId, avaliacao: projetarAvaliacao(dados) } as const;
}

function conferirLojaInformada(merchantId: string, loja: z.infer<typeof lojaInformadaSchema>) {
  for (const id of [loja.merchantId, loja.merchant?.id]) {
    exigir(id == null || id === merchantId, 'IDENTIDADE', 'O Review indica outra loja.');
  }
}

function lerPedidoDoReview(vinculo: z.infer<typeof vinculoSchema>) {
  const id = vinculo.order?.id;
  exigir(id == null || vinculo.orderId == null || id === vinculo.orderId,
    'IDENTIDADE', 'As referências do pedido no Review divergem.');
  return id ?? vinculo.orderId ?? null;
}

/** A base de estrelas usa todos os registros da loja, inclusive avaliações sem referência de pedido. */
export function conferirPaginaReviewDaLoja(entrada: unknown, resposta: unknown) {
  const pagina = conferirPaginaReview(entrada, resposta);
  for (const { nota } of pagina.avaliacoes) {
    exigir(nota === null || (Number.isInteger(nota) && nota >= 1 && nota <= 5), 'ESQUEMA', 'A nota recebida não pertence à escala de estrelas.');
  }
  return pagina;
}

/** A leitura por pedido exige os vínculos sem modificar a projeção usada pela amostragem. */
export function conferirPaginaReviewPorPedido(entrada: unknown, resposta: unknown) {
  const pagina = conferirPaginaReview(entrada, resposta);
  const vinculos = vinculosDaPaginaSchema.safeParse(resposta);
  exigir(vinculos.success, 'ESQUEMA', 'Os vínculos da listagem Review têm formato inesperado.');
  return {
    ...pagina,
    avaliacoes: pagina.avaliacoes.map((avaliacao, i) => ({
      ...avaliacao, pedidoId: lerPedidoDoReview(vinculos.data.reviews[i]),
    })),
  };
}

// A caixa aceita fatos ausentes para consulta. A conferência por pedido exige todos eles.
const fatosDoPedidoSchema = z.object({
  nota: itemDaCaixaReviewTest.shape.nota.unwrap(),
  status: itemDaCaixaReviewTest.shape.status.unwrap(),
  visibilidade: itemDaCaixaReviewTest.shape.visibilidade.unwrap(),
  versao: itemDaCaixaReviewTest.shape.versao.unwrap(),
  temRespostaDaLoja: itemDaCaixaReviewTest.shape.temRespostaDaLoja.unwrap(),
});

type AvaliacaoListada = {
  merchantId: string; listada: ReturnType<typeof projetarAvaliacao>; de: string; ate: string;
};

function conferirCoerenciaDoDetalhe({ listada, de, ate }: AvaliacaoListada, avaliacao: AvaliacaoListada['listada']) {
  const criacao = lerInstante(avaliacao.criadaEm);
  exigir(compararInstantes(criacao, lerInstante(de)) >= 0 && compararInstantes(criacao, lerInstante(ate)) <= 0,
    'PERIODO', 'O detalhe Review indica uma avaliação fora do período consultado.');
  // A avaliação pode mudar entre as duas leituras. Não registrar os campos privados na auditoria.
  exigir(compararInstantes(criacao, lerInstante(listada.criadaEm)) === 0 && avaliacao.nota === listada.nota &&
    avaliacao.status === listada.status && avaliacao.visibilidade === listada.visibilidade && avaliacao.versao === listada.versao &&
    avaliacao.temRespostaDaLoja === listada.temRespostaDaLoja,
    'DIVERGENCIA', 'Os dados da avaliação divergem entre a lista e o detalhe.');
}

/** A amostra não exige vínculo com um pedido nem expõe a avaliação no recibo. */
export function conferirDetalheReviewDaAmostra(entrada: AvaliacaoListada, resposta: unknown) {
  const detalhe = conferirDetalheReview({ merchantId: entrada.merchantId, reviewId: entrada.listada.id }, resposta);
  if (detalhe.estado === 'conferido') conferirCoerenciaDoDetalhe(entrada, detalhe.avaliacao);
  return detalhe.estado;
}

export function conferirDetalheReviewPorPedido(entrada: AvaliacaoListada & { pedidoId: string }, resposta: unknown) {
  const { merchantId, listada, pedidoId } = entrada;
  const detalhe = conferirDetalheReview({ merchantId, reviewId: listada.id }, resposta);
  if (detalhe.estado !== 'conferido') return detalhe;
  const vinculo = vinculoSchema.safeParse(resposta);
  exigir(vinculo.success, 'ESQUEMA', 'O vínculo do detalhe Review tem formato inesperado.');
  exigir(lerPedidoDoReview(vinculo.data) === pedidoId, 'IDENTIDADE', 'O detalhe Review não confirma o pedido solicitado.');
  conferirCoerenciaDoDetalhe(entrada, detalhe.avaliacao);
  const { nota, criadaEm } = detalhe.avaliacao;
  exigir(fatosDoPedidoSchema.safeParse(detalhe.avaliacao).success,
    'ESQUEMA', 'Dados ausentes ou inválidos para conferir a avaliação do pedido.');
  return { estado: detalhe.estado, criadaEm, nota };
}

/** Projeta os agregados da resposta bem-sucedida para a loja solicitada. */
export function conferirResumoReview(entrada: unknown, resposta: unknown) {
  const { merchantId } = lerParametrosDoResumo(entrada);
  const resultado = respostaResumoSchema.safeParse(resposta);
  exigir(resultado.success, 'ESQUEMA', 'Resposta do resumo Review fora do formato esperado.');
  conferirLojaInformada(merchantId, resultado.data);
  const { totalReviewsCount, validReviewsCount, score } = resultado.data;
  const nota = score === 0 ? null : score ?? null;
  exigir(totalReviewsCount == null || validReviewsCount == null || validReviewsCount <= totalReviewsCount,
    'DIVERGENCIA', 'O resumo Review indica mais avaliações válidas que o total.');
  exigir(nota === null || (totalReviewsCount !== 0 && validReviewsCount !== 0),
    'DIVERGENCIA', 'O resumo Review informa uma nota sem avaliações que a sustentem.');
  return {
    merchantIdSolicitado: merchantId,
    totalAvaliacoes: totalReviewsCount ?? null,
    avaliacoesValidas: validReviewsCount ?? null,
    nota,
  };
}
