import { redirect } from 'next/navigation';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { ResumoDiario } from '@/components/erp/telas/fichas/resumo-diario';
import { previaDaVitrine } from '@/lib/erp/cardapio-previa';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { searchParams: Promise<{ vitrine?: string | string[]; estado?: string | string[] }> }) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  exigirPermissaoNaPagina(ctx, 'integracao.ver');
  if (!await moduloLiberado(ctx.cliente, 'integracao')) redirect('/erp?sem-modulo=integracao');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const { vitrine, estado } = await props.searchParams;
  const captura = await lerGradeCardapio(ctx, vitrine, loja, true);
  const restritas = estado === 'pausado';
  const dados = { ...captura, linhas: captura.linhas.map(l => ({
    ...l, financeiro: null, ficha: l.ficha?.foto ? { id: l.ficha.id, nome: '', foto: l.ficha.foto } : null, descricao: null,
  })) };
  const previa = previaDaVitrine(dados, ctx.sessao.userId, null);
  return <Disponibilidade resumo={previa && <ResumoDiario key={previa.chave} previa={previa} nome={ctx.sessao.autorNome}/>}
    key={JSON.stringify([previa?.chave, dados.selecionada, dados.observadoEm, restritas])}
    restritas={restritas} dados={dados} base="/erp" parceiro={ctx.parceiro.nome} />;
}
