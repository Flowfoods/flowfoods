/** C1 lê resultados reconciliados. Esta camada não consulta o iFood e não deriva vendas do preço atual. */
import { hojeNoRio, lerData } from './compra-campos';
import { somarDias, type Classe } from './contagem-campos';

export type PeriodoVendas = { de: string; ate: string };
export const CLASSES_ABC = ['A', 'B', 'C'] as const;

export function periodoVendas(de?: string, ate?: string): PeriodoVendas | undefined {
  const inicio = lerData(de ?? '');
  const fim = lerData(ate ?? '');
  return inicio && fim && inicio <= fim ? { de: inicio, ate: fim } : undefined;
}

// O formulário aceita datas brasileiras. A apuração compara as datas originais
// como texto e só admite o formato ISO já normalizado em toda a fonte.
export function periodoDeApuracaoValido({ de, ate }: PeriodoVendas) {
  const normalizado = periodoVendas(de, ate);
  return !!normalizado && normalizado.de === de && normalizado.ate === ate;
}

export function diaNoPeriodoDeVendas(dia: string, periodo: PeriodoVendas) {
  return lerData(dia) === dia && dia >= periodo.de && dia <= periodo.ate;
}

export function ultimosTrintaDiasFechados(agora = new Date()): PeriodoVendas {
  const hoje = hojeNoRio(agora);
  return { de: somarDias(hoje, -30), ate: somarDias(hoje, -1) };
}

type VendaDeItem = {
  vitrineId: string;
  pedidoId: string;
  /** Identidade da linha reconciliada. O valor é só da linha, sem recontar adicionais. */
  linhaId: string;
  dia: string;
  fichaId: string | null;
  situacao: 'CONCLUIDA' | 'CANCELADA';
  unidades: number;
  receitaCentavos: number | null;
  /** Custo físico histórico total da linha, com embalagem e sem taxa. */
  custoCentavos: number | null;
};

export type VendasPorFicha = {
  origem: 'IFOOD_ORDER_EVENTS_FINANCIAL';
  conciliada: boolean;
  coberturaCompleta: boolean;
  periodo: PeriodoVendas;
  parceiroId: string;
  vitrines: readonly string[];
  itens: readonly VendaDeItem[];
};

export type ResultadoFicha = { unidades: number; receitaCentavos: number; classe: Classe | null };
type Parcela = { fichas: number; receitaCentavos: number };
export type ResultadoVendas = {
  periodo: PeriodoVendas;
  unidades: number;
  receitaCentavos: number;
  custoCentavos: number | null;
  porFicha: ReadonlyMap<string, ResultadoFicha>;
  abc: Record<Classe, Parcela>;
  limites: { aBp: number; bBp: number };
};
type Recorte = Pick<VendasPorFicha, 'parceiroId' | 'vitrines' | 'periodo'>;

const inteiro = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0;

/**
 * A mesma convenção da curva de contagem: cruza o corte ainda na classe de cima,
 * empates por ID estável. Aqui ausente ou sem receita positiva fica sem classe.
 * C10 terá de atestar o recorte inteiro antes de fornecer qualquer linha.
 */
export function apurarVendasPorFicha(recorte: Recorte, fonte: VendasPorFicha | null,
  limites = { aBp: 8000, bBp: 9500 }): ResultadoVendas | null {
  const { aBp, bBp } = limites;
  if (!inteiro(aBp) || !inteiro(bBp) || !aBp || aBp >= bBp || bBp >= 10000) throw new RangeError('Limites ABC inválidos.');
  const { periodo, parceiroId } = recorte;
  const vitrines = new Set(recorte.vitrines);
  if (!fonte || fonte.origem !== 'IFOOD_ORDER_EVENTS_FINANCIAL' || !fonte.conciliada || !fonte.coberturaCompleta
    || !parceiroId || parceiroId !== fonte.parceiroId || !vitrines.size || vitrines.has('') || vitrines.size !== recorte.vitrines.length
    || fonte.vitrines.length !== vitrines.size || new Set(fonte.vitrines).size !== vitrines.size || fonte.vitrines.some(v => !vitrines.has(v))
    || !periodoDeApuracaoValido(periodo) || periodo.de !== fonte.periodo.de || periodo.ate !== fonte.periodo.ate) return null;

  const porFicha = new Map<string, ResultadoFicha>();
  const vistos = new Set<string>();
  let unidades = 0;
  let receitaCentavos = 0;
  let custoCentavos: number | null = 0;
  for (const v of fonte.itens) {
    const chave = JSON.stringify([v.vitrineId, v.pedidoId, v.linhaId]);
    if (vistos.has(chave) || !v.pedidoId || !v.linhaId || !vitrines.has(v.vitrineId)
      || !diaNoPeriodoDeVendas(v.dia, periodo)) return null;
    vistos.add(chave);
    if (v.situacao === 'CANCELADA') continue;
    if (v.situacao !== 'CONCLUIDA' || !v.fichaId || !inteiro(v.unidades) || !v.unidades || !inteiro(v.receitaCentavos)) return null;
    const atual = porFicha.get(v.fichaId) ?? { unidades: 0, receitaCentavos: 0, classe: null };
    atual.unidades += v.unidades;
    atual.receitaCentavos += v.receitaCentavos;
    porFicha.set(v.fichaId, atual);
    unidades += v.unidades;
    receitaCentavos += v.receitaCentavos;
    if (!inteiro(unidades) || !inteiro(receitaCentavos)) return null;
    custoCentavos = custoCentavos !== null && inteiro(v.custoCentavos) && inteiro(custoCentavos + v.custoCentavos)
      ? custoCentavos + v.custoCentavos : null;
  }

  const parcela = (): Parcela => ({ fichas: 0, receitaCentavos: 0 });
  const abc = { A: parcela(), B: parcela(), C: parcela() };
  const ordenados = [...porFicha].sort(([idA, a], [idB, b]) => b.receitaCentavos - a.receitaCentavos || (idA < idB ? -1 : 1));
  let acumulado = 0n;
  for (const [, linha] of ordenados) {
    if (!linha.receitaCentavos) continue;
    const classe = acumulado < BigInt(receitaCentavos) * BigInt(aBp) ? 'A'
      : acumulado < BigInt(receitaCentavos) * BigInt(bBp) ? 'B' : 'C';
    linha.classe = classe;
    abc[classe].fichas++;
    abc[classe].receitaCentavos += linha.receitaCentavos;
    acumulado += BigInt(linha.receitaCentavos) * 10000n;
  }
  return { periodo, unidades, receitaCentavos, custoCentavos, porFicha, abc, limites };
}

/** Aplicar depois da apuração do universo e antes da paginação. */
export function filtrarClasse<T extends { id: string }>(fichas: readonly T[], vendas: ResultadoVendas | null, classe: Classe | 'sem') {
  return fichas.filter(f => (vendas?.porFicha.get(f.id)?.classe ?? 'sem') === classe);
}
