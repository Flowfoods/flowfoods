import type { EstadoReleituraStatusMerchantTest, Prisma } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { checkVioladoDe, ErroDeTenant } from '@/lib/erp/tenant';
import { resumirValidacoesStatusMerchant } from '../ifood/merchant-status';
import { contextoElegivelParaReleituraTest, ofertaDaReleitura } from './releitura-oferta-catalog-test';

export type ResumoReleituraStatusMerchantTest = {
  estado: EstadoReleituraStatusMerchantTest; solicitadoEm: Date; concluidoEm: Date | null; tentativas: number;
  disponivel: boolean | null; estadoCanal: string | null; quantidadeValidacoes: number | null; motivo: string | null;
  httpStatus: number | null; canalRecebido: string | null; validacoes: { codigo: string; estado: string }[];
};

const resumo = { estado: true, solicitadoEm: true, concluidoEm: true, tentativas: true, motivo: true, httpStatus: true,
  canalRecebido: true, disponivel: true, estadoCanal: true, quantidadeValidacoes: true, validacoes: true } as const;

function origemDaLoja({ lojaId, conexaoId, appId, merchantId, marcaId }: NonNullable<Awaited<ReturnType<typeof ofertaDaReleitura>>>) {
  return { lojaId, conexaoId, appId, merchantId, marcaId };
}

function lerValidacoes(valor: Prisma.JsonValue): ResumoReleituraStatusMerchantTest['validacoes'] {
  if (!Array.isArray(valor)) return [];
  const pares = valor.flatMap(v => v && typeof v === 'object' && !Array.isArray(v) && typeof v.codigo === 'string' && typeof v.estado === 'string'
    ? [{ code: v.codigo, state: v.estado }] : []);
  return resumirValidacoesStatusMerchant(pares);
}

export async function lerReleituraStatusMerchantTest(ctx: ContextoDoParceiro, ofertaId: string):
Promise<ResumoReleituraStatusMerchantTest | 'SEM_SOLICITACAO' | null> {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const oferta = await ofertaDaReleitura(tx, ofertaId);
    if (!oferta?.atual) return null;
    const registro = await tx.releituraStatusMerchantTest.findFirst({
      where: origemDaLoja(oferta), orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }], select: resumo,
    });
    return registro ? { ...registro, validacoes: lerValidacoes(registro.validacoes) } : 'SEM_SOLICITACAO';
  }, { repetivel: true, relatorio: {} });
}

type Pedido = { ok: true; estado: EstadoReleituraStatusMerchantTest } | { ok: false; mensagem: string };
const indisponivel: Pedido = { ok: false, mensagem: 'A consulta exige uma oferta atual e uma origem Merchant TEST autorizada.' };

export async function solicitarReleituraStatusMerchantTest(ctx: ContextoDoParceiro, ofertaId: string): Promise<Pedido> {
  if (!contextoElegivelParaReleituraTest(ctx, ofertaId)) return indisponivel;
  try {
    return await ctx.cliente.transacao(async tx => {
      const oferta = await ofertaDaReleitura(tx, ofertaId);
      if (!oferta?.atual) return indisponivel;
      const origem = origemDaLoja(oferta);
      // O status é da loja. Duas ofertas da mesma origem compartilham a solicitação em curso.
      const chave = JSON.stringify(['status-merchant-test', tx.parceiroId, origem.conexaoId, origem.appId]);
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${chave},0))::text`;
      const ativa = await tx.releituraStatusMerchantTest.findFirst({ where: {
        conexaoId: origem.conexaoId, appId: origem.appId, estado: { in: ['PENDENTE','EM_EXECUCAO'] },
      }, select: { estado: true, lojaId: true, merchantId: true, marcaId: true } });
      if (ativa) {
        if (ativa.lojaId !== origem.lojaId || ativa.merchantId !== origem.merchantId || ativa.marcaId !== origem.marcaId) return indisponivel;
        return { ok: true, estado: ativa.estado };
      }
      await tx.releituraStatusMerchantTest.create({ data: { ...origem, parceiroId: tx.parceiroId, ofertaId, usuarioId: ctx.sessao.userId } });
      return { ok: true, estado: 'PENDENTE' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || erro instanceof ErroDeTenant) return indisponivel;
    throw erro;
  }
}
