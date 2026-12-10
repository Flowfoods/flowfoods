import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { confirmarPedidoDeCompra, estornarRecebimentoDeCompra, registrarPedidoDeCompra, registrarRecebimentoDeCompra } from '@/lib/erp/compras-pedidos';
import type { EstadoForm } from '@/components/erp/ui/campos';

const texto = (v: FormDataEntryValue | null) => typeof v === 'string' ? v : '';

export type AcaoDoPedido = (anterior: EstadoForm, form: FormData) => Promise<EstadoForm>;
export type OperacaoDoPedido = 'criar' | 'confirmar' | 'receber' | 'estornar';

export async function executarPedido(
  ctx: ContextoDoParceiro, base: string, negado: string | null, operacao: OperacaoDoPedido,
  pedidoId: string, anterior: EstadoForm, form: FormData,
): Promise<EstadoForm> {
  const vez = (anterior?.vez ?? 0) + 1;
  if (negado) return { ok: false, erros: { geral: negado }, vez };
  const ids = form.getAll('item');
  const quantidades = form.getAll('quantidade');
  if (ids.length !== quantidades.length) return { ok: false, erros: { geral: 'Confira os itens do formulário.' }, vez };
  const itens = ids.map((id, i) => ({ id, quantidade: texto(quantidades[i]) }));
  const { cliente, alcance, sessao: { autorNome } } = ctx;
  switch (operacao) {
    case 'criar': {
      const r = await registrarPedidoDeCompra(cliente, alcance, {
        chave: form.get('chave'), lojaId: form.get('loja'), fornecedorId: form.get('fornecedor'), itens,
      }, autorNome);
      if (!r.ok) return { ok: false, erros: { geral: r.mensagem }, vez };
      revalidatePath(base, 'layout');
      redirect(`${base}/pedidos/${r.id}`);
    }
    case 'confirmar': {
      const r = await confirmarPedidoDeCompra(cliente, alcance, pedidoId, texto(form.get('versao')), itens, autorNome);
      if (!r.ok) return { ok: false, erros: { geral: r.mensagem }, vez };
      revalidatePath(base, 'layout');
      return { ok: true, mensagem: 'Confirmação registrada.', vez };
    }
    case 'receber': {
      const nota = form.get('nota');
      const r = await registrarRecebimentoDeCompra(cliente, alcance, pedidoId, {
        referencia: form.get('referencia'), notaId: nota === 'sem-nota' ? null : nota ?? undefined,
        itens: itens.filter(i => i.quantidade.trim()),
      }, autorNome);
      if (!r.ok) return { ok: false, erros: { geral: r.mensagem }, vez };
      revalidatePath(base, 'layout');
      return { ok: true, mensagem: r.repetido ? 'Entrega já registrada. O estoque foi preservado.' : 'Recebimento registrado.', vez };
    }
    case 'estornar': {
      const r = await estornarRecebimentoDeCompra(cliente, alcance, pedidoId, texto(form.get('recebimento')), form.get('motivo'), autorNome);
      if (!r.ok) return { ok: false, erros: { geral: r.mensagem }, vez };
      revalidatePath(base, 'layout');
      return { ok: true, mensagem: 'Entrega estornada.', vez };
    }
    default:
      return { ok: false, erros: { geral: 'Ação indisponível.' }, vez };
  }
}
