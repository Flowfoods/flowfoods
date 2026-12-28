import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';

/** O navegador só precisa da posição na leitura, nunca dos identificadores externos. */
export function previaInventario(dados: Inventario) {
  const categorias = dados.categorias.map(c => ({
    nome: c.nome, disponivel: c.status === 'AVAILABLE', total: c.itens.length,
  }));
  const itens = dados.categorias.flatMap((c, categoria) => c.itens.map((item, posicao) => ({
    chave: `${categoria}-${posicao}`, categoria, nome: item.nome, produto: item.nomeProduto,
    codigo: item.codigoExterno, disponivel: item.status === 'AVAILABLE',
  })));
  return { categorias, itens };
}

export type PreviaInventario = ReturnType<typeof previaInventario>;
export type ProdutoParaRevisao = { nome: string; ficha: string; codigo: string | null; daMarca: boolean };

function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function filtrarInventario(previa: PreviaInventario, categoria: string, busca: string) {
  const termo = normalizar(busca);
  return previa.itens.filter(item =>
    (!categoria || String(item.categoria) === categoria) &&
    (!termo || [item.nome, item.produto, item.codigo].some(campo => campo && normalizar(campo).includes(termo))),
  );
}
