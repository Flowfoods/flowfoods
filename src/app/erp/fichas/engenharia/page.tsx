import { redirect } from 'next/navigation';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina } from '@/lib/erp/contexto';
import { EntradaCardapio } from '@/components/erp/telas/fichas/entrada-cardapio';

export const dynamic = 'force-dynamic';

export default async function PaginaCardapio() {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  exigirPermissaoNaPagina(ctx, 'integracao.ver');
  exigirPermissaoNaPagina(ctx, 'precos.ver');
  if (!await moduloLiberado(ctx.cliente, 'integracao')) redirect('/erp?sem-modulo=integracao');
  return <EntradaCardapio tela="engenharia" base="/erp" parceiro={ctx.parceiro.nome} />;
}
