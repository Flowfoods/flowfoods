import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { InstanteDaIntegracao } from '@/components/erp/telas/integracoes/data-da-situacao';
import { DadosDaAvaliacao } from '@/components/erp/telas/integracoes/dados-avaliacao';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { COR } from '@/lib/erp/modulos';
import { lerCasoReviewTest, type AlvoCasoReview, type PainelCasoReview } from '@/lib/integracoes/core/caso-review-test';
import { TAMANHO_PAGINA_CAIXA_REVIEW } from '@/lib/integracoes/core/caixa-review-campos';
import { FormAbrirCaso, FormRevisarCaso } from './editorial';

export const dynamic = 'force-dynamic';
type Busca = Partial<Record<'loja' | 'recibo' | 'item' | 'exemplo', string | string[]>>;

function PoliticaEditorial({ titulo, politica }: { titulo: string; politica: NonNullable<PainelCasoReview['politica']> }) {
  return <details className="mt-2">
    <summary className="cursor-pointer py-2 font-medium">{titulo} · política {politica.numero}</summary>
    <dl className="space-y-1 text-suave">
      <div><dt className="inline font-medium">Tom · </dt><dd className="inline">{politica.tom}</dd></div>
      <div><dt className="inline font-medium">Assinatura · </dt><dd className="inline">{politica.assinatura || 'Sem assinatura'}</dd></div>
      <div><dt className="inline font-medium">Limite para aprovação · </dt><dd className="inline">{politica.limiteEditorial} caracteres</dd></div>
      {politica.restricoes.length > 0 && <div><dt className="font-medium">Restrições editoriais</dt>
        <dd><ul className="list-inside list-disc">{politica.restricoes.map((restricao, i) => <li key={i}>{restricao}</li>)}</ul></dd></div>}
    </dl>
  </details>;
}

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
  const alvo = alvoDaBusca(await props.searchParams);
  if (!alvo || !ctx.parceiro.homologacaoDeIntegracao) notFound();
  exigirPermissao(ctx, 'integracao.ver', { lojaId: alvo.lojaId });
  const painel = await lerCasoReviewTest(ctx, alvo);
  if (!painel) notFound();
  const { caso, politica, avaliacao } = painel;
  const podeEditar = ctx.podeEscrever && !ctx.bloqueio;
  const base = `/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/crm-clube/voz-do-cliente`;
  const selecao = new URLSearchParams({ loja: alvo.lojaId });
  const retorno = new URLSearchParams(selecao);
  if ('recibo' in alvo) {
    retorno.set('recibo', alvo.recibo);
    retorno.set('pagina', String(Math.ceil(alvo.item / TAMANHO_PAGINA_CAIXA_REVIEW)));
  }
  const hrefRetorno = `/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/review?${retorno}`;
  return <div className="space-y-5">
    <Voltar href={hrefRetorno + ('recibo' in alvo ? '#avaliacoes-individuais' : '')}>Voltar às avaliações da loja</Voltar>
    <PageHeader icone="crm-clube" cor={COR.clientes} titulo="Voz do Cliente" subtitulo={`CRM Clube · ${painel.lojaNome}`} />
    <Painel titulo="Avaliação de origem" acessorio={<Selo>{painel.origem === 'DEMONSTRACAO' ? 'Demonstração · avaliação fictícia' : 'iFood · avaliação TEST'}</Selo>}>
      {'exemplo' in alvo && <nav aria-label="Avaliações fictícias" className="mb-3 flex gap-4">
        {([1, 2] as const).map(numero => <Link key={numero} href={`${base}?${selecao}&exemplo=${numero}`}
          className={LINK_DE_TEXTO} aria-current={alvo.exemplo === numero ? 'page' : undefined} prefetch={false}>
          Exemplo {numero === 1 ? 'A' : 'B'}
        </Link>)}
      </nav>}
      <DadosDaAvaliacao item={avaliacao} mostrarVersao />
    </Painel>
    <Painel titulo="Caso de acompanhamento" acessorio={caso && <Selo tom="ok">Aberto</Selo>}>
      {caso ? <div className="space-y-2 text-sm">
        <p>Responsável pelo caso · {caso.responsavel}</p>
        <p className="text-suave">Aberto em <InstanteDaIntegracao valor={caso.criadoEm.toISOString()} /></p>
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
        <p className="text-suave">A resposta fica registrada no ERP. O envio ao iFood está desativado.</p>
        <PoliticaEditorial titulo="Política aplicada a este rascunho" politica={caso.rascunho.politica} />
        {podeEditar && politica && <PoliticaEditorial titulo="Política vigente para novas versões" politica={politica} />}
      </div>
      {podeEditar && politica
        ? <FormRevisarCaso key={`${caso.id}-${caso.rascunho.revisao}-${caso.rascunho.estado}`} slug={ctx.parceiro.slug} alvo={alvo}
            rascunho={caso.rascunho} limite={politica.limiteEditorial} />
        : <p className="mt-3 whitespace-pre-wrap text-sm">{caso.rascunho.texto}</p>}
    </Painel>}
  </div>;
}
