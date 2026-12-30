import { createHash } from 'node:crypto';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { filtroDeLojas, pode } from '@/lib/erp/permissoes';
import { lerPausasDaCaptura } from './inventario-salvo';

export type ResumoPausas = {
  totalItens: number;
  categorias: { nome: string; pausada: boolean; total: number }[];
  itens: {
    categoria: number; nome: string | null; codigo: string | null; itemPausado: boolean;
    contexto: 'padrao' | 'nao-confirmado' | 'ambiguo'; pendente: boolean;
  }[];
};

type Vitrine = { fonte: string; loja: string; vitrine: string };
type Consulta = {
  opcoes: Vitrine[];
  selecionada: string | null;
  observadoEm: Date | null;
  resumo: ResumoPausas | null;
};

export async function lerItensPausados(
  ctx: ContextoDoParceiro, filtro: { loja?: unknown; fonte?: unknown },
): Promise<Consulta> {
  const vazio: Consulta = { opcoes: [], selecionada: null, observadoEm: null, resumo: null };
  if (ctx.alcance.nivel === 'FLOWFOODS') return vazio;
  const { loja, fonte } = filtro;
  const { modulos, opcoes } = await listarVitrinesCatalog(ctx, loja);
  const indice = fonte === undefined && opcoes.length === 1 ? 0 : opcoes.findIndex(o => o.fonte === fonte);
  if (indice < 0) return { ...vazio, opcoes };

  const modulo = modulos[indice];
  const leitura = await lerPausasDaCaptura(ctx, modulo.id, modulo.conexao.lojaId);
  return { ...vazio, opcoes, selecionada: opcoes[indice].fonte, ...leitura };
}

export async function listarVitrinesCatalog(ctx: ContextoDoParceiro, loja?: unknown) {
  const { parceiro, cliente, alcance } = ctx;
  const vazio = { modulos: [], opcoes: [] };
  if (parceiro.id !== cliente.parceiroId || parceiro.status !== 'ATIVO' || parceiro.homologacaoDeIntegracao
      || !pode(alcance, 'integracao.ver') || !pode(alcance, 'fichas.ver')) return vazio;

  if (loja !== undefined && (typeof loja !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(loja)
      || !pode(alcance, 'integracao.ver', { lojaId: loja }))) return vazio;
  if (!await moduloLiberado(cliente, 'integracao')) return vazio;

  // Só listar vitrines da pessoa. A seleção é opaca e não substitui a
  // conferência da autorização de cada captura na hora de abrir.
  const modulos = await cliente.integracaoConexaoModulo.findMany({
    where: {
      modulo: 'CATALOG', estado: 'AUTORIZADO', encerradoEm: null,
      conexao: {
        provedor: 'IFOOD', ambiente: 'PRODUCAO', estado: 'ATIVA',
        lojaId: loja ?? filtroDeLojas(alcance), loja: { ativa: true },
        OR: [{ marcaId: null }, { marca: { ativa: true } }],
      },
    },
    select: {
      id: true, conexao: { select: { lojaId: true, nomeExterno: true, loja: { select: { nome: true } } } },
    },
    orderBy: [{ conexao: { loja: { nome: 'asc' } } }, { conexao: { nomeExterno: 'asc' } }, { id: 'asc' }],
  });
  const opcoes = modulos.map(({ id, conexao }) => ({
    fonte: createHash('sha256').update(JSON.stringify([parceiro.id, conexao.lojaId, id])).digest('hex'),
    loja: conexao.loja.nome, vitrine: conexao.nomeExterno,
  }));
  return { modulos, opcoes };
}
