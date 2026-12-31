type Complemento = {
  chave: string; grupo: string; minimo: number | null; maximo: number | null;
  custo: number | null; montagem: boolean;
};
type Selecao = { chave: string; quantidade: number };
const positivo = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n > 0;
const limite = (n: number | null) => n === null || n === 0 || positivo(n);

/** Centavos por uma unidade da principal. A lista de opções é da mesma
 * ocorrência e contexto. Uma montagem sem consumo próprio não cria receita. */
export function custoComComplementos(
  principal: number | null, opcoes: readonly Complemento[], selecao: readonly Selecao[],
): number | null {
  if (!positivo(principal)) return null;
  const disponiveis = new Map<string, Complemento>();
  const grupos = new Map<string, { minimo: number | null; maximo: number | null; unidades: number }>();
  for (const o of opcoes) {
    if (!o.chave.trim() || !o.grupo.trim() || disponiveis.has(o.chave) || !limite(o.minimo) || !limite(o.maximo)) return null;
    disponiveis.set(o.chave, o);
    const g = grupos.get(o.grupo);
    if (g && (g.minimo !== o.minimo || g.maximo !== o.maximo)) return null;
    if (!g) grupos.set(o.grupo, { minimo: o.minimo, maximo: o.maximo, unidades: 0 });
  }
  let total = principal;
  for (const { chave, quantidade } of selecao) {
    const o = disponiveis.get(chave);
    if (!o || !positivo(quantidade)) return null;
    disponiveis.delete(chave);
    const g = grupos.get(o.grupo)!;
    g.unidades += quantidade;
    if (!Number.isSafeInteger(g.unidades)) return null;
    if (o.montagem) {
      if (o.custo !== null) return null;
    } else {
      if (!positivo(o.custo)) return null;
      total += quantidade * o.custo;
      if (!Number.isSafeInteger(total)) return null;
    }
  }
  for (const g of grupos.values()) {
    if ((g.minimo !== null && g.unidades < g.minimo) || (g.maximo !== null && g.unidades > g.maximo)) return null;
  }
  return total;
}
