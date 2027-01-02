import { fonteDaGrade, projetarGradeSalva } from './grade-salva';
import { observarCapturas } from './observacoes-capturas';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';
import { pode } from '@/lib/erp/permissoes';
import type { ResumoPausas } from './itens-pausados';
import { doParceiro, ErroDeTenant, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { identificarLeituraCatalog } from '../ifood/autorizacao-catalog-producao';
import { esquemaInventario, type Inventario } from '../ifood/inventario-producao';
import { consumoCatalog } from '../ifood/leitura-catalog-producao';
import { buscarOrigemCatalogProducao, type OrigemCatalog } from '../ifood/origem-catalog-producao';
import { resolverAlvoCatalogProducao, travarOrigemCatalog } from './emissao-catalog-producao';

const operacao = 'IMPORTAR_INVENTARIO';

/** A resposta inteira é validada antes de qualquer escrita. A transação verifica
 * o hash do pedido canônico e a vigência da origem sob trava, inclusive o app global. */
export async function gravarInventario(
  origem: OrigemCatalog, autorizacaoId: string, dados: Inventario, banco: PrismaClient,
): Promise<boolean> {
  const pedido = consumoCatalog.safeParse({ autorizacaoId, operacao, origem });
  const inventario = esquemaInventario.safeParse(dados);
  if (!pedido.success || !inventario.success) return false;
  const { parceiroId } = pedido.data.origem.alvo;
  const canonico = JSON.stringify([operacao, pedido.data.origem]);
  try {
    const [linha] = await doParceiro(parceiroId, banco).sql<{ ok: boolean }>`
      SELECT erp_gravar_inventario_catalog(
        ${parceiroId}, ${autorizacaoId}, ${canonico}, ${JSON.stringify(inventario.data)}::jsonb
      ) AS ok
      FROM "IntegracaoConexaoModulo"
      WHERE "parceiroId" = ${parceiroId} AND id = ${pedido.data.origem.moduloId} FOR UPDATE`;
    return linha?.ok === true;
  } catch (erro) {
    if (erro instanceof ErroDeTenant) return false;
    throw erro;
  }
}

/** Decisão expirada impede nova coleta, mas a captura já feita continua consultável
 * enquanto o mesmo vínculo, app, revisão e permissões estiverem vigentes. */
async function resolverOrigem(ctx: ContextoDoParceiro, moduloId: string) {
  const { alcance, cliente, parceiro } = ctx;
  if (alcance.nivel !== 'FLOWFOODS' || parceiro.status !== 'ATIVO' || parceiro.homologacaoDeIntegracao
      || parceiro.id !== cliente.parceiroId || !pode(alcance, 'fichas.ver')) return null;
  const alvo = await resolverAlvoCatalogProducao(parceiro.id, moduloId);
  if (!alvo || !pode(alcance, 'integracao.ver', { lojaId: alvo.lojaId })
      || !pode(alcance, 'fichas.ver', { lojaId: alvo.lojaId })) return null;
  const origem = await buscarOrigemCatalogProducao(alvo);
  return origem?.moduloId === moduloId ? origem : null;
}

function criteriosDeLeitura(origem: OrigemCatalog, origemSha256: string) {
  const { moduloId, alvo } = origem;
  return {
    where: {
      moduloId, autorizacao: { moduloId, origemSha256, consumidaEm: { not: null }, revogadaEm: null },
      modulo: {
        estado: 'AUTORIZADO', encerradoEm: null, atualizadoEm: new Date(origem.revisaoModulo),
        conexao: {
          atualizadoEm: new Date(origem.revisaoConexao), estado: 'ATIVA', loja: { ativa: true },
          lojaId: alvo.lojaId, marcaId: alvo.marcaId, idExterno: alvo.merchantId,
          ...(alvo.marcaId === null ? {} : { marca: { ativa: true } }),
        },
      },
    },
    // Uma coleta antiga que terminou depois não substitui a mais nova.
    orderBy: [{ autorizacao: { consumidaEm: 'desc' } }, { observadoEm: 'desc' }, { autorizacaoId: 'desc' }],
  } satisfies Prisma.InventarioCatalogProducaoFindManyArgs;
}

async function consultar(cliente: ClienteDoParceiro, origem: OrigemCatalog, comDados: boolean) {
  // A autorização não integra o hash, só a operação e a origem.
  const origemSha256 = identificarLeituraCatalog({ autorizacaoId: origem.moduloId, operacao, origem });
  const registro = await cliente.inventarioCatalogProducao.findFirst({
    ...criteriosDeLeitura(origem, origemSha256),
    select: {
      detalhe: comDados ? { select: { envelope: true } } : false,
      dados: comDados, observadoEm: true, autorizacaoId: true,
      modulo: { select: { conexao: { select: { nomeExterno: true, loja: { select: { nome: true } } } } } },
    },
  });
  return registro ? { registro, alvo: origem.alvo, origemSha256 } : null;
}

export async function temInventarioSalvo(ctx: ContextoDoParceiro, moduloId: string): Promise<boolean> {
  const origem = await resolverOrigem(ctx, moduloId);
  return !!origem && !!await consultar(ctx.cliente, origem, false);
}

async function lerCaptura(cliente: ClienteDoParceiro, origem: OrigemCatalog) {
  const captura = await consultar(cliente, origem, true);
  const salvo = captura ? decodificarCaptura(captura) : null;
  // A prévia administrativa, a consulta de pausas e a confirmação de vínculos
  // não podem usar os dados simples de uma V2 recusada pela grade.
  return salvo && fonteDaGrade(cliente.parceiroId, origem.moduloId, salvo) ? salvo : null;
}

function decodificarCaptura(captura: NonNullable<Awaited<ReturnType<typeof consultar>>>) {
  const { registro, alvo } = captura;
  const dados = esquemaInventario.safeParse(registro.dados);
  if (!dados.success) return null;
  return {
    autorizacaoId: registro.autorizacaoId, origemSha256: captura.origemSha256,
    envelope: registro.detalhe?.envelope, dados: dados.data, observadoEm: registro.observadoEm, lojaId: alvo.lojaId, marcaId: alvo.marcaId,
    loja: registro.modulo.conexao.loja.nome, vitrine: registro.modulo.conexao.nomeExterno, merchantId: alvo.merchantId,
  };
}

/** Leitura mínima do ERP. A consulta integral, a comparação com fichas e
 * as alterações de vínculo continuam exclusivas do nível 1. */
export async function lerPausasDaCaptura(ctx: ContextoDoParceiro, moduloId: string, lojaId: string) {
  if (ctx.alcance.nivel === 'FLOWFOODS') return null;
  const origem = await origemDeLeitura(ctx, moduloId, lojaId);
  if (!origem) return null;
  const salvo = await lerCaptura(ctx.cliente, origem);
  if (!salvo) return null;

  const resumo: ResumoPausas = { totalItens: 0, categorias: [], itens: [] };
  for (const grupo of salvo.dados.categorias) {
    const pausada = grupo.status === 'UNAVAILABLE';
    const categoria = resumo.categorias.length;
    resumo.categorias.push({ nome: grupo.nome, pausada, total: grupo.itens.length });
    resumo.totalItens += grupo.itens.length;
    for (const item of grupo.itens) {
      const itemPausado = item.status === 'UNAVAILABLE';
      if (!itemPausado && !pausada) continue;
      resumo.itens.push({
        categoria, itemPausado, codigo: item.codigoExterno,
        nome: item.nome ?? (item.pendencia === 'PRODUTO_DIVERGENTE' ? null : item.nomeProduto),
        contexto: item.pendencia === 'CONTEXTO_AMBIGUO' ? 'ambiguo' : item.itemContextoId ? 'padrao' : 'nao-confirmado',
        pendente: !!item.pendencia || !item.produtoId,
      });
    }
  }
  return { observadoEm: salvo.observadoEm, resumo };
}

export async function lerInventarioSalvo(ctx: ContextoDoParceiro, moduloId: string) {
  const origem = await resolverOrigem(ctx, moduloId);
  return origem ? lerCaptura(ctx.cliente, origem) : null;
}

export type CapturaCatalog = NonNullable<ReturnType<typeof decodificarCaptura>>;

/** Captura, histórico e produtos compartilham o mesmo retrato do banco. */
export async function consultarComInventario<T>(
  ctx: ContextoDoParceiro, moduloId: string, executar: (tx: ClienteDoParceiro, salvo: CapturaCatalog) => Promise<T>,
): Promise<T | null> {
  const origem = await resolverOrigem(ctx, moduloId);
  if (!origem) return null;
  return ctx.cliente.transacao(async tx => {
    const salvo = await lerCaptura(tx, origem);
    return salvo ? executar(tx, salvo) : null;
  }, { repetivel: true });
}

/** A mesma trava da importação serializa as confirmações. Releia a última
 * captura somente após segurar a origem, sem abrir outra conexão dentro da transação. */
export async function comInventarioParaVinculo<T>(
  ctx: ContextoDoParceiro, moduloId: string, executar: (tx: ClienteDoParceiro, salvo: CapturaCatalog) => Promise<T>,
): Promise<T | null> {
  const origem = await resolverOrigem(ctx, moduloId);
  if (!origem || !ctx.podeEscrever || ctx.cliente.somenteLeitura || ctx.bloqueio !== null
      || !pode(ctx.alcance, 'fichas.editar', { lojaId: origem.alvo.lojaId })) return null;
  return ctx.cliente.transacao(async tx => {
    if (!await travarOrigemCatalog(tx, origem)) return null;
    const salvo = await lerCaptura(tx, origem);
    return salvo ? executar(tx, salvo) : null;
  });
}

async function origemDeLeitura(ctx: ContextoDoParceiro, moduloId: string, lojaId: string) {
  const { alcance, cliente, parceiro } = ctx;
  if (parceiro.status !== 'ATIVO' || parceiro.homologacaoDeIntegracao
      || !lojaId || parceiro.id !== cliente.parceiroId || !pode(alcance, 'integracao.ver', { lojaId })
      || !pode(alcance, 'fichas.ver', { lojaId })) return null;
  const alvo = await resolverAlvoCatalogProducao(parceiro.id, moduloId);
  if (!alvo || alvo.lojaId !== lojaId) return null;
  // Revalida inclusive liberação da integração, app, parecer, marca e loja.
  const origem = await buscarOrigemCatalogProducao(alvo);
  if (!origem || origem.moduloId !== moduloId) return null;
  return origem;
}

/** Apenas a projeção autorizada chega à rota. A captura administrativa continua privada. */
export async function lerGradeDaCaptura(
  ctx: ContextoDoParceiro, moduloId: string, lojaId: string, vitrine: string, historico = false,
): Promise<(Pick<Grade, 'linhas' | 'historico'> & { observadoEm: string; comDetalhes: boolean }) | { capturaRejeitada: true } | null> {
  const origem = await origemDeLeitura(ctx, moduloId, lojaId);
  if (!origem) return null;
  return ctx.cliente.transacao(async tx => {
    const captura = await consultar(tx, origem, true);
    if (!captura) return null;
    const salvo = decodificarCaptura(captura);
    if (!salvo) return { capturaRejeitada: true } as const;
    const financeiro = pode(ctx.alcance, 'precos.ver', { lojaId });
    const linhas = await projetarGradeSalva(tx, salvo, moduloId, vitrine, financeiro);
    if (!linhas) return { capturaRejeitada: true } as const;
    const grade = { linhas, observadoEm: salvo.observadoEm.toISOString(), comDetalhes: !!salvo.envelope };
    if (!historico) return grade;

    // A primeira já é a grade acima. Ordenação e fotografia do banco são as mesmas.
    const limite = 5;
    const criterios = criteriosDeLeitura(origem, salvo.origemSha256);
    const anteriores = await tx.inventarioCatalogProducao.findMany({
      ...criterios, skip: 1, take: limite - 1,
      select: { observadoEm: true, dados: true, detalhe: { select: { envelope: true } } },
    });
    // A sexta só indica que houve corte. Se a quinta é detalhada, pode precisar
    // do inventário anterior para provar uma divergência. Nunca ler o sexto envelope.
    const extra = anteriores.length < limite - 1 ? null : await tx.inventarioCatalogProducao.findFirst({
      ...criterios, skip: limite, select: { autorizacaoId: true, dados: !!anteriores.at(-1)?.detalhe },
    });
    return { ...grade, historico: observarCapturas(grade, origem, salvo.dados, vitrine, anteriores, extra) };
  }, { repetivel: true });
}
