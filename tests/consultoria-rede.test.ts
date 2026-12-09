import { describe, expect, it } from 'vitest';
import { somarVendas } from '@/lib/integracoes/core/consultoria-mesa';
import type { DiaDaLoja, PeriodoDaLoja } from '@/lib/integracoes/core/consultoria-periodos-loja';
import {
  filtrarMarcaDaRede, MARCA_FORA_DO_RECORTE, MAX_LOJAS_DA_REDE, recusaDaRede, resumirPeriodoDaRede, type VitrineDoRecorte,
} from '@/lib/integracoes/core/consultoria-rede';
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
      `A soma da rede lê até ${MAX_LOJAS_DA_REDE} lojas por consulta, e esta soma teria ${MAX_LOJAS_DA_REDE + 1}. Abra cada loja pelo seletor.`);
  });
});

describe('marca na rede', () => {
  // Duas lojas do recorte: a Centro tem Burger e uma vitrine sem marca; a Barra tem Burger e Gourmet (inativa).
  const BURGER = { id: 'marca-burger', nome: 'Burger', ativa: true };
  const GOURMET = { id: 'marca-gourmet', nome: 'Gourmet', ativa: false };
  const LOJAS = [{ lojaId: 'centro', conexoes: ['c-burger', 'c-sem'] }, { lojaId: 'barra', conexoes: ['b-gourmet', 'b-burger'] }];
  const VITRINES: VitrineDoRecorte[] = [
    { chave: 'c-burger', lojaId: 'centro', nome: 'Burger Centro', marca: BURGER },
    { chave: 'c-sem', lojaId: 'centro', nome: 'Vitrine sem marca', marca: null },
    { chave: 'b-gourmet', lojaId: 'barra', nome: 'Gourmet Barra', marca: GOURMET },
    { chave: 'b-burger', lojaId: 'barra', nome: 'Burger Barra', marca: BURGER },
  ];

  it('sem marca escolhida soma todas as vitrines de cada loja e oferece as marcas por nome, com o número de lojas', () => {
    for (const marca of [undefined, '']) {
      expect(filtrarMarcaDaRede(LOJAS, VITRINES, marca)).toEqual({
        ok: true, escolhida: null, vitrinesSemMarca: 1, semAMarca: [],
        opcoes: [{ id: 'marca-burger', nome: 'Burger', lojas: 2 }, { id: 'marca-gourmet', nome: 'Gourmet', inativa: true, lojas: 1 }],
        lojas: [{ lojaId: 'centro', conexoes: ['c-burger', 'c-sem'] }, { lojaId: 'barra', conexoes: ['b-gourmet', 'b-burger'] }],
      });
    }
  });

  it('com uma marca soma só as vitrines dela, na ordem do recorte; a loja sem a marca fica fora da soma, pelo id', () => {
    expect(filtrarMarcaDaRede(LOJAS, VITRINES, 'marca-burger')).toMatchObject({
      ok: true, escolhida: { id: 'marca-burger', lojas: 2 }, semAMarca: [], lojas: [
        { lojaId: 'centro', conexoes: ['c-burger'], vitrinesDaMarca: [{ chave: 'c-burger', nome: 'Burger Centro' }] },
        { lojaId: 'barra', conexoes: ['b-burger'], vitrinesDaMarca: [{ chave: 'b-burger', nome: 'Burger Barra' }] },
      ],
    });
    expect(filtrarMarcaDaRede(LOJAS, VITRINES, 'marca-gourmet')).toMatchObject({
      ok: true, escolhida: { id: 'marca-gourmet', inativa: true, lojas: 1 }, semAMarca: ['centro'],
      lojas: [{ lojaId: 'barra', conexoes: ['b-gourmet'] }],
    });
  });

  it('marca fora do recorte, repetida na URL ou de outro tipo é recusada, e as opções continuam para escolher outra', () => {
    for (const marca of ['marca-de-outro-parceiro', ['marca-burger', 'marca-burger'], ['marca-burger'], 42, null]) {
      const r = filtrarMarcaDaRede(LOJAS, VITRINES, marca);
      expect(r).toEqual({ ok: false, mensagem: MARCA_FORA_DO_RECORTE, opcoes: expect.any(Array), vitrinesSemMarca: 1 });
      expect(r.opcoes.map(o => o.id)).toEqual(['marca-burger', 'marca-gourmet']);
    }
  });

  it('o vínculo é o da conexão na própria loja: nome igual não junta vitrines, e conexão ausente ou de outra loja não entra', () => {
    const vitrines: VitrineDoRecorte[] = [
      { chave: 'c-burger', lojaId: 'centro', nome: 'Burger', marca: null },
      // Mesmo nome da marca, outra marca gravada: não se junta à Burger.
      { chave: 'b-burger', lojaId: 'barra', nome: 'Burger', marca: { id: 'marca-burger-2', nome: 'Burger', ativa: true } },
      // A conexão do recorte da Barra aparece ligada a outra loja: fica fora de qualquer marca.
      { chave: 'b-gourmet', lojaId: 'centro', nome: 'Gourmet', marca: GOURMET },
    ];
    expect(filtrarMarcaDaRede(LOJAS, vitrines, undefined)).toMatchObject({
      ok: true, vitrinesSemMarca: 1, opcoes: [{ id: 'marca-burger-2', nome: 'Burger', lojas: 1 }],
    });
    expect(filtrarMarcaDaRede(LOJAS, vitrines, 'marca-gourmet')).toMatchObject({ ok: false, mensagem: MARCA_FORA_DO_RECORTE });
    // Na soma da marca, só a vitrine com o vínculo gravado: a de nome igual ao da marca, sem o vínculo, fica de fora.
    expect(filtrarMarcaDaRede(LOJAS, vitrines, 'marca-burger-2')).toMatchObject({
      ok: true, lojas: [{ lojaId: 'barra', conexoes: ['b-burger'] }], semAMarca: ['centro'],
    });
  });

  it('recorte sem nenhuma marca vinculada não oferece marca e conta as vitrines sem marca', () => {
    const semMarca = VITRINES.map(v => ({ ...v, marca: null }));
    expect(filtrarMarcaDaRede(LOJAS, semMarca, undefined)).toMatchObject({ ok: true, opcoes: [], vitrinesSemMarca: 4 });
    expect(filtrarMarcaDaRede(LOJAS, semMarca, 'marca-burger')).toMatchObject({ ok: false, opcoes: [], vitrinesSemMarca: 4 });
  });
});
