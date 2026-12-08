import { describe, expect, it } from 'vitest';
import { resumirPeriodoDaLoja } from '@/lib/integracoes/core/consultoria-periodos-loja';
import type { EstadoCoberturaAnalytics, IndicadoresAnalytics, MedidaAnalytics, PainelAnalytics } from '@/lib/integracoes/ifood/painel-campos';

const d = (valor: string): MedidaAnalytics<string> => ({ estado: 'disponivel', valor });
const semDado: MedidaAnalytics<never> = { estado: 'sem-dado', motivo: 'cobertura-parcial' };

function indicadores(concluidos: string, gmv: string | null, cancelados: string): IndicadoresAnalytics {
  return {
    gmv: semDado, gmvSemEntrega: semDado, gmvCancelado: semDado, pedidos: semDado,
    gmvConcluido: gmv === null ? { estado: 'sem-dado', motivo: 'valor-nao-informado' } : d(gmv),
    concluidos: d(concluidos), cancelados: d(cancelados), ticketConcluidos: semDado, taxaCancelamento: semDado,
  } as IndicadoresAnalytics;
}
const vazio = { gmv: semDado, gmvSemEntrega: semDado, gmvConcluido: semDado, gmvCancelado: semDado, pedidos: semDado,
  concluidos: semDado, cancelados: semDado, ticketConcluidos: semDado, taxaCancelamento: semDado } as IndicadoresAnalytics;

type Fonte = [merchant: string, estado: EstadoCoberturaAnalytics, revisaoPendente?: boolean];
function painel(dias: Array<{ dia: string; fontes: Fonte[]; indicadores?: IndicadoresAnalytics }>): Pick<PainelAnalytics, 'cobertura' | 'serie'> {
  const lida = (e: EstadoCoberturaAnalytics) => e === 'publicado' || e === 'vazio-oficial';
  const coberturaDias = dias.map(({ dia, fontes }) => ({
    dia, completo: fontes.length > 0 && fontes.every(([, e]) => lida(e)),
    fontes: fontes.map(([chave, estado, revisaoPendente = false]) => ({ chave, estado, publicadaEm: lida(estado) ? `${dia}T12:00:00Z` : null, revisaoPendente })),
  }));
  return {
    cobertura: { completa: coberturaDias.every(d => d.completo), diasEsperados: dias.length, diasCompletos: coberturaDias.filter(d => d.completo).length,
      fontesSelecionadas: dias[0]?.fontes.length ?? 0, paresEsperados: 0, paresCobertos: 0, dias: coberturaDias },
    serie: coberturaDias.map((c, i) => ({ dia: c.dia, completo: c.completo, indicadores: c.completo ? dias[i].indicadores ?? vazio : vazio })),
  };
}

const intervalo = { inicio: '2026-11-25', fim: '2026-11-26' };
const dias = ['2026-11-25', '2026-11-26'];
const incluidas = [{ chave: 'gourmet', merchant: 'm-1' }, { chave: 'burger', merchant: 'm-2' }];

describe('comparação da loja no período', () => {
  it('soma o período só quando todas as vitrines incluídas têm leitura em todos os dias', () => {
    const completo = resumirPeriodoDaLoja(intervalo, dias, incluidas, painel([
      { dia: dias[0], fontes: [['m-1', 'publicado'], ['m-2', 'vazio-oficial']], indicadores: indicadores('48', '258040', '1') },
      { dia: dias[1], fontes: [['m-1', 'publicado'], ['m-2', 'publicado']], indicadores: indicadores('62', '306700', '0') },
    ]));
    expect(completo).toEqual({
      inicio: intervalo.inicio, fim: intervalo.fim, incluidas: 2, diasEsperados: 2, diasCompletos: 2,
      dias: [
        { dia: dias[0], lidas: 2, semLeitura: [], revisaoPendente: false, vendas: { concluidos: '48', gmvConcluido: '258040', cancelados: '1' } },
        { dia: dias[1], lidas: 2, semLeitura: [], revisaoPendente: false, vendas: { concluidos: '62', gmvConcluido: '306700', cancelados: '0' } },
      ],
      totais: { concluidos: '110', gmvConcluido: '564740', cancelados: '1' },
    });
  });

  it('dia sem leitura de uma vitrine fica sem número e nomeia a vitrine; o período não tem total', () => {
    const parcial = resumirPeriodoDaLoja(intervalo, dias, incluidas, painel([
      { dia: dias[0], fontes: [['m-1', 'publicado'], ['m-2', 'publicado']], indicadores: indicadores('10', '5000', '0') },
      { dia: dias[1], fontes: [['m-1', 'publicado'], ['m-2', 'ausente']] },
    ]));
    expect(parcial.dias[1]).toEqual({ dia: dias[1], lidas: 1, semLeitura: ['burger'], revisaoPendente: false, vendas: null });
    expect(parcial).toMatchObject({ diasCompletos: 1, totais: null });
  });

  it('vitrine incluída sem coleta não vira zero: nenhum dia tem número', () => {
    const semColeta = [{ chave: 'gourmet', merchant: 'm-1' }, { chave: 'executivo', merchant: null }];
    const r = resumirPeriodoDaLoja(intervalo, dias, semColeta, painel([
      { dia: dias[0], fontes: [['m-1', 'publicado']], indicadores: indicadores('10', '5000', '0') },
      { dia: dias[1], fontes: [['m-1', 'publicado']], indicadores: indicadores('12', '6000', '0') },
    ]));
    expect(r.dias.map(x => [x.lidas, x.semLeitura, x.vendas])).toEqual([[1, ['executivo'], null], [1, ['executivo'], null]]);
    expect(r).toMatchObject({ diasCompletos: 0, totais: null });
    expect(resumirPeriodoDaLoja(intervalo, dias, [{ chave: 'executivo', merchant: null }], null))
      .toMatchObject({ incluidas: 1, diasCompletos: 0, totais: null, dias: [{ lidas: 0, semLeitura: ['executivo'] }, { lidas: 0 }] });
    expect(resumirPeriodoDaLoja(intervalo, dias, [], null)).toMatchObject({ incluidas: 0, diasCompletos: 0, totais: null });
  });

  it('GMV sem valor informado deixa o GMV do período sem dado, mas as contagens somam', () => {
    const r = resumirPeriodoDaLoja(intervalo, dias, incluidas, painel([
      { dia: dias[0], fontes: [['m-1', 'publicado'], ['m-2', 'publicado']], indicadores: indicadores('3', null, '1') },
      { dia: dias[1], fontes: [['m-1', 'publicado'], ['m-2', 'publicado']], indicadores: indicadores('4', '900', '0') },
    ]));
    expect(r.totais).toEqual({ concluidos: '7', gmvConcluido: null, cancelados: '1' });
  });

  it('revisão pendente só marca o dia quando a vitrine foi lida; vínculo a conferir não conta como leitura', () => {
    const r = resumirPeriodoDaLoja(intervalo, dias, incluidas, painel([
      { dia: dias[0], fontes: [['m-1', 'publicado', true], ['m-2', 'publicado']], indicadores: indicadores('1', '100', '0') },
      { dia: dias[1], fontes: [['m-1', 'versao-pendente', true], ['m-2', 'vinculo-ambiguo']] },
    ]));
    expect(r.dias.map(x => [x.revisaoPendente, x.lidas, x.semLeitura])).toEqual([[true, 2, []], [false, 0, ['gourmet', 'burger']]]);
    expect(r.dias[0].vendas).toEqual({ concluidos: '1', gmvConcluido: '100', cancelados: '0' });
  });

  it('dia que a série não confirmou como completo não recebe número, mesmo com a cobertura das vitrines', () => {
    const base = painel([{ dia: dias[0], fontes: [['m-1', 'publicado'], ['m-2', 'publicado']], indicadores: indicadores('1', '100', '0') }]);
    const r = resumirPeriodoDaLoja({ inicio: dias[0], fim: dias[0] }, [dias[0]], incluidas, { ...base, serie: [{ ...base.serie[0], completo: false }] });
    expect(r).toMatchObject({ diasCompletos: 0, totais: null, dias: [{ lidas: 2, vendas: null }] });
  });
});
