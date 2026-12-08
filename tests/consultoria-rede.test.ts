import { describe, expect, it } from 'vitest';
import { somarVendas } from '@/lib/integracoes/core/consultoria-mesa';
import type { DiaDaLoja, PeriodoDaLoja } from '@/lib/integracoes/core/consultoria-periodos-loja';
import { MAX_LOJAS_DA_REDE, recusaDaRede, resumirPeriodoDaRede } from '@/lib/integracoes/core/consultoria-rede';
import type { VendasDaFonteAnalytics } from '@/lib/integracoes/ifood/painel-campos';

const DIAS = ['2026-11-01', '2026-11-02'];
const v = (concluidos: number, gmv: number | null, cancelados = 0): VendasDaFonteAnalytics =>
  ({ concluidos: String(concluidos), gmvConcluido: gmv === null ? null : String(gmv), cancelados: String(cancelados) });

function periodo(porDia: Array<VendasDaFonteAnalytics | null>, revisao: boolean[] = []): PeriodoDaLoja {
  const dias = DIAS.map((dia, i): DiaDaLoja => ({
    dia, lidas: porDia[i] ? 1 : 0, semLeitura: porDia[i] ? [] : ['vitrine'], revisaoPendente: !!revisao[i], vendas: porDia[i],
  }));
  const completos = dias.filter(d => d.vendas);
  return {
    inicio: DIAS[0], fim: DIAS[1], incluidas: 1, diasEsperados: 2, diasCompletos: completos.length, dias,
    totais: completos.length === 2 ? somarVendas(completos.map(d => d.vendas!)) : null, composicao: [],
  };
}
const intervalo = { inicio: DIAS[0], fim: DIAS[1] };

describe('Rede no período', () => {
  it('soma as lojas por dia e no período; a soma das lojas é o total da rede', () => {
    const r = resumirPeriodoDaRede(intervalo, DIAS, [
      { lojaId: 'A', periodo: periodo([v(10, 1000, 1), v(0, 0)]) },
      { lojaId: 'B', periodo: periodo([v(5, 700), v(3, 300, 2)]) },
    ]);
    expect(r.dias.map(d => d.vendas)).toEqual([v(15, 1700, 1), v(3, 300, 2)]);
    expect(r).toMatchObject({ diasEsperados: 2, diasCompletos: 2, totais: v(18, 2000, 3) });
    expect(r.porLoja).toEqual([
      { lojaId: 'A', diasCompletos: 2, revisaoPendente: false, totais: v(10, 1000, 1) },
      { lojaId: 'B', diasCompletos: 2, revisaoPendente: false, totais: v(8, 1000, 2) },
    ]);
    expect(somarVendas(r.porLoja.map(l => l.totais!))).toEqual(r.totais);
  });

  it('loja sem número num dia deixa o dia e o período sem total, sem virar zero', () => {
    const r = resumirPeriodoDaRede(intervalo, DIAS, [
      { lojaId: 'A', periodo: periodo([v(10, 1000), v(4, 400)]) },
      { lojaId: 'B', periodo: periodo([null, v(3, 300)]) },
    ]);
    expect(r.dias[0]).toMatchObject({ lojasComNumero: 1, semNumero: ['B'], vendas: null });
    expect(r.dias[1]).toMatchObject({ lojasComNumero: 2, semNumero: [], vendas: v(7, 700) });
    expect(r).toMatchObject({ diasCompletos: 1, totais: null });
    expect(r.porLoja[1]).toMatchObject({ lojaId: 'B', diasCompletos: 1, totais: null });
  });

  it('loja com leitura indisponível fica sem número nos dois dias; GMV sem valor deixa o GMV sem valor', () => {
    const indisponivel = resumirPeriodoDaRede(intervalo, DIAS, [
      { lojaId: 'A', periodo: periodo([v(1, 100), v(1, 100)]) }, { lojaId: 'B', periodo: null },
    ]);
    expect(indisponivel.dias.map(d => d.semNumero)).toEqual([['B'], ['B']]);
    expect(indisponivel.porLoja[1]).toEqual({ lojaId: 'B', diasCompletos: 0, revisaoPendente: false, totais: null });
    expect(indisponivel.totais).toBeNull();
    const semGmv = resumirPeriodoDaRede(intervalo, DIAS, [
      { lojaId: 'A', periodo: periodo([v(1, 100), v(1, 100)]) }, { lojaId: 'B', periodo: periodo([v(2, null), v(0, 0)]) },
    ]);
    expect(semGmv.totais).toEqual(v(4, null));
  });

  it('revisão pendente só conta em dia com número; sem lojas não há total', () => {
    const r = resumirPeriodoDaRede(intervalo, DIAS, [
      { lojaId: 'A', periodo: periodo([v(1, 100), null], [false, true]) },
      { lojaId: 'B', periodo: periodo([v(1, 100), v(1, 100)], [true, false]) },
    ]);
    expect(r.dias.map(d => d.revisaoPendente)).toEqual([true, false]);
    expect(r.porLoja.map(l => l.revisaoPendente)).toEqual([false, true]);
    expect(resumirPeriodoDaRede(intervalo, DIAS, [])).toMatchObject({ diasCompletos: 0, totais: null, porLoja: [] });
  });
});

describe('teto de lojas da rede', () => {
  it('recusa antes de ler quando o recorte passa do teto, e aceita até o teto', () => {
    expect(recusaDaRede(2)).toBeNull();
    expect(recusaDaRede(MAX_LOJAS_DA_REDE)).toBeNull();
    expect(recusaDaRede(MAX_LOJAS_DA_REDE + 1)).toBe(
      `A soma da rede lê até ${MAX_LOJAS_DA_REDE} lojas por consulta, e este recorte tem ${MAX_LOJAS_DA_REDE + 1}. Abra cada loja pelo seletor.`);
  });
});
