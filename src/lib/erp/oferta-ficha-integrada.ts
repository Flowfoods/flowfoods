import type { ContextoDoParceiro } from './contexto-base';
import { revisarOcorrencias, registrarOcorrencia } from './ocorrencias-catalog';
import { listarVitrinesCatalog } from '@/lib/integracoes/core/itens-pausados';
import { lerInventarioSalvo } from '@/lib/integracoes/core/inventario-salvo';
import { chaveDaGrade } from '@/lib/integracoes/core/linhas-cardapio';
import { pode } from './permissoes';
import type { Grade } from './grade-cardapio-campos';

async function fonteAtual(ctx: ContextoDoParceiro, loja: string | null | undefined, vitrine: string) {
  if (!ctx.podeEscrever || ctx.bloqueio || ctx.alcance.nivel !== 'FLOWFOODS' || !/^[a-f0-9]{64}$/.test(vitrine)) return null;
  const { opcoes, modulos } = await listarVitrinesCatalog(ctx, loja);
  const modulo = modulos[opcoes.findIndex(v => v.fonte === vitrine)];
  if (!modulo || !pode(ctx.alcance, 'fichas.editar', { lojaId: modulo.conexao.lojaId })
    || !pode(ctx.alcance, 'precos.ver', { lojaId: modulo.conexao.lojaId })) return null;
  const salvo = await lerInventarioSalvo(ctx, modulo.id);
  if (!salvo?.envelope || salvo.lojaId !== modulo.conexao.lojaId) return null;
  const { autorizacaoId, envelope, dados } = salvo;
  return { moduloId: modulo.id, fonte: { autorizacaoId, envelope }, ids: [dados.catalogoId, dados.grupoId],
    observadoEm: salvo.observadoEm.toISOString() };
}

// A tela recebe somente chaves opacas e candidatos que o servidor autorizou.
// A rota de gravação nunca aceita o envelope, a loja ou o app do formulário.
export async function prepararVinculos(ctx: ContextoDoParceiro, loja: string | null | undefined, grade: Grade) {
  const vitrine = grade.selecionada;
  if (!vitrine || grade.cobertura !== 'itensEComplementos') return null;
  const origem = await fonteAtual(ctx, loja, vitrine);
  if (!origem || grade.observadoEm !== origem.observadoEm) return null;
  const revisao = await revisarOcorrencias(ctx, origem.moduloId, origem.fonte);
  if (!revisao) return null;
  const porChave = new Map(grade.linhas.map(l => [l.chave, l]));
  const porFicha = new Map(revisao.candidatas.map(f => [f.id, f]));
  const decisoes = revisao.linhas.flatMap(o => {
    const ids = [o.categoriaId, o.itemId, o.itemContextoId, ...(o.opcaoId ? [o.grupoId, o.opcaoId, o.opcaoContextoId] : [])];
    const oferta = chaveDaGrade(vitrine, origem.ids, ids);
    const linha = porChave.get(oferta);
    if (!linha || (linha.ficha && !linha.vinculoDaOferta) || linha.pendente || o.montagem) return [];
    const ficha = o.fichaId && porFicha.get(o.fichaId);
    if (ficha && ficha.id !== linha.ficha?.id) return [];
    return [{ oferta, chave: o.chave, versao: o.versao, incompleta: o.incompleta, revisar: o.revisar }];
  });
  return { vitrine, revisao: revisao.revisao, candidatas: revisao.candidatas, decisoes };
}

export type RevisaoDaGrade = NonNullable<Awaited<ReturnType<typeof prepararVinculos>>>;
export type SalvarNaGrade = (vitrine: string, pedido: unknown) => Promise<{ ok: boolean; mensagem: string }>;

export async function salvarNaGrade(ctx: ContextoDoParceiro, loja: string | null | undefined, vitrine: string, pedido: unknown) {
  const origem = typeof vitrine === 'string' && await fonteAtual(ctx, loja, vitrine);
  if (!origem) return { ok: false, mensagem: 'Acesso ou captura indisponível. Recarregue o cardápio.' };
  return registrarOcorrencia(ctx, origem.moduloId, origem.fonte, pedido);
}
