/**
 * Mesa de fechamento do dia: composição somente leitura das vitrines liberadas da loja.
 * Contrato puro, sem banco. Inteiros decimais (pedidos e centavos) somam em BigInt; ausência nunca vira zero.
 */
import type { EstadoCoberturaAnalytics, VendasDaFonteAnalytics } from '../ifood/painel-campos';
import type { DoPedidoAoDinheiro } from './consultoria-financeiro';

/** Estados do Analytics e dois motivos próprios da Consultoria para uma vitrine sem leitura utilizável. */
export type LeituraDaVitrine = EstadoCoberturaAnalytics | 'sem-autorizacao' | 'identificacao-a-conferir';

/** Totais da publicação anterior mais recente do mesmo dia com números diferentes da atual (concluídos, GMV ou cancelados). */
export interface ReleituraDaVitrine {
  geracaoAnterior: number;
  geracaoAtual: number;
  concluidosAnterior: string | null;
  gmvConcluidoAnterior: string | null;
  canceladosAnterior: string | null;
}

export interface VitrineDaMesa {
  /** Conexão liberada no recorte da Consultoria. */
  chave: string;
  nome: string;
  marca: string | null;
  incluida: boolean;
  leitura: LeituraDaVitrine;
  explicacao: string | null;
  publicadaEm: string | null;
  revisaoPendente: boolean;
  falhaDaTentativa: string | null;
  /** Só existe quando a leitura do dia é publicada ou vazio oficial. */
  vendas: VendasDaFonteAnalytics | null;
  releitura: ReleituraDaVitrine | null;
}

export type SituacaoDaMesa = 'pronto' | 'parcial' | 'diferenca';

export interface MesaDeFechamento {
  situacao: SituacaoDaMesa;
  vitrines: VitrineDaMesa[];
  cobertura: { esperadas: number; incluidas: number; lidas: number };
  /** Soma das incluídas; nulo enquanto alguma incluída não tiver leitura. */
  totais: VendasDaFonteAnalytics | null;
  ultimaPublicacao: string | null;
}

/**
 * `dinheiro`: do pedido ao dinheiro das vitrines incluídas (consultoria-financeiro).
 * `selecaoIndisponivel`: a seleção é válida no recorte, mas nenhuma vitrine dela existe nesta loja.
 */
export type ResultadoDaMesa =
  | { ok: true; mesa: MesaDeFechamento; dinheiro?: DoPedidoAoDinheiro }
  | { ok: false; mensagem: string; selecaoIndisponivel?: boolean };

const LIDAS = new Set<LeituraDaVitrine>(['publicado', 'vazio-oficial']);
const A_CONFERIR = new Set<LeituraDaVitrine>(['vinculo-ambiguo', 'identidade-incompativel', 'identificacao-a-conferir']);
const INTEIRO = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;

export const vitrineLida = (v: Pick<VitrineDaMesa, 'leitura' | 'vendas'>): boolean => LIDAS.has(v.leitura) && v.vendas !== null;
export const vitrineAConferir = (v: Pick<VitrineDaMesa, 'leitura'>): boolean => A_CONFERIR.has(v.leitura);
/**
 * Diferença a explicar: identificação a conferir, releitura em revisão ou releitura publicada que mudou os números
 * do dia. A publicação mais recente compõe o total; a anterior fica visível para não apagar o que já foi conferido.
 */
export const vitrineComDiferenca = (v: Pick<VitrineDaMesa, 'leitura' | 'vendas' | 'revisaoPendente' | 'releitura'>): boolean =>
  vitrineAConferir(v) || (vitrineLida(v) && (v.revisaoPendente || v.releitura !== null));

/**
 * Seleção vinda da URL. Ausente: todas as liberadas. Qualquer chave fora do recorte recusa a consulta inteira.
 * A ordem segue o recorte, não a URL, para que o mesmo filtro produza o mesmo relatório.
 */
export function selecaoDaMesa(valor: unknown, liberadas: readonly string[]): string[] | null {
  if (valor === undefined || valor === '') return [...liberadas];
  const valores = typeof valor === 'string' ? [valor] : valor;
  if (!Array.isArray(valores) || valores.length === 0 || valores.length > liberadas.length * 2) return null;
  if (!valores.every((v): v is string => typeof v === 'string' && liberadas.includes(v))) return null;
  const escolhidas = new Set(valores);
  return liberadas.filter(chave => escolhidas.has(chave));
}

function inteiro(valor: string): bigint {
  if (!INTEIRO.test(valor)) throw new RangeError('Inteiro decimal da mesa inválido.');
  return BigInt(valor);
}

/** GMV sem dado em qualquer parcela deixa o total sem dado; pedidos sempre somam. */
export function somarVendas(vendas: readonly VendasDaFonteAnalytics[]): VendasDaFonteAnalytics {
  let concluidos = 0n, cancelados = 0n, gmv: bigint | null = 0n;
  for (const v of vendas) {
    concluidos += inteiro(v.concluidos);
    cancelados += inteiro(v.cancelados);
    gmv = gmv === null || v.gmvConcluido === null ? null : gmv + inteiro(v.gmvConcluido);
  }
  return { concluidos: concluidos.toString(), gmvConcluido: gmv === null ? null : gmv.toString(), cancelados: cancelados.toString() };
}

export function montarMesaDeFechamento(vitrines: VitrineDaMesa[]): MesaDeFechamento {
  const incluidas = vitrines.filter(v => v.incluida);
  const lidas = incluidas.filter(vitrineLida);
  const diferenca = incluidas.some(vitrineComDiferenca);
  const completa = incluidas.length > 0 && lidas.length === incluidas.length;
  const publicacoes = lidas.map(v => v.publicadaEm).filter((p): p is string => p !== null).sort();
  return {
    situacao: diferenca ? 'diferenca' : completa ? 'pronto' : 'parcial',
    vitrines,
    cobertura: { esperadas: vitrines.length, incluidas: incluidas.length, lidas: lidas.length },
    totais: completa ? somarVendas(lidas.map(v => v.vendas!)) : null,
    ultimaPublicacao: publicacoes.at(-1) ?? null,
  };
}

export type ContribuicaoForaDaSelecao =
  | { vitrine: VitrineDaMesa; vendas: VendasDaFonteAnalytics }
  | { vitrine: VitrineDaMesa; vendas: null };

/** O que a inclusão de cada vitrine liberada fora da seleção acrescentaria: mudança de recorte, não crescimento. */
export function contribuicoesForaDaSelecao(mesa: MesaDeFechamento): ContribuicaoForaDaSelecao[] {
  return mesa.vitrines.filter(v => !v.incluida).map(vitrine => ({ vitrine, vendas: vitrineLida(vitrine) ? vitrine.vendas! : null }));
}
