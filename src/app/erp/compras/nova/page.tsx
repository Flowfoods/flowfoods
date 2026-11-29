/**
 * ERP do parceiro — Lançar nota. Exige "lançar nota de compra"; as lojas do
 * formulário são só as do alcance em que a pessoa lança. Quem decide é a
 * action (e a regra, que confere a loja de novo).
 */

import { exigirParceiroDaSessao, exigirPermissaoNaPagina, pode, visaoDaRequisicao } from '@/lib/erp/contexto';
import { dadosDoFormularioDeNota } from '@/lib/erp/compras';
import { notFound, redirect } from 'next/navigation';
import { pedidoDeCompraParaNota } from '@/lib/erp/compras-pedidos';
import { rotuloDaVisao } from '@/lib/erp/visao';
import { avisoDePeriodos } from '@/lib/erp/periodo-aviso';
import { TelaFormNota } from '@/components/erp/telas/compras/paginas';
import { lerRetornoDeCompra } from '@/lib/erp/compra-retorno';
import { acaoSalvarNota } from '../actions';

export const dynamic = 'force-dynamic';

export default async function ErpLancarNotaPage(
  props: { searchParams?: Promise<{ feito?: string; loja?: string; nova?: string; pedido?: string }> }
) {
  const searchParams = await props.searchParams;
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'compras.lancar');
  const pedido = searchParams?.pedido === undefined ? null : await pedidoDeCompraParaNota(ctx.cliente, ctx.alcance, searchParams.pedido);
  if (searchParams?.pedido !== undefined && !pedido?.loja.ativa) notFound();
  if (pedido?.notas[0]) redirect(`/erp/compras/${pedido.notas[0].id}`);
  const [opcoes, { visao }] = await Promise.all([
    dadosDoFormularioDeNota(ctx.cliente, ctx.alcance, pedido ? { fornecedorId: pedido.fornecedorId } : undefined),
    visaoDaRequisicao(ctx),
  ]);
  const retorno = lerRetornoDeCompra(searchParams);
  return (
    <TelaFormNota
      base="/erp/compras"
      contexto={rotuloDaVisao(visao)}
      opcoes={opcoes}
      pedido={pedido ?? undefined}
      lojaSugerida={retorno?.lojaId ?? (visao.tipo === 'loja' ? visao.lojaId : undefined)}
      retornoDoLancamento={retorno}
      voltarParaInicio={!pode(ctx.alcance, 'compras.ver')}
      acao={acaoSalvarNota.bind(null, '')}
      bloqueio={ctx.bloqueio}
      periodos={await avisoDePeriodos(ctx.cliente, ctx.alcance, '/erp')}
      novoFornecedor={!pedido && pode(ctx.alcance, 'fornecedores.editar') ? '/erp/compras/fornecedores/novo' : undefined}
      novoInsumo={!pedido && pode(ctx.alcance, 'insumos.editar') ? '/erp/insumos/novo' : undefined}
    />
  );
}
