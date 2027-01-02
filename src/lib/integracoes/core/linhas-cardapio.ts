import { createHash } from 'node:crypto';
import type { LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import type { lerProjecaoCardapio } from '../ifood/catalog-projecao-cardapio';

export const chaveDaGrade = (vitrine: string, origem: (string | null)[], ids: unknown[]) =>
  createHash('sha256').update(JSON.stringify([vitrine, ...origem, ...ids.map((v, i) => i && typeof v === 'string' ? v.toLowerCase() : v)])).digest('hex');

// Um mesmo complemento pode participar de dois grupos, itens ou contextos.
// Nomes e posições não fazem parte da chave. Nenhum caminho remoto sai daqui.
export function linhasDaProjecao(
  fonte: ReturnType<typeof lerProjecaoCardapio>, vitrine: string, verPrecos: boolean,
): LinhaGrade[] {
  const origem = fonte.versao === 1 ? [fonte.inventario.catalogoId, fonte.inventario.grupoId]
    : [fonte.captura.origem.catalogId, fonte.captura.origem.groupId];
  const chave = (...ids: unknown[]) => chaveDaGrade(vitrine, origem, ids);
  const financeiro = (preco: number | null, original?: number | null) => verPrecos ? {
    ...(original != null && { precoOriginal: original }), preco, cmv: null, faixa: 'semDados' as const } : null;
  const pausa = (estado: string, qual: string) => estado === 'UNAVAILABLE' ? [qual] : [];
  if (fonte.versao === 1) return fonte.inventario.categorias.flatMap(c => c.itens.map(i => {
    const nome = i.nome ?? (i.pendencia === 'PRODUTO_DIVERGENTE' ? null : i.nomeProduto);
    return {
      chave: chave(c.id, i.id, i.itemContextoId), nome: nome ?? 'Item sem nome',
      ...(nome == null && { semNomeNaCaptura: true }),
      categoria: c.nome, categoriaId: chave(c.id), descricao: null, grupo: null, principal: null,
      contexto: i.pendencia === 'CONTEXTO_AMBIGUO' ? 'Contexto ambíguo' : i.itemContextoId ? 'Padrão' : 'Contexto não confirmado',
      pausas: [...pausa(c.status, 'categoria'), ...pausa(i.status, 'item')],
      pendente: !!i.pendencia || !i.produtoId || !i.itemContextoId, ficha: null, financeiro: financeiro(null),
    };
  }));
  return fonte.ofertas.flatMap(i => {
    const ids = [i.categoriaId, i.itemId, i.itemContextId];
    const base = {
      categoriaId: chave(i.categoriaId), categoria: i.categoria,
      contexto: { DEFAULT: 'Padrão', INDOOR: 'Salão', WHITELABEL: 'Canal próprio' }[i.contexto],
      pendente: false, ficha: null, pausas: [...pausa(i.statusCategoria, 'categoria'), ...pausa(i.status, 'item')],
    };
    return [{
      ...base, chave: chave(...ids), nome: i.nome, descricao: i.descricao, grupo: null, ...(i.imagem && { fotoComercialPendente: true }),
      principal: null, financeiro: financeiro(i.preco, i.original),
    }, ...i.opcoes.map(o => ({
      ...base, chave: chave(...ids, o.grupoId, o.opcaoId, o.opcaoContextoId),
      nome: o.nome, descricao: o.descricao, grupo: o.grupo, ...(o.imagem && { fotoComercialPendente: true }), principal: i.nome,
      pausas: [...base.pausas, ...pausa(o.statusGrupo, 'grupo'), ...pausa(o.status, 'opção')],
      financeiro: financeiro(o.preco, o.original),
    }))];
  });
}
