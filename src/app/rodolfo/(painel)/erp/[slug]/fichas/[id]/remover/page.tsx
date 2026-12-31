/** Remoção pelo nível 1. A leitura fica no parceiro do slug, de outro parceiro retorna 404. */

import { notFound } from 'next/navigation';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { deSeguroDaFicha } from '@/lib/erp/ficha-campos';
import { lerRemocaoDaFicha } from '@/lib/erp/fichas';
import { TelaRemoverFicha } from '@/components/erp/telas/fichas/remover';
import { previaExclusaoFicha } from '@/lib/erp/ficha-exclusao';
import { acaoExcluirFicha, acaoSituacaoFicha } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function ParceiroRemoverFichaPage(
  props: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ de?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiro(params.slug);
  exigirPermissao(ctx, 'fichas.editar');
  const ficha = await lerRemocaoDaFicha(ctx.cliente, params.id);
  if (!ficha) notFound();
  return (
    <TelaRemoverFicha
      ficha={ficha}
      base={`/rodolfo/erp/${ctx.parceiro.slug}/fichas`}
      de={deSeguroDaFicha(searchParams.de)}
      contexto={ctx.parceiro.nome}
      bloqueio={ctx.bloqueio}
      exclusao={await previaExclusaoFicha(ctx, ficha.id)}
      acaoExcluir={acaoExcluirFicha.bind(null, ctx.parceiro.slug, ficha.id)}
      acaoSituacao={acaoSituacaoFicha.bind(null, ctx.parceiro.slug, ficha.id)}
    />
  );
}
