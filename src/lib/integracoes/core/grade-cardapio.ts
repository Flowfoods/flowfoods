import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';
import { lerGradeDaCaptura } from './inventario-salvo';
import { listarVitrinesCatalog } from './itens-pausados';

export async function lerGradeCardapio(ctx: ContextoDoParceiro, filtro?: unknown, loja?: string | null): Promise<Grade> {
  const { opcoes, modulos } = await listarVitrinesCatalog(ctx, loja);
  const nomes = opcoes.map(o => o.loja + ' · ' + o.vitrine);
  const vitrines = opcoes.map((o, i) => ({
    chave: o.fonte, nome: nomes.indexOf(nomes[i]) !== nomes.lastIndexOf(nomes[i]) ? nomes[i] + ' · Vitrine ' + (i + 1) : nomes[i],
  }));
  const indice = filtro === undefined && vitrines.length === 1 ? 0 : vitrines.findIndex(v => v.chave === filtro);
  const vazio: Grade = { vitrines, selecionada: null, linhas: [], observadoEm: null, cobertura: null };
  if (indice < 0) return vazio;
  const modulo = modulos[indice];
  const selecionada = vitrines[indice].chave;
  const leitura = await lerGradeDaCaptura(ctx, modulo.id, modulo.conexao.lojaId, selecionada);
  // A captura salva é V1. A projeção com complementos ainda é exclusiva da demonstração.
  return { ...vazio, selecionada, ...leitura, cobertura: leitura ? 'itens' : null };
}
