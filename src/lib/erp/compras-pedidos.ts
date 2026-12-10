import type { Prisma } from '@prisma/client';
import { hojeNoRio, type DadosDaNota } from './compra-campos';
import { gravarMovimentos, travarAberturas } from './estoque';
import { ErroDeTeto, estornoDe, proporcao } from './estoque-campos';
import { datasEmPeriodoFechado, fraseDoPeriodoFechado, travarParaEscrever } from './periodo-trava';
import { filtroDeLojas, pode, type Alcance } from './permissoes';
import type { ClienteDoParceiro } from './tenant';
import { lerQuantidade, type Unidade } from './unidades';

const ID = /^[a-z0-9]{1,64}$/i;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const REFERENCIA = /^[\p{L}\p{N}][\p{L}\p{N} ./_-]{0,79}$/u;
export const MAX_ITENS_DO_PEDIDO = 80;
const POR_PAGINA = 30;
const NAO_ENCONTRADO = 'Pedido de compra não encontrado no seu acesso.';
const SEM_ESCRITA = 'Seu acesso não permite registrar compras nesta loja.';

type Resultado = { ok: true; id: string; repetido: boolean } | { ok: false; mensagem: string };
const recusar = (mensagem: string): Resultado => ({ ok: false, mensagem });
const feito = (id: string, repetido = false): Resultado => ({ ok: true, id, repetido });
const idValido = (id: unknown): id is string => typeof id === 'string' && ID.test(id);
const podeAlterar = (alcance: Alcance, lojaId?: string) =>
  pode(alcance, 'compras.ver', { lojaId }) && pode(alcance, 'compras.lancar', { lojaId });

const ITENS = {
  orderBy: [{ insumoNomeSnapshot: 'asc' }, { id: 'asc' }],
  select: { id: true, insumoId: true, insumoNomeSnapshot: true, unidadeSnapshot: true, quantidadePedidaMilesimos: true, quantidadeConfirmadaMilesimos: true },
} satisfies Prisma.PedidoCompra$itensArgs;
const IDENTIDADE_DA_NOTA = { id: true, numero: true, serie: true, status: true } satisfies Prisma.NotaEntradaSelect;
const NOTAS = {
  orderBy: [{ entradaEm: 'asc' }, { id: 'asc' }],
  select: { ...IDENTIDADE_DA_NOTA, itens: {
    select: { insumoId: true, unidadeSnapshot: true, quantidadeMilesimos: true, valorTotalCentavos: true, freteRateadoCentavos: true },
  } },
} satisfies Prisma.PedidoCompra$notasArgs;
const NOTAS_ATIVAS = { ...NOTAS, where: { status: 'LANCADA' } } satisfies Prisma.PedidoCompra$notasArgs;
const QUANTIDADES_DAS_NOTAS_ATIVAS = {
  where: NOTAS_ATIVAS.where,
  select: { itens: { select: { insumoId: true, quantidadeMilesimos: true } } },
} satisfies Prisma.PedidoCompra$notasArgs;

export async function opcoesDoPedido(cliente: ClienteDoParceiro, alcance: Alcance) {
  const lojas = await cliente.loja.findMany({
    where: { id: filtroDeLojas(alcance), ativa: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true },
  });
  const elegiveis = lojas.filter(l => podeAlterar(alcance, l.id));
  if (!elegiveis.length) return { lojas: [], fornecedores: [], materiais: [] };
  const [fornecedores, materiais] = await Promise.all([
    cliente.fornecedor.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    cliente.insumo.findMany({ where: { ativo: true, fichaQueProduz: { is: null } }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, unidade: true } }),
  ]);
  return { lojas: elegiveis, fornecedores, materiais };
}

export async function listarPedidosDeCompra(cliente: ClienteDoParceiro, alcance: Alcance, pagina: number, lojaId?: string) {
  if (!pode(alcance, 'compras.ver') || (lojaId && !pode(alcance, 'compras.ver', { lojaId }))) return { pedidos: [], temMais: false };
  const lidos = await cliente.pedidoCompra.findMany({
    where: { lojaId: lojaId ?? filtroDeLojas(alcance) },
    orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA + 1,
    select: { id: true, fornecedorNomeSnapshot: true, criadoEm: true, loja: { select: { nome: true } }, _count: { select: { itens: true } } },
  });
  return { pedidos: lidos.slice(0, POR_PAGINA), temMais: lidos.length > POR_PAGINA };
}

/** Uma quantidade em unidade base por linha, sem inferir embalagem nem transformar campo vazio em zero. */
function lerLinhas(entrada: readonly { id: unknown; quantidade: unknown }[], minimo: number) {
  if (entrada.length === 0 || entrada.length > MAX_ITENS_DO_PEDIDO) return null;
  const linhas = new Map<string, number>();
  for (const { id, quantidade } of entrada) {
    const q = typeof quantidade === 'string' ? lerQuantidade(quantidade) : null;
    if (!idValido(id) || linhas.has(id) || q === null || q < minimo) return null;
    linhas.set(id, q);
  }
  return linhas;
}

export async function registrarPedidoDeCompra(
  cliente: ClienteDoParceiro, alcance: Alcance,
  entrada: { chave: unknown; lojaId: unknown; fornecedorId: unknown; itens: readonly { id: unknown; quantidade: unknown }[] },
  autorNome: string,
): Promise<Resultado> {
  const { chave, lojaId, fornecedorId } = entrada;
  if (!idValido(lojaId) || !idValido(fornecedorId) || typeof chave !== 'string' || !UUID.test(chave)) return recusar('Confira loja, fornecedor e formulário do pedido.');
  if (!podeAlterar(alcance, lojaId)) return recusar(SEM_ESCRITA);
  const linhas = lerLinhas(entrada.itens, 1);
  if (!linhas) return recusar('Informe uma quantidade positiva para cada insumo, sem repetir itens.');
  return cliente.transacao(async tx => {
    await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`pedido-compra:${tx.parceiroId}:${chave}`}, 0))::text AS trava`;
    const anterior = await tx.pedidoCompra.findFirst({ where: { chaveEnvio: chave }, select: {
      id: true, lojaId: true, fornecedorId: true, itens: { select: { insumoId: true, quantidadePedidaMilesimos: true } },
    } });
    if (anterior) {
      const igual = anterior.lojaId === lojaId && anterior.fornecedorId === fornecedorId && anterior.itens.length === linhas.size
        && anterior.itens.every(i => linhas.get(i.insumoId) === i.quantidadePedidaMilesimos);
      return igual ? feito(anterior.id, true) : recusar('Este formulário já registrou um pedido com outros dados. Abra um novo pedido.');
    }
    await tx.sql`SELECT id FROM "Insumo" WHERE "parceiroId" = ${tx.parceiroId} AND id = ANY(${[...linhas.keys()]}::text[])
      ORDER BY id FOR SHARE`;
    const [loja, fornecedor, insumos] = await Promise.all([
      tx.loja.findFirst({ where: { id: lojaId, ativa: true }, select: { id: true } }),
      tx.fornecedor.findFirst({ where: { id: fornecedorId, ativo: true }, select: { nome: true } }),
      tx.insumo.findMany({ where: { id: { in: [...linhas.keys()] }, ativo: true, fichaQueProduz: { is: null } }, select: { id: true, nome: true, unidade: true } }),
    ]);
    if (!loja || !fornecedor || insumos.length !== linhas.size) return recusar('Confira a loja, o fornecedor e os insumos comprados ativos.');
    const id = (await tx.pedidoCompra.create({ data: {
      parceiroId: tx.parceiroId, lojaId, fornecedorId, fornecedorNomeSnapshot: fornecedor.nome, chaveEnvio: chave, autorNome,
    }, select: { id: true } })).id;
    await tx.pedidoCompraItem.createMany({ data: insumos.map(i => ({
      parceiroId: tx.parceiroId, lojaId, pedidoId: id, insumoId: i.id, insumoNomeSnapshot: i.nome,
      unidadeSnapshot: i.unidade, quantidadePedidaMilesimos: linhas.get(i.id)!,
    })) });
    await tx.historicoAlteracao.create({ data: {
      parceiroId: tx.parceiroId, entidade: 'PedidoCompra', entidadeId: id, acao: 'CRIOU', autorNome,
      depois: { lojaId, fornecedorId, itens: [...linhas].map(([insumoId, quantidadeMilesimos]) => ({ insumoId, quantidadeMilesimos })) },
    } });
    return feito(id);
  });
}

/** Confirmação, nota e conferência física tomam a mesma trava até o commit. */
async function travarPedido(tx: ClienteDoParceiro, alcance: Alcance, id: string) {
  if (!idValido(id) || !podeAlterar(alcance)) return null;
  const candidatos = await tx.pedidoCompra.findFirst({ where: { id, lojaId: filtroDeLojas(alcance) }, select: { lojaId: true } });
  if (!candidatos || !podeAlterar(alcance, candidatos.lojaId)) return null;
  await tx.sql`SELECT id FROM "PedidoCompra" WHERE "parceiroId" = ${tx.parceiroId} AND id = ${id} FOR UPDATE`;
  return tx.pedidoCompra.findFirst({ where: { id }, select: {
    id: true, lojaId: true, fornecedorId: true, versao: true, loja: { select: { ativa: true } },
    itens: ITENS, notas: NOTAS_ATIVAS,
  } });
}

async function quantidadesRecebidas(tx: ClienteDoParceiro, pedidoId: string) {
  const grupos = await tx.recebimentoCompraItem.groupBy({
    by: ['pedidoItemId'], where: { pedidoId, recebimento: { estornadoEm: null } }, _sum: { quantidadeMilesimos: true },
  });
  return new Map(grupos.map(g => [g.pedidoItemId, g._sum.quantidadeMilesimos ?? 0]));
}

const depoisDaConfirmacao = (pedida: number, confirmada: number | null) => confirmada ?? pedida;

export async function confirmarPedidoDeCompra(
  cliente: ClienteDoParceiro, alcance: Alcance, id: string, versao: string,
  entrada: readonly { id: unknown; quantidade: unknown }[], autorNome: string,
): Promise<Resultado> {
  const linhas = lerLinhas(entrada, 0);
  if (!linhas) return recusar('Informe as quantidades confirmadas, inclusive zero quando o fornecedor recusou o item.');
  return cliente.transacao(async tx => {
    const p = await travarPedido(tx, alcance, id);
    if (!p) return recusar(NAO_ENCONTRADO);
    if (!p.loja.ativa) return recusar('Esta loja está inativa.');
    if (p.itens.length !== linhas.size || p.itens.some(i => !linhas.has(i.id) || linhas.get(i.id)! > i.quantidadePedidaMilesimos)) {
      return recusar('Confira cada item do pedido. A confirmação deve caber na quantidade pedida.');
    }
    const alterados = p.itens.filter(i => i.quantidadeConfirmadaMilesimos !== linhas.get(i.id));
    if (!alterados.length) return feito(id, true);
    if (String(p.versao) !== versao) return recusar('A confirmação mudou. Recarregue o pedido e confira as quantidades.');
    const recebidas = await quantidadesRecebidas(tx, id);
    if (alterados.some(i => linhas.get(i.id)! < (recebidas.get(i.id) ?? 0))) return recusar('A confirmação não pode ficar abaixo do que já foi recebido.');
    for (const i of alterados) await tx.pedidoCompraItem.update({ where: { id: i.id }, data: { quantidadeConfirmadaMilesimos: linhas.get(i.id)! } });
    await tx.pedidoCompra.update({ where: { id }, data: { versao: { increment: 1 } } });
    await tx.historicoAlteracao.create({ data: {
      parceiroId: tx.parceiroId, entidade: 'PedidoCompra', entidadeId: id, acao: 'CONFIRMOU', autorNome,
      antes: { itens: alterados.map(i => ({ id: i.id, quantidadeMilesimos: i.quantidadeConfirmadaMilesimos })) },
      depois: { itens: alterados.map(i => ({ id: i.id, quantidadeMilesimos: linhas.get(i.id)! })) },
    } });
    return feito(id);
  });
}

type LinhaFiscal = { insumoId: string | null; quantidadeMilesimos: number };
type NotaComQuantidades = { itens: readonly LinhaFiscal[] };
type NotaParaCusto = { itens: readonly (LinhaFiscal & { valorTotalCentavos: number; freteRateadoCentavos: number })[] };

function quantidadesFiscais(notas: readonly NotaComQuantidades[]) {
  const totais = new Map<string, number>();
  for (const i of notas.flatMap(nota => nota.itens)) {
    if (i.insumoId) totais.set(i.insumoId, (totais.get(i.insumoId) ?? 0) + i.quantidadeMilesimos);
  }
  return totais;
}

function totaisDaNota(nota?: NotaParaCusto) {
  const totais = new Map<string, { quantidade: number; centavos: number }>();
  for (const i of nota?.itens ?? []) {
    if (!i.insumoId) continue;
    const total = totais.get(i.insumoId) ?? { quantidade: 0, centavos: 0 };
    totais.set(i.insumoId, {
      quantidade: total.quantidade + i.quantidadeMilesimos,
      centavos: total.centavos + i.valorTotalCentavos + i.freteRateadoCentavos,
    });
  }
  return totais;
}

async function quantidadesRecebidasPorNota(tx: ClienteDoParceiro, pedidoId: string) {
  // As entregas anteriores à escolha explícita registravam a nota somente na base de custo de cada linha.
  const linhas = await tx.sql<{ notaId: string; pedidoItemId: string; quantidade: bigint }>`
    SELECT COALESCE(r."notaEntradaId", i."custoNotaId") AS "notaId", i."pedidoItemId",
      sum(i."quantidadeMilesimos")::bigint AS quantidade
    FROM "RecebimentoCompraItem" i
    JOIN "RecebimentoCompra" r ON r."parceiroId" = i."parceiroId" AND r.id = i."recebimentoId"
    WHERE i."parceiroId" = ${tx.parceiroId} AND i."pedidoId" = ${pedidoId} AND r."estornadoEm" IS NULL
      AND (r."notaEntradaId" IS NOT NULL OR i."custoNotaId" IS NOT NULL)
    GROUP BY COALESCE(r."notaEntradaId", i."custoNotaId"), i."pedidoItemId"`;
  return new Map(linhas.map(l => [`${l.notaId}:${l.pedidoItemId}`, Number(l.quantidade)]));
}

async function rateioAtivoDaNota(tx: ClienteDoParceiro, pedidoId: string, notaId: string) {
  const linhas = await tx.sql<{ pedidoItemId: string; baseQuantidade: number; baseCentavos: number; quantidade: bigint; centavos: bigint }>`
    SELECT i."pedidoItemId", i."custoBaseQuantidadeMilesimos" AS "baseQuantidade", i."custoBaseCentavos" AS "baseCentavos",
      sum(i."quantidadeMilesimos")::bigint AS quantidade, sum(m."valorCentavos")::bigint AS centavos
    FROM "RecebimentoCompraItem" i
    JOIN "RecebimentoCompra" r ON r."parceiroId" = i."parceiroId" AND r.id = i."recebimentoId"
    JOIN "MovimentoEstoque" m ON m."parceiroId" = i."parceiroId" AND m."recebimentoCompraItemId" = i.id
    WHERE i."parceiroId" = ${tx.parceiroId} AND i."pedidoId" = ${pedidoId} AND i."custoNotaId" = ${notaId}
      AND r."estornadoEm" IS NULL AND m."estornoDeId" IS NULL
    GROUP BY i."pedidoItemId", i."custoBaseQuantidadeMilesimos", i."custoBaseCentavos"`;
  return new Map(linhas.map(l => [`${l.pedidoItemId}:${l.baseQuantidade}:${l.baseCentavos}`, {
    quantidade: Number(l.quantidade), centavos: Number(l.centavos),
  }]));
}

export async function validarNotaParaPedido(
  tx: ClienteDoParceiro, alcance: Alcance, pedidoId: unknown, nota: DadosDaNota, opcoes: { notaId?: string; gravar?: boolean } = {},
): Promise<string | null> {
  if (!idValido(pedidoId) || !podeAlterar(alcance, nota.lojaId)) return NAO_ENCONTRADO;
  const p = opcoes.gravar ? await travarPedido(tx, alcance, pedidoId) : await pedidoDeCompraParaNota(tx, alcance, pedidoId);
  if (!p || !p.loja.ativa || p.lojaId !== nota.lojaId || p.fornecedorId !== nota.fornecedorId) return 'Use a loja e o fornecedor do pedido.';
  const itensDoPedido = new Map(p.itens.map(i => [i.insumoId, i]));
  const faturadas = quantidadesFiscais(p.notas.filter(n => n.id !== opcoes.notaId));
  const totais = new Map<string, number>();
  for (const i of nota.itens) {
    const item = itensDoPedido.get(i.insumoId);
    const quantidade = (totais.get(i.insumoId) ?? 0) + i.quantidadeMilesimos;
    if (!item || i.unidade !== item.unidadeSnapshot) return 'Todos os itens da nota precisam corresponder aos insumos e às unidades do pedido.';
    if (quantidade + (faturadas.get(i.insumoId) ?? 0) > item.quantidadePedidaMilesimos) {
      return 'A soma das notas ultrapassa a quantidade pedida. Confira as notas e as embalagens.';
    }
    totais.set(i.insumoId, quantidade);
  }
  return null;
}

/** Acesso para os formulários fiscal e de conferência. A gravação repete o controle sob trava. */
export async function pedidoDeCompraParaNota(cliente: ClienteDoParceiro, alcance: Alcance, id: unknown) {
  if (!idValido(id) || !podeAlterar(alcance)) return null;
  const p = await cliente.pedidoCompra.findFirst({
    where: { id, lojaId: filtroDeLojas(alcance) }, select: {
      id: true, lojaId: true, fornecedorId: true, loja: { select: { ativa: true } },
      itens: ITENS, notas: NOTAS_ATIVAS,
    },
  });
  return p && podeAlterar(alcance, p.lojaId) ? p : null;
}

export async function pedidosParaNotaFiscal(cliente: ClienteDoParceiro, alcance: Alcance, lojas: readonly string[], fornecedores: readonly string[]) {
  const elegiveis = lojas.filter(lojaId => podeAlterar(alcance, lojaId));
  if (!elegiveis.length || !fornecedores.length) return [];
  const pedidos = await cliente.pedidoCompra.findMany({
    where: { lojaId: { in: elegiveis }, fornecedorId: { in: [...fornecedores] }, loja: { ativa: true } },
    select: { id: true, criadoEm: true, fornecedorNomeSnapshot: true, loja: { select: { nome: true } },
      itens: ITENS, notas: QUANTIDADES_DAS_NOTAS_ATIVAS },
    orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
  });
  return pedidos.flatMap(({ itens, notas, ...pedido }) => {
    const pendente = primeiroItemPorFaturar(itens, notas);
    return pendente ? [{ ...pedido, itens: [{ insumoNomeSnapshot: pendente.insumoNomeSnapshot }] }] : [];
  });
}

function primeiroItemPorFaturar<T extends { insumoId: string; quantidadePedidaMilesimos: number }>(
  itens: readonly T[], notas: readonly NotaComQuantidades[],
) {
  const faturadas = quantidadesFiscais(notas);
  return itens.find(i => (faturadas.get(i.insumoId) ?? 0) < i.quantidadePedidaMilesimos);
}

export async function existePedidoParaNota(tx: ClienteDoParceiro, alcance: Alcance, nota: DadosDaNota) {
  if (!pode(alcance, 'compras.lancar', { lojaId: nota.lojaId })) return false;
  const itensDaNota = { insumoId: { in: nota.itens.map(i => i.insumoId) } };
  const pedidos = await tx.pedidoCompra.findMany({
    where: { lojaId: nota.lojaId, fornecedorId: nota.fornecedorId, loja: { ativa: true }, itens: { some: itensDaNota } },
    select: { notas: QUANTIDADES_DAS_NOTAS_ATIVAS, itens: { where: itensDaNota, select: { insumoId: true, quantidadePedidaMilesimos: true } } },
  });
  return pedidos.some(p => primeiroItemPorFaturar(p.itens, p.notas));
}

export async function registrarRecebimentoDeCompra(
  cliente: ClienteDoParceiro, alcance: Alcance, pedidoId: string,
  entrada: { referencia: unknown; notaId?: unknown; itens: readonly { id: unknown; quantidade: unknown }[] },
  autorNome: string, agora = new Date(),
): Promise<Resultado> {
  const referencia = typeof entrada.referencia === 'string' ? entrada.referencia.trim().normalize('NFC').toUpperCase() : '';
  if (!REFERENCIA.test(referencia)) return recusar('Informe a referência da entrega, com até 80 caracteres.');
  const linhas = lerLinhas(entrada.itens, 1);
  if (!linhas) return recusar('Informe uma quantidade positiva para pelo menos um item da entrega.');
  const { notaId } = entrada;
  if (notaId !== undefined && notaId !== null && !idValido(notaId)) return recusar('Escolha a nota fiscal da entrega.');
  try {
    return await cliente.transacao(async tx => {
      await travarParaEscrever(tx);
      const p = await travarPedido(tx, alcance, pedidoId);
      if (!p) return recusar(NAO_ENCONTRADO);
      const existente = await tx.recebimentoCompra.findFirst({
        where: { pedidoId, referencia }, select: {
          notaEntradaId: true, itens: { select: { pedidoItemId: true, quantidadeMilesimos: true, custoNotaId: true } },
        },
      });
      if (existente) {
        const mesmasQuantidades = existente.itens.length === linhas.size
          && existente.itens.every(i => linhas.get(i.pedidoItemId) === i.quantidadeMilesimos);
        const mesmaNota = existente.notaEntradaId !== null
          ? existente.notaEntradaId === notaId
          : notaId === undefined || existente.itens.every(i => i.custoNotaId === notaId);
        return mesmasQuantidades && mesmaNota ? feito(p.id, true)
          : recusar('Esta referência já foi usada com outras quantidades ou outra nota. Confira a entrega registrada.');
      }
      if (!p.loja.ativa) return recusar('Esta loja está inativa.');
      // Aceita o formulário anterior com até uma nota, mantendo o cálculo que ele usava.
      if (notaId === undefined && p.notas.length > 1) return recusar('Recarregue o pedido e escolha a nota fiscal da entrega.');
      const nota = notaId === undefined ? p.notas[0] : p.notas.find(n => n.id === notaId);
      if (typeof notaId === 'string' && !nota) return recusar('Escolha uma nota fiscal ativa deste pedido.');
      const dia = hojeNoRio(agora);
      const fechado = (await datasEmPeriodoFechado(tx, [dia])).get(dia);
      if (fechado) return recusar(fraseDoPeriodoFechado(fechado));
      const abertura = (await travarAberturas(tx, [p.lojaId])).get(p.lojaId);
      if (abertura?.status !== 'FECHADA' || !abertura.fechadaEm || abertura.fechadaEm > agora) {
        return recusar('Conclua a abertura do estoque da loja antes de registrar a entrega.');
      }
      const selecionados = p.itens.filter(i => linhas.has(i.id));
      if (selecionados.length !== linhas.size) return recusar('Escolha apenas itens deste pedido.');
      const anteriores = await quantidadesRecebidas(tx, p.id);
      const atuais = await tx.insumo.findMany({ where: { id: { in: selecionados.map(i => i.insumoId) } }, select: { id: true, unidade: true } });
      const unidades = new Map(atuais.map(i => [i.id, i.unidade]));
      const faturados = totaisDaNota(nota);
      const porNota = typeof notaId === 'string' ? await quantidadesRecebidasPorNota(tx, p.id) : null;
      for (const i of selecionados) {
        if (unidades.get(i.insumoId) !== i.unidadeSnapshot) return recusar(`A unidade de ${i.insumoNomeSnapshot} mudou. Confira o cadastro antes de receber.`);
        const total = linhas.get(i.id)! + (anteriores.get(i.id) ?? 0);
        if (total > depoisDaConfirmacao(i.quantidadePedidaMilesimos, i.quantidadeConfirmadaMilesimos)) {
          return recusar(`A quantidade de ${i.insumoNomeSnapshot} ultrapassa o saldo disponível para receber.`);
        }
        if (porNota) {
          const naNota = (porNota.get(`${notaId}:${i.id}`) ?? 0) + linhas.get(i.id)!;
          if (naNota > (faturados.get(i.insumoId)?.quantidade ?? 0)) {
            return recusar(`A quantidade de ${i.insumoNomeSnapshot} ultrapassa o saldo desta nota fiscal. Confira a nota e os itens da entrega.`);
          }
        }
      }
      const recebimento = await tx.recebimentoCompra.create({ data: {
        parceiroId: tx.parceiroId, lojaId: p.lojaId, pedidoId, notaEntradaId: notaId ?? null, referencia, recebidoEm: agora, autorNome,
      }, select: { id: true } });
      const rateios = nota ? await rateioAtivoDaNota(tx, p.id, nota.id) : null;
      const itensDoRecebimento = selecionados.map(i => {
        const quantidadeMilesimos = linhas.get(i.id)!;
        const recebidoAntes = anteriores.get(i.id) ?? 0;
        const faturado = faturados.get(i.insumoId);
        const baseFiscal = faturado && (porNota || faturado.quantidade >= recebidoAntes + quantidadeMilesimos) ? faturado : null;
        return { i, quantidadeMilesimos, baseFiscal };
      });
      const recebidos = await tx.recebimentoCompraItem.createManyAndReturn({ data: itensDoRecebimento.map(({ i, quantidadeMilesimos, baseFiscal }) => ({
        parceiroId: tx.parceiroId, lojaId: p.lojaId, pedidoId, recebimentoId: recebimento.id, pedidoItemId: i.id, insumoId: i.insumoId,
        quantidadeMilesimos, custoNotaId: baseFiscal ? nota?.id : null,
        custoBaseQuantidadeMilesimos: baseFiscal?.quantidade, custoBaseCentavos: baseFiscal?.centavos,
      })), select: { id: true, pedidoItemId: true } });
      const porLinha = new Map(recebidos.map(i => [i.pedidoItemId, i.id]));
      await gravarMovimentos(tx, itensDoRecebimento.map(({ i, quantidadeMilesimos, baseFiscal }) => {
        const anterior = baseFiscal ? rateios?.get(`${i.id}:${baseFiscal.quantidade}:${baseFiscal.centavos}`) : undefined;
        // O saldo VALORADO da mesma base absorve o centavo de arredondamento após estorno. Entradas sem preço ficam pendentes.
        const valorCentavos = baseFiscal ? Math.max(0,
          proporcao(baseFiscal.centavos, (anterior?.quantidade ?? 0) + quantidadeMilesimos, baseFiscal.quantidade) - (anterior?.centavos ?? 0),
        ) : 0;
        const itemId = porLinha.get(i.id)!;
        return {
          tipo: 'ENTRADA_COMPRA', lojaId: p.lojaId, insumoId: i.insumoId, insumoNome: i.insumoNomeSnapshot,
          unidade: i.unidadeSnapshot as Unidade, quantidadeMilesimos, valorCentavos, semCusto: !baseFiscal,
          motivo: `Entrega ${referencia}`, chave: `recebimento-compra:${itemId}`, recebimentoCompraItemId: itemId,
        };
      }), { ocorridoEm: agora });
      await tx.historicoAlteracao.create({ data: {
        parceiroId: tx.parceiroId, entidade: 'RecebimentoCompra', entidadeId: recebimento.id, acao: 'RECEBEU', autorNome,
        depois: { pedidoId, referencia, notaEntradaId: notaId ?? null,
          itens: [...linhas].map(([pedidoItemId, quantidadeMilesimos]) => ({ pedidoItemId, quantidadeMilesimos })) },
      } });
      return feito(p.id);
    });
  } catch (e) {
    if (e instanceof ErroDeTeto) return recusar(e.message);
    throw e;
  }
}

export async function estornarRecebimentoDeCompra(
  cliente: ClienteDoParceiro, alcance: Alcance, pedidoId: string, recebimentoId: string, motivoTexto: unknown, autorNome: string, agora = new Date(),
): Promise<Resultado> {
  const motivo = typeof motivoTexto === 'string' ? motivoTexto.trim() : '';
  if (!idValido(recebimentoId) || !motivo || motivo.length > 200) return recusar('Informe o motivo do estorno em até 200 caracteres.');
  try {
    return await cliente.transacao(async tx => {
      await travarParaEscrever(tx);
      const p = await travarPedido(tx, alcance, pedidoId);
      if (!p) return recusar(NAO_ENCONTRADO);
      const r = await tx.recebimentoCompra.findFirst({
        where: { id: recebimentoId, pedidoId }, select: {
          recebidoEm: true, referencia: true, estornadoEm: true, motivoEstorno: true,
          itens: { select: { movimentos: { where: { estornoDeId: null } } } },
        },
      });
      if (!r) return recusar('Recebimento não encontrado neste pedido.');
      if (r.estornadoEm) return r.motivoEstorno === motivo ? feito(p.id, true) : recusar('Este recebimento já foi estornado.');
      const fechados = await datasEmPeriodoFechado(tx, [hojeNoRio(r.recebidoEm), hojeNoRio(agora)]);
      const primeiro = [...fechados.values()][0];
      if (primeiro) return recusar(fraseDoPeriodoFechado(primeiro));
      const movimentos = r.itens.flatMap(i => i.movimentos);
      if (movimentos.length !== r.itens.length) return recusar('Confira os movimentos desta entrega antes de estornar.');
      await gravarMovimentos(tx, movimentos.map(m => estornoDe({ ...m, unidadeSnapshot: m.unidadeSnapshot as Unidade }, motivo)), { ocorridoEm: agora });
      await tx.recebimentoCompra.update({ where: { id: recebimentoId }, data: { estornadoEm: agora, estornadoPorNome: autorNome, motivoEstorno: motivo } });
      await tx.historicoAlteracao.create({ data: {
        parceiroId: tx.parceiroId, entidade: 'RecebimentoCompra', entidadeId: recebimentoId, acao: 'ESTORNOU', autorNome,
        antes: { pedidoId, referencia: r.referencia }, depois: { estornado: true }, motivo,
      } });
      return feito(p.id);
    });
  } catch (e) {
    if (e instanceof ErroDeTeto) return recusar(e.message);
    throw e;
  }
}

export async function obterPedidoDeCompra(cliente: ClienteDoParceiro, alcance: Alcance, id: string) {
  if (!idValido(id) || !pode(alcance, 'compras.ver')) return null;
  return cliente.transacao(async tx => {
    const pedido = await tx.pedidoCompra.findFirst({
      where: { id, lojaId: filtroDeLojas(alcance) },
      select: {
        id: true, lojaId: true, fornecedorNomeSnapshot: true, versao: true, criadoEm: true,
        loja: { select: { nome: true, ativa: true } }, itens: ITENS, notas: NOTAS,
        recebimentos: { orderBy: [{ recebidoEm: 'desc' }, { id: 'desc' }], select: {
          id: true, referencia: true, recebidoEm: true, estornadoEm: true, motivoEstorno: true,
          notaEntrada: { select: IDENTIDADE_DA_NOTA },
          itens: { select: {
            pedidoItemId: true, quantidadeMilesimos: true, custoNota: { select: IDENTIDADE_DA_NOTA },
            movimentos: { where: { estornoDeId: null }, select: { valorMetodo: true } },
          } },
        } },
      },
    });
    if (!pedido || !pode(alcance, 'compras.ver', { lojaId: pedido.lojaId })) return null;
    const [recebidas, porNota] = await Promise.all([quantidadesRecebidas(tx, id), quantidadesRecebidasPorNota(tx, id)]);
    const { notas, itens, ...resto } = pedido;
    const ativas = notas.filter(n => n.status === 'LANCADA');
    const faturadas = quantidadesFiscais(ativas);
    const notasCompra = notas.map(n => {
      const totais = quantidadesFiscais([n]);
      return {
        id: n.id, numero: n.numero, serie: n.serie, status: n.status,
        itens: itens.flatMap(i => {
          const faturada = totais.get(i.insumoId);
          const recebida = porNota.get(`${n.id}:${i.id}`) ?? 0;
          return faturada === undefined && recebida === 0 ? [] : [{ id: i.id, nome: i.insumoNomeSnapshot,
            unidade: i.unidadeSnapshot, faturada: faturada ?? 0, recebida }];
        }),
      };
    });
    return {
      ...resto, podeAlterar: pedido.loja.ativa && podeAlterar(alcance, pedido.lojaId),
      notas: notasCompra,
      itens: itens.map(i => ({
        ...i, faturada: ativas.length ? faturadas.get(i.insumoId) ?? 0 : null, recebida: recebidas.get(i.id) ?? 0,
      })),
    };
  }, { repetivel: true });
}
