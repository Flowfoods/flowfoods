import { createHash } from 'node:crypto';
import type { CotacaoShippingTest } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';

// Exemplo público de pedido TEST do Developer. O formulário não recebe endereço ou coordenadas de clientes.
// https://developer.ifood.com.br/en-US/docs/food/guides/modules/logistics/order-structure
export const PONTO_SHIPPING_TEST = Object.freeze({
  id: 'bujari-v1', nome: 'Ramal Bujari · Bujari/AC', latitude: -9.822384, longitude: -67.948589,
});

type Origem = Pick<CotacaoShippingTest, 'conexaoId' | 'lojaId' | 'appId' | 'moduloId' | 'merchantId' | 'marcaId'>;

const campos = {
  situacao: true, solicitadoEm: true, limiteEm: true, concluidoEm: true, motivo: true, http: true,
  criadaEm: true, expiraEm: true, distanciaMetros: true, minSegundos: true, maxSegundos: true, liquidoCentavos: true,
} as const;

function permitido(ctx: ContextoDoParceiro, lojaId: string) {
  return typeof lojaId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(lojaId) &&
    ctx.alcance.nivel === 'FLOWFOODS' && ctx.parceiro.id === ctx.cliente.parceiroId &&
    ctx.parceiro.homologacaoDeIntegracao && ctx.parceiro.status === 'ATIVO' && !!ctx.sessao.userId &&
    pode(ctx.alcance, 'integracao.ver', { lojaId });
}

async function origemAtual(tx: ClienteDoParceiro, loja: string, operador: string, bloquear: boolean) {
  const origens = await tx.sql<Origem>`SELECT * FROM erp_origens_cotacao_shipping_test(${loja},${operador},${bloquear})`;
  return origens.length === 1 ? origens[0] : null;
}

function versao(ctx: ContextoDoParceiro, o: Origem, ultimo: string | null) {
  return createHash('sha256').update(JSON.stringify([PONTO_SHIPPING_TEST.id, ctx.cliente.parceiroId, ctx.sessao.userId,
    o.lojaId, o.conexaoId, o.appId, o.moduloId, o.marcaId, o.merchantId, ultimo])).digest('hex');
}

export async function encerrarCotacoesVencidas(tx: ClienteDoParceiro) {
  await tx.sql`UPDATE "CotacaoShippingTest" SET situacao='BLOQUEADA', motivo='prazo-vencido',
    "concluidoEm"=clock_timestamp(),posse=NULL WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE'
    AND "limiteEm" <= clock_timestamp() - CASE WHEN posse IS NULL THEN interval '0' ELSE interval '25 seconds' END RETURNING id`;
}

export async function lerCotacaoShippingTest(ctx: ContextoDoParceiro, lojaId: string) {
  if (!permitido(ctx, lojaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const origem = await origemAtual(tx, lojaId, ctx.sessao.userId, false);
    if (!origem) return null;
    const linha = await tx.cotacaoShippingTest.findFirst({
      where: { appId: origem.appId, merchantId: origem.merchantId, ponto: PONTO_SHIPPING_TEST.id },
      select: { ...campos, id: true, lojaId: true, conexaoId: true, moduloId: true, marcaId: true, usuarioId: true },
    });
    if (linha && (linha.lojaId !== lojaId || linha.usuarioId !== ctx.sessao.userId || linha.conexaoId !== origem.conexaoId ||
      linha.moduloId !== origem.moduloId || linha.marcaId !== origem.marcaId)) return null;
    // O comprovante não envia identificadores de autorização, nem o quoteId, ao cliente.
    const recibo = linha && {
      prazoEsgotado: linha.situacao === 'PENDENTE' && Date.now() >= linha.limiteEm.getTime() + 25_000,
      situacao: linha.situacao, solicitadoEm: linha.solicitadoEm, limiteEm: linha.limiteEm, concluidoEm: linha.concluidoEm,
      motivo: linha.motivo, http: linha.http, criadaEm: linha.criadaEm, expiraEm: linha.expiraEm,
      distanciaMetros: linha.distanciaMetros, minSegundos: linha.minSegundos,
      maxSegundos: linha.maxSegundos, liquidoCentavos: linha.liquidoCentavos,
    };
    return { merchantFinal: origem.merchantId.slice(-4), anterior: versao(ctx, origem, linha?.id ?? null), recibo };
  }, { repetivel: true, relatorio: {} });
}

/** A autorização é a própria solicitação. Um único GET de cotação por aplicativo, loja e ponto neste piloto. */
export async function solicitarCotacaoShippingTest(ctx: ContextoDoParceiro, lojaId: string, anterior: string | null, ponto: string) {
  const recusa = { ok: false, mensagem: 'Cotação indisponível. Atualize a tela e confira a loja e o último recibo.' };
  if (!permitido(ctx, lojaId) || ctx.bloqueio || !ctx.podeEscrever || ctx.cliente.somenteLeitura ||
      ponto !== PONTO_SHIPPING_TEST.id || !anterior) return recusa;
  try {
    return await ctx.cliente.transacao(async tx => {
      const origem = await origemAtual(tx, lojaId, ctx.sessao.userId, true);
      if (!origem || anterior !== versao(ctx, origem, null)) return recusa;
      // A restrição de unicidade também protege contra cliques simultâneos e reenvio de formulários antigos.
      await tx.cotacaoShippingTest.create({ data: {
        ...origem, parceiroId: tx.parceiroId, usuarioId: ctx.sessao.userId, ponto,
      } });
      return { ok: true, mensagem: 'Cotação de teste solicitada. Aguarde o recibo da consulta.' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || ehErroDeUnicidade(erro) || erro instanceof ErroDeTenant) return recusa;
    throw erro;
  }
}
