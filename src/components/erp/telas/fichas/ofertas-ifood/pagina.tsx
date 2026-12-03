import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { lerConferenciaOfertaPedido } from '@/lib/erp/conferencia-oferta-pedido';
import { ErroDeRelatorio } from '@/lib/erp/tenant';
import { pode, visaoDaRequisicao } from '@/lib/erp/contexto';
import { lerOfertaFicha, listarLojasOfertasFicha, listarOfertasFicha, type DetalheOfertaFicha, type ResumoOfertaFicha } from '@/lib/erp/ofertas-catalog-fichas';
import { COR } from '@/lib/erp/modulos';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Aviso, Painel } from '@/components/erp/ui/superficies';
import type { RespostaDeAcao } from '@/components/erp/ui/botoes';
import { EditorDeVinculo } from './editor';
import { ConferenciaComPedido } from './conferencia-pedido';
import type { RevisaoDaEscolha } from './executar';

export type FiltrosOfertas = { loja?: string | string[]; oferta?: string | string[]; pedido?: string | string[] };
type Salvar = (revisao: RevisaoDaEscolha, produtoId: string | null) => Promise<RespostaDeAcao>;
const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

function nomeDaOferta(o: ResumoOfertaFicha) {
  if (o.nome?.trim()) return o.nome.trim();
  if (o.nomeProdutoPrincipalIfood) return `Produto principal no iFood · ${o.nomeProdutoPrincipalIfood}`;
  return `Item final ${o.itemId.slice(-8)}`;
}

function ficha(base: string, produto: NonNullable<ResumoOfertaFicha['produtoVinculado']>) {
  return <Link className={LINK_DE_TEXTO} href={`${base}/${encodeURIComponent(produto.fichaId)}`}>{produto.nome} · {produto.fichaNome}</Link>;
}

async function painelDaConferencia(ctx: ContextoDoParceiro, rota: string, lojaId: string, ofertaId: string, pedidoId?: string) {
  try {
    const leitura = await lerConferenciaOfertaPedido(ctx.cliente, ctx.alcance, lojaId, ofertaId, pedidoId);
    if (leitura) return <ConferenciaComPedido leitura={leitura} rota={rota} lojaId={lojaId} ofertaId={ofertaId} />;
    if (pedidoId) notFound();
    return null;
  } catch (e) {
    if (!(e instanceof ErroDeRelatorio)) throw e;
    const busca = new URLSearchParams({ loja: lojaId, oferta: ofertaId });
    if (pedidoId) busca.set('pedido', pedidoId);
    return <Aviso titulo="Não foi possível consultar os pedidos agora.">
      <a className={LINK_DE_TEXTO} href={`${rota}?${busca}`}>Tentar a conferência novamente</a>
    </Aviso>;
  }
}

function Detalhe({ oferta, base, editar, salvar, conferencia, releitura }: {
  oferta: DetalheOfertaFicha; base: string; editar: boolean; salvar: (produto: string | null) => Promise<RespostaDeAcao>;
  conferencia: ReactNode; releitura?: ReactNode;
}) {
  const atual = oferta.produtoVinculado;
  return <>
    <Painel titulo={nomeDaOferta(oferta)} subtitulo={`${oferta.origem} · ${oferta.contexto} · TEST`}>
      <div className="space-y-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-suave">SKU no iFood</dt><dd className="break-all">{oferta.codigoExterno || 'Sem SKU informado'}</dd></div>
          <div><dt className="text-suave">Item e contexto do item</dt><dd>Finais {oferta.itemId.slice(-8)} · {oferta.itemContextoId.slice(-8)}</dd></div>
          <div><dt className="text-suave">Catálogo e categoria</dt><dd>Finais {oferta.catalogoId.slice(-8)} · {oferta.categoriaId.slice(-8)}</dd></div>
          <div><dt className="text-suave">Última leitura · horário de Brasília</dt><dd>{data.format(oferta.observadoEm)} · revisão {oferta.revisaoOferta}</dd></div>
          <div><dt className="text-suave">Oferta no catálogo</dt><dd>{oferta.atual ? 'Atual' : 'Histórica · substituída no catálogo'}</dd></div>
          <div><dt className="text-suave">Venda na última leitura</dt><dd>{oferta.vendavelNaLeitura ? 'Confirmada' : 'Venda não confirmada'}</dd></div>
          <div><dt className="text-suave">Produto vinculado</dt><dd>{atual ? ficha(base, atual) : 'Sem vínculo'}</dd></div>
        </dl>
        {oferta.atual && !oferta.vendavelNaLeitura && <p className="text-sm">Para escolher um produto, a leitura do iFood precisa confirmar a venda desta oferta.</p>}
        {oferta.vendavel && atual && !oferta.produtos.some(p => p.id === atual.id) && <p className="text-sm">
          O produto vinculado deixou de ser elegível para esta oferta. Revise o vínculo.
        </p>}
        {oferta.vendavel && !oferta.produtos.length && <p className="text-sm">Nenhum produto interno com ficha de prato e canal elegíveis para esta oferta.</p>}
        {editar && <EditorDeVinculo key={oferta.id}
          oferta={nomeDaOferta(oferta)} produtos={oferta.vendavel ? oferta.produtos : []}
          atual={atual ? `${atual.nome} · ${atual.fichaNome}` : null} salvar={salvar} />}
      </div>
    </Painel>
    {releitura}
    {conferencia}
    <Painel titulo="Histórico do vínculo">
      {oferta.historico.length ? <ol className="divide-y divide-linha text-sm">
        {oferta.historico.map((h, i) => <li className="space-y-1 py-2" key={i}>
          <p>{h.produtoAntes ?? 'Sem vínculo'} → {h.produtoDepois ?? 'Sem vínculo'}</p>
          <p className="text-suave">{data.format(h.ocorridoEm)} · {h.autorNome}</p>
        </li>)}
      </ol> : <p className="text-sm">Nenhuma alteração de vínculo registrada.</p>}
    </Painel>
  </>;
}

export async function PaginaOfertasIfood({ ctx, filtros, base, salvar, renderReleitura }: {
  ctx: ContextoDoParceiro; filtros: FiltrosOfertas; base: string; salvar: Salvar;
  renderReleitura?: (oferta: DetalheOfertaFicha) => ReactNode;
}) {
  if (Array.isArray(filtros.loja) || Array.isArray(filtros.oferta) || Array.isArray(filtros.pedido) || !ctx.parceiro.homologacaoDeIntegracao) notFound();
  if (filtros.pedido !== undefined && (!filtros.oferta || !filtros.pedido)) notFound();
  const [lojas, { visao }] = await Promise.all([listarLojasOfertasFicha(ctx.cliente, ctx.alcance), visaoDaRequisicao(ctx)]);
  if (!lojas.length) notFound();
  const loja = filtros.loja !== undefined ? lojas.find(l => l.id === filtros.loja)
    : (visao.tipo === 'loja' ? lojas.find(l => l.id === visao.lojaId) : undefined) ?? (lojas.length === 1 ? lojas[0] : undefined);
  if ((filtros.loja !== undefined && !loja) || (filtros.oferta !== undefined && (!loja || !filtros.oferta))) notFound();
  const rota = `${base}/ofertas-ifood`;
  const urlLoja = loja ? `${rota}?${new URLSearchParams({ loja: loja.id })}` : rota;
  const detalhe = loja && filtros.oferta ? await lerOfertaFicha(ctx.cliente, ctx.alcance, loja.id, filtros.oferta) : null;
  if (filtros.oferta !== undefined && !detalhe) notFound();
  const conferencia = loja && detalhe ? await painelDaConferencia(ctx, rota, loja.id, detalhe.id, filtros.pedido) : null;
  const ofertas = loja && !detalhe ? await listarOfertasFicha(ctx.cliente, ctx.alcance, loja.id) : [];
  return <div className="space-y-5">
    <Voltar href={detalhe ? urlLoja : base}>{detalhe ? 'Voltar às ofertas da loja' : 'Voltar para fichas técnicas'}</Voltar>
    <PageHeader icone="fichas" cor={COR.fichas} titulo="Ofertas do iFood"
      subtitulo={`${ctx.parceiro.nome}${loja ? ` · ${loja.nome}` : ''} · Catálogo TEST`} />
    {!detalhe && lojas.length > 1 && <form method="get" action={rota} className="flex flex-wrap items-end gap-3">
      <Campo rotulo="Loja" id="loja-ofertas"><select className={CAMPO} id="loja-ofertas" name="loja" required defaultValue={loja?.id ?? ''}>
        <option value="">Escolha a loja</option>{lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
      </select></Campo>
      <button type="submit" className={classeDeBotao('secundario')}>Ver ofertas</button>
    </form>}
    {loja && (detalhe ? <Detalhe oferta={detalhe} base={base} conferencia={conferencia} editar={ctx.podeEscrever && pode(ctx.alcance, 'fichas.editar', { lojaId: loja.id })}
      releitura={renderReleitura?.(detalhe)}
      salvar={salvar.bind(null, { lojaId: loja.id, ofertaId: detalhe.id, revisaoOferta: detalhe.revisaoOferta, revisaoVinculo: detalhe.revisaoVinculo })} />
      : ofertas.length ? <Painel titulo="Ofertas observadas">
        <ul className="divide-y divide-linha">{ofertas.map(o => <li key={o.id}>
          <Link className="block space-y-1 rounded-campo px-1 py-3 hover:bg-preenchimento"
            href={`${rota}?${new URLSearchParams({ loja: loja.id, oferta: o.id })}`}>
            <span className="block break-words font-semibold">{nomeDaOferta(o)}</span>
            <span className="block break-words text-sm">{o.origem} · {o.contexto} · {o.codigoExterno ? `SKU ${o.codigoExterno}` : 'Sem SKU informado'} · Contexto final {o.itemContextoId.slice(-8)}</span>
            <span className="block text-sm text-suave">{o.atual ? 'Oferta atual' : 'Oferta histórica · substituída'} · {o.produtoVinculado ? `Vinculada a ${o.produtoVinculado.nome}` : 'Sem vínculo'} · {data.format(o.observadoEm)}</span>
          </Link>
        </li>)}</ul>
      </Painel> : <Aviso titulo="Nenhuma oferta observada nesta loja.">As ofertas aparecem após a leitura do catálogo TEST pelo worker.</Aviso>)}
  </div>;
}
