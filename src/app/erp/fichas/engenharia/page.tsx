import { redirect } from 'next/navigation';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { rotuloDaVisao } from '@/lib/erp/visao';
import { PaginaEngenharia, type ConsultaEngenharia } from '@/components/erp/telas/fichas/engenharia-pagina';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { searchParams: Promise<ConsultaEngenharia> }) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  exigirPermissaoNaPagina(ctx, 'integracao.ver');
  exigirPermissaoNaPagina(ctx, 'precos.ver');
  if (!await moduloLiberado(ctx.cliente, 'integracao')) redirect('/erp?sem-modulo=integracao');
  const { visao } = await visaoDaRequisicao(ctx);
  return <PaginaEngenharia cliente={ctx.cliente} empresa={ctx.parceiro.nome} recorte={rotuloDaVisao(visao)}
    base="/erp/fichas" consulta={await props.searchParams} />;
}
