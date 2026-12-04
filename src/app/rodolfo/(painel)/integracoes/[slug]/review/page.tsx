import { notFound } from 'next/navigation';
import { PainelReviewFila } from '@/components/erp/telas/integracoes/painel-review-fila';
import { PeriodoReviewTest } from './periodo';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { consultarReviewDaDemonstracao, type BuscaReviewFila } from '@/lib/integracoes/core/consulta-review-fila';
import { lerConsultaPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';

export const dynamic = 'force-dynamic';

export default async function ReviewNoNivel1(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<BuscaReviewFila & { pagina?: string | string[]; recibo?: string | string[] }>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'integracao.ver');
  const busca = await props.searchParams;
  if (Array.isArray(busca.pagina) || Array.isArray(busca.recibo)) notFound();
  const entrada = await consultarReviewDaDemonstracao(ctx, busca);
  if (!entrada) notFound();
  const central = `/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}`;
  const vozDoCliente = `/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/crm-clube/voz-do-cliente`;
  const loja = entrada.lojas.find(opcao => opcao.id === busca.loja);
  const navegacao = { pagina: busca.pagina, recibo: busca.recibo };
  const leitura = loja ? await lerConsultaPeriodoReviewTest(ctx, loja.id, navegacao) : null;
  return <PainelReviewFila central={central} parceiroNome={ctx.parceiro.nome} {...entrada} vozDoCliente={vozDoCliente}>
    <PeriodoReviewTest base={central + '/review'} slug={ctx.parceiro.slug} lojas={entrada.lojas} loja={loja} leitura={leitura} vozDoCliente={vozDoCliente}
      podeSolicitar={ctx.podeEscrever && !ctx.bloqueio} />
  </PainelReviewFila>;
}
