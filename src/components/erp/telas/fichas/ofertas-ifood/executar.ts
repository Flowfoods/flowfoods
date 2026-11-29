import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { recusaDaAcao } from '@/lib/erp/permissoes';
import { escolherProdutoOferta } from '@/lib/erp/ofertas-catalog-fichas';

const id = z.string().min(1).max(128);
const versao = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const esperada = z.strictObject({ lojaId: id, ofertaId: id, revisaoOferta: versao, revisaoVinculo: versao });
export type RevisaoDaEscolha = z.infer<typeof esperada>;

export async function salvarEscolhaNoContexto(ctx: ContextoDoParceiro, revisao: RevisaoDaEscolha, produtoId: string | null) {
  const entrada = esperada.safeParse(revisao);
  if (!entrada.success || !id.nullable().safeParse(produtoId).success) {
    return { ok: false, mensagem: 'Escolha uma oferta e um produto válidos.' };
  }
  const loja = { lojaId: entrada.data.lojaId };
  const negado = recusaDaAcao(ctx, 'fichas.ver', loja) ?? recusaDaAcao(ctx, 'fichas.editar', loja) ?? ctx.bloqueio;
  if (negado) return { ok: false, mensagem: negado };
  const resultado = await escolherProdutoOferta(ctx.cliente, ctx.alcance, { ...entrada.data, produtoId },
    { nome: ctx.sessao.autorNome, usuarioId: ctx.sessao.userId });
  revalidatePath('/erp/fichas/ofertas-ifood');
  revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas/ofertas-ifood`);
  switch (resultado.situacao) {
    case 'vinculado': return { ok: true, mensagem: 'Vínculo salvo.' };
    case 'removido': return { ok: true, mensagem: 'Vínculo removido.' };
    case 'repetido': return { ok: true, mensagem: 'A oferta já estava com essa escolha.' };
    case 'conflito': return { ok: false, mensagem: 'A oferta ou o vínculo mudou. Confira a leitura atualizada antes de escolher novamente.' };
    case 'produto-inelegivel': return { ok: false, mensagem: 'O produto escolhido já não está disponível para essa oferta.' };
    default: return { ok: false, mensagem: 'O acesso à oferta ou a disponibilidade para essa alteração mudou.' };
  }
}
