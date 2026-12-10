export const MARCACOES = ['NAO_TENHO', 'NAO_SEI', 'AGORA_NAO'] as const;
export type Marcacao = (typeof MARCACOES)[number];

/**
 * Rótulo na tela. É a grafia do próprio texto de abertura ("marque NÃO TENHO
 * (não existe hoje), NÃO SEI (...) ou AGORA NÃO (...)"), não uma invenção.
 */
export const ROTULO_MARCACAO: Record<Marcacao, string> = {
  NAO_TENHO: 'NÃO TENHO',
  NAO_SEI: 'NÃO SEI',
  AGORA_NAO: 'AGORA NÃO',
};
