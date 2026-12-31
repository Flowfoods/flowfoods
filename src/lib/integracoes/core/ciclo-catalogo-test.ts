import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ehErroDeUnicidade, checkVioladoDe, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { alvoCiclo } from '../ifood/ciclo-merchant-tipos';
import { planoCatalogTeste } from '../ifood/catalog-test-plano';
import { sequenciaOficial } from '../ifood/catalog-oficial-plano';
import { destinoCatalogTeste } from './gestao-catalog-test';
import { contextoElegivelParaReleituraTest, ofertaDaReleitura } from './releitura-oferta-catalog-test';
import { etapasVigentesCatalogTeste, ordemCatalogTeste } from './retomada-catalog-test';

type Ambiente = Readonly<Record<string, string | undefined>>;
export const resumoCiclo = (valor: unknown) => createHash('sha256').update(JSON.stringify(valor)).digest('hex');
const id = z.guid().toLowerCase();

// Os alvos são os dois produtos criados no primeiro roteiro, o principal do
// segundo e a opção Queijo do primeiro grupo. A oferta de referência não muda.
export async function origemCicloCatalogo(tx: ClienteDoParceiro, ofertaId: string, usuarioId: string, env: Ambiente, travar = false) {
  const o = await ofertaDaReleitura(tx, ofertaId);
  if (!o || !alvoCiclo(o.lojaId, o.merchantId) || !destinoCatalogTeste(env, tx.parceiroId, ofertaId, o, usuarioId)) return null;
  const vinculos = await tx.sql<{ moduloId:string; conexaoId:string; appId:string; merchantId:string; marcaId:string|null }>`
    SELECT * FROM erp_origens_cotacao_shipping_test(${o.lojaId},${usuarioId},${travar})`;
  const [origem] = vinculos;
  if (vinculos.length !== 1 || origem.conexaoId !== o.conexaoId || origem.appId !== o.appId ||
    origem.merchantId !== o.merchantId || origem.marcaId !== o.marcaId ||
    await tx.cicloMerchantTest.findFirst({ where: { merchantId: o.merchantId,
    situacao: { in: ['PENDENTE', 'RECUPERAR'] } }, select: { id: true } })) return null;
  const historico = await tx.gestaoCatalogTest.findMany({ where: { ofertaId }, orderBy: ordemCatalogTeste });
  if (historico.some(h => h.usuarioId !== usuarioId || h.conexaoId !== o.conexaoId || h.consultaSha256 !== o.consultaSha256)) return null;
  const anteriores = etapasVigentesCatalogTeste(historico.filter(h => h.etapa <= 8), o.merchantId);
  const { vigentes } = sequenciaOficial(historico.filter(h => h.etapa > 8));
  if (anteriores?.length !== 8 || vigentes.length !== 9 || vigentes.some(h => h.estado !== 'CONFIRMADO')) return null;
  const a = planoCatalogTeste(anteriores, true);
  if (!a.simples || !a.composto || !a.categoriaId) return null;
  const [principal, produto] = z.object({ ids: z.array(id).length(7) }).parse(vigentes[0].dados).ids;
  const oficial = z.object({ categoriaId: id }).parse(vigentes[0].recibo).categoriaId;
  const grupo = a.composto.grupos[0];
  const alvos = {
    itens: [
      { id: a.simples.id, produto: a.simples.produtoId, categoria: a.categoriaId },
      { id: a.composto.id, produto: a.composto.produtoId, categoria: a.categoriaId },
      { id: principal, produto, categoria: oficial },
    ],
    opcao: grupo.opcoes[0].id, produto: grupo.opcoes[0].produtoId, grupo: grupo.id,
    controle: grupo.opcoes[1].id, pai: a.composto.id, referencia: o.itemId, categoriaOrigem: o.categoriaId,
  };
  const ids = [...alvos.itens.flatMap(i => [i.id, i.produto]), alvos.opcao, alvos.produto,
    alvos.controle, alvos.grupo, o.itemId, o.merchantId];
  if (new Set(ids.map(i => id.parse(i))).size !== ids.length ||
    new Set([oficial, a.categoriaId, o.categoriaId]).size !== 3) return null;
  const plano = resumoCiclo(['ensaio-catalogo-v1', tx.parceiroId, usuarioId, ofertaId, origem.moduloId, o, alvos, historico.map(h => h.id)]);
  return { o, plano, alvos };
}
export type AlvosCiclo = NonNullable<Awaited<ReturnType<typeof origemCicloCatalogo>>>['alvos'];

export async function consultarCicloCatalogo(ctx: ContextoDoParceiro, ofertaId: string) {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const usuarioId = ctx.sessao.userId;
    const existente = await tx.cicloCatalogoTest.findFirst({ where: { ofertaId, usuarioId },
      select: { estado: true, solicitadoEm: true, concluidoEm: true, motivo: true, passos: true } });
    if (existente) return { anterior: existente, plano: null };
    const alvo = await origemCicloCatalogo(tx, ofertaId, usuarioId, process.env);
    return alvo ? { plano: alvo.plano, anterior: null } : null;
  }, { repetivel: true, relatorio: {} });
}

export async function solicitarCicloCatalogo(ctx: ContextoDoParceiro, ofertaId: string, plano: string) {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId) || !/^[a-f0-9]{64}$/.test(plano)) return false;
  return ctx.cliente.transacao(async tx => {
    const usuarioId = ctx.sessao.userId;
    await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${'gestao-catalog-test:' + tx.parceiroId + ':' + ofertaId},0))::text`;
    const atual = await origemCicloCatalogo(tx, ofertaId, usuarioId, process.env, true);
    if (!atual || atual.plano !== plano) return false;
    await tx.cicloCatalogoTest.create({ data: { parceiroId: tx.parceiroId, ofertaId, usuarioId, plano, merchantId: atual.o.merchantId } });
    return true;
  }).catch((e: unknown) => {
    if (ehErroDeUnicidade(e) || checkVioladoDe(e)) return false;
    throw e;
  });
}
