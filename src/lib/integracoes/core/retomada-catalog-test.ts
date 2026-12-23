import { isDeepStrictEqual } from 'node:util';
import type { GestaoCatalogTest, Prisma } from '@prisma/client';
import { z } from 'zod';
import { conferirUploadTeste, montarUploadTeste } from '../ifood/catalog-test-alteracao';
import { alterarPrecoCatalogTeste, etapasCatalog, produtoCatalogTeste } from '../ifood/catalog-test-plano';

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

const resultadoIncerto = z.literal('Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.');
const criacaoSemLeitura = z.object({
  etapa: z.literal(1), tentativa: z.literal(2), operacao: z.literal('CRIAR_CATEGORIA'), estado: z.literal('INCERTO'),
  iniciadoEm: z.date(), concluidoEm: z.date(),
  recibo: z.strictObject({
    mensagem: resultadoIncerto,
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

function mesmaOrigem(linha: GestaoCatalogTest, primeira: GestaoCatalogTest) {
  return linha.parceiroId === primeira.parceiroId && linha.ofertaId === primeira.ofertaId &&
    linha.conexaoId === primeira.conexaoId && linha.consultaSha256 === primeira.consultaSha256 &&
    linha.usuarioId === primeira.usuarioId;
}

function mesmoLote(linha: GestaoCatalogTest, primeira: GestaoCatalogTest, lote: string) {
  return mesmaOrigem(linha, primeira) && z.strictObject({ lote: z.literal(lote) }).safeParse(linha.dados).success;
}

/** A única solicitação elegível depois de um 201 sem releitura é uma consulta do mesmo lote. */
export function dadosParaConferencia(historico: GestaoCatalogTest[]) {
  if (historico.length !== 2) return;
  const [primeira, segunda] = historico;
  const dados = semEnvio.safeParse(primeira).data?.dados;
  if (dados && criacaoSemLeitura.safeParse(segunda).success && mesmoLote(segunda, primeira, dados.lote)) return dados;
}

function conferenciaDeCategoriaValida(historico: GestaoCatalogTest[]) {
  const [primeira, segunda, terceira] = historico;
  const dados = dadosParaConferencia([primeira, segunda]);
  if (!dados || terceira.etapa !== 1 || terceira.tentativa !== 3 || terceira.operacao !== 'CONFERIR_CATEGORIA' ||
      !mesmoLote(terceira, primeira, dados.lote)) return false;
  if (terceira.estado !== 'CONFIRMADO') return historico.length === 3;
  return !!terceira.iniciadoEm && !!terceira.concluidoEm && provaDeLeitura.safeParse(terceira.recibo).success;
}

const criacaoSimplesIncerta = z.object({
  etapa: z.literal(2), tentativa: z.literal(1), operacao: z.literal('CRIAR_SIMPLES'), estado: z.literal('INCERTO'),
  iniciadoEm: z.date(), concluidoEm: z.date(),
  dados: produtoCatalogTeste.required({ foto: true }),
  recibo: z.strictObject({
    mensagem: resultadoIncerto, imagem: z.string().min(1).max(120),
    chamadas: z.tuple([
      leitura('lojas'), leitura('catálogos'), leitura('categorias'), leitura('itens da categoria'),
      leitura('enviar foto').extend({ metodo: z.literal('POST'), http: z.literal(201) }),
      leitura('criar item').extend({ metodo: z.literal('PUT') }), leitura('conferir item'),
    ]),
  }),
});
const provaSimples = z.strictObject({
  mensagem: z.literal('Item simples confirmado por leitura, sem novo envio.'), imagem: z.string(),
  chamadas: z.tuple([
    leitura('lojas'), leitura('catálogos'), leitura('categorias'), leitura('itens da categoria'),
    leitura('conferir item'), leitura('itens da categoria'), leitura('conferir item'), leitura('revalidar catálogo'),
  ]),
});

/** A consulta usa apenas o cadastro que já teve upload, PUT e GET concluídos na loja autorizada. */
export function dadosParaConferenciaSimples(historico: GestaoCatalogTest[], merchantId: string) {
  if (historico.length !== 4 || !conferenciaDeCategoriaValida(historico)) return;
  const item = historico[3];
  const original = criacaoSimplesIncerta.safeParse(item).data;
  if (!original || !mesmaOrigem(item, historico[0]) || !isDeepStrictEqual(original.dados, item.dados)) return;
  const { dados, recibo } = original;
  if (dados.ids.length !== 2 || dados.ids[0] === dados.ids[1]) return;
  try {
    const imagem = conferirUploadTeste(merchantId, { imagePath: recibo.imagem });
    // Validação local dos bytes já higienizados. Não há transporte nem substituição de foto.
    const corpo = montarUploadTeste(merchantId, dados.foto).corpo;
    if (!isDeepStrictEqual(corpo, { image: dados.foto })) return;
    return { dados, imagem };
  } catch {
    return;
  }
}

const falhaNaLeituraSimples = z.object({
  etapa: z.literal(2), tentativa: z.literal(2), operacao: z.literal('CONFERIR_SIMPLES'), estado: z.literal('FALHA'),
  iniciadoEm: z.date(), concluidoEm: z.date(),
  recibo: z.strictObject({
    mensagem: z.literal('O item não foi confirmado por leitura. Confira o histórico e a oferta no Portal. Nenhum produto foi reenviado.'),
    chamadas: z.tuple([
      leitura('lojas'), leitura('catálogos'), leitura('categorias'), leitura('itens da categoria'), leitura('conferir item'),
    ]),
  }),
});

/** Uma segunda leitura só é possível após a primeira parar no detalhe, sem qualquer escrita. */
export function dadosParaReconferenciaSimples(historico: GestaoCatalogTest[], merchantId: string) {
  if (historico.length !== 5) return;
  const leitura = historico[4];
  if (!falhaNaLeituraSimples.safeParse(leitura).success || !mesmaOrigem(leitura, historico[0])) return;
  const original = dadosParaConferenciaSimples(historico.slice(0, 4), merchantId);
  if (original && isDeepStrictEqual(original.dados, leitura.dados)) return original;
}

const inicioDoItem = [leitura('lojas'), leitura('catálogos'), leitura('categorias')] as const;
const lerItens = [leitura('itens da categoria'), leitura('conferir item'), leitura('conferir item')] as const;
const compostoConfirmado = z.object({
  etapa: z.literal(3), tentativa: z.literal(1), operacao: z.literal('CRIAR_COMPOSTO'), estado: z.literal('CONFIRMADO'),
  iniciadoEm: z.date(), concluidoEm: z.date(), dados: produtoCatalogTeste.required({ foto: true }),
  recibo: z.strictObject({
    mensagem: z.literal('Etapa confirmada por nova consulta ao catálogo TEST.'),
    imagem: z.string().min(1).max(120), duracaoMs: z.int().nonnegative(),
    chamadas: z.tuple([
      ...inicioDoItem, leitura('itens da categoria'), leitura('conferir item'),
      leitura('enviar foto').extend({ metodo: z.literal('POST'), http: z.literal(201) }),
      leitura('criar item').extend({ metodo: z.literal('PUT') }), leitura('conferir item'),
    ]),
  }),
});
const alteracaoDeItemIncerta = z.strictObject({
  mensagem: resultadoIncerto,
  chamadas: z.tuple([
    ...inicioDoItem, ...lerItens, leitura('alterar item').extend({ metodo: z.literal('PATCH') }), leitura('conferir item'),
  ]),
});
const precoIncerto = z.object({
  etapa: z.literal(4), tentativa: z.literal(1), operacao: z.literal('PRECO_ITEM'), estado: z.literal('INCERTO'),
  iniciadoEm: z.date(), concluidoEm: z.date(), dados: alterarPrecoCatalogTeste,
  recibo: alteracaoDeItemIncerta,
});
const provaPreco = z.strictObject({
  mensagem: z.literal('Preço do item confirmado por leitura, sem novo envio.'),
  chamadas: z.tuple([...inicioDoItem, ...lerItens, ...lerItens, leitura('revalidar catálogo')]),
});

/** Recebe as quatro etapas após validar e agrupar as três tentativas da categoria e do item simples. */
function precoParaLeitura(linhas: GestaoCatalogTest[], merchantId: string) {
  const [categoria, simples, composto, alteracao] = linhas;
  if (linhas.length !== 4 || categoria.operacao !== 'CONFERIR_CATEGORIA' || categoria.tentativa !== 3 ||
      simples.operacao !== 'CONFERIR_SIMPLES' || simples.tentativa !== 3 ||
      !mesmaOrigem(composto, categoria) || !mesmaOrigem(alteracao, categoria)) return;
  const preco = precoIncerto.safeParse(alteracao).data;
  const item = compostoConfirmado.safeParse(composto).data;
  if (!preco || !item || preco.dados.centavos === item.dados.centavos ||
      !isDeepStrictEqual(item.dados, composto.dados) || item.dados.ids.length !== 10) return;
  const idsSimples = produtoCatalogTeste.safeParse(simples.dados).data?.ids;
  const categoriaId = provaDeLeitura.safeParse(categoria.recibo).data?.categoriaId;
  if (!idsSimples || !categoriaId || new Set([...idsSimples, ...item.dados.ids, categoriaId.toLowerCase(),
    merchantId.toLowerCase()]).size !== 14) return;
  try {
    conferirUploadTeste(merchantId, { imagePath: item.recibo.imagem });
    const corpo = montarUploadTeste(merchantId, item.dados.foto).corpo;
    if (isDeepStrictEqual(corpo, { image: item.dados.foto })) return preco.dados;
  } catch {
    return;
  }
}

/** O preço vem do único PATCH já enviado. Uma nona linha encerra a possibilidade de solicitar a consulta. */
export function dadosParaConferenciaPreco(historico: GestaoCatalogTest[], merchantId: string) {
  if (historico.length !== 8) return;
  const linhas = etapasVigentesCatalogTeste(historico, merchantId);
  if (linhas) return precoParaLeitura(linhas, merchantId);
}

const falhaContexto = z.strictObject({
  mensagem: z.literal('O preço do contexto DEFAULT diverge do preço do item. Nenhuma alteração foi reenviada.'),
  chamadas: z.tuple([...inicioDoItem, ...lerItens]),
});

/** Só a divergência observada após as seis leituras autoriza uma segunda consulta, nunca outro PATCH. */
export function dadosParaReconferenciaPreco(historico: GestaoCatalogTest[], merchantId: string) {
  if (historico.length !== 9) return;
  const falha = historico[8];
  if (falha.etapa !== 4 || falha.operacao !== 'CONFERIR_PRECO_ITEM' || falha.tentativa !== 2 ||
      falha.estado !== 'FALHA' || !falha.iniciadoEm || !falha.concluidoEm || falha.iniciadoEm > falha.concluidoEm ||
      !mesmaOrigem(falha, historico[0]) || !falhaContexto.safeParse(falha.recibo).success) return;
  const dados = dadosParaConferenciaPreco(historico.slice(0, 8), merchantId);
  if (dados && isDeepStrictEqual(falha.dados, dados)) return dados;
}

// O PATCH de opção tem alcance global. O histórico precisa incluir a verificação
// de exclusividade do Queijo antes do preço e antes da pausa, na mesma origem.
const passagemOpcao = [
  ...lerItens, leitura('itens da categoria'), leitura('conferir exclusividade'),
] as const;
const chamadasDaAlteracao = z.tuple([
  ...inicioDoItem, ...passagemOpcao, leitura('categorias'), leitura('revalidar catálogo'),
  leitura('alterar opcao').extend({ metodo: z.literal('PATCH') }), leitura('conferir item'),
]);
const concluida = z.object({ solicitadoEm: z.date(), iniciadoEm: z.date(), concluidoEm: z.date() });
function periodoValido(l: z.infer<typeof concluida> & { recibo: { chamadas: { inicio: string }[] } }) {
  // O início de cada chamada é reconstituído pelo worker descontando a duração em ms.
  return l.solicitadoEm <= l.iniciadoEm && l.iniciadoEm <= l.concluidoEm &&
    l.recibo.chamadas.every(({ inicio }, i, todas) => Date.parse(inicio) >= l.iniciadoEm.getTime() - 1 &&
      Date.parse(inicio) <= l.concluidoEm.getTime() && (i === 0 || inicio >= todas[i - 1].inicio));
}
const precoOpcaoConfirmado = concluida.extend({
  etapa: z.literal(5), tentativa: z.literal(1), operacao: z.literal('PRECO_OPCAO'), estado: z.literal('CONFIRMADO'),
  dados: z.strictObject({ centavos: z.literal(400) }),
  recibo: z.strictObject({
    mensagem: z.literal('Etapa confirmada por nova consulta ao catálogo TEST.'),
    duracaoMs: z.int().min(0).max(2000), chamadas: chamadasDaAlteracao,
  }),
}).refine(periodoValido);
const pausaIncerta = concluida.extend({
  etapa: z.literal(6), tentativa: z.literal(1), operacao: z.literal('PAUSAR_OPCAO'), estado: z.literal('INCERTO'),
  dados: z.strictObject({}),
  recibo: z.strictObject({ mensagem: resultadoIncerto, chamadas: chamadasDaAlteracao }),
}).refine(periodoValido);
const pausaSimplesIncerta = concluida.extend({
  etapa: z.literal(7), tentativa: z.literal(1), operacao: z.literal('PAUSAR_SIMPLES'), estado: z.literal('INCERTO'),
  dados: z.strictObject({}), recibo: alteracaoDeItemIncerta,
}).refine(periodoValido);
const provaDePausa = (mensagem: string) => concluida.extend({
  recibo: z.strictObject({
    mensagem: z.literal(mensagem),
    chamadas: z.tuple([...inicioDoItem, ...passagemOpcao, ...passagemOpcao, leitura('categorias'), leitura('revalidar catálogo')]),
  }),
}).refine(periodoValido);
const provaPausa = provaDePausa('Pausa do complemento Queijo confirmada por leitura, sem novo envio.');
const provaPausaSimples = provaDePausa('Pausa do item simples confirmada por leitura, sem novo envio.');

function leituraDePausaValida(leitura: GestaoCatalogTest, original: GestaoCatalogTest,
  ultima: boolean, prova: typeof provaPausa) {
  if (leitura.tentativa !== 2 || !isDeepStrictEqual(leitura.dados, {}) || !original.concluidoEm ||
      !(leitura.solicitadoEm >= original.concluidoEm)) return false;
  if (leitura.estado === 'CONFIRMADO') return prova.safeParse(leitura).success;
  if (!ultima) return false;
  if (leitura.estado === 'PENDENTE' || leitura.estado === 'EM_EXECUCAO') {
    return leitura.recibo === null && leitura.concluidoEm === null &&
      (leitura.estado === 'PENDENTE' ? leitura.iniciadoEm === null :
        !!leitura.iniciadoEm && leitura.iniciadoEm >= leitura.solicitadoEm);
  }
  return leitura.estado === 'FALHA' || leitura.estado === 'INCERTO';
}

/** As quatro primeiras etapas já foram agrupadas e validadas, inclusive os dois preços do item. */
function pausaParaLeitura(linhas: GestaoCatalogTest[]) {
  const [, , composto, preco, opcao, pausa] = linhas;
  if (linhas.length !== 6 || preco.operacao !== 'CONFERIR_PRECO_ITEM' || preco.tentativa !== 3 ||
      preco.estado !== 'CONFIRMADO' || produtoCatalogTeste.safeParse(composto.dados).data?.centavos !== 2390 ||
      !isDeepStrictEqual(preco.dados, { centavos: 2490 }) || !precoOpcaoConfirmado.safeParse(opcao).success) return;
  const original = pausaIncerta.safeParse(pausa).data;
  if (original && opcao.concluidoEm && opcao.concluidoEm <= original.solicitadoEm) return original.dados;
}

/** Apenas uma conferência após o PATCH original. O cliente não informa preços, IDs nem status. */
export function dadosParaConferenciaPausa(historico: GestaoCatalogTest[], merchantId: string) {
  if (historico.length !== 12 || new Set(historico.map(l => l.id)).size !== 12) return;
  const linhas = etapasVigentesCatalogTeste(historico, merchantId);
  if (linhas) return pausaParaLeitura(linhas);
}

function pausaSimplesParaLeitura(linhas: GestaoCatalogTest[]) {
  const queijo = linhas[5];
  if (linhas.length !== 7 || queijo.operacao !== 'CONFERIR_PAUSA_OPCAO' || queijo.tentativa !== 2 ||
      queijo.estado !== 'CONFIRMADO' || !queijo.concluidoEm) return;
  const original = pausaSimplesIncerta.safeParse(linhas[6]).data;
  if (original && queijo.concluidoEm <= original.solicitadoEm) return original.dados;
}

/** A pausa do item simples só pode ser consultada uma vez, após a leitura confirmada do Queijo. */
export function dadosParaConferenciaPausaSimples(historico: GestaoCatalogTest[], merchantId: string) {
  if (historico.length !== 14) return;
  const linhas = etapasVigentesCatalogTeste(historico, merchantId);
  if (linhas) return pausaSimplesParaLeitura(linhas);
}

/** Uma linha por etapa no plano. Todos os recibos continuam disponíveis no histórico. */
export function etapasVigentesCatalogTeste(historico: GestaoCatalogTest[], merchantId?: string) {
  const [primeira, segunda, terceira] = historico;
  const retomada = segunda?.tentativa === 2;
  const conferencia = terceira?.tentativa === 3;
  if (retomada) {
    const anterior = semEnvio.safeParse(primeira).data;
    if (!anterior || segunda.etapa !== 1 || segunda.operacao !== primeira.operacao ||
        !mesmoLote(segunda, primeira, anterior.dados.lote)) return null;
  }
  if (conferencia && !conferenciaDeCategoriaValida(historico)) return null;
  const inicio = conferencia ? 2 : retomada ? 1 : 0;
  const linhas = historico.slice(inicio);
  const segundaLeitura = historico[5]?.operacao === 'CONFERIR_SIMPLES';
  const indice = segundaLeitura ? 5 : 4;
  const consulta = historico[indice];
  if (consulta?.operacao === 'CONFERIR_SIMPLES') {
    if (!conferencia || consulta.tentativa !== (segundaLeitura ? 3 : 2)) return null;
    const preparar = segundaLeitura ? dadosParaReconferenciaSimples : dadosParaConferenciaSimples;
    const original = merchantId && preparar(historico.slice(0, indice), merchantId);
    if (!original || !mesmaOrigem(consulta, primeira) || !isDeepStrictEqual(consulta.dados, original.dados)) return null;
    let vigente = consulta;
    if (consulta.estado === 'CONFIRMADO') {
      const prova = provaSimples.safeParse(consulta.recibo).data;
      if (!consulta.iniciadoEm || !consulta.concluidoEm || prova?.imagem !== original.imagem) return null;
    } else {
      if (historico.length !== indice + 1) return null;
      if (consulta.estado === 'PENDENTE' || consulta.estado === 'EM_EXECUCAO') {
        if (consulta.recibo !== null || consulta.concluidoEm !== null ||
            (consulta.estado === 'PENDENTE') !== (consulta.iniciadoEm === null)) return null;
        vigente = { ...consulta, recibo: { imagem: original.imagem } };
      }
    }
    linhas.splice(1, segundaLeitura ? 3 : 2, vigente);
  }
  const novaLeitura = historico[9]?.operacao === 'CONFERIR_PRECO_ITEM';
  const indicePreco = novaLeitura ? 9 : 8;
  const leituraPreco = historico[indicePreco];
  if (leituraPreco?.operacao === 'CONFERIR_PRECO_ITEM') {
    if (!merchantId || linhas[novaLeitura ? 5 : 4] !== leituraPreco || leituraPreco.etapa !== 4 ||
        leituraPreco.tentativa !== (novaLeitura ? 3 : 2) ||
        historico.some(l => !mesmaOrigem(l, primeira))) return null;
    const dados = novaLeitura ? dadosParaReconferenciaPreco(historico.slice(0, indicePreco), merchantId)
      : precoParaLeitura(linhas.slice(0, 4), merchantId);
    if (!dados || !isDeepStrictEqual(leituraPreco.dados, dados)) return null;
    if (leituraPreco.estado === 'CONFIRMADO') {
      if (!leituraPreco.iniciadoEm || !leituraPreco.concluidoEm || !provaPreco.safeParse(leituraPreco.recibo).success) return null;
    } else {
      if (historico.length !== indicePreco + 1) return null;
      if (leituraPreco.estado === 'PENDENTE' || leituraPreco.estado === 'EM_EXECUCAO') {
        if (leituraPreco.recibo !== null || leituraPreco.concluidoEm !== null ||
            (leituraPreco.estado === 'PENDENTE') !== (leituraPreco.iniciadoEm === null)) return null;
      } else if (leituraPreco.estado !== 'FALHA' && leituraPreco.estado !== 'INCERTO') return null;
    }
    linhas.splice(3, novaLeitura ? 2 : 1);
  }
  const leituraPausa = historico[12];
  if (leituraPausa?.operacao === 'CONFERIR_PAUSA_OPCAO') {
    if (linhas[6] !== leituraPausa || leituraPausa.etapa !== 6 ||
        new Set(historico.map(l => l.id)).size !== historico.length ||
        !pausaParaLeitura(linhas.slice(0, 6)) ||
        !leituraDePausaValida(leituraPausa, linhas[5], historico.length === 13, provaPausa)) return null;
    linhas.splice(5, 1);
  }
  const leituraSimples = historico[14];
  if (leituraSimples?.operacao === 'CONFERIR_PAUSA_SIMPLES') {
    if (linhas[7] !== leituraSimples || leituraSimples.etapa !== 7 || linhas[5] !== leituraPausa ||
        !pausaSimplesParaLeitura(linhas.slice(0, 7)) ||
        !leituraDePausaValida(leituraSimples, linhas[6], historico.length === 15, provaPausaSimples)) return null;
    linhas.splice(6, 1);
  }
  return linhas.every((l, i) => {
    if (l.etapa !== i + 1 || (i < linhas.length - 1 && l.estado !== 'CONFIRMADO')) return false;
    if (i === 0 && conferencia) return true;
    if (l.operacao === 'CONFERIR_SIMPLES') return i === 1 && consulta?.operacao === l.operacao && l.id === consulta.id;
    if (l.operacao === 'CONFERIR_PRECO_ITEM') return i === 3 && l === leituraPreco;
    if (l.operacao === 'CONFERIR_PAUSA_OPCAO') return i === 5 && l === leituraPausa;
    if (l.operacao === 'CONFERIR_PAUSA_SIMPLES') return i === 6 && l === leituraSimples;
    return l.tentativa === (i === 0 ? inicio + 1 : 1) && l.operacao === etapasCatalog[i]?.[0];
  }) ? linhas : null;
}
