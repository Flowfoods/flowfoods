import type { Prisma } from '@prisma/client';
import { mesmaOrigemOferta, origensDeOfertasFicha, type OrigemDaOferta } from '@/lib/integracoes/ifood/oferta-ficha';
import { pode, type Alcance } from './permissoes';
import { checkVioladoDe, type ClienteDoParceiro } from './tenant';

export function criterioProdutoFichaIfood(marcaId: string | null): Prisma.ProdutoVendaWhereInput {
  return { OR: marcaId ? [{ marcaId }, { marcaId: null }] : [{ marcaId: null }], ativo: true,
    ficha: { ativa: true, tipo: 'PRATO' }, canais: { none: { canal: 'IFOOD', ativo: false } } };
}

export async function listarLojasOfertasFicha(cliente: ClienteDoParceiro, alcance: Alcance) {
  if (!pode(alcance, 'fichas.ver')) return [];
  const origens = await origensDeOfertasFicha(cliente);
  const lojas = new Map<string, { id: string; nome: string }>();
  for (const o of origens) if (pode(alcance, 'fichas.ver', { lojaId: o.lojaId })) lojas.set(o.lojaId, { id: o.lojaId, nome: o.lojaNome });
  return [...lojas.values()];
}

const produtoSelecionado = { id: true, nome: true, fichaId: true, ficha: { select: { nome: true } } } as const;
const selecionar = { id: true, lojaId: true, conexaoId: true, appId: true, marcaId: true, merchantId: true,
  nome: true, nomeProdutoPrincipalIfood: true, codigoExterno: true, catalogoId: true, grupoId: true, categoriaId: true, contexto: true, itemId: true, itemContextoId: true, consultaSha256: true,
  observadoEm: true, atual: true, vendavel: true, revisaoOferta: true, revisaoVinculo: true,
  produto: { select: produtoSelecionado } } as const;
type Linha = Prisma.OfertaCatalogFichaGetPayload<{ select: typeof selecionar }>;

function produtoResumido(p: NonNullable<Linha['produto']>) {
  return { id: p.id, nome: p.nome, fichaId: p.fichaId, fichaNome: p.ficha.nome };
}
function resumo(o: Linha, fonte: OrigemDaOferta) {
  return { id: o.id, nome: o.nome, nomeProdutoPrincipalIfood: o.nomeProdutoPrincipalIfood,
    codigoExterno: o.codigoExterno, origem: fonte.origem, catalogoId: o.catalogoId,
    categoriaId: o.categoriaId, contexto: o.contexto, itemId: o.itemId, itemContextoId: o.itemContextoId,
    observadoEm: o.observadoEm, atual: o.atual, vendavelNaLeitura: o.vendavel,
    vendavel: o.atual && o.vendavel, revisaoOferta: o.revisaoOferta, revisaoVinculo: o.revisaoVinculo,
    produtoVinculado: o.produto ? produtoResumido(o.produto) : null };
}
export type ResumoOfertaFicha = ReturnType<typeof resumo>;

export async function listarOfertasFicha(cliente: ClienteDoParceiro, alcance: Alcance, lojaId: string): Promise<ResumoOfertaFicha[]> {
  if (!pode(alcance, 'fichas.ver', { lojaId })) return [];
  return cliente.transacao(async tx => {
    const origens = await origensDeOfertasFicha(tx, lojaId);
    if (!origens.length) return [];
    const ofertas = await tx.ofertaCatalogFicha.findMany({ where: { lojaId, ambiente: 'TEST',
      OR: origens.map(o => ({ conexaoId: o.conexaoId, appId: o.appId, marcaId: o.marcaId, merchantId: o.merchantId })) },
      select: selecionar, orderBy: [{ atual: 'desc' }, { observadoEm: 'desc' }, { id: 'asc' }] });
    return ofertas.map(o => resumo(o, origens.find(f => mesmaOrigemOferta(f,o))!));
  }, { repetivel: true });
}

async function localizar(tx: ClienteDoParceiro, lojaId: string, ofertaId: string) {
  const oferta = await tx.ofertaCatalogFicha.findFirst({ where: { id: ofertaId, lojaId, ambiente: 'TEST' }, select: selecionar });
  if (!oferta) return null;
  const fonte = (await origensDeOfertasFicha(tx, lojaId)).find(o => mesmaOrigemOferta(o,oferta));
  return fonte ? { oferta, fonte } : null;
}
function nomeNoHistorico(dados: Prisma.JsonValue): string | null {
  if (dados && typeof dados === 'object' && !Array.isArray(dados) && typeof dados.produtoNome === 'string') return dados.produtoNome;
  return null;
}

export async function lerOfertaFicha(cliente: ClienteDoParceiro, alcance: Alcance, lojaId: string, ofertaId: string) {
  if (!pode(alcance, 'fichas.ver', { lojaId })) return null;
  return cliente.transacao(async tx => {
    const alvo = await localizar(tx,lojaId,ofertaId);
    if (!alvo) return null;
    const { oferta, fonte } = alvo;
    const base = resumo(oferta,fonte);
    const registros = await tx.historicoAlteracao.findMany({ where: { entidade: 'OfertaCatalogFicha', entidadeId: oferta.id },
      select: { autorNome: true, acao: true, ocorridoEm: true, antes: true, depois: true }, orderBy: [{ ocorridoEm: 'desc' }, { id: 'desc' }] });
    const elegiveis = base.vendavel ? await tx.produtoVenda.findMany({ where: criterioProdutoFichaIfood(oferta.marcaId),
      select: { ...produtoSelecionado, marcaId: true, codigoExterno: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] }) : [];
    return { ...base, produtos: elegiveis.map(p => ({ ...produtoResumido(p), daMarca: p.marcaId !== null,
      codigoCoincide: !!oferta.codigoExterno?.trim() && p.codigoExterno === oferta.codigoExterno })),
      historico: registros.map(r => ({ autorNome: r.autorNome, acao: r.acao, ocorridoEm: r.ocorridoEm,
        produtoAntes: nomeNoHistorico(r.antes), produtoDepois: nomeNoHistorico(r.depois) })) };
  }, { repetivel: true });
}
export type DetalheOfertaFicha = NonNullable<Awaited<ReturnType<typeof lerOfertaFicha>>>;

type Escolha = { lojaId: string; ofertaId: string; produtoId: string | null; revisaoOferta: number; revisaoVinculo: number };
type Situacao = 'vinculado'|'repetido'|'removido'|'conflito'|'indisponivel'|'produto-inelegivel';
export async function escolherProdutoOferta(cliente: ClienteDoParceiro, alcance: Alcance, escolha: Escolha,
  autor: { nome: string; usuarioId: string }): Promise<{ situacao: Situacao }> {
  const { lojaId, ofertaId, produtoId, revisaoOferta, revisaoVinculo } = escolha;
  if (!autor.nome.trim() || !autor.usuarioId.trim() || !lojaId || !ofertaId || cliente.somenteLeitura || !pode(alcance,'fichas.ver',{ lojaId }) ||
    !pode(alcance,'fichas.editar',{ lojaId })) return { situacao: 'indisponivel' };
  if (!Number.isSafeInteger(revisaoOferta) || revisaoOferta < 1 || !Number.isSafeInteger(revisaoVinculo) || revisaoVinculo < 0) return { situacao: 'conflito' };
  try {
    return await cliente.transacao(async tx => {
      await tx.sql`SELECT id FROM "OfertaCatalogFicha" WHERE "parceiroId"=${tx.parceiroId} AND "lojaId"=${lojaId} AND id=${ofertaId} FOR UPDATE`;
      const alvo = await localizar(tx,lojaId,ofertaId);
      if (!alvo) return { situacao: 'indisponivel' };
      const o = alvo.oferta;
      if (o.revisaoOferta !== revisaoOferta) return { situacao: 'conflito' };
      const mesmo = (o.produto?.id ?? null) === produtoId;
      if (o.revisaoVinculo !== revisaoVinculo && !(mesmo && o.revisaoVinculo === revisaoVinculo + 1)) return { situacao: 'conflito' };
      if (mesmo) return { situacao: 'repetido' };
      if (produtoId !== null && !(o.atual && o.vendavel)) return { situacao: 'indisponivel' };
      const produto = produtoId === null ? null : await tx.produtoVenda.findFirst({
        where: { ...criterioProdutoFichaIfood(o.marcaId), id: produtoId }, select: produtoSelecionado });
      if (produtoId !== null && !produto) return { situacao: 'produto-inelegivel' };
      const retrato = (p: Linha['produto']) => ({ produtoId: p?.id ?? null, produtoNome: p?.nome ?? null, fichaId: p?.fichaId ?? null, fichaNome: p?.ficha.nome ?? null });
      await tx.ofertaCatalogFicha.update({ where: { id: ofertaId },
        data: { produtoId: produto?.id ?? null, fichaId: produto?.fichaId ?? null, revisaoVinculo: { increment: 1 } } });
      await tx.historicoAlteracao.create({ data: { parceiroId: tx.parceiroId, entidade: 'OfertaCatalogFicha', entidadeId: o.id,
        acao: produto ? (o.produto ? 'SUBSTITUIU' : 'VINCULOU') : 'REMOVEU', autorNome: autor.nome,
        antes: retrato(o.produto), depois: { ...retrato(produto), autorUsuarioId: autor.usuarioId, revisaoVinculo: o.revisaoVinculo + 1, revisaoOferta: o.revisaoOferta,
          observadoEm: o.observadoEm.toISOString(), consultaSha256: o.consultaSha256,
          consulta: { ambiente: 'TEST', merchantId: o.merchantId, conexaoId: o.conexaoId, appId: o.appId, lojaId, marcaId: o.marcaId,
            catalogoId: o.catalogoId, grupoId: o.grupoId, contexto: o.contexto, itemId: o.itemId, itemContextoId: o.itemContextoId } } } });
      return { situacao: produto ? 'vinculado' : 'removido' };
    });
  } catch (e) {
    if (checkVioladoDe(e)) return { situacao: e instanceof Error && e.message.includes('catalog_produto_inelegivel') ? 'produto-inelegivel' : 'indisponivel' };
    throw e;
  }
}
