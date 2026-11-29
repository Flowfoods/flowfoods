import { exigirParceiroDaSessao, exigirPermissaoNaPagina } from '@/lib/erp/contexto';
import { PaginaOfertasIfood, type FiltrosOfertas } from '@/components/erp/telas/fichas/ofertas-ifood/pagina';
import { salvarEscolha } from './actions';

export const dynamic = 'force-dynamic';

export default async function OfertasNoErp({ searchParams }: { searchParams: Promise<FiltrosOfertas> }) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  return <PaginaOfertasIfood ctx={ctx} base="/erp/fichas" filtros={await searchParams} salvar={salvarEscolha} />;
}
