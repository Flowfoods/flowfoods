import { cmvDaLista } from '@/lib/erp/canais';
import { porcentagemDoCmv } from '@/lib/erp/cmv-produto-campos';
import { custosEmCascata } from '@/lib/erp/ficha-custos';
import { ofertaDoInventario } from '@/lib/erp/oferta-inventario';
import { criterioProdutoFichaIfood } from '@/lib/erp/ofertas-catalog-fichas';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import type { CapturaCatalog } from './inventario-salvo';
import { linhasDaProjecao } from './linhas-cardapio';

// A captura persistida ainda é V1. Não preencher preço comercial com o preço
// da ficha nem atribuir o vínculo de um item a uma opção.
export async function projetarGradeSalva(
  tx: ClienteDoParceiro, salvo: CapturaCatalog, moduloId: string, vitrine: string, financeiro: boolean,
) {
  const linhas = linhasDaProjecao({ versao: 1, inventario: salvo.dados }, vitrine, financeiro);
  const vinculos = await tx.vinculoInventarioCatalog.findMany({
    where: { moduloId }, orderBy: [{ itemId: 'asc' }, { versao: 'desc' }], distinct: ['itemId'],
    select: { itemId: true, produtoId: true, fichaId: true, assinatura: true },
  });
  const porItem = new Map(vinculos.map(v => [v.itemId, v]));
  const ofertas = salvo.dados.categorias.flatMap((c, i) => c.itens.map((_, j) => ofertaDoInventario(salvo, i + '-' + j)!));
  const atuais = ofertas.map(o => {
    const v = porItem.get(o.itemId);
    return !o.bloqueada && v?.assinatura === o.assinatura && v.produtoId ? v : null;
  });
  const ids = atuais.flatMap(v => v?.produtoId ? [v.produtoId] : []);
  if (!ids.length) return linhas;
  const produtos = await tx.produtoVenda.findMany({
    where: { ...criterioProdutoFichaIfood(salvo.marcaId), id: { in: ids } },
    select: { id: true, marcaId: true, fichaId: true, ficha: { select: { nome: true, fotoArquivo: true } } },
  });
  const porProduto = new Map(produtos.map(p => [p.id, p]));
  const apurar = new Set<string>();
  atuais.forEach((v, i) => {
    const p = v?.produtoId && porProduto.get(v.produtoId);
    if (!p || p.fichaId !== v?.fichaId) return;
    linhas[i].ficha = { id: p.fichaId, nome: p.ficha.nome, foto: p.ficha.fotoArquivo?.slice(0, 12) ?? null };
    // O cálculo compartilhado lê só o produto geral. Não extrapolar para marcas.
    if (financeiro && p.marcaId === null) apurar.add(p.fichaId);
  });
  if (!apurar.size) return linhas;
  // cmvDaLista indexa a conta do canal por ficha. Havendo mais de um
  // produto geral (mesmo inativo), não há prova de qual preço foi usado.
  const gerais = await tx.produtoVenda.findMany({
    where: { marcaId: null, fichaId: { in: [...apurar] } }, select: { fichaId: true },
  });
  const vistos = new Set<string>();
  for (const p of gerais) {
    if (vistos.has(p.fichaId)) apurar.delete(p.fichaId);
    vistos.add(p.fichaId);
  }
  if (!apurar.size) return linhas;
  const cascata = await custosEmCascata(tx, [...apurar]);
  const mapa = await cmvDaLista(tx, [...apurar].flatMap(id => {
    const custo = cascata.custo(id);
    return custo ? [{ id, tipo: 'PRATO', custo }] : [];
  }));
  for (const [i, l] of linhas.entries()) {
    const id = atuais[i]?.produtoId;
    if (!l.financeiro || !l.ficha || !id || porProduto.get(id)?.marcaId !== null) continue;
    const cmv = mapa.get(l.ficha.id)?.find(c => c.canal === 'IFOOD');
    if (!cmv?.cmvBp || cmv.cmvBp.num <= 0n) continue;
    l.financeiro.cmv = porcentagemDoCmv(cmv.cmvBp);
    l.financeiro.faixa = cmv.farol.faixa;
  }
  return linhas;
}
