import {
  deslocarDiaDoPainel, diaDoPainelValido, ontemDoPainelAnalytics,
  type CoberturaDaFonteAnalytics, type IndicadoresAnalytics, type PainelAnalytics,
} from '../ifood/painel-campos';

export const MAX_DIAS_COMPARACAO = 31;
type Intervalo = { inicio: string; fim: string };

/** Intervalos civis inclusivos com a mesma duração, sem sobreposição. */
export function periodosDaConsultoria(inicio: unknown, fim: unknown, ontem = ontemDoPainelAnalytics()) {
  if (!diaDoPainelValido(inicio) || !diaDoPainelValido(fim) || inicio > fim || fim > ontem) return null;
  const duracao = (Date.parse(fim) - Date.parse(inicio)) / 86_400_000 + 1;
  if (duracao > MAX_DIAS_COMPARACAO) return null;
  const anterior = { inicio: deslocarDiaDoPainel(inicio, -duracao), fim: deslocarDiaDoPainel(inicio, -1) };
  if (!diaDoPainelValido(anterior.inicio)) return null;
  return { selecionado: { inicio, fim }, anterior };
}

export interface PeriodoDaConsultoria extends Intervalo {
  diasEsperados: number;
  diasCobertos: number;
  dias: Array<{ dia: string; falhaDaTentativa: string | null } & Pick<CoberturaDaFonteAnalytics, 'estado' | 'publicadaEm' | 'revisaoPendente'>>;
  indicadores: IndicadoresAnalytics | null;
}

/** O painel já conferiu exatamente um merchant e apurou o resumo nas versões publicadas. */
export function resumirPeriodoDaConsultoria(painel: PainelAnalytics, falhasPorDia: ReadonlyMap<string, string>): PeriodoDaConsultoria {
  const { cobertura, periodo } = painel;
  return {
    inicio: periodo.inicio, fim: periodo.fim,
    diasEsperados: cobertura.diasEsperados, diasCobertos: cobertura.diasCompletos,
    dias: cobertura.dias.map(({ dia, fontes: [fonte] }) => ({
      dia, estado: fonte.estado, publicadaEm: fonte.publicadaEm, revisaoPendente: fonte.revisaoPendente,
      falhaDaTentativa: falhasPorDia.get(dia) ?? null,
    })),
    indicadores: cobertura.completa ? painel.resumo.indicadores : null,
  };
}
