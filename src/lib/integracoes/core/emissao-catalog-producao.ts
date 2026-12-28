import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { prisma, travarTenant } from '@/lib/db';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { chaveDaDecisaoCatalog, doParceiro, ehDeadlock, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { identificarLeituraCatalog } from '../ifood/autorizacao-catalog-producao';
import { alvoCatalogProducao, type AlvoCatalogProducao } from '../ifood/leitura-catalog-producao';
import { buscarOrigemCatalogProducao, type OrigemCatalog } from '../ifood/origem-catalog-producao';
import { mudarModulo } from './conexoes';

const id = z.string().regex(/^(?!--)[A-Za-z0-9_-]{1,128}$/);
const pedido = z.strictObject({
  moduloId: id, acao: z.enum(['emitir', 'importar', 'revogar']), revisao: z.string().regex(/^[a-f0-9]{64}$/),
});
export type PedidoDecisaoCatalog = z.infer<typeof pedido>;
const recusar = () => ({ ok: false as const, mensagem: 'Confira a loja e a autorização atual. Atualize a página antes de decidir novamente.' });

/** A Central e o comando só recebem a referência do ERP. O servidor resolve a loja e o app. */
export async function resolverAlvoCatalogProducao(
  parceiroId: string, moduloId: string, banco?: PrismaClient,
): Promise<AlvoCatalogProducao | null> {
  if (!id.safeParse(parceiroId).success || !id.safeParse(moduloId).success) return null;
  const m = await doParceiro(parceiroId, banco, { somenteLeitura: true }).integracaoConexaoModulo.findFirst({
    where: { id: moduloId, modulo: 'CATALOG', estado: 'AUTORIZADO', encerradoEm: null },
    select: { appId: true, conexaoId: true, conexao: { select: { lojaId: true, marcaId: true, idExterno: true } } },
  });
  if (!m) return null;
  const app = await (banco ? travarTenant(banco) : prisma).integracaoApp.findFirst({
    where: { id: m.appId, categoria: 'CATALOG', ambiente: 'PRODUCAO', provedor: 'IFOOD', encerradoEm: null },
    select: { clientId: true },
  });
  if (!app) return null;
  const alvo = alvoCatalogProducao.safeParse({
    parceiroId, conexaoId: m.conexaoId, lojaId: m.conexao.lojaId, marcaId: m.conexao.marcaId,
    merchantId: m.conexao.idExterno, appId: m.appId, clientId: app.clientId,
  });
  return alvo.success ? alvo.data : null;
}

function nivel1(ctx: ContextoDoParceiro) {
  return ctx.alcance.nivel === 'FLOWFOODS' && ctx.podeEscrever && !ctx.cliente.somenteLeitura
    && ctx.bloqueio === null && ctx.parceiro.status === 'ATIVO' && !ctx.parceiro.homologacaoDeIntegracao
    && ctx.parceiro.id === ctx.cliente.parceiroId && id.safeParse(ctx.sessao.userId).success
    && !!ctx.sessao.autorNome.trim();
}

async function escopo(ctx: ContextoDoParceiro, moduloId: string) {
  const alvo = await resolverAlvoCatalogProducao(ctx.parceiro.id, moduloId);
  if (!alvo || !pode(ctx.alcance, 'integracao.ver', { lojaId: alvo.lojaId })) return null;
  const origem = await buscarOrigemCatalogProducao(alvo);
  if (!origem || origem.moduloId !== moduloId) return null;
  // O hash identifica a operação e a origem. O ID de uma nova autorização só é criado no aceite.
  const hash = identificarLeituraCatalog({ autorizacaoId: moduloId, operacao: 'LISTAR_CATALOGOS', origem });
  const inventario = identificarLeituraCatalog({ autorizacaoId: moduloId, operacao: 'IMPORTAR_INVENTARIO', origem });
  return { hash, inventario, origem };
}

async function ultima(cliente: ClienteDoParceiro, moduloId: string) {
  const [linha] = await cliente.sql<{
    id: string; origemSha256: string; expiraEm: Date; total: number; estado: 'usada' | 'revogada' | 'vencida' | 'pendente';
  }>`
    SELECT id, "origemSha256", "expiraEm", count(*) OVER ()::int AS total,
           CASE WHEN "consumidaEm" IS NOT NULL THEN 'usada' WHEN "revogadaEm" IS NOT NULL THEN 'revogada'
                WHEN "expiraEm" <= clock_timestamp() THEN 'vencida' ELSE 'pendente' END AS estado
      FROM "AutorizacaoLeituraCatalog"
     WHERE "parceiroId" = ${cliente.parceiroId} AND "moduloId" = ${moduloId}
     ORDER BY "criadaEm" DESC, id DESC LIMIT 1`;
  return linha ?? null;
}

/** A página autoriza uma decisão sobre a versão vista, inclusive se a anterior já foi usada.
 * A revogação continua disponível se o vínculo mudar ou a integração for bloqueada. */
function proposta(ctx: ContextoDoParceiro, moduloId: string, anterior: Awaited<ReturnType<typeof ultima>>,
  atual?: Awaited<ReturnType<typeof escopo>>) {
  const pendente = anterior?.estado === 'pendente';
  if (!pendente && !atual) return null;
  const revisao = (hash?: string) => createHash('sha256').update(JSON.stringify([
    ctx.sessao.userId, ctx.parceiro.id, moduloId, anterior?.total, anterior?.id, anterior?.estado, pendente ? null : hash,
  ])).digest('hex');
  const decisao: PedidoDecisaoCatalog = { moduloId, acao: pendente ? 'revogar' : 'emitir', revisao: revisao(atual?.hash) };
  const importar: PedidoDecisaoCatalog | null = !pendente && atual && pode(ctx.alcance, 'fichas.ver', { lojaId: atual.origem.alvo.lojaId })
    ? { moduloId, acao: 'importar', revisao: revisao(atual.inventario) } : null;
  const inventario = !!atual && anterior?.origemSha256 === atual.inventario;
  return {
    decisao, importar, inventario, anterior: anterior?.estado,
    autorizacao: pendente && (anterior.origemSha256 === atual?.hash || inventario) && id.safeParse(anterior.id).success
      ? { id: anterior.id, expiraEm: anterior.expiraEm } : null,
  };
}

export async function prepararDecisaoCatalog(ctx: ContextoDoParceiro, moduloId: string) {
  if (!nivel1(ctx) || !id.safeParse(moduloId).success) return null;
  const atual = await escopo(ctx, moduloId);
  return proposta(ctx, moduloId, await ultima(ctx.cliente, moduloId), atual);
}

async function travarModulo(tx: ClienteDoParceiro, moduloId: string) {
  const [m] = await tx.sql<{ id: string }>`SELECT id FROM "IntegracaoConexaoModulo"
    WHERE "parceiroId" = ${tx.parceiroId} AND id = ${moduloId} AND modulo = 'CATALOG' AND "encerradoEm" IS NULL FOR UPDATE`;
  return !!m;
}

/** Com o módulo travado, segura o parecer e as revisões até o fim da transação. */
async function mesmaRevisao(tx: ClienteDoParceiro, origem: OrigemCatalog) {
  const { moduloId, revisaoModulo, revisaoConexao, revisaoApp } = origem;
  const [atual] = await tx.sql<{ ok: boolean }>`SELECT erp_catalog_confere_emissao(
    ${tx.parceiroId}, ${moduloId}, ${revisaoApp}::bigint, ${revisaoModulo}::bigint, ${revisaoConexao}::bigint
  ) AS ok`;
  return atual?.ok === true;
}

export async function travarOrigemCatalog(tx: ClienteDoParceiro, origem: OrigemCatalog) {
  return await travarModulo(tx, origem.moduloId) && await mesmaRevisao(tx, origem);
}

/** Uma resposta tardia não pode retirar uma aprovação posterior ou atingir outra vitrine. */
export function registrarRecusaCatalog(origem: OrigemCatalog, banco: PrismaClient) {
  const { alvo, moduloId } = origem;
  return doParceiro(alvo.parceiroId, banco).transacao(async tx => {
    if (!await travarOrigemCatalog(tx, origem)) return false;
    const mesmoVinculo = await tx.integracaoConexaoModulo.findFirst({
      where: {
        id: moduloId, appId: alvo.appId, conexaoId: alvo.conexaoId, autorizadoEm: new Date(origem.autorizadoEm),
        conexao: { lojaId: alvo.lojaId, marcaId: alvo.marcaId, idExterno: alvo.merchantId },
      },
      select: { id: true },
    });
    if (!mesmoVinculo) return false;
    const resultado = await mudarModulo(tx, moduloId, 'erro-permissao', 'Serviço de integração', {
      erro: 'O iFood recusou o acesso ao cardápio (HTTP 403). Solicite e confira novamente a aprovação da loja.',
    });
    return resultado.ok;
  });
}

/** Só grava a decisão e o histórico. Nenhum agendamento, OAuth ou consulta ao iFood. */
export async function decidirLeituraCatalog(ctx: ContextoDoParceiro, entrada: unknown, confirmado: unknown) {
  const dados = pedido.safeParse(entrada);
  if (!nivel1(ctx) || !dados.success || confirmado !== 'sim') return recusar();
  const { moduloId, acao, revisao } = dados.data;
  const parceiroId = ctx.parceiro.id;
  const atual = acao === 'revogar' ? null : await escopo(ctx, moduloId);
  try {
    return await ctx.cliente.transacao(async tx => {
      // Serializa decisões até entre processos. Releia o último aceite só depois de obter a trava.
      const trava = chaveDaDecisaoCatalog(parceiroId, moduloId);
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${trava}, 0))::text AS trava`;
      if (!await travarModulo(tx, moduloId)) return recusar();
      const anterior = await ultima(tx, moduloId);
      const escolhas = proposta(ctx, moduloId, anterior, atual);
      const esperado = acao === 'importar' ? escolhas?.importar : escolhas?.decisao;
      if (esperado?.revisao !== revisao || esperado.acao !== acao) return recusar();
      if (acao === 'revogar') {
        if (!anterior) return recusar();
        const revogadas = await tx.sql`UPDATE "AutorizacaoLeituraCatalog" SET "revogadaEm" = clock_timestamp()
          WHERE "parceiroId" = ${parceiroId} AND "moduloId" = ${moduloId} AND id = ${anterior.id}
            AND "consumidaEm" IS NULL AND "revogadaEm" IS NULL AND "expiraEm" > clock_timestamp() RETURNING id`;
        if (revogadas.length !== 1) return recusar();
      } else {
        if (!atual || !await mesmaRevisao(tx, atual.origem)) return recusar();
        const emitidas = await tx.sql`
          INSERT INTO "AutorizacaoLeituraCatalog" (id, "parceiroId", "moduloId", "origemSha256", "autorId", "criadaEm", "expiraEm")
          SELECT ${randomUUID()}, ${parceiroId}, ${moduloId}, ${acao === 'importar' ? atual.inventario : atual.hash}, ${ctx.sessao.userId}, agora, agora + interval '15 minutes'
            FROM (SELECT clock_timestamp() AS agora) t
           WHERE NOT EXISTS (SELECT 1 FROM "AutorizacaoLeituraCatalog" a WHERE a."parceiroId" = ${parceiroId}
             AND a."moduloId" = ${moduloId} AND a."consumidaEm" IS NULL AND a."revogadaEm" IS NULL AND a."expiraEm" > agora)
           RETURNING id`;
        if (emitidas.length !== 1) return recusar();
      }
      const situacao = acao === 'importar' ? 'Importação única de categorias e produtos autorizada'
        : acao === 'emitir' ? 'Consulta única autorizada' : 'Autorização de consulta revogada';
      await tx.historicoAlteracao.create({ data: {
        parceiroId, entidade: 'IntegracaoConexaoModulo', entidadeId: moduloId, acao: 'ALTEROU',
        autorNome: ctx.sessao.autorNome.trim().slice(0, 120), depois: { modulo: 'Cardápio', situacao },
      } });
      return { ok: true as const, mensagem: situacao + '.' };
    });
  } catch (erro) {
    if (ehDeadlock(erro) || (erro instanceof ErroDeTenant && erro.message.includes('parceiro não está ATIVO'))) return recusar();
    throw erro;
  }
}
