/** Tamanho aceito pelo iFood na resposta de uma avaliação. Sem dependências, para a tela contar enquanto a pessoa escreve. */
export const LIMITES_DA_RESPOSTA_REVIEW = { minimo: 10, maximo: 300 } as const;

/** Conta de forma conservadora: o mínimo ignora espaços nas pontas e o máximo usa as unidades do JSON enviado. */
export function tamanhoDaRespostaReview(texto: string) {
  const minimo = Array.from(texto.trim()).length;
  const curta = minimo < LIMITES_DA_RESPOSTA_REVIEW.minimo;
  const longa = texto.length > LIMITES_DA_RESPOSTA_REVIEW.maximo;
  return { caracteres: curta ? minimo : texto.length, valida: !curta && !longa };
}
