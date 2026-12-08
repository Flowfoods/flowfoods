/**
 * Mesa de fechamento · do pedido ao dinheiro: três etapas separadas e somente leitura, para as vitrines incluídas
 * na seleção e a competência (mês) do dia escolhido.
 *
 * A coleta Financial prova que eventos da competência foram recebidos; não é repasse nem crédito. Por isso o
 * contrato não carrega valor em reais (nem o impacto somado da leitura). Repasse previsto depende da conciliação
 * de eventos e liquidações (fatia B) e crédito confirmado, de extrato bancário autorizado: nada disso é calculado aqui.
 */
import { moduloLiberado } from '@/lib/erp/liberacao';
import type { Alcance } from '@/lib/erp/permissoes';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import { podeVerConferenciaFinancial } from './conferencia-financial';
import { listarEvidenciasEventosFinancial, type EvidenciaEventosFinancial } from './evidencias-eventos-financial';

export type ColetaDaVitrine =
  | { chave: string; estado: 'sem-leitura' }
  | { chave: string; estado: 'recebida'; observadoEm: string; paginas: number; eventos: number; pendencias: string[] };

/** Sem acesso não revela se há coleta; homologação não tem Financial Events, que só existem em produção. */
export type ColetaFinancial =
  | { estado: 'sem-acesso' }
  | { estado: 'homologacao' }
  | { estado: 'leitura'; vitrines: ColetaDaVitrine[] };

export interface DoPedidoAoDinheiro {
  /** AAAA-MM do dia da mesa (dia civil de São Paulo). */
  competencia: string;
  coleta: ColetaFinancial;
  repasse: 'nao-verificado';
  credito: 'sem-extrato';
  /** Filtro da conferência financeira da mesma loja e competência; nulo sem acesso ao Financeiro. */
  conferencia: { loja: string; competencia: string; conexao: string | null } | null;
}

export type EvidenciaDaColeta = Pick<EvidenciaEventosFinancial, 'conexaoId' | 'observadoEm' | 'paginas' | 'eventos' | 'pendencias'>;

export const competenciaDoDia = (dia: string): string => dia.slice(0, 7);

/** Contrato puro. A ordem segue a seleção da mesa; evidência de vitrine fora da seleção não entra. */
export function montarDoPedidoAoDinheiro(entrada: {
  lojaId: string; dia: string; ambiente: 'TEST' | 'PRODUCAO'; acesso: boolean;
  incluidas: readonly string[]; evidencias: readonly EvidenciaDaColeta[];
}): DoPedidoAoDinheiro {
  const { lojaId, dia, ambiente, acesso, incluidas, evidencias } = entrada;
  const competencia = competenciaDoDia(dia);
  const etapasSemCalculo = { competencia, repasse: 'nao-verificado', credito: 'sem-extrato' } as const;
  if (!acesso) return { ...etapasSemCalculo, coleta: { estado: 'sem-acesso' }, conferencia: null };
  const conferencia = { loja: lojaId, competencia, conexao: incluidas.length === 1 ? incluidas[0] : null };
  if (ambiente === 'TEST') return { ...etapasSemCalculo, coleta: { estado: 'homologacao' }, conferencia };
  const ultima = new Map<string, EvidenciaDaColeta>();
  for (const e of evidencias) {
    const anterior = ultima.get(e.conexaoId);
    if (incluidas.includes(e.conexaoId) && (!anterior || e.observadoEm.getTime() > anterior.observadoEm.getTime())) ultima.set(e.conexaoId, e);
  }
  const vitrines = incluidas.map((chave): ColetaDaVitrine => {
    const e = ultima.get(chave);
    return e ? {
      chave, estado: 'recebida', observadoEm: e.observadoEm.toISOString(), paginas: e.paginas, eventos: e.eventos, pendencias: [...e.pendencias].sort(),
    } : { chave, estado: 'sem-leitura' };
  });
  return { ...etapasSemCalculo, coleta: { estado: 'leitura', vitrines }, conferencia };
}

/**
 * Leitura na mesma transação da Consultoria. As permissões e a liberação são as da conferência financeira;
 * sem elas a consulta de evidências nem é feita. Só a última coleta de cada origem autorizada da loja é lida.
 */
export async function lerDoPedidoAoDinheiro(tx: ClienteDoParceiro, alcance: Alcance, entrada: {
  lojaId: string; dia: string; ambiente: 'TEST' | 'PRODUCAO'; incluidas: readonly string[];
}): Promise<DoPedidoAoDinheiro> {
  const { lojaId, dia, ambiente, incluidas } = entrada;
  const acesso = podeVerConferenciaFinancial(alcance, lojaId) && await moduloLiberado(tx, 'integracao');
  const evidencias = acesso && ambiente === 'PRODUCAO' && incluidas.length > 0
    ? await listarEvidenciasEventosFinancial(tx, alcance, { lojaId, ambiente, competencia: competenciaDoDia(dia) })
    : [];
  return montarDoPedidoAoDinheiro({ lojaId, dia, ambiente, acesso, incluidas, evidencias });
}
