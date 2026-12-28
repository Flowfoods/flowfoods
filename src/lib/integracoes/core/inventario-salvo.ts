import type { PrismaClient } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { doParceiro, ErroDeTenant } from '@/lib/erp/tenant';
import { identificarLeituraCatalog } from '../ifood/autorizacao-catalog-producao';
import { esquemaInventario, type Inventario } from '../ifood/inventario-producao';
import { consumoCatalog } from '../ifood/leitura-catalog-producao';
import { buscarOrigemCatalogProducao, type OrigemCatalog } from '../ifood/origem-catalog-producao';
import { resolverAlvoCatalogProducao } from './emissao-catalog-producao';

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
async function consultar(ctx: ContextoDoParceiro, moduloId: string, comDados: boolean) {
  const { alcance, cliente, parceiro } = ctx;
  if (alcance.nivel !== 'FLOWFOODS' || parceiro.status !== 'ATIVO' || parceiro.homologacaoDeIntegracao
      || parceiro.id !== cliente.parceiroId || !pode(alcance, 'fichas.ver')) return null;
  const alvo = await resolverAlvoCatalogProducao(parceiro.id, moduloId);
  if (!alvo || !pode(alcance, 'integracao.ver', { lojaId: alvo.lojaId })) return null;
  const origem = await buscarOrigemCatalogProducao(alvo);
  if (!origem || origem.moduloId !== moduloId) return null;
  // A autorização não integra o hash, só a operação e a origem.
  const origemSha256 = identificarLeituraCatalog({ autorizacaoId: moduloId, operacao, origem });
  const registro = await cliente.inventarioCatalogProducao.findFirst({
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
    select: {
      dados: comDados, observadoEm: true,
      modulo: { select: { conexao: { select: { nomeExterno: true, loja: { select: { nome: true } } } } } },
    },
  });
  return registro ? { registro, alvo } : null;
}

export async function temInventarioSalvo(ctx: ContextoDoParceiro, moduloId: string): Promise<boolean> {
  return !!await consultar(ctx, moduloId, false);
}

export async function lerInventarioSalvo(ctx: ContextoDoParceiro, moduloId: string) {
  const captura = await consultar(ctx, moduloId, true);
  if (!captura) return null;
  const { registro, alvo } = captura;
  const dados = esquemaInventario.safeParse(registro.dados);
  if (!dados.success) return null;
  return {
    dados: dados.data, observadoEm: registro.observadoEm, lojaId: alvo.lojaId, marcaId: alvo.marcaId,
    loja: registro.modulo.conexao.loja.nome, vitrine: registro.modulo.conexao.nomeExterno, merchantId: alvo.merchantId,
  };
}
