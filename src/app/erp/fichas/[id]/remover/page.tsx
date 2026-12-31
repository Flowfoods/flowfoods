/**
 * ERP do parceiro — Remover ficha (F4): mostra vínculos e ações permitidas. Exige "criar e editar fichas
 * técnicas"; a action confere de novo. O id da URL só ESCOLHE: a leitura passa pelo cliente do portão da sessão.
 */

import { notFound } from 'next/navigation';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, pode } from '@/lib/erp/contexto';
import { deSeguroDaFicha } from '@/lib/erp/ficha-campos';
import { lerRemocaoDaFicha } from '@/lib/erp/fichas';
import { TelaRemoverFicha } from '@/components/erp/telas/fichas/remover';
import { previaExclusaoFicha } from '@/lib/erp/ficha-exclusao';
import { acaoExcluirFicha, acaoSituacaoFicha } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function ErpRemoverFichaPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ de?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.editar');
  const ficha = await lerRemocaoDaFicha(ctx.cliente, params.id);
  if (!ficha) notFound();
  return (
    <TelaRemoverFicha
      ficha={ficha}
      base="/erp/fichas"
      de={deSeguroDaFicha(searchParams.de, pode(ctx.alcance, 'precos.ver'))}
      contexto={ctx.parceiro.nome}
      bloqueio={ctx.bloqueio}
      exclusao={await previaExclusaoFicha(ctx, ficha.id)}
      acaoExcluir={acaoExcluirFicha.bind(null, ficha.id)}
      acaoSituacao={acaoSituacaoFicha.bind(null, ficha.id)}
    />
  );
}
