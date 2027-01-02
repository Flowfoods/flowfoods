import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { ResumoDiario } from '@/components/erp/telas/fichas/resumo-diario';
import { previaDaVitrine } from '@/lib/erp/cardapio-previa';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { params: Promise<{ slug: string }>; searchParams: Promise<{ vitrine?: string | string[]; estado?: string | string[] }> }) {
  const ctx = await exigirParceiro((await props.params).slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const { vitrine, estado } = await props.searchParams;
  const captura = await lerGradeCardapio(ctx, vitrine, loja, true);
  const restritas = estado === 'pausado';
  const dados = { ...captura, linhas: captura.linhas.map(l => ({
    ...l, financeiro: null, ficha: l.ficha?.foto ? { id: l.ficha.id, nome: '', foto: l.ficha.foto } : null, descricao: null,
  })) };
  const previa = previaDaVitrine(dados, ctx.sessao.userId, ctx.parceiro.slug);
  return <Disponibilidade resumo={previa && <ResumoDiario key={previa.chave} previa={previa} nome={ctx.sessao.autorNome}/>}
    key={JSON.stringify([previa?.chave, dados.selecionada, dados.observadoEm, restritas])}
    restritas={restritas} dados={dados} base={`/rodolfo/erp/${ctx.parceiro.slug}`} parceiro={ctx.parceiro.nome} />;
}
