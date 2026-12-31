import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
import type { EscolhaDeVinculo, EstadoDaOferta } from './vinculos-inventario';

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
type Oferta = PreviaInventario['itens'][number];
export type DadosRevisao = {
  previa: PreviaInventario; produtos: ProdutoParaRevisao[]; estados: Record<string, EstadoDaOferta>;
  revisao: string; editavel: boolean;
};
export type Filtros = {
  categoria: string; busca: string; bloqueados: boolean; situacao: 'todos' | 'revisar' | 'vinculados'; pagina: number;
};
export type Tela = Filtros & { escolhas: Record<string, { versao: number; produto: number }> };

export function vinculoAtual(item: Oferta, estado: EstadoDaOferta) {
  return !item.pendencia && !estado.desatualizado && estado.vinculado !== null;
}

/** A mesma validação vale para o rascunho da aba e para o envio confirmado.
 * Mesmo uma oferta bloqueada permite retirar um vínculo anterior. */
export function podeAlterar(dados: DadosRevisao, item: Oferta, versao: number, produto: number | null) {
  const estado = dados.estados[item.chave];
  if (!dados.editavel || !estado || estado.versao !== versao) return false;
  if (produto === null) return estado.desatualizado || estado.vinculado !== null;
  return !estado.geridoNaOferta && item.pendencia === null && Number.isInteger(produto) && produto >= 0
    && produto < dados.produtos.length && produto !== estado.vinculado;
}

export function pedidoConfirmado(
  dados: DadosRevisao, item: Oferta, versao: number, produto: number | null, confirmado: boolean,
): EscolhaDeVinculo | null {
  if (confirmado !== true || !podeAlterar(dados, item, versao, produto)) return null;
  return { revisao: dados.revisao, chave: item.chave, versao, produto, confirmado };
}

/** Só recupera filtros e posições da mesma revisão. Nenhuma confirmação é recuperada. */
export function restaurarTela(dados: DadosRevisao, anterior?: Partial<Tela> | null): Tela {
  const escolhas: Tela['escolhas'] = {};
  for (const item of dados.previa.itens) {
    const r = anterior?.escolhas?.[item.chave];
    if (r && r.produto !== null && podeAlterar(dados, item, r.versao, r.produto)) {
      escolhas[item.chave] = { produto: r.produto, versao: r.versao };
    }
  }
  const { categoria, busca, pagina, situacao, bloqueados } = anterior ?? {};
  return {
    categoria: typeof categoria === 'string' && dados.previa.categorias.some((_, i) => String(i) === categoria) ? categoria : '',
    busca: typeof busca === 'string' ? busca : '',
    pagina: typeof pagina === 'number' && Number.isSafeInteger(pagina) && pagina >= 0 ? pagina : 0,
    situacao: situacao === 'revisar' || situacao === 'vinculados' ? situacao : 'todos',
    bloqueados: bloqueados === true, escolhas,
  };
}

export function ofertasDaRevisao({ previa, estados }: DadosRevisao, filtros: Filtros) {
  const itens = filtrarInventario(previa, filtros.categoria, filtros.busca, filtros.bloqueados);
  const vinculados = itens.filter(item => vinculoAtual(item, estados[item.chave]));
  const revisar = itens.filter(item => !vinculoAtual(item, estados[item.chave]));
  return { todos: itens, revisar, vinculados };
}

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
