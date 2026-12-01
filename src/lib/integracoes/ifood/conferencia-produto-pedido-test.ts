import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { consultarOfertaFichaTest, type DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { mesmaOrigemOferta } from './oferta-ficha';
import { comOrigemMerchantTest } from './origem-merchant-test';

/** Compara a oferta observada agora com as linhas do detalhe FOOD já recebido pelo mesmo app. */
export async function executarConferenciaProdutoPedidoTest(args: readonly string[], d: DependenciasLeituraOferta, banco?: PrismaClient) {
  const argsDaOferta: string[] = [];
  let pedidoExternoId: string | undefined;
  for (let i = 0; i < args.length; i += 2) {
    const chave = args[i], valor = args[i + 1];
    if (valor === undefined) return { codigo: 2, motivo: 'argumentos-invalidos' };
    if (chave === '--pedido') {
      if (pedidoExternoId || !z.guid().safeParse(valor).success) return { codigo: 2, motivo: 'argumentos-invalidos' };
      pedidoExternoId = valor.toLowerCase();
    } else argsDaOferta.push(chave, valor);
  }
  if (!pedidoExternoId) return { codigo: 2, motivo: 'argumentos-invalidos' };

  const leitura = await consultarOfertaFichaTest(argsDaOferta, d, banco);
  if (leitura.codigo !== 0) return leitura;
  const { parceiroId, origem, oferta } = leitura;
  const pedido = await comOrigemMerchantTest(parceiroId, origem.conexaoId, origem.appId, async (tx, atual) => {
    if (!atual.marcaAtiva || !mesmaOrigemOferta(atual, origem) || atual.ambiente !== oferta.ambiente) return null;
    // Orders valida FOOD no detalhe antes de gravar. Em Events, a categoria é opcional.
    const detalhe = await tx.pedidoVenda.findFirst({ where: {
      parceiroId, lojaId: atual.lojaId, conexaoId: atual.conexaoId, ambiente: atual.ambiente, appId: atual.appId,
      merchantId: atual.merchantId, pedidoExternoId, recebimento: { evento: { OR: [{ categoria: 'FOOD' }, { categoria: null }] } },
    }, select: { revisao: true, detalheSha256: true, itens: { select: { produtoExternoId: true } } } });
    return { detalhe };
  }, banco);
  if (!pedido) return { codigo: 2, motivo: 'origem-indisponivel' };
  if (!pedido.detalhe) return { codigo: 1, motivo: 'pedido-indisponivel' };

  const { itens, detalheSha256, revisao } = pedido.detalhe;
  const idProduto = oferta.produtoPrincipal?.id ?? null;
  const contar = (id: string) => itens.filter(linha => linha.produtoExternoId === id).length;
  const conferenciaSha256 = createHash('sha256').update(JSON.stringify([parceiroId, origem.conexaoId, origem.marcaId,
    oferta.consultaSha256, oferta.itemContextoId, idProduto, pedidoExternoId, detalheSha256])).digest('hex');
  const recibo = { observadoEm: oferta.observadoEm, conferenciaSha256, revisaoPedido: revisao, linhasDoPedido: itens.length,
    linhasComItem: itens.length ? contar(oferta.itemId) : null,
    linhasComContexto: itens.length ? contar(oferta.itemContextoId) : null,
    linhasComProdutoPrincipal: itens.length && idProduto ? contar(idProduto) : null };
  if (!itens.length) return { codigo: 1, motivo: 'pedido-sem-linhas', ...recibo };
  if (!idProduto) return { codigo: 1, motivo: 'produto-principal-indisponivel', ...recibo };
  return { codigo: 0, situacao: 'comparacao-concluida', ...recibo };
}
