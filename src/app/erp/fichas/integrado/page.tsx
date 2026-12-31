import { redirect } from 'next/navigation';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { searchParams: Promise<{ vitrine?: string | string[] }> }) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  exigirPermissaoNaPagina(ctx, 'integracao.ver');
  if (!await moduloLiberado(ctx.cliente, 'integracao')) redirect('/erp?sem-modulo=integracao');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const dados = await lerGradeCardapio(ctx, (await props.searchParams).vitrine, loja);
  return <GradeIntegrada key={dados.selecionada} dados={dados} base="/erp" parceiro={ctx.parceiro.nome} />;
}
