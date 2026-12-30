import { createHash } from 'node:crypto';
import type { ConsultaMerchantTest } from '@prisma/client';
import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { instante } from '../ifood/merchant-recibo-test';
import { resumirValidacoesStatusMerchant } from '../ifood/merchant-status';

type Origem = Pick<ConsultaMerchantTest, 'lojaId' | 'conexaoId' | 'moduloId' | 'appId' | 'merchantId' | 'marcaId'>;

const estados = z.enum(['OK', 'WARNING', 'ERROR', 'CLOSED', 'UNAVAILABLE']);
const validacao = z.strictObject({ codigo: z.string(), estado: z.string() }).refine(({ codigo, estado }) => {
  const [segura] = resumirValidacoesStatusMerchant([{ code: codigo, state: estado }]);
  return segura.codigo === codigo && segura.estado === estado;
});
const canal = z.strictObject({
  operacao: z.enum(['DELIVERY', 'TAKEOUT', 'INDOOR', 'DINE_IN', 'OUTRA']),
  canal: z.enum(['ifood-app', 'MARKETPLACE', 'OUTRO']),
  disponivel: z.boolean(), estado: estados, coerente: z.literal(true), validacoes: z.array(validacao),
});
const turno = z.strictObject({
  diaDaSemana: z.enum(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']),
  inicioLocal: z.iso.time({ precision: 0 }), duracaoEmMinutos: z.int().positive(), habilitado: z.boolean().nullable(),
});
const resumo = z.strictObject({
  estado: z.literal('CONFERIDA'), quantidadeOperacoes: z.int().positive(), inicio: instante, fim: instante,
  canais: z.array(canal).min(1), pausas: z.array(z.strictObject({ inicio: instante, fim: instante })),
  grade: z.strictObject({ turnos: z.array(turno), restauravel: z.boolean() }),
});
const chamada = z.strictObject({
  etapa: z.enum(['LISTA','DETALHE','STATUS','PAUSAS','HORARIOS']), http: z.int().min(100).max(599).nullable(), em: instante,
});
const resultado = z.strictObject({ chamadas: z.array(chamada).min(1).max(14), painel: resumo.nullable() });

// Apenas o resumo validado atravessa as fronteiras worker → banco e banco → tela.
export function resultadoMerchantTest(situacao: string, bruto: unknown) {
  const r = resultado.safeParse(bruto);
  if (!r.success) return null;
  const { painel, chamadas } = r.data;
  if (chamadas.some((c, i) => i > 0 && Date.parse(c.em) <= Date.parse(chamadas[i - 1].em))) return null;
  if (situacao === 'INCONCLUSIVA' && !painel) return r.data;
  if (situacao !== 'CONFERIDA' || !painel || chamadas.some(c => c.http !== 200)) return null;
  const etapas = chamadas.map(c => c.etapa).join('/');
  if (!/^(LISTA\/){1,10}DETALHE\/STATUS\/PAUSAS\/HORARIOS$/.test(etapas)) return null;
  // A lista usada na prova é a última página pesquisada, onde a loja foi encontrada.
  if (painel.inicio !== chamadas.at(-5)?.em || painel.fim !== chamadas.at(-1)?.em ||
      painel.canais.filter(c => c.operacao === 'DELIVERY' && c.canal !== 'OUTRO').length !== 1 ||
      painel.canais.some(c => c.disponivel ? !['OK', 'WARNING'].includes(c.estado) : c.estado === 'OK') ||
      painel.pausas.some(p => Date.parse(p.fim) <= Date.parse(p.inicio))) return null;
  return r.data;
}

function permitido(ctx: ContextoDoParceiro, lojaId: string) {
  return typeof lojaId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(lojaId) &&
    ctx.alcance.nivel === 'FLOWFOODS' && ctx.parceiro.id === ctx.cliente.parceiroId &&
    ctx.parceiro.homologacaoDeIntegracao && ctx.parceiro.status === 'ATIVO' && !!ctx.sessao.userId &&
    pode(ctx.alcance, 'integracao.ver', { lojaId });
}

// Esta função SQL confere exatamente o vínculo MERCHANT TEST, inclusive papel ADMIN e liberação da Central.
async function resolver(tx: ClienteDoParceiro, lojaId: string, operador: string, bloquear: boolean) {
  const origens = await tx.sql<Origem>`SELECT * FROM erp_origens_cotacao_shipping_test(${lojaId},${operador},${bloquear})`;
  if (origens.length !== 1) return null;
  const o = origens[0];
  const ultima = await tx.consultaMerchantTest.findFirst({
    where: { appId: o.appId, merchantId: o.merchantId },
    orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }],
    select: { id: true, lojaId: true, marcaId: true, conexaoId: true, moduloId: true, usuarioId: true,
      solicitadoEm: true, limiteEm: true, concluidoEm: true, situacao: true, motivo: true, resultado: true },
  });
  const anterior = createHash('sha256').update(JSON.stringify(['merchant-test-v1', tx.parceiroId, operador,
    o.lojaId, o.marcaId, o.conexaoId, o.moduloId, o.appId, o.merchantId, ultima?.id, ultima?.situacao])).digest('hex');
  return { o, anterior, ultima };
}

export async function lerConsultaMerchantTest(ctx: ContextoDoParceiro, lojaId: string) {
  if (!permitido(ctx, lojaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const origem = await resolver(tx, lojaId, ctx.sessao.userId, false);
    if (!origem) return null;
    const { anterior, o, ultima: u } = origem;
    const selecao = { merchantFinal: o.merchantId.slice(-4), anterior };
    if (!u || u.lojaId !== lojaId || u.usuarioId !== ctx.sessao.userId || u.conexaoId !== o.conexaoId ||
        u.moduloId !== o.moduloId || u.marcaId !== o.marcaId) return { ...selecao, recibo: null };
    const { situacao, solicitadoEm, limiteEm, concluidoEm } = u;
    const leitura = resultadoMerchantTest(situacao, u.resultado);
    const invalido = (situacao === 'CONFERIDA' || situacao === 'INCONCLUSIVA') && !leitura;
    return { ...selecao, recibo: {
      situacao: invalido ? 'BLOQUEADA' : situacao, solicitadoEm, limiteEm, concluidoEm,
      prazoEsgotado: situacao === 'PENDENTE' && Date.now() >= limiteEm.getTime(),
      motivo: invalido ? 'recibo-invalido' : u.motivo, resultado: leitura,
    } };
  }, { repetivel: true, relatorio: {} });
}

export async function encerrarConsultasMerchantVencidas(tx: ClienteDoParceiro) {
  await tx.sql`UPDATE "ConsultaMerchantTest" SET situacao='BLOQUEADA', motivo='prazo-vencido',
    "concluidoEm"=clock_timestamp(), posse=NULL WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE'
    AND "limiteEm"<=clock_timestamp() RETURNING id`;
}

export async function solicitarConsultaMerchantTest(ctx: ContextoDoParceiro, lojaId: string, anterior: string | null) {
  const recusa = { ok: false, mensagem: 'Não foi possível iniciar a leitura. Atualize a tela e confira a loja e a última consulta.' };
  if (!permitido(ctx, lojaId) || ctx.bloqueio || !ctx.podeEscrever || ctx.cliente.somenteLeitura || !anterior) return recusa;
  try {
    return await ctx.cliente.transacao(async tx => {
      const origem = await resolver(tx, lojaId, ctx.sessao.userId, true);
      if (!origem || anterior !== origem.anterior || origem.ultima?.situacao === 'PENDENTE') return recusa;
      await tx.consultaMerchantTest.create({ data: {
        ...origem.o, parceiroId: tx.parceiroId, usuarioId: ctx.sessao.userId,
      } });
      return { ok: true, mensagem: 'Consulta solicitada. Atualize o andamento para ver o resultado.' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || ehErroDeUnicidade(erro) || erro instanceof ErroDeTenant) return recusa;
    throw erro;
  }
}
