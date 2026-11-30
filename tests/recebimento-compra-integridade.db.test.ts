import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { estornoDe, type MovimentoNovo } from '@/lib/erp/estoque-campos';
import { gravarMovimentos } from '@/lib/erp/estoque';
import { cadastrarInsumoDeTeste, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
describe.skipIf(!url)('Pedidos de compra · integridade do recebimento e da nota', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, a: ClienteDoParceiro, b: ClienteDoParceiro;
  let lojaId: string, outraLoja: string, fornecedorId: string, outroFornecedor: string, insumoId: string, outroInsumo: string;
  const donos: string[] = [];
  const autorNome = 'Operação sintética';
  const pedido = () => a.pedidoCompra.create({ data: { parceiroId: a.parceiroId, lojaId, fornecedorId,
    fornecedorNomeSnapshot: 'Distribuidora sintética', autorNome, chaveEnvio: randomUUID() } });
  const linha = (pedidoId: string, quantidadePedidaMilesimos = 1000) => a.pedidoCompraItem.create({ data: {
    parceiroId: a.parceiroId, lojaId, pedidoId, insumoId, insumoNomeSnapshot: 'Caixa sintética', unidadeSnapshot: 'UN', quantidadePedidaMilesimos,
  } });
  const receber = (pedidoId: string, referencia: string = randomUUID(), notaEntradaId?: string) => a.recebimentoCompra.create({ data: {
    parceiroId: a.parceiroId, lojaId, pedidoId, referencia, autorNome, recebidoEm: new Date(), notaEntradaId,
  } });
  const itemRecebido = (pedidoId: string, recebimentoId: string, pedidoItemId: string, insumo = insumoId) =>
    a.recebimentoCompraItem.create({ data: { parceiroId: a.parceiroId, lojaId, pedidoId, recebimentoId, pedidoItemId, insumoId: insumo, quantidadeMilesimos: 600 } });
  const lancarNota = (pedidoCompraId: string | null, fornecedor: string | null = fornecedorId, loja = lojaId) => a.notaEntrada.create({
    data: { parceiroId: a.parceiroId, lojaId: loja, fornecedorId: fornecedor, pedidoCompraId, entradaEm: new Date(), totalCentavos: 100, lancadaEm: new Date(), status: 'LANCADA' },
  });
  function movimento(origem: Partial<MovimentoNovo>): MovimentoNovo {
    return { lojaId, insumoId, tipo: 'ENTRADA_COMPRA', insumoNome: 'Caixa sintética', unidade: 'UN', motivo: null,
      quantidadeMilesimos: 600, valorCentavos: 0, semCusto: true, chave: randomUUID(), ...origem };
  }
  const gravar = (m: MovimentoNovo) => a.transacao(tx => gravarMovimentos(tx, [m]));
  beforeAll(async () => {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Somente banco de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    for (let i=0; i<2; i++) {
      const p = await db.parceiroFlow.create({ data: { nome: 'Compras QA', slug: 'compras-qa-' + randomUUID(), status: 'ATIVO' } });
      donos.push(p.id);
    }
    a = doParceiro(donos[0], db); b = doParceiro(donos[1], db);
    const loja = (nome: string) => a.loja.create({ data: { parceiroId: a.parceiroId, nome, slug: randomUUID() } });
    lojaId = (await loja('Local A')).id; outraLoja = (await loja('Local B')).id;
    const fornecedor = (nome: string) => a.fornecedor.create({ data: { parceiroId: a.parceiroId, nome } });
    fornecedorId = (await fornecedor('Distribuidora A')).id; outroFornecedor = (await fornecedor('Distribuidora B')).id;
    for (const nome of ['Caixa sintética A', 'Caixa sintética B']) {
      const r = await cadastrarInsumoDeTeste(a, { nome, unidade: 'UN', tipo: 'EMBALAGEM', conteudo: '1', semPreco: 'on' }, autorNome);
      if (!r.ok) throw new Error('Insumo sintético inválido');
    }
    const insumos = await a.insumo.findMany({ where: { tipo: 'EMBALAGEM' }, orderBy: { nome: 'asc' }, select: { id: true } });
    [insumoId, outroInsumo] = insumos.map(i => i.id);
  });
  afterAll(async () => {
    if (!db) return;
    try { await limparParceiros(db, perfil, donos); } finally { await db.$disconnect(); }
  });

  it('rejeita quantidades inválidas, repetição de referência e cruzamentos de pedido, loja ou insumo', async () => {
    const p = await pedido(), outro = await pedido();
    await expect(linha(p.id, 0)).rejects.toThrow();
    const i = await linha(p.id), j = await linha(outro.id), r = await receber(p.id);
    await expect(linha(p.id)).rejects.toThrow();
    for (const q of [-1, 1001]) await expect(a.pedidoCompraItem.update({ where: { id: i.id }, data: { quantidadeConfirmadaMilesimos: q } })).rejects.toThrow();
    await a.pedidoCompraItem.update({ where: { id: i.id }, data: { quantidadeConfirmadaMilesimos: 0 } });
    await expect(receber(p.id, r.referencia)).rejects.toThrow();
    await expect(itemRecebido(p.id, r.id, j.id)).rejects.toThrow();
    await expect(itemRecebido(p.id, r.id, i.id, outroInsumo)).rejects.toThrow();
    await expect(a.recebimentoCompra.create({ data: { parceiroId: a.parceiroId, lojaId: outraLoja, pedidoId: p.id,
      referencia: randomUUID(), recebidoEm: new Date(), autorNome } })).rejects.toThrow();
    expect(await b.pedidoCompra.count()).toBe(0);
    expect(await b.recebimentoCompraItem.count()).toBe(0);
    await expect(b.recebimentoCompra.create({ data: { parceiroId: b.parceiroId, lojaId, pedidoId: p.id,
      referencia: randomUUID(), recebidoEm: new Date(), autorNome } })).rejects.toThrow();
    await expect(a.recebimentoCompra.update({ where: { id: r.id }, data: { estornadoEm: new Date() } })).rejects.toThrow();
    await a.recebimentoCompra.update({ where: { id: r.id }, data: { estornadoEm: new Date(), estornadoPorNome: autorNome, motivoEstorno: 'Conferência' } });
    await expect(a.recebimentoCompra.update({ where: { id: r.id }, data: { motivoEstorno: 'Sobrescrever' } })).rejects.toThrow();
  });

  it('admite várias notas distintas do pedido, preserva a cancelada e impede lançar físico pela nota vinculada', async () => {
    const p = await pedido();
    await expect(lancarNota(p.id, null)).rejects.toThrow();
    await expect(lancarNota(p.id, outroFornecedor)).rejects.toThrow();
    await expect(lancarNota(p.id, fornecedorId, outraLoja)).rejects.toThrow();
    const n = await lancarNota(p.id);
    const segunda = await lancarNota(p.id);
    expect(await a.notaEntrada.count({ where: { pedidoCompraId: p.id, status: 'LANCADA' } })).toBe(2);
    const identidadeFiscal = { numero: '7401', serie: '1', chaveAcesso: '7'.repeat(44) };
    await a.notaEntrada.update({ where: { id: n.id }, data: identidadeFiscal });
    await expect(a.notaEntrada.update({ where: { id: segunda.id }, data: { chaveAcesso: identidadeFiscal.chaveAcesso } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(a.notaEntrada.update({ where: { id: segunda.id }, data: { numero: '7401', serie: '1' } })).rejects.toMatchObject({ code: 'P2002' });
    const ni = await a.notaEntradaItem.create({ data: { parceiroId: a.parceiroId, notaId: n.id, insumoId, descricaoNota: 'Caixas',
      embalagensMilesimos: 1000, conteudoMilesimos: 600, quantidadeMilesimos: 600, valorTotalCentavos: 100 } });
    await expect(gravar(movimento({ notaId: n.id }))).rejects.toThrow(/nota_compra_estoque_pelo_recebimento/);
    await expect(a.movimentoEstoque.create({ data: { parceiroId: a.parceiroId, lojaId, insumoId, tipo: 'ENTRADA_COMPRA',
      quantidadeMilesimos: 600, valorCentavos: 100, saldoAntesMilesimos: 0, saldoDepoisMilesimos: 600,
      insumoNomeSnapshot: 'Caixa', unidadeSnapshot: 'UN', notaItemId: ni.id } })).rejects.toThrow(/nota_compra_estoque_pelo_recebimento/);
    await a.notaEntrada.update({ where: { id: n.id }, data: { status: 'CANCELADA', canceladaEm: new Date(), motivoCancelamento: 'Correção fiscal' } });
    expect((await lancarNota(p.id)).pedidoCompraId).toBe(p.id);
    await expect(a.notaEntrada.update({ where: { id: n.id }, data: { pedidoCompraId: null } })).rejects.toThrow();
    const antiga = await lancarNota(null);
    await expect(a.notaEntrada.update({ where: { id: antiga.id }, data: { pedidoCompraId: p.id } })).rejects.toThrow();
    expect(await gravar(movimento({ notaId: antiga.id, valorCentavos: 100, semCusto: false }))).toHaveLength(1);
  });

  it('aloca a entrega à nota da própria loja, parceiro e pedido e mantém a escolha durante o estorno', async () => {
    const p = await pedido(), outroPedido = await pedido();
    const primeira = await lancarNota(p.id), segunda = await lancarNota(p.id);
    const deOutroPedido = await lancarNota(outroPedido.id), avulsa = await lancarNota(null);
    const lojaB = await b.loja.create({ data: { parceiroId: b.parceiroId, nome: 'Loja sintética B', slug: randomUUID() } });
    const fornecedorB = await b.fornecedor.create({ data: { parceiroId: b.parceiroId, nome: 'Distribuidora sintética B' } });
    const pedidoB = await b.pedidoCompra.create({ data: {
      parceiroId: b.parceiroId, lojaId: lojaB.id, fornecedorId: fornecedorB.id,
      fornecedorNomeSnapshot: fornecedorB.nome, autorNome, chaveEnvio: randomUUID(),
    } });
    const deOutroParceiro = await b.notaEntrada.create({ data: {
      parceiroId: b.parceiroId, lojaId: lojaB.id, fornecedorId: fornecedorB.id, pedidoCompraId: pedidoB.id,
      entradaEm: new Date(), lancadaEm: new Date(), totalCentavos: 245, status: 'LANCADA',
    } });
    for (const nota of [deOutroPedido, avulsa, deOutroParceiro]) {
      await expect(receber(p.id, randomUUID(), nota.id)).rejects.toMatchObject({ code: 'P2003' });
    }
    const entrega = await receber(p.id, 'PRIMEIRA ENTREGA', primeira.id);
    await receber(p.id, 'SEGUNDA ENTREGA', segunda.id);
    await expect(a.recebimentoCompra.update({ where: { id: entrega.id }, data: { notaEntradaId: segunda.id } })).rejects.toThrow();
    await expect(a.recebimentoCompra.update({ where: { id: entrega.id }, data: { notaEntradaId: null } })).rejects.toThrow();
    const estornada = await a.recebimentoCompra.update({ where: { id: entrega.id }, data: {
      estornadoEm: new Date(), estornadoPorNome: autorNome, motivoEstorno: 'Devolução da primeira entrega',
    }, select: { notaEntrada: { select: { id: true } }, motivoEstorno: true } });
    expect(estornada).toEqual({ notaEntrada: { id: primeira.id }, motivoEstorno: 'Devolução da primeira entrega' });
    expect(await a.notaEntrada.findFirstOrThrow({ where: { id: segunda.id }, select: {
      recebimentosCompra: { select: { referencia: true } },
    } })).toEqual({ recebimentosCompra: [{ referencia: 'SEGUNDA ENTREGA' }] });
  });

  it('exige que o custo de cada item venha da nota escolhida no recebimento, inclusive havendo outra nota do pedido', async () => {
    const p = await pedido(), item = await linha(p.id);
    const notaA = await lancarNota(p.id), notaB = await lancarNota(p.id);
    const recebimento = await receber(p.id, 'PARCIAL COM NOTA A', notaA.id);
    const inserir = (custoNotaId?: string) => a.recebimentoCompraItem.create({ data: {
      parceiroId: a.parceiroId, lojaId, pedidoId: p.id, recebimentoId: recebimento.id, pedidoItemId: item.id,
      insumoId, quantidadeMilesimos: 600,
      ...(custoNotaId && { custoNotaId, custoBaseQuantidadeMilesimos: 1000, custoBaseCentavos: 25 }),
    } });
    await expect(inserir(notaB.id)).rejects.toThrow(/recebimento_custo_deve_usar_nota_da_entrega/);
    await expect(inserir()).rejects.toThrow(/recebimento_custo_deve_usar_nota_da_entrega/);
    const gravado = await inserir(notaA.id);
    expect(gravado.custoNotaId).toBe(notaA.id);
    await expect(a.recebimentoCompraItem.update({ where: { id: gravado.id }, data: { custoNotaId: notaB.id } })).rejects.toThrow();
    await expect(a.recebimentoCompraItem.update({ where: { id: gravado.id }, data: { quantidadeMilesimos: 200 } })).rejects.toThrow();
    await expect(a.recebimentoCompraItem.delete({ where: { id: gravado.id } })).rejects.toThrow();
  });

  it('mantém uma entrada por linha efetiva e exige o mesmo documento, quantidade e valor no estorno', async () => {
    const p = await pedido(), i = await linha(p.id), r = await receber(p.id), r2 = await receber(p.id);
    const recebida = await itemRecebido(p.id, r.id, i.id), seguinte = await itemRecebido(p.id, r2.id, i.id);
    await a.loja.update({ where: { id: lojaId }, data: { custoMedioDesde: new Date(0) } });
    const m = movimento({ recebimentoCompraItemId: recebida.id });
    await expect(gravar({ ...m, quantidadeMilesimos: 599 })).rejects.toThrow(/recebimento_quantidade/);
    await expect(gravar({ ...m, insumoId: outroInsumo })).rejects.toThrow();
    await gravar(m);
    const original = await a.movimentoEstoque.findFirstOrThrow({ where: { recebimentoCompraItemId: recebida.id } });
    expect(original).toMatchObject({ quantidadeMilesimos: 600, valorCentavos: 0, valorMetodo: 'SEM_CUSTO' });
    await expect(gravar({ ...m, chave: randomUUID() })).rejects.toThrow();
    const estorno = estornoDe(original, 'Devolução sintética');
    await expect(gravar({ ...estorno, recebimentoCompraItemId: seguinte.id })).rejects.toThrow(/estorno_espelho/);
    await gravar(estorno);
    await expect(gravar({ ...estorno, chave: randomUUID() })).rejects.toThrow();
    const movimentos = await a.movimentoEstoque.findMany({ where: { recebimentoCompraItemId: recebida.id }, select: { quantidadeMilesimos: true } });
    expect(movimentos.map(x => x.quantidadeMilesimos).sort((u,v) => u-v)).toEqual([-600,600]);
  });

  it('antes do custo médio mantém a pendência da entrega física até zerar a quantidade, sem revalorizar a nota', async () => {
    await a.loja.update({ where: { id: lojaId }, data: { custoMedioDesde: null } });
    const p = await pedido(), i = await linha(p.id), r = await receber(p.id);
    const recebida = await itemRecebido(p.id, r.id, i.id);
    const lerSaldo = () => a.saldoEstoque.findFirst({ where: { lojaId, insumoId }, select: { valorIncompleto: true, valorCentavos: true, quantidadeMilesimos: true } });
    const antes = await lerSaldo();
    const [fisico] = await gravar(movimento({ recebimentoCompraItemId: recebida.id }));
    expect(fisico).toMatchObject({ valorMetodo: 'SEM_CUSTO', valorCentavos: 0 });
    expect(await lerSaldo()).toMatchObject({ valorIncompleto: true, valorCentavos: antes?.valorCentavos ?? 0 });
    const n = await lancarNota(null);
    const [legado] = await gravar(movimento({ notaId: n.id, valorCentavos: 0, semCusto: false }));
    expect(legado).toMatchObject({ valorMetodo: null, valorCentavos: 0 });
    const entrada = await a.movimentoEstoque.findFirstOrThrow({ where: { recebimentoCompraItemId: recebida.id } });
    await gravar(estornoDe(entrada, 'Correção da entrada'));
    const restante = await lerSaldo();
    expect(restante?.valorIncompleto).toBe(true);
    await gravar(movimento({ tipo: 'AJUSTE', quantidadeMilesimos: -restante!.quantidadeMilesimos, valorCentavos: -(restante!.valorCentavos), semCusto: false }));
    expect(await lerSaldo()).toEqual({ valorIncompleto: false, quantidadeMilesimos: 0, valorCentavos: 0 });
  });

  it('a base de custo é completa e pertence à nota da mesma loja e pedido; preço fiscal zero continua conhecido', async () => {
    const p = await pedido(), outro = await pedido(), i = await linha(p.id), r = await receber(p.id);
    const n = await lancarNota(p.id), outra = await lancarNota(outro.id);
    const criar = (base: { custoNotaId?: string; custoBaseQuantidadeMilesimos?: number; custoBaseCentavos?: number }) =>
      a.recebimentoCompraItem.create({ data: { parceiroId: a.parceiroId, lojaId, pedidoId: p.id, recebimentoId: r.id, pedidoItemId: i.id,
        insumoId, quantidadeMilesimos: 100, ...base } });
    await expect(criar({ custoNotaId: n.id })).rejects.toThrow();
    await expect(criar({ custoNotaId: n.id, custoBaseQuantidadeMilesimos: 0, custoBaseCentavos: 1 })).rejects.toThrow();
    await expect(criar({ custoNotaId: n.id, custoBaseQuantidadeMilesimos: 1000, custoBaseCentavos: -1 })).rejects.toThrow();
    await expect(criar({ custoNotaId: outra.id, custoBaseQuantidadeMilesimos: 1000, custoBaseCentavos: 10 })).rejects.toThrow();
    await criar({ custoNotaId: n.id, custoBaseQuantidadeMilesimos: 1000, custoBaseCentavos: 0 });
    const posterior = await lancarNota(p.id);
    await expect(a.recebimentoCompra.update({ where: { id: r.id }, data: { notaEntradaId: posterior.id } })).rejects.toThrow();
    const legado = await a.recebimentoCompra.findFirstOrThrow({ where: { id: r.id }, select: {
      notaEntradaId: true, itens: { select: { custoNotaId: true, custoBaseQuantidadeMilesimos: true, custoBaseCentavos: true } },
    } });
    expect(legado).toEqual({ notaEntradaId: null, itens: [{ custoNotaId: n.id, custoBaseQuantidadeMilesimos: 1000, custoBaseCentavos: 0 }] });
  });
});
