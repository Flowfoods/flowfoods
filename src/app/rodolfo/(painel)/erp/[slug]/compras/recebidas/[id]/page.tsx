/** ERP, a nota recebida por XML de um Parceiro Flow, pelo nível 1 (lida pelo portão deste parceiro). */

import { notFound } from 'next/navigation';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { obterDocumento, opcoesDeInsumosDoDocumento } from '@/lib/erp/documentos-fiscais';
import { formatarData, hojeNoRio } from '@/lib/erp/compra-campos';
import { pedidosParaNotaFiscal } from '@/lib/erp/compras-pedidos';
import { caminhoDeVolta, rotuloDaVolta } from '@/lib/erp/volta';
import { TelaDocumento } from '@/components/erp/telas/compras/tela-documento';
import { acaoCancelarDocumento, acaoConferirDocumento } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function ParceiroNotaRecebidaPage(
  props: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ feito?: string; volta?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiro(params.slug);
  exigirPermissao(ctx, 'compras.ver');
  const base = `/rodolfo/erp/${ctx.parceiro.slug}`;
  const doc = await obterDocumento(ctx.cliente, ctx.alcance, params.id);
  if (!doc) notFound();
  const [insumos, pedidos] = doc.situacao === 'AGUARDANDO_CONFERENCIA' ? await Promise.all([
    opcoesDeInsumosDoDocumento(ctx.cliente, ctx.alcance, doc),
    pedidosParaNotaFiscal(ctx.cliente, ctx.alcance, doc.loja ? [doc.loja.id] : doc.lojasCandidatas.map(l => l.id),
      doc.fornecedor ? [doc.fornecedor.id] : doc.fornecedoresCandidatos.map(f => f.id)),
  ]) : [[], []];
  // L.2: veio do relatório ou da nota de compra? Volta para lá (só caminho interno da área, pelo mesmo filtro da volta da nota).
  const deOnde = caminhoDeVolta(searchParams.volta, `${base}/`, 2000);
  return (
    <TelaDocumento
      doc={doc}
      voltar={deOnde ?? undefined}
      voltarRotulo={deOnde ? rotuloDaVolta(deOnde) : undefined}
      base={`${base}/compras/recebidas`}
      comprasBase={`${base}/compras`}
      fornecedoresBase={`${base}/compras/fornecedores`}
      insumosBase={`${base}/insumos`}
      feito={searchParams.feito}
      contexto={ctx.parceiro.nome}
      podeLancar
      podeEditarVinculos
      podeEditarFornecedor
      novoInsumo={`${base}/insumos/novo`}
      bloqueio={ctx.bloqueio}
      opcoesDeInsumos={insumos}
      pedidos={pedidos.map(p => ({ id: p.id, rotulo: [p.loja.nome, p.fornecedorNomeSnapshot, p.itens[0]?.insumoNomeSnapshot,
        formatarData(hojeNoRio(p.criadoEm)), p.id.slice(-8)].filter(Boolean).join(' · ') }))}
      hoje={hojeNoRio()}
      acaoConferir={acaoConferirDocumento.bind(null, ctx.parceiro.slug, doc.id)}
      acaoCancelar={acaoCancelarDocumento.bind(null, ctx.parceiro.slug, doc.id)}
    />
  );
}
