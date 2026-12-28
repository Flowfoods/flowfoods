import { notFound } from 'next/navigation';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Aviso, Metrica } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { COR } from '@/lib/erp/modulos';
import { carregarRevisao } from '@/lib/erp/vinculos-inventario';
import { salvarVinculo } from './acoes';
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
  const leitura = await carregarRevisao(ctx, modulo);
  if (!leitura?.salvo.lojaId) notFound();
  const { salvo, previa, produtos, estados, revisao, editavel } = leitura;
  exigirPermissao(ctx, 'integracao.ver', { lojaId: salvo.lojaId });
  exigirPermissao(ctx, 'fichas.ver', { lojaId: salvo.lojaId });

  return <div className="space-y-6">
    <Voltar href={`/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}`}>Voltar para Integrações</Voltar>
    <PageHeader icone="canais" cor={COR.parceiros} titulo={`Catálogo iFood · ${salvo.vitrine || salvo.loja}`}
      subtitulo={`${parceiro.nome} · ${salvo.loja} · Leitura de ${data.format(salvo.observadoEm)} (horário de Brasília)`} />
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Metrica rotulo="Categorias" valor={previa.categorias.length} />
      <Metrica rotulo="Itens do iFood" valor={previa.itens.length} />
      <Metrica rotulo="Itens bloqueados" valor={previa.pendentes} />
      <Metrica rotulo="Produtos com ficha elegível" valor={produtos.length} />
    </div>
    <Aviso titulo={editavel ? 'Vínculos com fichas do ERP' : 'Consulta de vínculos'}>
      {editavel
        ? 'Confirme uma oferta por vez. Você pode desfazer cada vínculo e consultar o histórico.'
        : 'Seu acesso permite consultar as fichas e o histórico dos vínculos.'}
      {' '}Nada é enviado ao iFood.
      {previa.pendentes > 0 && ' Itens bloqueados não permitem escolher uma ficha.'}
    </Aviso>
    <RevisaoCatalogo key={revisao} previa={previa} produtos={produtos} estados={estados}
      revisao={revisao} editavel={editavel} salvarAction={salvarVinculo.bind(null, slug, modulo)} />
  </div>;
}
