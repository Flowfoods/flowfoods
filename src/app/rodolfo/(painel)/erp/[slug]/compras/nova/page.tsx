/** ERP, lançar nota num Parceiro Flow, pelo nível 1. */

import { exigirParceiro, exigirPermissao, pode, visaoDaRequisicao } from '@/lib/erp/contexto';
import { dadosDoFormularioDeNota } from '@/lib/erp/compras';
import { notFound, redirect } from 'next/navigation';
import { pedidoDeCompraParaNota } from '@/lib/erp/compras-pedidos';
import { rotuloDaVisao } from '@/lib/erp/visao';
import { avisoDePeriodos } from '@/lib/erp/periodo-aviso';
import { TelaFormNota } from '@/components/erp/telas/compras/paginas';
import { lerRetornoDeCompra } from '@/lib/erp/compra-retorno';
import { acaoSalvarNota } from '../actions';

export const dynamic = 'force-dynamic';

export default async function ParceiroLancarNotaPage(
  props: { params: Promise<{ slug: string }>; searchParams?: Promise<{ feito?: string; loja?: string; nova?: string; pedido?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiro(params.slug);
  exigirPermissao(ctx, 'compras.lancar');
  const base = `/rodolfo/erp/${ctx.parceiro.slug}`;
  const pedido = searchParams?.pedido === undefined ? null : await pedidoDeCompraParaNota(ctx.cliente, ctx.alcance, searchParams.pedido);
  if (searchParams?.pedido !== undefined && !pedido?.loja.ativa) notFound();
  if (pedido?.notas[0]) redirect(`${base}/compras/${pedido.notas[0].id}`);
  const [opcoes, { visao }] = await Promise.all([
    dadosDoFormularioDeNota(ctx.cliente, ctx.alcance, pedido ? { fornecedorId: pedido.fornecedorId } : undefined),
    visaoDaRequisicao(ctx),
  ]);
  const retorno = lerRetornoDeCompra(searchParams);
  return (
    <TelaFormNota
      base={`${base}/compras`}
      contexto={`${ctx.parceiro.nome} · ${rotuloDaVisao(visao)}`}
      opcoes={opcoes}
      pedido={pedido ?? undefined}
      lojaSugerida={retorno?.lojaId ?? (visao.tipo === 'loja' ? visao.lojaId : undefined)}
      retornoDoLancamento={retorno}
      voltarParaInicio={!pode(ctx.alcance, 'compras.ver')}
      acao={acaoSalvarNota.bind(null, ctx.parceiro.slug, '')}
      bloqueio={ctx.bloqueio}
      periodos={await avisoDePeriodos(ctx.cliente, ctx.alcance, `/rodolfo/erp/${ctx.parceiro.slug}`)}
      novoFornecedor={!pedido ? `${base}/compras/fornecedores/novo` : undefined}
      novoInsumo={!pedido ? `${base}/insumos/novo` : undefined}
    />
  );
}
