/**
 * ERP, Fichas técnicas de um Parceiro Flow, pelo nível 1. Tudo o que esta tela
 * lê passa pelo cliente de `exigirParceiro` (portão de tenant + RLS); a URL só
 * escolhe o parceiro — o isolamento é o portão.
 */

import { exigirParceiro, exigirPermissao, visaoDaRequisicao } from '@/lib/erp/contexto';
import { listarFichas } from '@/lib/erp/fichas';
import { listarLojasOfertasFicha } from '@/lib/erp/ofertas-catalog-fichas';
import { lerFiltrosDeFicha, queryDosFiltrosDeFicha, temFiltroDeFicha } from '@/lib/erp/ficha-campos';
import { FICHAS, subtituloDaLista } from '@/components/erp/telas/cadastro/subtitulo';
import { FiltrosDasFichas, TelaListaFichas } from '@/components/erp/telas/fichas/lista';
import { CabecalhoDasFichas, carregarClassificacaoDosFiltros } from '@/components/erp/telas/fichas/paginas';
import { acaoBuscarClassificacao, acaoGerirClassificacao } from './actions';
import { Aviso } from '@/components/erp/ui/superficies';
import { AvisoDaListaDeFichas } from '@/components/erp/telas/fichas/aviso-da-lista';
import { PainelDeSaude } from '@/components/erp/telas/fichas/saude';
import { ultimosTrintaDiasFechados } from '@/lib/erp/ficha-vendas';
import { ResultadosDasFichas } from '@/components/erp/telas/fichas/resultados';
import { COOKIE_SAUDE, chaveDaPessoaNaSaude, saudeAbertaPara } from '@/lib/erp/saude-preferencia';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

export default async function ParceiroFichasPage(
  props: {
    params: Promise<{ slug: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await exigirParceiro(params.slug);
  exigirPermissao(ctx, 'fichas.ver');
  const base = `/rodolfo/erp/${ctx.parceiro.slug}/fichas`;
  const [pagina, { visao }, lojasComOfertas] = await Promise.all([
    listarFichas(ctx.cliente, lerFiltrosDeFicha(searchParams), { verPrecos: true, comSaude: true }), visaoDaRequisicao(ctx),
    ctx.parceiro.homologacaoDeIntegracao ? listarLojasOfertasFicha(ctx.cliente, ctx.alcance) : [],
  ]);
  const filtros = pagina.filtros;
  const de = queryDosFiltrosDeFicha(filtros);
  const classificacao = await carregarClassificacaoDosFiltros(acaoBuscarClassificacao.bind(null, ctx.parceiro.slug), filtros.secao, filtros.subsecao);
  const saude = !temFiltroDeFicha(filtros) && pagina.pagina === 1 ? pagina.saude : null;
  // Decisão 548: a Saúde chega aberta ou fechada como ESTA pessoa a deixou neste aparelho (cookie lido no servidor).
  const pessoa = `barney:${ctx.sessao.userId}`;
  const saudeAberta = saude ? saudeAbertaPara((await cookies()).get(COOKIE_SAUDE)?.value, pessoa) : false;
  return (
    <div className="space-y-6">
      <CabecalhoDasFichas
        subtitulo={`${ctx.parceiro.nome} · ${subtituloDaLista(visao, pagina.total, FICHAS, temFiltroDeFicha(filtros))}`}
        base={base}
        podeEditar
        bloqueio={ctx.bloqueio}
        de={de}
        temCatalogoIfood={lojasComOfertas.length > 0}
      >
        <FiltrosDasFichas key={de} base={base} filtros={filtros} periodoPadrao={ultimosTrintaDiasFechados()}
          classificacao={{ ...classificacao, gerir: ctx.bloqueio ? undefined : acaoGerirClassificacao.bind(null, ctx.parceiro.slug) }} />
      </CabecalhoDasFichas>
      <AvisoDaListaDeFichas cliente={ctx.cliente} base={base} filtros={filtros} feito={searchParams.feito} referencia={searchParams.ref} />
      {pagina.avisoFiltro && <Aviso tom="alerta" titulo={pagina.avisoFiltro} />}
      <ResultadosDasFichas base={base} filtros={filtros} saude={pagina.saude ?? null} />
      {saude && (
        <PainelDeSaude
          saude={saude}
          periodoVendas={filtros.periodoVendas}
          base={base}
          configuracaoHref={`${base}/canais`}
          rota={`${base}/saude`}
          abertaInicial={saudeAberta}
          chavePessoa={chaveDaPessoaNaSaude(pessoa)}
        />
      )}
      <TelaListaFichas
        base={base}
        {...pagina}
        novaHref={ctx.bloqueio ? undefined : `${base}/nova${de ? `?de=${encodeURIComponent(de)}` : ''}`}
        importarHref={ctx.bloqueio ? undefined : `${base}/importar`}
        acoes={!ctx.bloqueio}
      />
    </div>
  );
}
