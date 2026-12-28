// Um ID gerado no banco de teste já conteve "cmv". Omitir apenas o valor
// integral de um identificador conferido, preservando chaves e textos livres.
export function termoRestritoNaClassificacao(dados: unknown, idsConferidos: readonly string[]) {
  const texto = JSON.stringify(dados, (chave, valor) =>
    (chave === 'id' || chave === 'secaoId') && typeof valor === 'string' && idsConferidos.includes(valor)
      ? '[id]' : valor);
  return texto.match(/parceiroId|custo|pre[cç]o|cmv|centavos/i)?.[0] ?? null;
}
