import { createHash } from 'node:crypto';
import { notFound } from 'next/navigation';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Aviso, Metrica } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { COR } from '@/lib/erp/modulos';
import { criterioProdutoFichaIfood } from '@/lib/erp/ofertas-catalog-fichas';
import { previaInventario } from '@/lib/erp/previa-inventario';
import { lerInventarioSalvo } from '@/lib/integracoes/core/inventario-salvo';
import { RevisaoCatalogo } from './revisao';

export const dynamic = 'force-dynamic';

const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

export default async function CatalogoNoNivel1(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ modulo?: string | string[] }>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  const { modulo } = await props.searchParams;
  const { parceiro, cliente } = ctx;
  if (ctx.alcance.nivel !== 'FLOWFOODS' || parceiro.status !== 'ATIVO' || parceiro.homologacaoDeIntegracao ||
      parceiro.id !== cliente.parceiroId || typeof modulo !== 'string' || !/^(?!--)[A-Za-z0-9_-]{1,128}$/.test(modulo)) notFound();
  exigirPermissao(ctx, 'integracao.ver');
  exigirPermissao(ctx, 'fichas.ver');
  const salvo = await lerInventarioSalvo(ctx, modulo);
  if (!salvo?.lojaId) notFound();
  exigirPermissao(ctx, 'integracao.ver', { lojaId: salvo.lojaId });
  exigirPermissao(ctx, 'fichas.ver', { lojaId: salvo.lojaId });

  const elegiveis = await cliente.produtoVenda.findMany({
    where: criterioProdutoFichaIfood(salvo.marcaId),
    select: { id: true, nome: true, marcaId: true, codigoExterno: true, fichaId: true, ficha: { select: { nome: true } } },
    orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  });
  const produtos = elegiveis.map(p => ({
    nome: p.nome, codigo: p.codigoExterno, ficha: p.ficha.nome, daMarca: p.marcaId !== null,
  }));
  const previa = previaInventario(salvo.dados);
  // Uma nova leitura ou mudança de candidatos invalida todas as escolhas locais por posição.
  const revisao = createHash('sha256').update(JSON.stringify([
    parceiro.id, modulo, salvo.observadoEm, salvo.marcaId, salvo.dados, elegiveis,
  ])).digest('hex');
  return <div className="space-y-6">
    <Voltar href={`/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}`}>Voltar para Integrações</Voltar>
    <PageHeader icone="canais" cor={COR.parceiros} titulo={`Catálogo iFood · ${salvo.vitrine || salvo.loja}`}
      subtitulo={`${parceiro.nome} · ${salvo.loja} · Leitura de ${data.format(salvo.observadoEm)} (horário de Brasília)`} />
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Metrica rotulo="Categorias" valor={previa.categorias.length} />
      <Metrica rotulo="Itens do iFood" valor={previa.itens.length} />
      <Metrica rotulo="Itens pendentes" valor={previa.pendentes} />
      <Metrica rotulo="Produtos com ficha elegível" valor={produtos.length} />
    </div>
    <Aviso titulo="Prévia de vínculos">
      Compare os itens com as fichas do ERP. {previa.pendentes > 0 && 'Itens pendentes não permitem escolher uma ficha. '}
      As escolhas ficam só nesta tela e se perdem ao recarregar.
      Nenhum vínculo é salvo e nada é enviado ao iFood.
    </Aviso>
    <RevisaoCatalogo key={revisao} previa={previa} produtos={produtos} />
  </div>;
}
