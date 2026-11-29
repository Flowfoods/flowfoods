/**
 * ERP do parceiro — a nota recebida por XML. O id da URL só ESCOLHE: a leitura passa pelo portão da sessão e pelas lojas do alcance,
 * então documento de outro parceiro ou de loja fora do acesso é 404.
 */

import { notFound } from 'next/navigation';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, pode } from '@/lib/erp/contexto';
import { obterDocumento, opcoesDeInsumosDoDocumento } from '@/lib/erp/documentos-fiscais';
import { formatarData, hojeNoRio } from '@/lib/erp/compra-campos';
import { pedidosParaNotaFiscal } from '@/lib/erp/compras-pedidos';
import { caminhoDeVolta, rotuloDaVolta } from '@/lib/erp/volta';
import { TelaDocumento } from '@/components/erp/telas/compras/tela-documento';
import { acaoCancelarDocumento, acaoConferirDocumento } from '../../actions';

export const dynamic = 'force-dynamic';

const BASE = '/erp/compras';

export default async function ErpNotaRecebidaPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ feito?: string; volta?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'compras.ver');
  const doc = await obterDocumento(ctx.cliente, ctx.alcance, params.id);
  if (!doc) notFound();
  // Com a loja resolvida, a permissão é DELA; sem loja (duas lojas com o mesmo CNPJ), vale ter alguma das lojas do CNPJ para lançar.
  const podeLancar = doc.loja ? pode(ctx.alcance, 'compras.lancar', { lojaId: doc.loja.id }) : doc.lojasCandidatas.length > 0;
  const [insumos, pedidos] = doc.situacao === 'AGUARDANDO_CONFERENCIA' && podeLancar ? await Promise.all([
    opcoesDeInsumosDoDocumento(ctx.cliente, ctx.alcance, doc),
    pedidosParaNotaFiscal(ctx.cliente, ctx.alcance, doc.loja ? [doc.loja.id] : doc.lojasCandidatas.map(l => l.id),
      doc.fornecedor ? [doc.fornecedor.id] : doc.fornecedoresCandidatos.map(f => f.id)),
  ]) : [[], []];
  // L.2: veio do relatório ou da nota de compra? Volta para lá (só caminho interno da área, pelo mesmo filtro da volta da nota).
  const deOnde = caminhoDeVolta(searchParams.volta, '/erp/', 2000);
  return (
    <TelaDocumento
      doc={doc}
      voltar={deOnde ?? undefined}
      voltarRotulo={deOnde ? rotuloDaVolta(deOnde) : undefined}
      base={`${BASE}/recebidas`}
      comprasBase={BASE}
      fornecedoresBase={`${BASE}/fornecedores`}
      insumosBase={pode(ctx.alcance, 'insumos.ver') ? '/erp/insumos' : undefined}
      feito={searchParams.feito}
      podeLancar={podeLancar}
      podeEditarVinculos={pode(ctx.alcance, 'fornecedores.editar')}
      podeEditarFornecedor={pode(ctx.alcance, 'fornecedores.editar')}
      novoInsumo={pode(ctx.alcance, 'insumos.editar') ? '/erp/insumos/novo' : undefined}
      bloqueio={ctx.bloqueio}
      opcoesDeInsumos={insumos}
      pedidos={pedidos.map(p => ({ id: p.id, rotulo: [p.loja.nome, p.fornecedorNomeSnapshot, p.itens[0]?.insumoNomeSnapshot,
        formatarData(hojeNoRio(p.criadoEm)), p.id.slice(-8)].filter(Boolean).join(' · ') }))}
      hoje={hojeNoRio()}
      acaoConferir={acaoConferirDocumento.bind(null, doc.id)}
      acaoCancelar={acaoCancelarDocumento.bind(null, doc.id)}
    />
  );
}
