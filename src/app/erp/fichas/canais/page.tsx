/**
 * ERP do parceiro — Canais de venda (1.9): como cada canal entra no custo do
 * prato e a taxa do iFood do parceiro. Ver: "ver preços e margens"; mudar a
 * taxa: "mudar preços e margens" (a action confere de novo).
 */

import { exigirParceiroDaSessao, exigirPermissaoNaPagina, pode, visaoDaRequisicao } from '@/lib/erp/contexto';
import { precificarOferta } from '@/lib/erp/oferta-preco';
import { OfertaPreco } from '@/components/erp/telas/fichas/oferta-preco';
import { salvarRascunhoOferta } from './acoes-oferta';
import { obterTaxaDoIfood } from '@/lib/erp/canais';
import { TelaCanaisDeVenda } from '@/components/erp/telas/fichas/canais';
import { acaoSalvarFaixasDeCmv, acaoSalvarMargensAlvo, acaoSalvarMetasDeCmv, acaoSalvarTaxaDoIfood } from '../actions';

export const dynamic = 'force-dynamic';

export default async function ErpCanaisDeVendaPage(props: { searchParams: Promise<{ feito?: string; vitrine?: string | string[]; oferta?: string | string[] }> }) {
  const searchParams = await props.searchParams;
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'precos.ver');
  const t = await obterTaxaDoIfood(ctx.cliente);
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : visao.tipo === 'loja' ? visao.lojaId : undefined;
  const dados = await precificarOferta(ctx, loja, searchParams);
  const base = '/erp/fichas';
  return (
    <TelaCanaisDeVenda
      base={base}
      ofertas={dados && <OfertaPreco key={dados.grade.selecionada} dados={dados} base={base}
        salvar={dados.simulacao?.laboratorio ? salvarRascunhoOferta : undefined} />}
      contexto={ctx.parceiro.nome}
      taxa={t.taxa}
      versao={t.versao}
      historico={t.historico}
      podeEditar={pode(ctx.alcance, 'precos.editar')}
      podeVerFichas={pode(ctx.alcance, 'fichas.ver')}
      bloqueio={ctx.bloqueio}
      acao={acaoSalvarTaxaDoIfood}
      feito={searchParams.feito}
      margens={t.margens}
      versaoDasMargens={t.versaoDasMargens}
      acaoMargens={acaoSalvarMargensAlvo}
      metas={t.metas}
      versaoDasMetas={t.versaoDasMetas}
      acaoMetas={acaoSalvarMetasDeCmv}
      faixas={t.faixas}
      versaoDasFaixas={t.versaoDasFaixas}
      acaoFaixas={acaoSalvarFaixasDeCmv}
    />
  );
}
