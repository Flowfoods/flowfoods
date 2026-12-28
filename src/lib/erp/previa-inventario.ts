import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';

/** O navegador só precisa da posição na leitura, nunca dos identificadores externos. */
export function previaInventario(dados: Inventario) {
  const categorias = dados.categorias.map(c => ({
    nome: c.nome, disponivel: c.status === 'AVAILABLE', total: c.itens.length,
  }));
  const itens = dados.categorias.flatMap((c, categoria) => c.itens.map((item, posicao) => {
    // Leituras antigas também podem não ter confirmado o produto principal.
    const pendencia = item.pendencia ?? (item.produtoId ? null : 'PRODUTO_AUSENTE' as const);
    return {
      chave: `${categoria}-${posicao}`, categoria, nome: item.nome,
      produto: item.produtoId && pendencia !== 'PRODUTO_DIVERGENTE' ? item.nomeProduto : null,
      codigo: item.codigoExterno, disponivel: item.status === 'AVAILABLE', pendencia,
    };
  }));
  return { categorias, itens, pendentes: itens.filter(item => item.pendencia !== null).length };
}

export type PreviaInventario = ReturnType<typeof previaInventario>;
export type ProdutoParaRevisao = { nome: string; ficha: string; codigo: string | null; daMarca: boolean };

function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function filtrarInventario(previa: PreviaInventario, categoria: string, busca: string, somentePendencias = false) {
  const termo = normalizar(busca);
  return previa.itens.filter(item =>
    (!somentePendencias || item.pendencia !== null) &&
    (!categoria || String(item.categoria) === categoria) &&
    (!termo || [item.nome, item.produto, item.codigo].some(campo => campo && normalizar(campo).includes(termo))),
  );
}
