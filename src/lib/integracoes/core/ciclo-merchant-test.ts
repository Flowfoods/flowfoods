import { createHash, randomUUID } from 'node:crypto';
import type { CicloMerchantTest } from '@prisma/client';
import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { checkVioladoDe, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { alvoCiclo, diaCiclo, passosCiclo, pedidoCiclo, type DesfechoCiclo, type PassoCiclo } from '../ifood/ciclo-merchant-tipos';
import { resumirGradeMerchantTest } from '../ifood/merchant-grade-test';

type Origem = Pick<CicloMerchantTest, 'lojaId' | 'conexaoId' | 'moduloId' | 'appId' | 'merchantId' | 'marcaId'>;
export type TarefaCiclo = Origem & Pick<CicloMerchantTest, 'id' | 'parceiroId' | 'limiteEm' | 'acao' | 'dia' | 'conflito'>
  & { posse: string; backup: unknown; historicoGrade: unknown };
const motivoValido = /^[a-z0-9-]{1,64}$/;

function permitido(ctx: ContextoDoParceiro, lojaId: string) {
  return typeof lojaId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(lojaId) &&
    ctx.alcance.nivel === 'FLOWFOODS' && ctx.parceiro.id === ctx.cliente.parceiroId &&
    ctx.parceiro.homologacaoDeIntegracao && ctx.parceiro.status === 'ATIVO' && !!ctx.sessao.userId &&
    pode(ctx.alcance, 'integracao.ver', { lojaId });
}

function mesmaOrigem(a: Origem, b: Origem) {
  return a.lojaId === b.lojaId && a.conexaoId === b.conexaoId && a.moduloId === b.moduloId &&
    a.appId === b.appId && a.merchantId === b.merchantId && a.marcaId === b.marcaId;
}

// A origem desta função SQL é o módulo MERCHANT, restrito a ADMIN e ao parceiro de homologação.
async function resolver(tx: ClienteDoParceiro, lojaId: string, operador: string, bloquear: boolean) {
  const origens = await tx.sql<Origem>`SELECT * FROM erp_origens_cotacao_shipping_test(${lojaId},${operador},${bloquear})`;
  if (origens.length !== 1 || !alvoCiclo(lojaId, origens[0].merchantId)) return null;
  const o = origens[0];
  const u = await tx.cicloMerchantTest.findFirst({
    where: { merchantId: o.merchantId }, orderBy: [{ solicitadoEm: 'desc' }, { id: 'desc' }],
    select: { id: true, lojaId: true, conexaoId: true, moduloId: true, appId: true, merchantId: true, marcaId: true,
      usuarioId: true, revisao: true, acao: true, dia: true, conflito: true, solicitadoEm: true, concluidoEm: true,
      situacao: true, motivo: true, passos: true, historico: true },
  });
  const anterior = createHash('sha256').update(JSON.stringify(['ciclo-merchant-test-v1', tx.parceiroId, operador, lojaId,
    o.conexaoId, o.moduloId, o.appId, o.merchantId, o.marcaId, u?.id, u?.revisao])).digest('hex');
  return { o, u, anterior, proprio: !!u && mesmaOrigem(u, o) && u.usuarioId === operador };
}

export async function lerCicloMerchantTest(ctx: ContextoDoParceiro, lojaId: string) {
  if (!permitido(ctx, lojaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const origem = await resolver(tx, lojaId, ctx.sessao.userId, false);
    if (!origem) return null;
    const { u, anterior, proprio } = origem;
    if (!u || !proprio) return { anterior, ultimo: null };
    const { acao, dia, conflito, situacao, motivo, solicitadoEm, concluidoEm } = u;
    const p = passosCiclo.safeParse(u.passos);
    const invalido = !p.success || (motivo !== null && !motivoValido.test(motivo));
    return { anterior, ultimo: { acao, dia, conflito, solicitadoEm, concluidoEm, passos: p.success ? p.data : [],
      recuperacao: Array.isArray(u.historico) && u.historico.length > 0,
      situacao: invalido && situacao === 'CONFERIDO' ? 'FALHOU' : situacao, motivo: invalido ? 'recibo-invalido' : motivo } };
  }, { repetivel: true, relatorio: {} });
}

export async function solicitarCicloMerchantTest(ctx: ContextoDoParceiro, lojaId: string, anterior: string | null, pedido: unknown) {
  const recusa = { ok: false, mensagem: 'Ação indisponível. Atualize a tela e confira o último ciclo e a loja TEST.' };
  const p = pedidoCiclo.safeParse(pedido);
  if (!p.success || !permitido(ctx, lojaId) || !ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura || !anterior) return recusa;
  try {
    return await ctx.cliente.transacao(async tx => {
      const origem = await resolver(tx, lojaId, ctx.sessao.userId, true);
      if (!origem || anterior !== origem.anterior || origem.u?.situacao === 'PENDENTE') return recusa;
      const { u, o, proprio } = origem;
      if (p.data.acao === 'RECUPERAR') {
        if (!proprio || u?.situacao !== 'RECUPERAR') return recusa;
        const [r] = await tx.sql`UPDATE "CicloMerchantTest" SET situacao='PENDENTE', motivo=NULL, "concluidoEm"=NULL, passos='[]'
          WHERE "parceiroId"=${tx.parceiroId} AND id=${u.id} AND revisao=${u.revisao} AND situacao='RECUPERAR' RETURNING id`;
        if (!r) return recusa;
      } else {
        if (u?.situacao === 'RECUPERAR') return recusa;
        await tx.cicloMerchantTest.create({ data: { ...o, ...p.data, parceiroId: tx.parceiroId, usuarioId: ctx.sessao.userId } });
      }
      return { ok: true, mensagem: 'Solicitação registrada. Atualize o andamento para conferir a leitura final.' };
    });
  } catch (erro) {
    if (checkVioladoDe(erro) || ehErroDeUnicidade(erro) || erro instanceof ErroDeTenant) return recusa;
    throw erro;
  }
}

// A expiração nunca transfere a posse. Se a escrita pôde ter acontecido, o backup
// mantém o merchant reservado até o operador solicitar uma reconciliação explícita.
export async function reservarCiclo(cliente: ClienteDoParceiro): Promise<TarefaCiclo | null> {
  return cliente.transacao(async tx => {
    await tx.sql`UPDATE "CicloMerchantTest" SET situacao=CASE WHEN backup IS NULL THEN 'FALHOU' ELSE 'RECUPERAR' END,
      motivo='prazo-vencido', posse=NULL WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE'
      AND "limiteEm"<=clock_timestamp() RETURNING id`;
    const [r] = await tx.sql<TarefaCiclo>`UPDATE "CicloMerchantTest" SET posse=${randomUUID()}::uuid
      WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE' AND posse IS NULL AND id=(
        SELECT id FROM "CicloMerchantTest" WHERE "parceiroId"=${tx.parceiroId} AND situacao='PENDENTE'
          AND posse IS NULL AND "limiteEm">clock_timestamp()
        ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) RETURNING id,"parceiroId","lojaId","conexaoId","moduloId","appId","merchantId","marcaId","limiteEm",acao,dia,conflito,backup,posse,
        CASE WHEN acao='GRADE' AND backup IS NOT NULL THEN historico END AS "historicoGrade"`;
    return r ?? null;
  });
}

// O gatilho torna a origem imutável. Comparar também a tarefa recebida evita
// autorizar outra operação por engano com a posse de uma tarefa válida.
async function conferirPosse(tx: ClienteDoParceiro, r: TarefaCiclo) {
  if (tx.parceiroId !== r.parceiroId || !alvoCiclo(r.lojaId, r.merchantId)) return null;
  const [atual] = await tx.sql<{ vigente: boolean; salvo: boolean }>`SELECT
      (erp_ciclo_merchant_test_valido(c) AND c."limiteEm">clock_timestamp()) AS vigente,
      (c.backup IS NOT NULL) AS salvo
    FROM "CicloMerchantTest" c WHERE c."parceiroId"=${tx.parceiroId} AND c.id=${r.id} AND c.posse=${r.posse}::uuid
      AND c.situacao='PENDENTE' AND c."lojaId"=${r.lojaId} AND c."appId"=${r.appId} AND c."moduloId"=${r.moduloId}
      AND c."merchantId"=${r.merchantId} AND c."conexaoId"=${r.conexaoId} AND c."marcaId" IS NOT DISTINCT FROM ${r.marcaId}
      AND c.acao=${r.acao} AND c.dia IS NOT DISTINCT FROM ${r.dia} AND c.conflito=${r.conflito} FOR UPDATE OF c`;
  return atual ?? null;
}

export async function vigenteCiclo(cliente: ClienteDoParceiro, r: TarefaCiclo) {
  return cliente.transacao(async tx => (await conferirPosse(tx, r))?.vigente === true);
}

// Restrinja o backup aos dados de restauração. Nenhuma descrição ou ID de
// interrupções pré-existentes, mensagem de erro ou resposta bruta é persistida.
const backupPausa = z.strictObject({
  tipo: z.literal('PAUSA'),
  proposta: z.strictObject({
    description: z.string().regex(/^FlowFoods TEST [a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/),
    start: z.iso.datetime(), end: z.iso.datetime(),
  }).refine(p => Date.parse(p.end) - Date.parse(p.start) === 300_000),
  idPausa: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
});
const backupGrade = z.strictObject({
  tipo: z.literal('GRADE'), dia: diaCiclo,
  original: z.strictObject({ storeId: z.uuid(), shifts: z.array(z.strictObject({
    dayOfWeek: diaCiclo, start: z.iso.time({ precision: 0 }), duration: z.int().positive(), enabled: z.literal(true).optional(),
  })).min(1) }),
});
const copia = z.discriminatedUnion('tipo', [backupPausa, backupGrade]);

// Somente o serviço da consulta M1 pode comparar o GET com a proposta do próprio operador.
// O índice exclusivo do ciclo admite uma única recuperação por merchant.
export async function referenciaPausaPendente(cliente: ClienteDoParceiro, r: Origem & {
  parceiroId: string; usuarioId: string; solicitadoEm: Date;
}) {
  if (cliente.parceiroId !== r.parceiroId || !alvoCiclo(r.lojaId, r.merchantId)) return null;
  const atual = await cliente.cicloMerchantTest.findFirst({
    where: { parceiroId: r.parceiroId, lojaId: r.lojaId, merchantId: r.merchantId,
      conexaoId: r.conexaoId, moduloId: r.moduloId, appId: r.appId, marcaId: r.marcaId,
      usuarioId: r.usuarioId, acao: 'PAUSA', situacao: 'RECUPERAR', concluidoEm: { lte: r.solicitadoEm } },
    select: { backup: true },
  });
  const b = backupPausa.safeParse(atual?.backup);
  return b.success ? b.data : null;
}

export async function salvarBackupCiclo(cliente: ClienteDoParceiro, r: TarefaCiclo, backup: unknown): Promise<void> {
  const falha = new Error('Não foi possível confirmar a cópia de recuperação da loja TEST.');
  const b = copia.safeParse(backup);
  if (!b.success || b.data.tipo !== r.acao || (b.data.tipo === 'GRADE' &&
      (b.data.dia !== r.dia || b.data.original.storeId !== r.merchantId ||
        !resumirGradeMerchantTest(r.merchantId, b.data.original).restauravel))) throw falha;
  const identificada = b.data.tipo === 'PAUSA' && !!b.data.idPausa;
  await cliente.transacao(async tx => {
    const atual = await conferirPosse(tx, r);
    if (!atual || atual.salvo !== identificada || (!identificada && !atual.vigente)) throw falha;
    const [salvo] = await tx.sql`UPDATE "CicloMerchantTest" SET backup=${JSON.stringify(b.data)}::jsonb
      WHERE "parceiroId"=${tx.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid AND situacao='PENDENTE' RETURNING id`;
    if (!salvo) throw falha;
  });
}

export async function concluirCiclo(cliente: ClienteDoParceiro, r: TarefaCiclo,
  resultado: DesfechoCiclo & { passos: PassoCiclo[] }): Promise<void> {
  const p = passosCiclo.safeParse(resultado.passos);
  const passos = p.success ? p.data : [];
  const rota = r.acao === 'PAUSA' ? 'PAUSAS' : 'HORARIOS';
  const ultimo = passos.filter(item => item.rota === rota).at(-1);
  const releitura = ultimo?.metodo === 'GET' && ultimo.http === 200;
  await cliente.transacao(async tx => {
    const atual = await conferirPosse(tx, r);
    if (!atual) return;
    const seguro = atual.salvo && atual.vigente && releitura &&
      (resultado.situacao === 'CONFERIDO' || resultado.situacao === 'FALHOU');
    const situacao = seguro ? resultado.situacao : atual.salvo ? 'RECUPERAR' : 'FALHOU';
    const motivo = situacao === 'CONFERIDO' ? null : !p.success ? 'recibo-invalido'
      : !atual.vigente ? 'origem-indisponivel'
      : resultado.motivo && motivoValido.test(resultado.motivo) ? resultado.motivo
      : situacao === 'RECUPERAR' ? 'recuperacao-pendente' : 'recibo-invalido';
    await tx.sql`UPDATE "CicloMerchantTest" SET situacao=${situacao}, motivo=${motivo}, posse=NULL,
      passos=${JSON.stringify(passos)}::jsonb, backup=CASE WHEN ${seguro} THEN NULL ELSE backup END
      WHERE "parceiroId"=${tx.parceiroId} AND id=${r.id} AND posse=${r.posse}::uuid AND situacao='PENDENTE' RETURNING id`;
  });
}
