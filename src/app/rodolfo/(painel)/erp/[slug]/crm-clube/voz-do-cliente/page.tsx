import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { InstanteDaIntegracao } from '@/components/erp/telas/integracoes/data-da-situacao';
import { DadosDaAvaliacao, LinkPoliticaAvaliacoes } from '@/components/erp/telas/integracoes/dados-avaliacao';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { COR } from '@/lib/erp/modulos';
import { lerCasoReviewTest, type AlvoCasoReview } from '@/lib/integracoes/core/caso-review-test';
import { lerHistoricoCasoReviewTest, listarHistoricoCasosReviewTest } from '@/lib/integracoes/core/historico-casos-review-test';
import { envioReviewLiberado, lerOperacoesReviewTest } from '@/lib/integracoes/core/operacao-review-test';
import { TAMANHO_PAGINA_CAIXA_REVIEW } from '@/lib/integracoes/core/caixa-review-campos';
import { FormAbrirCaso, FormRevisarCaso } from './editorial';
import { CasoRegistrado, ListaDeCasos, VersoesDoRascunho } from './historico';
import { OperacoesNoIfood } from './operacoes-ifood';
import { PoliticaEditorial } from './politica-editorial';

export const dynamic = 'force-dynamic';
type Busca = Partial<Record<'loja' | 'recibo' | 'item' | 'exemplo' | 'historico' | 'caso' | 'depois' | 'versoes' | 'antesDe', string | string[]>>;

function alvoDaBusca({ loja, recibo, item, exemplo }: Busca): AlvoCasoReview | null {
  if (typeof loja !== 'string' || !loja) return null;
  if (exemplo !== undefined) {
    if (recibo !== undefined || item !== undefined || (exemplo !== '1' && exemplo !== '2')) return null;
    return { lojaId: loja, exemplo: exemplo === '1' ? 1 : 2 };
  }
  if (typeof recibo !== 'string' || !recibo || typeof item !== 'string' || !/^[1-9]\d*$/.test(item) || !Number.isSafeInteger(Number(item))) return null;
  return { lojaId: loja, recibo, item: Number(item) };
}

export default async function VozDoClienteNoBarney(props: { params: Promise<{ slug: string }>; searchParams: Promise<Busca> }) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  const busca = await props.searchParams;
  const { loja, caso: casoId, historico, depois, versoes, antesDe } = busca;
  if (!ctx.parceiro.homologacaoDeIntegracao || typeof loja !== 'string' || !loja) notFound();
  exigirPermissao(ctx, 'integracao.ver', { lojaId: loja });
  const base = `/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/crm-clube/voz-do-cliente`;
  const central = `/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/review`;
  if (historico !== undefined || casoId !== undefined || depois !== undefined || versoes !== undefined || antesDe !== undefined) {
    if (busca.recibo !== undefined || busca.item !== undefined || busca.exemplo !== undefined ||
        (depois !== undefined && (typeof depois !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(depois)))) notFound();
    if (historico === '1' && casoId === undefined && versoes === undefined && antesDe === undefined) {
      const lista = await listarHistoricoCasosReviewTest(ctx, loja, depois);
      if (!lista) notFound();
      return <ListaDeCasos lista={lista} base={base} central={central} lojaId={loja} depois={depois} />;
    }
    if (historico !== undefined || typeof casoId !== 'string' || !casoId) notFound();
    if (versoes !== undefined || antesDe !== undefined) {
      if (versoes !== '1' || (antesDe !== undefined && (typeof antesDe !== 'string' ||
          !/^[1-9]\d{0,9}$/.test(antesDe) || Number(antesDe) <= 1 || Number(antesDe) > 2147483647))) notFound();
      const registro = await lerHistoricoCasoReviewTest(ctx, loja, casoId, antesDe ? { antesDe: Number(antesDe) } : {});
      if (!registro?.versoes) notFound();
      return <VersoesDoRascunho registro={registro} pagina={registro.versoes} base={base} lojaId={loja} depois={depois} anteriores={antesDe !== undefined} />;
    }
    const registro = await lerHistoricoCasoReviewTest(ctx, loja, casoId);
    if (!registro) notFound();
    const envioDeTeste = registro.origem === 'IFOOD_TEST' && await envioReviewLiberado(ctx, loja);
    return <CasoRegistrado registro={registro} base={base} lojaId={loja} depois={depois} envioDeTeste={envioDeTeste} />;
  }
  const alvo = alvoDaBusca(busca);
  if (!alvo) notFound();
  const painel = await lerCasoReviewTest(ctx, alvo);
  if (!painel) notFound();
  const { caso, politica, avaliacao } = painel;
  const podeEditar = ctx.podeEscrever && !ctx.bloqueio;
  const operacoes = caso && painel.origem === 'IFOOD_TEST' && 'recibo' in alvo ? await lerOperacoesReviewTest(ctx, alvo) : null;
  const envioDeTeste = !!operacoes && !operacoes.leituraAvulsa;
  const selecao = new URLSearchParams({ loja: alvo.lojaId });
  const retorno = new URLSearchParams(selecao);
  if ('recibo' in alvo) {
    retorno.set('recibo', alvo.recibo);
    retorno.set('pagina', String(Math.ceil(alvo.item / TAMANHO_PAGINA_CAIXA_REVIEW)));
  }
  const hrefRetorno = `${central}?${retorno}`;
  return <div className="space-y-5">
    <Voltar href={hrefRetorno + ('recibo' in alvo ? '#avaliacoes-individuais' : '')}>Voltar às avaliações da loja</Voltar>
    <PageHeader icone="crm-clube" cor={COR.clientes} titulo="Voz do Cliente" subtitulo={`CRM Clube · ${painel.lojaNome}`}
      acao={<LinkPoliticaAvaliacoes />} />
    <Painel titulo="Avaliação de origem" acessorio={<Selo>{painel.origem === 'DEMONSTRACAO' ? 'Demonstração · avaliação fictícia' : 'iFood · avaliação TEST'}</Selo>}>
      {'exemplo' in alvo && <nav aria-label="Avaliações fictícias" className="mb-3 flex gap-4">
        {([1, 2] as const).map(numero => <Link key={numero} href={`${base}?${selecao}&exemplo=${numero}`}
          className={LINK_DE_TEXTO} aria-current={alvo.exemplo === numero ? 'page' : undefined} prefetch={false}>
          Exemplo {numero === 1 ? 'A' : 'B'}
        </Link>)}
      </nav>}
      <DadosDaAvaliacao item={avaliacao} mostrarVersao envioDeTeste={envioDeTeste} />
    </Painel>
    <Painel titulo="Caso de acompanhamento" acessorio={caso && <Selo tom="ok">Aberto</Selo>}>
      {caso ? <div className="space-y-2 text-sm">
        <p>Responsável pelo caso · {caso.responsavel}</p>
        <p className="text-suave">Aberto em <InstanteDaIntegracao valor={caso.criadoEm.toISOString()} /></p>
        <Link href={`${base}?${new URLSearchParams({ loja, caso: caso.id })}`} prefetch={false}
          className={LINK_DE_TEXTO}>Ver caso no histórico</Link>
      </div> : <>
        <p className="text-sm">Esta avaliação ainda não tem caso de acompanhamento.</p>
        {podeEditar && politica && <FormAbrirCaso slug={ctx.parceiro.slug} alvo={alvo} />}
      </>}
      {!politica && <p className="mt-2 text-sm text-suave">A abertura e a edição aguardam uma política editorial para esta loja ou parceiro.</p>}
    </Painel>
    {caso && <Painel titulo="Revisão da resposta" acessorio={<Selo tom={caso.rascunho.fatosAtuais && caso.rascunho.estado === 'APROVADA' ? 'ok' : 'neutro'}>
      {!caso.rascunho.fatosAtuais ? 'Nova revisão necessária' : caso.rascunho.estado === 'APROVADA' ? 'Revisão interna aprovada' : 'Rascunho'}
    </Selo>}>
      <div className="space-y-1 text-sm">
        <p>Versão {caso.rascunho.revisao} · Edição por {caso.rascunho.editadoPor}</p>
        {caso.rascunho.revisadoPor && <p>{caso.rascunho.fatosAtuais ? 'Revisão por' : 'Revisão dos dados anteriores por'} {caso.rascunho.revisadoPor}</p>}
        {!caso.rascunho.fatosAtuais && <p>A avaliação mudou desde a edição desta versão. Confira os dados de origem e salve uma nova versão antes de aprovar.</p>}
        <p className="text-suave">{envioDeTeste ? 'Aprovar não envia. O envio ao iFood TEST é outro passo, no fim desta página.' : 'A revisão fica registrada apenas no ERP.'}</p>
        <PoliticaEditorial titulo="Política aplicada a este rascunho" politica={caso.rascunho.politica} />
        {podeEditar && politica && <PoliticaEditorial titulo="Política vigente para novas versões" politica={politica} />}
      </div>
      {podeEditar && politica
        ? <FormRevisarCaso key={`${caso.id}-${caso.rascunho.revisao}-${caso.rascunho.estado}`} slug={ctx.parceiro.slug} alvo={alvo}
            rascunho={caso.rascunho} limite={politica.limiteEditorial} envioDeTeste={envioDeTeste} />
        : <p className="mt-3 whitespace-pre-wrap text-sm">{caso.rascunho.texto}</p>}
    </Painel>}
    {operacoes && <OperacoesNoIfood painel={operacoes} slug={ctx.parceiro.slug} alvo={alvo} loja={painel.lojaNome} podeEditar={podeEditar} />}
  </div>;
}
