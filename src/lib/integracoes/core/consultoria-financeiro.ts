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
import { FUSO_DO_PAINEL } from '../ifood/painel-campos';
import { podeVerConferenciaFinancial } from './conferencia-financial';
import {
  listarEvidenciasEventosFinancial, listarOrigensDeLeituraFinancial, type EvidenciaEventosFinancial,
} from './evidencias-eventos-financial';

/**
 * `sem-origem`: a vitrine não tem Financeiro autorizado nesta loja; não haverá coleta enquanto isso não mudar.
 * `observada`: a última coleta da competência. `antesDoFimDoDia` avisa que ela não pode conter eventos posteriores
 * ao momento observado no dia da mesa. A cobertura do mês nunca é comprovada aqui.
 */
export type ColetaDaVitrine =
  | { chave: string; estado: 'sem-origem' }
  | { chave: string; estado: 'sem-leitura' }
  | { chave: string; estado: 'observada'; observadoEm: string; antesDoFimDoDia: boolean; paginas: number; eventos: number; pendencias: string[] };

/** Sem acesso não revela se há coleta; homologação não tem Financial Events, que só existem em produção. */
export type ColetaFinancial =
  | { estado: 'indisponivel' }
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

const DIA_EM_SAO_PAULO = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_DO_PAINEL, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Falha técnica na última etapa. Não sabemos se há coleta nem se a conferência pode ser aberta. */
export function financeiroIndisponivel(dia: string): DoPedidoAoDinheiro {
  return {
    competencia: competenciaDoDia(dia), coleta: { estado: 'indisponivel' },
    repasse: 'nao-verificado', credito: 'sem-extrato', conferencia: null,
  };
}

/** Coleta observada até o próprio dia (civil, São Paulo) não alcança o fim desse dia. */
function antesDoFimDoDia(observadoEm: Date, dia: string): boolean {
  const partes = DIA_EM_SAO_PAULO.formatToParts(observadoEm);
  const parte = (tipo: string) => partes.find(p => p.type === tipo)!.value;
  return `${parte('year')}-${parte('month')}-${parte('day')}` <= dia;
}

/**
 * Contrato puro. A ordem segue a seleção da mesa; evidência de vitrine fora da seleção não entra.
 * `origens`: conexões da loja com Financeiro autorizado (a mesma lista da conferência financeira).
 */
export function montarDoPedidoAoDinheiro(entrada: {
  lojaId: string; dia: string; ambiente: 'TEST' | 'PRODUCAO'; acesso: boolean;
  incluidas: readonly string[]; origens: readonly string[]; evidencias: readonly EvidenciaDaColeta[];
}): DoPedidoAoDinheiro {
  const { lojaId, dia, ambiente, acesso, incluidas, origens, evidencias } = entrada;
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
    if (e) {
      return { chave, estado: 'observada', observadoEm: e.observadoEm.toISOString(), antesDoFimDoDia: antesDoFimDoDia(e.observadoEm, dia),
        paginas: e.paginas, eventos: e.eventos, pendencias: [...e.pendencias].sort() };
    }
    return origens.includes(chave) ? { chave, estado: 'sem-leitura' } : { chave, estado: 'sem-origem' };
  });
  return { ...etapasSemCalculo, coleta: { estado: 'leitura', vitrines }, conferencia };
}

/**
 * Leitura na mesma transação da Consultoria. As permissões e a liberação são as da conferência financeira;
 * sem elas a consulta de evidências nem é feita. Só a última coleta de cada origem autorizada da loja é lida.
 * Nenhum dado financeiro parcial é aproveitado em caso de erro. A tela diária trata a indisponibilidade
 * fora da transação, depois de concluir as leituras de Vendas.
 */
export async function lerDoPedidoAoDinheiro(tx: ClienteDoParceiro, alcance: Alcance, entrada: {
  lojaId: string; dia: string; ambiente: 'TEST' | 'PRODUCAO'; incluidas: readonly string[];
}): Promise<DoPedidoAoDinheiro> {
  const { lojaId, dia, ambiente, incluidas } = entrada;
  const acesso = podeVerConferenciaFinancial(alcance, lojaId) && await moduloLiberado(tx, 'integracao');
  const ler = acesso && ambiente === 'PRODUCAO' && incluidas.length > 0;
  const origens = ler ? (await listarOrigensDeLeituraFinancial(tx, alcance, lojaId)).map(o => o.conexaoId) : [];
  const evidencias = ler && origens.length
    ? await listarEvidenciasEventosFinancial(tx, alcance, { lojaId, ambiente, competencia: competenciaDoDia(dia) })
    : [];
  return montarDoPedidoAoDinheiro({ lojaId, dia, ambiente, acesso, incluidas, origens, evidencias });
}
