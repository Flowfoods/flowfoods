/** ERP, canais de venda e taxa do iFood de um parceiro, pelo nível 1. */

import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { precificarOferta } from '@/lib/erp/oferta-preco';
import { OfertaPreco } from '@/components/erp/telas/fichas/oferta-preco';
import { salvarRascunhoOferta } from './acoes-oferta';
import { obterTaxaDoIfood } from '@/lib/erp/canais';
import { TelaCanaisDeVenda } from '@/components/erp/telas/fichas/canais';
import { acaoSalvarFaixasDeCmv, acaoSalvarMargensAlvo, acaoSalvarMetasDeCmv, acaoSalvarTaxaDoIfood } from '../actions';

export const dynamic = 'force-dynamic';

export default async function ParceiroCanaisDeVendaPage(
  props: { params: Promise<{ slug: string }>; searchParams: Promise<{ feito?: string; vitrine?: string | string[]; oferta?: string | string[] }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiro(params.slug);
  exigirPermissao(ctx, 'precos.ver');
  const t = await obterTaxaDoIfood(ctx.cliente);
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const dados = await precificarOferta(ctx, loja, searchParams);
  const base = `/rodolfo/erp/${ctx.parceiro.slug}/fichas`;
  return (
    <TelaCanaisDeVenda
      base={base}
      ofertas={dados && <OfertaPreco key={dados.grade.selecionada} dados={dados} base={base}
        salvar={dados.simulacao?.laboratorio ? salvarRascunhoOferta.bind(null, ctx.parceiro.slug) : undefined} />}
      contexto={ctx.parceiro.nome}
      taxa={t.taxa}
      versao={t.versao}
      historico={t.historico}
      podeEditar
      podeVerFichas
      bloqueio={ctx.bloqueio}
      acao={acaoSalvarTaxaDoIfood.bind(null, ctx.parceiro.slug)}
      feito={searchParams.feito}
      margens={t.margens}
      versaoDasMargens={t.versaoDasMargens}
      acaoMargens={acaoSalvarMargensAlvo.bind(null, ctx.parceiro.slug)}
      metas={t.metas}
      versaoDasMetas={t.versaoDasMetas}
      acaoMetas={acaoSalvarMetasDeCmv.bind(null, ctx.parceiro.slug)}
      faixas={t.faixas}
      versaoDasFaixas={t.versaoDasFaixas}
      acaoFaixas={acaoSalvarFaixasDeCmv.bind(null, ctx.parceiro.slug)}
    />
  );
}
