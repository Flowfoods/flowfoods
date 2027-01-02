import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';
import { lerGradeDaCaptura } from './inventario-salvo';
import { listarVitrinesCatalog } from './itens-pausados';

export async function lerGradeCardapio(ctx: ContextoDoParceiro, filtro?: unknown, loja?: string | null, historico = false): Promise<Grade> {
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
  const leitura = await lerGradeDaCaptura(ctx, modulo.id, modulo.conexao.lojaId, selecionada, historico);
  if (!leitura) return { ...vazio, selecionada };
  if ('capturaRejeitada' in leitura) return { ...vazio, selecionada, capturaRejeitada: true };
  const total = await ctx.cliente.integracaoConexao.findMany({
    where: { provedor: 'IFOOD', ambiente: 'PRODUCAO', estado: 'ATIVA',
      lojaId: modulo.conexao.lojaId, loja: { ativa: true }, OR: [{ marcaId: null }, { marca: { ativa: true } }] },
    select: { idExterno: true }, distinct: ['idExterno'],
  });
  return { ...vazio, selecionada, linhas: leitura.linhas, observadoEm: leitura.observadoEm,
    ...(leitura.historico && { historico: leitura.historico }),
    totalVitrinesLoja: total.length || undefined, cobertura: leitura.comDetalhes ? 'itensEComplementos' : 'itens' };
}
