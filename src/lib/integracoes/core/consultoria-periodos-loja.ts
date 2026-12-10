/**
 * Comparação da loja no período: soma das vitrines incluídas (a mesma seleção da mesa) em dois períodos de mesma
 * duração. Contrato puro, sem banco. Um dia só tem número quando todas as incluídas têm leitura publicada ou zero
 * confirmado; o período só tem total quando todos os dias têm. Ausência nunca vira zero.
 */
import type { MedidaAnalytics, PainelAnalytics, VendasDaFonteAnalytics } from '../ifood/painel-campos';
import { somarVendas } from './consultoria-mesa';

/** Por que uma vitrine entra ou não na leitura do período. */
export type LeituraDaVitrineNoPeriodo = 'com-coleta' | 'sem-autorizacao' | 'identificacao-a-conferir';

export interface VitrineDoPeriodo {
  /** Conexão liberada no recorte da Consultoria. */
  chave: string;
  nome: string;
  marca: string | null;
  incluida: boolean;
  leitura: LeituraDaVitrineNoPeriodo;
  explicacao: string | null;
}

export interface DiaDaLoja {
  dia: string;
  /** Vitrines incluídas com leitura publicada ou zero confirmado no dia. */
  lidas: number;
  /** Chaves das vitrines incluídas sem leitura no dia, na ordem do recorte. */
  semLeitura: string[];
  /** Alguma vitrine lida tem revisão do iFood ainda não publicada: o dia usa a última publicação confirmada. */
  revisaoPendente: boolean;
  /** Soma do dia; nula enquanto alguma vitrine incluída não tiver leitura do dia. */
  vendas: VendasDaFonteAnalytics | null;
}

/** Parte de uma vitrine incluída no período. Cada vitrine tem a sua própria cobertura. */
export interface ComposicaoDaVitrine {
  chave: string;
  /** Dias do período com leitura publicada ou zero confirmado desta vitrine. */
  diasLidos: number;
  /** Algum dia lido tem revisão do iFood ainda não publicada. */
  revisaoPendente: boolean;
  /** Soma da vitrine no período; nula enquanto algum dia dela estiver sem leitura. */
  totais: VendasDaFonteAnalytics | null;
}

export interface PeriodoDaLoja {
  inicio: string;
  fim: string;
  incluidas: number;
  diasEsperados: number;
  diasCompletos: number;
  dias: DiaDaLoja[];
  /** Soma do período; nula enquanto algum dia estiver sem número. */
  totais: VendasDaFonteAnalytics | null;
  /** Uma linha por vitrine incluída, na ordem do recorte. Com todas completas, a soma das linhas é `totais`. */
  composicao: ComposicaoDaVitrine[];
}

/**
 * `vitrines`: todas as liberadas da loja, incluídas ou não, para a tela mostrar o recorte.
 * `selecaoIndisponivel`: a seleção é válida no recorte, mas nenhuma vitrine dela existe nesta loja.
 * Leitura indisponível, recorte grande ou filtro recusado deixa só a comparação da loja indisponível; a da marca continua.
 * Tempo esgotado no banco aborta a transação e torna a consulta inteira indisponível, como na mesa.
 */
export type ComparacaoDaLoja =
  | { ok: true; vitrines: VitrineDoPeriodo[]; selecionado: PeriodoDaLoja; anterior: PeriodoDaLoja }
  | { ok: false; mensagem: string; selecaoIndisponivel?: boolean };

const LIDA = new Set(['publicado', 'vazio-oficial']);

function valor(medida: MedidaAnalytics<string>): string | null {
  return medida.estado === 'disponivel' ? medida.valor : null;
}

/**
 * `incluidas`: vitrines incluídas, na ordem do recorte, com o merchant lido (nulo quando a vitrine não tem coleta).
 * `painel`: leitura do Analytics só dos merchants com coleta; nulo quando nenhuma incluída tem coleta.
 * O total do dia vem da série do painel, que só tem número com todos os merchants lidos. A composição vem das
 * vendas por merchant e dia (`vendasPorFonteEDia`); sem elas, nenhuma vitrine tem total.
 */
export function resumirPeriodoDaLoja(
  intervalo: { inicio: string; fim: string },
  dias: readonly string[],
  incluidas: ReadonlyArray<{ chave: string; merchant: string | null }>,
  painel: Pick<PainelAnalytics, 'cobertura' | 'serie' | 'vendasPorFonteEDia'> | null,
): PeriodoDaLoja {
  const coberturaPorDia = new Map((painel?.cobertura.dias ?? []).map(d => [d.dia, new Map(d.fontes.map(f => [f.chave, f]))]));
  const seriePorDia = new Map((painel?.serie ?? []).map(d => [d.dia, d]));
  const resumo = dias.map((dia): DiaDaLoja => {
    const fontes = coberturaPorDia.get(dia);
    const estadoDe = (merchant: string | null) => merchant === null ? undefined : fontes?.get(merchant);
    const semLeitura = incluidas.filter(v => !LIDA.has(estadoDe(v.merchant)?.estado ?? '')).map(v => v.chave);
    const lidas = incluidas.length - semLeitura.length;
    const ponto = seriePorDia.get(dia);
    let vendas: VendasDaFonteAnalytics | null = null;
    if (incluidas.length > 0 && semLeitura.length === 0 && ponto?.completo) {
      const concluidos = valor(ponto.indicadores.concluidos), cancelados = valor(ponto.indicadores.cancelados);
      // Dia completo sempre traz as contagens; sem elas, o dia não é tratado como lido.
      if (concluidos !== null && cancelados !== null) {
        vendas = { concluidos, cancelados, gmvConcluido: valor(ponto.indicadores.gmvConcluido) };
      }
    }
    const revisaoPendente = incluidas.some(v => {
      const fonte = estadoDe(v.merchant);
      return !!fonte && LIDA.has(fonte.estado) && fonte.revisaoPendente;
    });
    return { dia, lidas, semLeitura, revisaoPendente, vendas };
  });
  const completos = resumo.filter(d => d.vendas !== null);
  const composicao = incluidas.map((v): ComposicaoDaVitrine => {
    const lidos = dias.flatMap(dia => {
      const fonte = v.merchant === null ? undefined : coberturaPorDia.get(dia)?.get(v.merchant);
      const vendas = v.merchant === null ? undefined : painel?.vendasPorFonteEDia?.[dia]?.[v.merchant];
      return fonte && LIDA.has(fonte.estado) && vendas ? [{ vendas, revisaoPendente: fonte.revisaoPendente }] : [];
    });
    return {
      chave: v.chave, diasLidos: lidos.length, revisaoPendente: lidos.some(l => l.revisaoPendente),
      totais: dias.length > 0 && lidos.length === dias.length ? somarVendas(lidos.map(l => l.vendas)) : null,
    };
  });
  return {
    inicio: intervalo.inicio, fim: intervalo.fim, incluidas: incluidas.length,
    diasEsperados: dias.length, diasCompletos: completos.length, dias: resumo,
    totais: dias.length > 0 && completos.length === dias.length ? somarVendas(completos.map(d => d.vendas!)) : null,
    composicao,
  };
}
