import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cancelarNota, editarNota, lancarNota, obterNota } from '@/lib/erp/compras';
import { entradasDeCompraDoLivro } from '@/lib/erp/cmv';
import { confirmarPedidoDeCompra, estornarRecebimentoDeCompra, obterPedidoDeCompra, pedidosParaNotaFiscal, registrarPedidoDeCompra, registrarRecebimentoDeCompra } from '@/lib/erp/compras-pedidos';
import { conciliarDocumento, ligarDocumento, obterDocumento, receberXml } from '@/lib/erp/documentos-fiscais';
import { concluirAbertura, iniciarAbertura } from '@/lib/erp/estoque';
import { resolverAlcance } from '@/lib/erp/permissoes';
import { criarPeriodoFechadoDeTeste, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { bytes, montarCenario, xmlDe, type Cenario } from './erp-documento-fiscal-apoio';

vi.mock('@/lib/db', () => ({ prisma: { auditLog: { create: async () => ({}) } } }));
const url = process.env.ERP_DB_TESTE;
const autor = 'Operação de QA';
const dataEntrega = new Date('2026-10-22T15:00:00Z');
const acesso = (loja?: string) => resolverAlcance({
  perfilBase: 'DONO', perfilProprio: null, permissoesExtras: [],
  permissoesRemovidas: [], redeInteira: !loja, lojaIds: loja ? [loja] : []
});
function idOk(r: { ok: boolean; id?: string }) {
  if (!r.ok || !r.id) throw new Error(JSON.stringify(r));
  return r.id;
}

describe.skipIf(!url)('Compras · pedido, confirmação, entregas reais e nota na mesma loja', { timeout: 90_000 }, () => {
  let db: PrismaClient, perfil: PerfilDoBanco, c: Cenario, fornecedor: string, xmlId: string;
  const criar = (chave = randomUUID(), quantidade = '10') => registrarPedidoDeCompra(c.a, acesso(), {
    chave, lojaId: c.ids.vp, fornecedorId: fornecedor, itens: [{ id: c.ids.mucarela, quantidade }],
  }, autor);
  const detalhe = async (id: string) => {
    const p = await obterPedidoDeCompra(c.a, acesso(), id);
    if (!p) throw new Error('Pedido de QA não encontrado');
    return p;
  };
  const receber = (p: string, i: string, referencia: string, quantidade: string, agora = dataEntrega, notaId?: string | null) =>
    registrarRecebimentoDeCompra(c.a, acesso(), p, { referencia, notaId, itens: [{ id: i, quantidade }] }, autor, agora);
  const confirmar = (p: string, i: string, quantidade: string, versao = '0') =>
    confirmarPedidoDeCompra(c.a, acesso(), p, versao, [{ id: i, quantidade }], autor);
  const nota = (pedidoCompraId: string | undefined, numero: string, total = '580,00', alcance = acesso(), quantidade = '8') => lancarNota(c.a, alcance, {
    pedidoCompraId, lojaId: c.ids.vp, fornecedorId: fornecedor, numero, serie: '1', data: '2026-10-22', total, frete: '',
    itens: [{ insumoId: c.ids.mucarela, embalagem: 'padrao', quantidade, valor: total }],
  }, autor);
  const cmv = (dia: string) => entradasDeCompraDoLivro(c.a, [{ lojaId: c.ids.vp, inicio: dia, fim: dia }]);
  const movimentos = (pedidoId: string) => c.a.movimentoEstoque.findMany({
    where: { recebimentoCompraItem: { pedidoId } },
    select: { quantidadeMilesimos: true, valorCentavos: true, valorMetodo: true, estornoDeId: true, recebimentoCompraItemId: true },
    orderBy: { id: 'asc' },
  });
  beforeAll(async () => {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Somente PostgreSQL local de QA.');
    db = new PrismaClient({ datasources: { db: { url } } }); perfil = await perfilDoBanco(db);
    c = await montarCenario(db, 'recebimentos-qa', randomUUID());
    xmlId = idOk(await receberXml(c.a, acesso(), bytes(xmlDe([], '7302')), autor));
    const doc = await obterDocumento(c.a, acesso(), xmlId);
    if (!doc?.fornecedor) throw new Error('Fornecedor fiscal da fixture ausente');
    fornecedor = doc.fornecedor.id;
    const abertura = new Date('2026-10-01T15:00:00Z');
    expect(await iniciarAbertura(c.a, acesso(), c.ids.vp, autor, abertura)).toMatchObject({ ok: true });
    const contagem = await c.a.contagem.findFirstOrThrow({ where: { lojaId: c.ids.vp, tipo: 'ABERTURA' }, select: { versao: true } });
    expect(await concluirAbertura(c.a, acesso(), c.ids.vp, { versao: contagem.versao, confirmarNaoContados: true }, autor, abertura)).toMatchObject({ ok: true });
  });
  afterAll(async () => {
    if (!db) return;
    try { if (c) await limparParceiros(db, perfil, [c.A.id, c.B.id]); }
    finally { await db.$disconnect(); }
  });

  it('separa 10 pedidos, 8 confirmados, 8 faturados e duas entregas de 3, com custo de cada leitura e cancelamento só fiscal', async () => {
    const chave = randomUUID(), id = idOk(await criar(chave)), p = await detalhe(id), i = p.itens[0].id;
    expect(await criar(chave)).toMatchObject({ ok: true, id, repetido: true });
    expect(await criar(chave, '9')).toMatchObject({ ok: false });
    expect(await confirmar(id, i, '8')).toMatchObject({ ok: true, repetido: false });
    expect(await confirmar(id, i, '8')).toMatchObject({ ok: true, repetido: true });
    expect(await confirmar(id, i, '7')).toMatchObject({ ok: false });
    expect(await nota(undefined, '7301')).toMatchObject({
      ok: false, erros: { pedidoCompraId: expect.stringMatching(/vincule.*avulsa/i) },
    });
    const soLanca = resolverAlcance({
      perfilBase: null, perfilProprio: ['compras.lancar'], permissoesExtras: [], permissoesRemovidas: [],
      redeInteira: false, lojaIds: [c.ids.vp],
    });
    expect(await nota(undefined, '7301', undefined, soLanca)).toEqual({
      ok: false, erros: { geral: 'Recarregue a página para conferir e lançar a nota avulsa.' },
    });
    expect(await c.a.notaEntrada.count({ where: { lojaId: c.ids.vp, fornecedorId: fornecedor } })).toBe(0);
    const saldo = await c.a.saldoEstoque.findFirst({
      where: { lojaId: c.ids.vp, insumoId: c.ids.mucarela }, select: { quantidadeMilesimos: true },
    });
    expect(saldo?.quantidadeMilesimos ?? 0).toBe(0);
    expect(await receber(id, i, 'Parcela 1', '3')).toMatchObject({ ok: true, repetido: false });
    expect(await receber(id, i, ' parcela 1 ', '3')).toMatchObject({ ok: true, repetido: true });
    expect(await receber(id, i, 'PARCELA 1', '4')).toMatchObject({ ok: false });
    expect((await detalhe(id)).itens[0]).toMatchObject({ quantidadePedidaMilesimos: 10000, quantidadeConfirmadaMilesimos: 8000, faturada: null, recebida: 3000 });
    const primeira = await movimentos(id);
    expect(primeira).toHaveLength(1);
    expect(primeira[0]).toMatchObject({ quantidadeMilesimos: 3000, valorCentavos: 0, valorMetodo: 'SEM_CUSTO' });
    const notaId = idOk(await nota(id, '7301'));
    expect(await nota(id, '7303')).toMatchObject({ ok: false });
    expect(await movimentos(id)).toEqual(primeira);
    expect(await cmv('2026-10-22')).toMatchObject([{ centavos: 0, faltaCusto: true }]);
    expect(await receber(id, i, 'Parcela 2', '3')).toMatchObject({ ok: true });
    expect(await receber(id, i, 'Parcela 2', '3', dataEntrega, notaId)).toMatchObject({ ok: true, repetido: true });
    expect(await receber(id, i, 'Parcela 2', '3', dataEntrega, null)).toMatchObject({ ok: false });
    const fisico = await movimentos(id);
    expect(fisico.map(m => [m.quantidadeMilesimos, m.valorCentavos])).toEqual([[3000, 0], [3000, 21750]]);
    expect((await detalhe(id)).itens[0]).toMatchObject({ quantidadePedidaMilesimos: 10000, quantidadeConfirmadaMilesimos: 8000, faturada: 8000, recebida: 6000 });
    expect(await cancelarNota(c.a, acesso(), notaId, 'Correção exclusivamente fiscal', autor)).toMatchObject({ ok: true });
    expect(await movimentos(id)).toEqual(fisico);
    expect(await c.a.movimentoEstoque.count({ where: { notaId } })).toBe(0);
    expect((await detalhe(id)).itens[0]).toMatchObject({ faturada: null, recebida: 6000 });
    const entrega = (await detalhe(id)).recebimentos.find(r => r.referencia === 'PARCELA 2')!;
    const estornar = (motivo: string) => estornarRecebimentoDeCompra(c.a, acesso(), id, entrega.id, motivo, autor, dataEntrega);
    expect(await estornar('Volume devolvido')).toMatchObject({ ok: true, repetido: false });
    expect(await estornar('Volume devolvido')).toMatchObject({ ok: true, repetido: true });
    expect(await estornar('Outro motivo')).toMatchObject({ ok: false });
    const depois = await movimentos(id);
    expect(depois).toHaveLength(3);
    expect(depois[2]).toMatchObject({ quantidadeMilesimos: -3000, valorCentavos: -21750, recebimentoCompraItemId: fisico[1].recebimentoCompraItemId });
    expect((await detalhe(id)).itens[0].recebida).toBe(3000);
    expect(await c.a.historicoAlteracao.findMany({
      where: { entidade: 'RecebimentoCompra', entidadeId: entrega.id, acao: 'ESTORNOU' },
      select: { motivo: true, autorNome: true }
    })).toEqual([{ motivo: 'Volume devolvido', autorNome: autor }]);
    const pendente = (await detalhe(id)).recebimentos.find(r => r.referencia === 'PARCELA 1')!;
    const novembro = new Date('2026-11-03T15:00:00Z');
    expect(await estornarRecebimentoDeCompra(c.a, acesso(), id, pendente.id, 'Devolução no mês seguinte', autor, novembro)).toMatchObject({ ok: true });
    expect(await cmv('2026-11-03')).toMatchObject([{ centavos: 0, faltaCusto: true }]);
  });

  it('serializa duas entregas distintas que disputam o mesmo saldo e recusa outra loja e parceiro', async () => {
    const id = idOk(await criar()), i = (await detalhe(id)).itens[0].id;
    await confirmar(id, i, '8'); await receber(id, i, 'Inicial', '5');
    const corrida = await Promise.all([receber(id, i, 'Remessa A', '3'), receber(id, i, 'Remessa B', '3')]);
    expect(corrida.filter(r => r.ok)).toHaveLength(1);
    expect(corrida.filter(r => !r.ok)).toHaveLength(1);
    const p = await detalhe(id);
    expect(p.itens[0].recebida).toBe(8000);
    expect(await movimentos(id)).toHaveLength(2);
    expect(await confirmar(id, i, '7', String(p.versao))).toMatchObject({ ok: false });
    const fora = acesso(c.ids.centro);
    expect(await obterPedidoDeCompra(c.a, fora, id)).toBeNull();
    expect(await obterPedidoDeCompra(c.b, acesso(), id)).toBeNull();
    expect(await registrarRecebimentoDeCompra(c.a, fora, id, { referencia: 'Outra loja', itens: [{ id: i, quantidade: '1' }] }, autor, dataEntrega)).toMatchObject({ ok: false });
    expect(await estornarRecebimentoDeCompra(c.a, fora, id, p.recebimentos[0].id, 'Sem alcance', autor, dataEntrega)).toMatchObject({ ok: false });
  });

  it('liga XML sintético à nota manual do pedido sem gerar outra nota nem movimento físico', async () => {
    const id = idOk(await criar()), i = (await detalhe(id)).itens[0].id;
    await confirmar(id, i, '8');
    const notaId = idOk(await nota(id, '7302'));
    await receber(id, i, 'Entrega XML', '3');
    const antes = await movimentos(id);
    const doc = await obterDocumento(c.a, acesso(), xmlId);
    if (!doc) throw new Error('Documento da fixture ausente');
    expect(await ligarDocumento(c.a, acesso(), xmlId, notaId, doc.versao, { confirmouDiferenca: true }, autor)).toMatchObject({ ok: true, notaId });
    expect((await c.a.documentoFiscal.findFirstOrThrow({ where: { id: xmlId }, select: { notaEntradaId: true } })).notaEntradaId).toBe(notaId);
    expect(await c.a.notaEntrada.count({ where: { pedidoCompraId: id } })).toBe(1);
    expect(await c.a.movimentoEstoque.count({ where: { notaId } })).toBe(0);
    expect(await movimentos(id)).toEqual(antes);
  });

  it('o CMV lê do livro as duas entregas de 3 já cobertas pela nota de 8 por R$ 16', async () => {
    const id = idOk(await criar()), i = (await detalhe(id)).itens[0].id;
    await confirmar(id, i, '8');
    idOk(await nota(id, '7305', '16,00'));
    const dia = '2026-10-23', agora = new Date(dia + 'T15:00:00Z');
    expect(await receber(id, i, 'Caixa 1', '3', agora)).toMatchObject({ ok: true });
    expect(await receber(id, i, 'Caixa 2', '3', agora)).toMatchObject({ ok: true });
    expect(await cmv(dia)).toMatchObject([{ centavos: 1200, faltaCusto: false }]);
  });

  it('vincula uma segunda nota por XML e preserva a quantidade, o preço e a identidade de cada entrega', async () => {
    const id = idOk(await criar()), i = (await detalhe(id)).itens[0].id;
    await confirmar(id, i, '8');
    const nfA = idOk(await nota(id, '7311', '6,00', acesso(), '3'));
    const xml = xmlDe([
      [/<det nItem="[23]">[\s\S]*?<\/det>/g, ''],
      [/<cobr>[\s\S]*?<\/cobr>/, ''],
      [/<(qCom|qTrib)>3\.0000/g, '<$1>2.5000'],
      [/<(vUnCom|vUnTrib)>49\.9000000000/g, '<$1>6.0000000000'],
      [/<vProd>(149\.70|554\.70)/g, '<vProd>15.00'],
      [/<vDesc>4\.70/g, '<vDesc>0.00'],
      [/<vFrete>(8\.00|30\.00)/g, '<vFrete>0.00'],
      ['<vNF>580.00', '<vNF>15.00'],
    ], '7312');
    const candidatos = await pedidosParaNotaFiscal(c.a, acesso(c.ids.vp), [c.ids.vp], [fornecedor]);
    expect(candidatos.map(p => p.id)).toContain(id);
    expect(await pedidosParaNotaFiscal(c.a, acesso(c.ids.centro), [c.ids.vp], [fornecedor])).toEqual([]);
    const documentoId = idOk(await receberXml(c.a, acesso(), bytes(xml), autor));
    const doc = (await obterDocumento(c.a, acesso(), documentoId))!;
    const conciliado = await conciliarDocumento(c.a, acesso(), documentoId, {
      versao: doc.versao, pedidoCompraId: id, data: '22/10/2026',
      itens: [{ nItem: 1, insumoId: c.ids.mucarela, embalagem: `v:${c.ids.peca}`, fator: '1' }],
    }, autor);
    expect(conciliado).toMatchObject({ ok: true, id: documentoId, notaId: expect.any(String) });
    if (!conciliado.ok || !conciliado.notaId) throw new Error(JSON.stringify(conciliado));
    const nfB = conciliado.notaId;
    expect(await movimentos(id)).toEqual([]);
    expect((await detalhe(id)).itens[0]).toMatchObject({ faturada: 8000, recebida: 0 });
    expect(await nota(id, '7313', '9,00', acesso(), '3')).toMatchObject({
      ok: false, erros: { geral: expect.stringMatching(/soma das notas/) },
    });

    const agora = new Date('2026-10-24T15:00:00Z');
    expect(await receber(id, i, 'REM-A', '3', agora, nfA)).toMatchObject({ ok: true, repetido: false });
    expect(await receber(id, i, 'REM-A', '3', agora, nfA)).toMatchObject({ ok: true, repetido: true });
    expect(await receber(id, i, 'REM-A', '3', agora)).toMatchObject({ ok: false });
    expect(await receber(id, i, 'REM-A', '3', agora, nfB)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/referência.*outra nota/) });
    expect(await receber(id, i, 'REM-A', '3', agora, null)).toMatchObject({ ok: false });
    expect(await receber(id, i, 'Excesso da nota A', '1', agora, nfA)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/saldo desta nota/) });
    expect(await receber(id, i, 'REM-B', '3', agora, nfB)).toMatchObject({ ok: true, repetido: false });
    expect(await receber(id, i, 'REM-B', '3', agora, nfB)).toMatchObject({ ok: true, repetido: true });
    const livro = await movimentos(id);
    expect(livro.map(m => [m.quantidadeMilesimos, m.valorCentavos])).toEqual([[3000, 600], [3000, 900]]);
    expect(await cmv('2026-10-24')).toMatchObject([{ centavos: 1500, faltaCusto: false }]);
    const p = await detalhe(id);
    expect(p.itens[0]).toMatchObject({ quantidadePedidaMilesimos: 10000, quantidadeConfirmadaMilesimos: 8000, faturada: 8000, recebida: 6000 });
    expect(p.notas).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: nfA, itens: [expect.objectContaining({ faturada: 3000, recebida: 3000 })] }),
      expect.objectContaining({ id: nfB, itens: [expect.objectContaining({ faturada: 5000, recebida: 3000 })] }),
    ]));

    expect(await cancelarNota(c.a, acesso(), nfA, 'Correção fiscal isolada', autor)).toMatchObject({ ok: true });
    expect((await detalhe(id)).itens[0]).toMatchObject({ faturada: 5000, recebida: 6000 });
    expect(await movimentos(id)).toEqual(livro);
    expect(await receber(id, i, 'REM-A', '3', agora, nfA)).toMatchObject({ ok: true, repetido: true });
    expect(await receber(id, i, 'Nova entrega com nota cancelada', '1', agora, nfA)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/nota fiscal ativa/) });
    const entregaB = p.recebimentos.find(r => r.referencia === 'REM-B')!;
    expect(await estornarRecebimentoDeCompra(c.a, acesso(), id, entregaB.id, 'Devolução da remessa B', autor, agora)).toMatchObject({ ok: true });
    expect((await movimentos(id)).at(-1)).toMatchObject({ quantidadeMilesimos: -3000, valorCentavos: -900, recebimentoCompraItemId: livro[1].recebimentoCompraItemId });
    expect((await detalhe(id)).recebimentos.find(r => r.id === entregaB.id)?.notaEntrada?.id).toBe(nfB);
  });

  it('respeita o teto fiscal sob concorrência e mantém entrega sem nota com custo pendente', async () => {
    const id = idOk(await criar()), i = (await detalhe(id)).itens[0].id;
    const nf = idOk(await nota(id, '7314', '4,00', acesso(), '2'));
    const outraNota = await Promise.all([
      nota(id, '7315', '24,00', acesso(), '8'),
      nota(id, '7316', '32,00', acesso(), '8'),
    ]);
    expect(outraNota.filter(r => r.ok)).toHaveLength(1);
    expect((await detalhe(id)).itens[0].faturada).toBe(10000);
    const corrida = await Promise.all([
      receber(id, i, 'Volume um', '2', dataEntrega, nf),
      receber(id, i, 'Volume dois', '2', dataEntrega, nf),
    ]);
    expect(corrida.filter(r => r.ok)).toHaveLength(1);
    expect(corrida.find(r => !r.ok)).toMatchObject({ mensagem: expect.stringMatching(/saldo desta nota/) });
    expect(await receber(id, i, 'Sem documento', '1', dataEntrega, null)).toMatchObject({ ok: true, repetido: false });
    expect(await receber(id, i, 'Sem documento', '1', dataEntrega, null)).toMatchObject({ ok: true, repetido: true });
    const livro = await movimentos(id);
    expect(livro.map(m => [m.quantidadeMilesimos, m.valorCentavos])).toEqual([[2000, 400], [1000, 0]]);
    expect(livro.at(-1)?.valorMetodo).toBe('SEM_CUSTO');
    const nfAtual = (await obterNota(c.a, acesso(), nf))!;
    const revisar = (quantidade: string) => editarNota(c.a, acesso(), nf, {
      lojaId: c.ids.vp, fornecedorId: fornecedor, numero: '7314', serie: '1', data: '2026-10-22',
      total: '6,00', frete: '', versao: nfAtual.versao,
      itens: [{ insumoId: c.ids.mucarela, embalagem: 'padrao', quantidade, valor: '6,00' }],
    }, autor);
    expect(await revisar('3')).toMatchObject({ ok: false, erros: { geral: expect.stringMatching(/soma das notas/) } });
    expect(await revisar('2')).toMatchObject({ ok: true });
    expect(await movimentos(id)).toEqual(livro);
    const entrega = (await detalhe(id)).recebimentos.find(r => r.notaEntrada?.id === nf)!;
    expect(await estornarRecebimentoDeCompra(c.a, acesso(), id, entrega.id, 'Reposição a conferir', autor, dataEntrega)).toMatchObject({ ok: true });
    expect(await receber(id, i, 'Reposição após revisão fiscal', '2', dataEntrega, nf)).toMatchObject({ ok: true });
    expect((await movimentos(id)).slice(2).map(m => [m.quantidadeMilesimos, m.valorCentavos])).toEqual([[-2000, -400], [2000, 600]]);
  });

  it('preserva os centavos da mesma base fiscal quando a entrega do meio é devolvida e reposta', async () => {
    const id = idOk(await criar(randomUUID(), '3')), i = (await detalhe(id)).itens[0].id;
    await confirmar(id, i, '3');
    const n = idOk(await lancarNota(c.a, acesso(), {
      pedidoCompraId: id, lojaId: c.ids.vp, fornecedorId: fornecedor, numero: '7304', serie: '1', data: '2026-10-22',
      total: '1,00', frete: '', itens: [{ insumoId: c.ids.mucarela, embalagem: 'padrao', quantidade: '3', valor: '1,00' }],
    }, autor));
    for (const ref of ['Primeira', 'Do meio', 'Última']) expect(await receber(id, i, ref, '1')).toMatchObject({ ok: true });
    expect((await movimentos(id)).map(m => m.valorCentavos)).toEqual([33, 34, 33]);
    const r = (await detalhe(id)).recebimentos.find(x => x.referencia === 'DO MEIO')!;
    expect(await estornarRecebimentoDeCompra(c.a, acesso(), id, r.id, 'Volume devolvido', autor, dataEntrega)).toMatchObject({ ok: true });
    expect(await receber(id, i, 'Reposição', '1')).toMatchObject({ ok: true });
    const livro = await movimentos(id);
    expect(livro.map(m => m.valorCentavos)).toEqual([33, 34, 33, -34, 34]);
    expect(livro.reduce((s, m) => s + m.valorCentavos, 0)).toBe(100);
    expect(livro.reduce((s, m) => s + m.quantidadeMilesimos, 0)).toBe(3000);
    const precos = await c.a.recebimentoCompraItem.findMany({
      where: { pedidoId: id },
      select: { custoNotaId: true, custoBaseQuantidadeMilesimos: true, custoBaseCentavos: true },
    });
    expect(precos).toHaveLength(4);
    for (const preco of precos) {
      expect(preco).toEqual({ custoNotaId: n, custoBaseQuantidadeMilesimos: 3000, custoBaseCentavos: 100 });
    }
  });

  it('barra entrega e estorno quando o período da operação ou da entrega original estiver fechado', async () => {
    const id = idOk(await criar()), i = (await detalhe(id)).itens[0].id;
    await confirmar(id, i, '8');
    const novembro = new Date('2026-11-15T15:00:00Z');
    await receber(id, i, 'Outubro', '2');
    await receber(id, i, 'Novembro', '2', novembro);
    const p = await detalhe(id);
    await c.a.transacao(tx => criarPeriodoFechadoDeTeste(tx, { nome: 'Novembro sintético', inicio: '2026-11-01', fim: '2026-11-30' }));
    expect(await receber(id, i, 'Fechada', '1', novembro)).toMatchObject({ ok: false });
    for (const r of p.recebimentos) {
      const agora = r.referencia === 'OUTUBRO' ? novembro : new Date('2026-12-01T15:00:00Z');
      expect(await estornarRecebimentoDeCompra(c.a, acesso(), id, r.id, 'Período em conferência', autor, agora)).toMatchObject({ ok: false });
    }
    expect((await detalhe(id)).itens[0].recebida).toBe(4000);
    expect(await movimentos(id)).toHaveLength(2);
  });

  it('permite nota avulsa expressa mesmo com pedido elegível e mantém o estoque da nota avulsa', async () => {
    const pedidoId = idOk(await criar());
    const notaId = idOk(await nota('avulsa', '7306'));
    expect(await c.a.notaEntrada.findFirstOrThrow({
      where: { id: notaId }, select: { pedidoCompraId: true },
    })).toEqual({ pedidoCompraId: null });
    expect(await c.a.movimentoEstoque.findMany({
      where: { notaId }, select: { quantidadeMilesimos: true, recebimentoCompraItemId: true },
    })).toEqual([{ quantidadeMilesimos: 8000, recebimentoCompraItemId: null }]);
    expect(await movimentos(pedidoId)).toHaveLength(0);
  });
});
