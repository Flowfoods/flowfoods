/** Para homônimos, a referência é a mesma conexão já presente na opção da tela. */
export function rotularOrigensDaConsultoria<T extends { id: string; rotulo: string }>(opcoes: T[]): T[] {
  const porRotulo = new Map<string, string[]>();
  for (const opcao of opcoes) {
    const grupo = porRotulo.get(opcao.rotulo);
    if (grupo) grupo.push(opcao.id);
    else porRotulo.set(opcao.rotulo, [opcao.id]);
  }
  return opcoes.map(opcao => {
    const iguais = porRotulo.get(opcao.rotulo)!;
    if (iguais.length === 1) return opcao;
    const final = opcao.id.slice(-8);
    const mesmoFinal = iguais.some(id => id !== opcao.id && id.endsWith(final));
    const referencia = mesmoFinal ? `origem ${opcao.id}` : `origem final ${final}`;
    return { ...opcao, rotulo: `${opcao.rotulo} · ${referencia}` };
  });
}
