import { ZodError } from 'zod';
import { aplicarOcorrenciasNaGrade } from '@/lib/erp/ocorrencia-grade';
import { cmvDaLista } from '@/lib/erp/canais';
import { cmvTeoricoBp, porcentagemDoCmv } from '@/lib/erp/cmv-produto-campos';
import { custosEmCascata } from '@/lib/erp/ficha-custos';
import { ofertaDoInventario } from '@/lib/erp/oferta-inventario';
import { criterioProdutoFichaIfood } from '@/lib/erp/ofertas-catalog-fichas';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import type { CapturaCatalog } from './inventario-salvo';
import { linhasDaProjecao } from './linhas-cardapio';

import { lerProjecaoCardapio } from '../ifood/catalog-projecao-cardapio';
import { ErroContratoCatalog } from '../ifood/catalog-listagem';

export function fonteDaGrade(parceiroId: string, moduloId: string, salvo: CapturaCatalog) {
  // Só a ausência do registro de detalhe identifica uma V1. Se há detalhe,
  // não exibir o inventário simples no lugar de uma V2 rejeitada.
  if (salvo.envelope === undefined) return { versao: 1 as const, inventario: salvo.dados };
  try {
    const fonte = lerProjecaoCardapio({
      parceiroId, moduloId, lojaId: salvo.lojaId, marcaId: salvo.marcaId,
      merchantId: salvo.merchantId, catalogId: salvo.dados.catalogoId, groupId: salvo.dados.grupoId,
    }, salvo.envelope);
    return fonte.versao === 2 ? fonte : null;
  } catch (erro) {
    if (erro instanceof ZodError || (erro instanceof ErroContratoCatalog && erro.codigo === 'ESQUEMA')) return null;
    throw erro;
  }
}

// Não preencher preço comercial com o preço
// da ficha nem atribuir o vínculo de um item a uma opção.
export async function projetarGradeSalva(
  tx: ClienteDoParceiro, salvo: CapturaCatalog, moduloId: string, vitrine: string, financeiro: boolean,
) {
  const fonte = fonteDaGrade(tx.parceiroId, moduloId, salvo);
  if (!fonte) return null;
  const linhas = linhasDaProjecao(fonte, vitrine, financeiro);
  // Uma divergência histórica continua contada e visível, fora da
  // projeção comercial. Nenhuma opção herda identidade ou preço dela.
  if (fonte.versao === 2) {
    const pendentes = linhasDaProjecao({ versao: 1, inventario: salvo.dados }, vitrine, financeiro);
    for (const linha of pendentes) if (linha.pendente && !linhas.some(l => l.chave === linha.chave)) linhas.push(linha);
  }
  const vinculos = await tx.vinculoInventarioCatalog.findMany({
    where: { moduloId }, orderBy: [{ itemId: 'asc' }, { versao: 'desc' }], distinct: ['itemId'],
    select: { itemId: true, produtoId: true, fichaId: true, assinatura: true },
  });
  const porItem = new Map(vinculos.map(v => [v.itemId, v]));
  const ofertas = salvo.dados.categorias.flatMap((c, i) => c.itens.map((_, j) => ofertaDoInventario(salvo, i + '-' + j)!));
  const porIdentidade = new Map(ofertas.map(o => [o.itemId, o]));
  const identidades = fonte.versao === 1 ? ofertas : fonte.ofertas.flatMap(o => [
    o.contexto === 'DEFAULT' ? porIdentidade.get(o.itemId.toLowerCase()) : null, ...o.opcoes.map(() => null),
  ]);
  const atuais = identidades.map(o => {
    if (!o) return null;
    const v = porItem.get(o.itemId);
    return !o.bloqueada && v?.assinatura === o.assinatura && v.produtoId ? v : null;
  });
  const ids = atuais.flatMap(v => v?.produtoId ? [v.produtoId] : []);
  if (fonte.versao === 2) await aplicarOcorrenciasNaGrade(tx, salvo, moduloId, vitrine, linhas, fonte.ofertas);
  if (!ids.length && !linhas.some(l => financeiro && l.vinculoDaOferta)) return linhas;
  const produtos = await tx.produtoVenda.findMany({
    where: { ...criterioProdutoFichaIfood(salvo.marcaId), id: { in: ids } },
    select: { id: true, marcaId: true, fichaId: true, ficha: { select: { nome: true, fotoArquivo: true } } },
  });
  const porProduto = new Map(produtos.map(p => [p.id, p]));
  const apurar = new Set(linhas.flatMap(l => financeiro && l.vinculoDaOferta && l.ficha ? [l.ficha.id] : []));
  atuais.forEach((v, i) => {
    const p = v?.produtoId && porProduto.get(v.produtoId);
    if (v?.fichaId && linhas[i].vinculoDaOferta) {
      // Não escolher um dos vínculos em caso de conflito histórico.
      linhas[i].ficha = null;
      linhas[i].vinculoDaOferta = false;
      if (linhas[i].miniaturaComercial) {
        delete linhas[i].miniaturaComercial;
        linhas[i].fotoComercialPendente = true;
      }
      linhas[i].pendente = true;
      return;
    }
    if (!p || p.fichaId !== v?.fichaId) return;
    linhas[i].ficha = { id: p.fichaId, nome: p.ficha.nome, foto: p.ficha.fotoArquivo?.slice(0, 12) ?? null };
    // O cálculo compartilhado lê só o produto geral. Não extrapolar para marcas.
    if (financeiro && p.marcaId === null) apurar.add(p.fichaId);
  });
  if (!apurar.size) return linhas;
  // cmvDaLista indexa a conta do canal por ficha. Havendo mais de um
  // produto geral (mesmo inativo), não há prova de qual preço foi usado.
  const gerais = await tx.produtoVenda.findMany({
    where: { marcaId: null, fichaId: { in: [...apurar] } }, select: { fichaId: true, ativo: true },
  });
  const vistos = new Set<string>();
  for (const p of gerais) {
    if (!p.ativo || vistos.has(p.fichaId)) apurar.delete(p.fichaId);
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
    if (!l.financeiro || !l.ficha || (!l.vinculoDaOferta && (!id || porProduto.get(id)?.marcaId !== null))) continue;
    const cmv = mapa.get(l.ficha.id)?.find(c => c.canal === 'IFOOD');
    if (cmv) {
      l.financeiro.interno = cmv.precoCentavos === null ? null : cmv.precoCentavos / 100;
      if (l.financeiro.preco != null && l.financeiro.preco > 0 && cmv.fisico.completo && cmv.fisico.valor.num > 0n) {
        l.financeiro.cmvOferta = porcentagemDoCmv(cmvTeoricoBp(cmv.fisico.valor, Math.round(l.financeiro.preco * 100)));
      }
    }
    if (!cmv?.cmvBp || cmv.cmvBp.num <= 0n) continue;
    l.financeiro.cmv = porcentagemDoCmv(cmv.cmvBp);
    l.financeiro.faixa = cmv.farol.faixa;
  }
  return linhas;
}
