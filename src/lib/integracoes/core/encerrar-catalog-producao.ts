import { z } from 'zod';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { pode } from '@/lib/erp/permissoes';
import { arquivarVinculoCatalog, ErroDeTenant } from '@/lib/erp/tenant';
import { appPorId } from './apps';
import { REFERENCIA_CATALOG } from './campos';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/);
const formato = z.strictObject({ moduloId: id, appId: id, versaoApp: z.iso.datetime({ precision: 3 }) });
export type PedidoEncerramentoCatalog = z.infer<typeof formato>;

const recusar = () => ({
  ok: false as const,
  mensagem: 'Não foi possível arquivar. Confira o app desativado, o vínculo único e a ausência de token e de autorizações de leitura.',
});

/** Só vale para uma instalação sem leitura. A confirmação da desativação externa é do operador.
 * O procedimento nunca cria substituto, não migra pareceres ou concessões e não acessa o cofre. */
export async function encerrarCatalogSemLeitura(
  ctx: ContextoDoParceiro, pedido: PedidoEncerramentoCatalog, confirmado: unknown, identificador: unknown,
) {
  const { parceiro, cliente, sessao, alcance } = ctx;
  if (confirmado !== 'sim' || alcance.nivel !== 'FLOWFOODS' || !ctx.podeEscrever || cliente.somenteLeitura
    || ctx.bloqueio !== null || parceiro.status !== 'ATIVO' || parceiro.homologacaoDeIntegracao
    || parceiro.id !== cliente.parceiroId || !id.safeParse(sessao.userId).success || !sessao.autorNome.trim()
    || !formato.safeParse(pedido).success || typeof identificador !== 'string') return recusar();

  const { appId, moduloId, versaoApp } = pedido;
  const app = await appPorId(appId);
  if (!app || app.categoria !== 'CATALOG' || app.ambiente !== 'PRODUCAO' || app.provedor !== 'IFOOD'
    || app.estadoHomologacao !== 'HOMOLOGADO' || app.nomeDoSegredo !== REFERENCIA_CATALOG
    || app.atualizadoEm.toISOString() !== versaoApp || identificador !== app.clientId) return recusar();

  const alvo = await cliente.integracaoConexaoModulo.findFirst({
    where: {
      id: moduloId, appId, encerradoEm: null, modulo: 'CATALOG', estado: 'AUTORIZADO',
      autorizacoesCatalog: { none: {} }, conexao: { provedor: 'IFOOD', ambiente: 'PRODUCAO', estado: 'ATIVA' },
    },
    select: { conexaoId: true, atualizadoEm: true, conexao: { select: { lojaId: true } } },
  });
  if (!alvo || !pode(alcance, 'integracao.ver', { lojaId: alvo.conexao.lojaId })) return recusar();

  const autorNome = sessao.autorNome.trim().slice(0, 120);
  try {
    await arquivarVinculoCatalog(parceiro.id, {
      appId, moduloId, conexaoId: alvo.conexaoId, revisao: alvo.atualizadoEm,
    }, async ({ integracaoApp, auditLog }) => {
      const mudou = await integracaoApp.updateMany({
        where: {
          id: appId, atualizadoEm: app.atualizadoEm, encerradoEm: null, clientId: app.clientId,
          categoria: 'CATALOG', ambiente: 'PRODUCAO', provedor: 'IFOOD', nomeDoSegredo: REFERENCIA_CATALOG,
          estadoHomologacao: 'HOMOLOGADO', token: null,
        },
        data: { encerradoEm: new Date() },
      });
      if (mudou.count !== 1) throw new ErroDeTenant('Confira o app vigente.');
      await auditLog.create({ data: {
        userId: sessao.userId, evento: 'integracao.catalogo-arquivado',
        dados: { appId, moduloId, parceiroId: parceiro.id, versaoApp, autorNome, desativacaoConfirmada: true },
      } });
      return {
        entidade: 'IntegracaoConexaoModulo', entidadeId: moduloId, acao: 'ARQUIVOU', autorNome,
        antes: { modulo: 'Cardápio', app: app.nome, situacao: 'Autorizado' },
        depois: { modulo: 'Cardápio', app: app.nome, situacao: 'Arquivado' },
        motivo: 'Desativação do app no iFood confirmada pelo responsável. Sem autorização de leitura emitida.',
      };
    });
    return { ok: true as const };
  } catch {
    // Inclusive recusa da FK no COMMIT por outro vínculo. Não revelar dados de outra loja.
    return recusar();
  }
}
