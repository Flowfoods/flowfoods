import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { PaginaOfertasIfood, type FiltrosOfertas } from '@/components/erp/telas/fichas/ofertas-ifood/pagina';
import { salvarEscolha } from './actions';
import { ReleituraDoCatalogo } from './releitura';
import { GestaoCatalogo } from './gestao';
import { DisponibilidadeDaLoja } from './disponibilidade';
import { JanelaDeRecepcao } from './janela-de-recepcao';

export const dynamic = 'force-dynamic';

export default async function OfertasNoBarney(props: {
  params: Promise<{ slug: string }>; searchParams: Promise<FiltrosOfertas>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  return <PaginaOfertasIfood ctx={ctx} base={`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas`}
    filtros={await props.searchParams} salvar={salvarEscolha.bind(null, slug)}
    renderReleitura={oferta => <>
      <ReleituraDoCatalogo ctx={ctx} ofertaId={oferta.id} atual={oferta.atual} />
      <GestaoCatalogo ctx={ctx} ofertaId={oferta.id} />
      <DisponibilidadeDaLoja ctx={ctx} ofertaId={oferta.id} />
      <JanelaDeRecepcao ctx={ctx} ofertaId={oferta.id} />
    </>} />;
}
