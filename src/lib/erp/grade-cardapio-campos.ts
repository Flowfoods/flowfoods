import type { ResultadoDoFarol } from './cmv-faixas-campos';

export type LinhaGrade = {
  chave: string; categoriaId: string; categoria: string; nome: string;
  semNomeNaCaptura?: boolean;
  grupo: string | null; principal: string | null; contexto: string;
  vinculoDaOferta?: boolean; fotoComercialPendente?: boolean;
  /** Somente a miniatura WebP local e validada. Nunca o caminho externo ou a imagem original. */
  miniaturaComercial?: string;
  duracao?: string; previsao?: string;
  pausas: string[]; pendente: boolean; descricao: string | null;
  ficha: { id: string; nome: string; foto: string | null } | null;
  financeiro: { precoOriginal?: number | null; interno?: number | null; cmvOferta?: string | null; preco: number | null; cmv: string | null; faixa: ResultadoDoFarol['faixa'] } | null;
};

/** Observações do cadastro completo da vitrine, antes de aplicar filtros da tela. */
export type HistoricoDisponibilidade = {
  capturas: ({
    observadoEm: string; cobertura: 'itens' | 'itensEComplementos';
    total: number; proprias: number; herdadas: number; pendentes: number;
  } | { observadoEm: string; indisponivel: true })[];
  limitado: boolean;
};

export const AVISO_CAPTURA_REJEITADA = 'Não foi possível validar o cardápio salvo para esta vitrine. Recarregue a página ou escolha outra vitrine.';

export type Grade = {
  capturaRejeitada?: true;
  historico?: HistoricoDisponibilidade;
  totalVitrinesLoja?: number;
  vitrines: { chave: string; nome: string }[];
  selecionada: string | null;
  observadoEm: string | null;
  // Uma captura de itens não permite concluir que a vitrine não tem complementos.
  cobertura: 'itens' | 'itensEComplementos' | null;
  linhas: LinhaGrade[];
};

export const semFiltros = { busca: '', categoria: '', tipo: '', estado: '', vinculo: '', faixa: '' };
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

export function recortarGrade(origem: readonly LinhaGrade[], f: typeof semFiltros) {
  const termo = normalizar(f.busca);
  const categorias = new Map<string, { chave: string; nome: string; total: number }>();
  let total = 0;
  const linhas = origem.filter(l => {
    const id = l.categoriaId;
    if (!categorias.has(id)) categorias.set(id, { chave: id, nome: l.categoria, total: 0 });
    if (f.tipo && f.tipo !== (l.grupo ? 'opcao' : 'item')) return false;
    if (f.vinculo && f.vinculo !== (l.ficha ? 'com' : 'sem')) return false;
    if (f.estado && f.estado !== (l.pausas.length ? 'pausado' : l.pendente ? 'pendente' : 'ativo')) return false;
    if (f.faixa && f.faixa !== l.financeiro?.faixa) return false;
    if (termo && !normalizar(l.nome).includes(termo)) return false;
    categorias.get(id)!.total++;
    total++;
    return !f.categoria || f.categoria === id;
  });
  return { linhas, total, categorias: [...categorias.values()] };
}
