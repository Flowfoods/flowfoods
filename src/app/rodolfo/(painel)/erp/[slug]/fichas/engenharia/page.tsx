import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { EntradaCardapio } from '@/components/erp/telas/fichas/entrada-cardapio';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio(props: { params: Promise<{ slug: string }> }) {
  const ctx = await exigirParceiro((await props.params).slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'integracao.ver');
  exigirPermissao(ctx, 'precos.ver');
  return <EntradaCardapio tela="engenharia" base={`/rodolfo/erp/${ctx.parceiro.slug}`} parceiro={ctx.parceiro.nome} />;
}
