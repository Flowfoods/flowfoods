import type { EstadoReleituraCatalogTest as Estado } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { checkVioladoDe, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { mesmaOrigemOferta, origensDeOfertasFicha } from '../ifood/oferta-ficha';

export type EstadoReleituraCatalogTest = Estado;
export type ResumoReleituraCatalogTest = {
  estado: Estado; solicitadoEm: Date; concluidoEm: Date | null; tentativas: number; motivo: string | null;
};
const resumo = { estado: true, solicitadoEm: true, concluidoEm: true, tentativas: true, motivo: true } as const;

export function contextoElegivelParaReleituraTest(ctx: ContextoDoParceiro, ofertaId: string) {
  return ctx.alcance.nivel === 'FLOWFOODS' && ctx.parceiro.id === ctx.cliente.parceiroId &&
    ctx.parceiro.status === 'ATIVO' && ctx.parceiro.homologacaoDeIntegracao === true &&
    ctx.podeEscrever && !ctx.bloqueio && !ctx.cliente.somenteLeitura &&
    typeof ofertaId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(ofertaId) &&
    Boolean(ctx.sessao.userId.trim()) && ctx.sessao.userId.length <= 128;
}

export async function ofertaDaReleitura(tx: ClienteDoParceiro, ofertaId: string) {
  const oferta = await tx.ofertaCatalogFicha.findFirst({ where: { id: ofertaId, ambiente: 'TEST' },
    select: { atual: true, consultaSha256: true, lojaId: true, marcaId: true, conexaoId: true, appId: true,
      merchantId: true, catalogoId: true, itemId: true, itemContextoId: true, grupoId: true, categoriaId: true,
      produtoPrincipalIfoodId: true, codigoExterno: true, conteudoSha256: true } });
  if (!oferta) return null;
  const origens = await origensDeOfertasFicha(tx, oferta.lojaId);
  return origens.some(ativa => mesmaOrigemOferta(ativa, oferta)) ? oferta : null;
}

export async function lerReleituraOfertaCatalogTest(ctx: ContextoDoParceiro, ofertaId: string):
Promise<ResumoReleituraCatalogTest | 'SEM_SOLICITACAO' | null> {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const oferta = await ofertaDaReleitura(tx, ofertaId);
    if (!oferta) return null;
    const registro = await tx.releituraCatalogTest.findFirst({
      where: { ofertaId, consultaSha256: oferta.consultaSha256, conexaoId: oferta.conexaoId },
      orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], select: resumo,
    });
    return registro ?? (oferta.atual ? 'SEM_SOLICITACAO' : null);
  }, { repetivel: true, relatorio: {} });
}

type Pedido = { ok: true; estado: Estado } | { ok: false; mensagem: string };
const indisponivel: Pedido = { ok: false, mensagem: 'A releitura exige uma oferta atual e autorizada em uma loja de homologação.' };

export async function solicitarReleituraOfertaCatalogTest(ctx: ContextoDoParceiro, ofertaId: string): Promise<Pedido> {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId)) return indisponivel;
  try {
    return await ctx.cliente.transacao(async tx => {
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${'releitura-catalog:' + tx.parceiroId + ':' + ofertaId},0))::text`;
      const oferta = await ofertaDaReleitura(tx, ofertaId);
      if (!oferta?.atual) return indisponivel;
      const ativa = await tx.releituraCatalogTest.findFirst({ where: { ofertaId, estado: { in: ['PENDENTE','EM_EXECUCAO'] } },
        select: { estado: true, conexaoId: true, consultaSha256: true } });
      if (ativa) {
        if (ativa.conexaoId !== oferta.conexaoId || ativa.consultaSha256 !== oferta.consultaSha256) return indisponivel;
        return { ok: true, estado: ativa.estado };
      }
      await tx.releituraCatalogTest.create({ data: {
        parceiroId: tx.parceiroId, ofertaId, usuarioId: ctx.sessao.userId,
        consultaSha256: oferta.consultaSha256, conexaoId: oferta.conexaoId,
      } });
      return { ok: true, estado: 'PENDENTE' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || erro instanceof ErroDeTenant) return indisponivel;
    throw erro;
  }
}
