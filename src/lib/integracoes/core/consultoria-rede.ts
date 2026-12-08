/**
 * Rede no período: soma das lojas do recorte da Consultoria, cada uma com todas as suas vitrines liberadas, nos mesmos
 * dois períodos da comparação da loja. Contrato puro, sem banco. Um dia da rede só tem número quando todas as lojas do
 * recorte têm número no dia; o período só tem total quando todos os dias têm. Loja sem leitura nunca vira zero.
 */
import type { VendasDaFonteAnalytics } from '../ifood/painel-campos';
import { somarVendas } from './consultoria-mesa';
import type { PeriodoDaLoja } from './consultoria-periodos-loja';

export interface LojaDaRede {
  id: string;
  nome: string;
  /** Vitrines liberadas da loja que entram na soma (todas as do recorte nesta loja). */
  vitrines: number;
  /** Explicação quando a leitura desta loja não pôde ser feita: a loja fica sem número nos dois períodos. */
  indisponivel: string | null;
  /** Vitrines liberadas da loja sem coleta (Analytics fora de ATIVO, sem vínculo ou a conferir): a loja fica sem número. */
  semColeta: number;
}

/** Teto de lojas lidas numa consulta da rede: cada loja custa leituras na mesma transação do relatório. */
export const MAX_LOJAS_DA_REDE = 10;

/** Recusa da rede antes de ler qualquer loja, quando o recorte passa do teto; nulo quando cabe. */
export function recusaDaRede(lojas: number): string | null {
  return lojas > MAX_LOJAS_DA_REDE
    ? `A soma da rede lê até ${MAX_LOJAS_DA_REDE} lojas por consulta, e este recorte tem ${lojas}. Abra cada loja pelo seletor.`
    : null;
}

export interface DiaDaRede {
  dia: string;
  /** Lojas com número no dia (todas as suas vitrines lidas). */
  lojasComNumero: number;
  /** Lojas sem número no dia, na ordem da rede. */
  semNumero: string[];
  /** Alguma loja com número no dia usa a última publicação confirmada, com revisão do iFood pendente. */
  revisaoPendente: boolean;
  /** Soma do dia; nula enquanto alguma loja do recorte não tiver número no dia. */
  vendas: VendasDaFonteAnalytics | null;
}

/** Parte de uma loja no período, com a sua própria cobertura de dias. */
export interface ParteDaLojaNaRede {
  lojaId: string;
  diasCompletos: number;
  revisaoPendente: boolean;
  /** Total da loja no período; nulo enquanto algum dia dela estiver sem número. */
  totais: VendasDaFonteAnalytics | null;
}

export interface PeriodoDaRede {
  inicio: string;
  fim: string;
  diasEsperados: number;
  diasCompletos: number;
  dias: DiaDaRede[];
  /** Soma do período; nula enquanto algum dia estiver sem número. Com todas as lojas completas, é a soma de `porLoja`. */
  totais: VendasDaFonteAnalytics | null;
  /** Uma linha por loja do recorte, na ordem da rede. */
  porLoja: ParteDaLojaNaRede[];
}

/**
 * `lojas`: as lojas do recorte, na ordem da rede. `foraDoRecorte`: lojas ativas do parceiro sem marca liberada na
 * Consultoria; ficam fora da soma e aparecem pelo nome, para o total não ser lido como a rede inteira.
 */
export type ComparacaoDaRede =
  | { ok: true; lojas: LojaDaRede[]; foraDoRecorte: Array<{ id: string; nome: string }>; selecionado: PeriodoDaRede; anterior: PeriodoDaRede }
  | { ok: false; mensagem: string };

/** `lojas`: cada loja com o seu resumo do mesmo intervalo, ou nulo quando a leitura dela não pôde ser feita. */
export function resumirPeriodoDaRede(
  intervalo: { inicio: string; fim: string },
  dias: readonly string[],
  lojas: ReadonlyArray<{ lojaId: string; periodo: PeriodoDaLoja | null }>,
): PeriodoDaRede {
  const diasPorLoja = lojas.map(l => ({ lojaId: l.lojaId, dias: new Map((l.periodo?.dias ?? []).map(d => [d.dia, d])) }));
  const resumo = dias.map((dia): DiaDaRede => {
    const doDia = diasPorLoja.map(l => ({ lojaId: l.lojaId, dia: l.dias.get(dia) }));
    const semNumero = doDia.filter(l => !l.dia?.vendas).map(l => l.lojaId);
    const comNumero = doDia.flatMap(l => l.dia?.vendas ? [l.dia] : []);
    return {
      dia, lojasComNumero: comNumero.length, semNumero,
      revisaoPendente: comNumero.some(d => d.revisaoPendente),
      vendas: lojas.length > 0 && semNumero.length === 0 ? somarVendas(comNumero.map(d => d.vendas!)) : null,
    };
  });
  const completos = resumo.filter(d => d.vendas !== null);
  const porLoja = lojas.map((l): ParteDaLojaNaRede => ({
    lojaId: l.lojaId,
    diasCompletos: l.periodo?.diasCompletos ?? 0,
    revisaoPendente: !!l.periodo?.dias.some(d => d.vendas && d.revisaoPendente),
    totais: l.periodo?.totais ?? null,
  }));
  return {
    inicio: intervalo.inicio, fim: intervalo.fim, diasEsperados: dias.length, diasCompletos: completos.length, dias: resumo,
    totais: dias.length > 0 && completos.length === dias.length ? somarVendas(completos.map(d => d.vendas!)) : null,
    porLoja,
  };
}
