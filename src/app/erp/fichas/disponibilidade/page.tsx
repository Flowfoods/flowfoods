import { redirect } from 'next/navigation';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { searchParams: Promise<{ vitrine?: string | string[] }> }) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  exigirPermissaoNaPagina(ctx, 'integracao.ver');
  if (!await moduloLiberado(ctx.cliente, 'integracao')) redirect('/erp?sem-modulo=integracao');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const captura = await lerGradeCardapio(ctx, (await props.searchParams).vitrine, loja);
  const dados = { ...captura, linhas: captura.linhas.map(l => ({ ...l, financeiro: null, ficha: null, descricao: null })) };
  return <Disponibilidade key={dados.selecionada} dados={dados} base="/erp" parceiro={ctx.parceiro.nome} />;
}
