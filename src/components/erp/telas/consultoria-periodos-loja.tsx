/**
 * Loja no período: a soma das vitrines incluídas (a mesma seleção da mesa do dia) no período escolhido e no anterior, de
 * mesma duração. Somente leitura. Dia ou período sem número fica "Sem dado", nunca zero. Sem variação nem percentual:
 * a cobertura dos dois períodos pode divergir, e incluir ou retirar uma vitrine muda o recorte, não é crescimento.
 */
import Link from 'next/link';
import { MARCAR, ROTULO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { GraficoDeColunas, type PontoDoGrafico } from '@/components/erp/ui/grafico-colunas';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import type {
  ComparacaoDaLoja, DiaDaLoja, LeituraDaVitrineNoPeriodo, PeriodoDaLoja,
} from '@/lib/integracoes/core/consultoria-periodos-loja';
import { FUSO_DO_PAINEL, type FracaoAnalytics, type MedidaAnalytics, type VendasDaFonteAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { rotulosDaMesa } from './consultoria-mesa';
import { LinhaDosPeriodos } from './consultoria-periodos';
import { dataCurta } from './faturamento/formato';
import { diaAnalytics, dinheiroAnalytics, quantidadeAnalytics, ticketAnalytics } from './integracoes/formato-analytics';

const LEITURA: Record<LeituraDaVitrineNoPeriodo, string> = {
  'com-coleta': 'Com coleta',
  'sem-autorizacao': 'Coleta não ativa',
  'identificacao-a-conferir': 'Identificação a conferir',
};

const ID = 'consultoria-loja-periodo';
const TITULO = 'Loja no período';

type Intervalo = { inicio: string; fim: string };

const disponivel = <T,>(valor: T): MedidaAnalytics<T> => ({ estado: 'disponivel', valor });

/** Medidas do total do período; nulo quando algum dia ficou sem número. O ticket deriva do próprio total. */
function medidasDoTotal(totais: VendasDaFonteAnalytics | null) {
  if (!totais) return null;
  const semGmv: MedidaAnalytics<never> = { estado: 'sem-dado', motivo: 'valor-nao-informado' };
  const ticket: MedidaAnalytics<FracaoAnalytics> = totais.gmvConcluido === null ? semGmv
    : BigInt(totais.concluidos) > 0n ? disponivel({ numerador: totais.gmvConcluido, denominador: totais.concluidos })
      : { estado: 'sem-dado', motivo: 'sem-pedidos' };
  return {
    concluidos: disponivel(totais.concluidos),
    gmv: totais.gmvConcluido === null ? semGmv : disponivel(totais.gmvConcluido),
    cancelados: disponivel(totais.cancelados),
    ticket,
  };
}

/** Mesma regra da comparação da marca: revisão pendente deixa a cobertura parcial, mesmo com todos os dias lidos. */
function CoberturaDaLoja({ rotulo, periodo }: { rotulo: string; periodo: PeriodoDaLoja }) {
  const revisao = periodo.dias.some(d => d.revisaoPendente);
  const completo = periodo.diasEsperados > 0 && periodo.diasCompletos === periodo.diasEsperados && !revisao;
  const estado = completo ? 'Completo' : periodo.diasCompletos === 0 && !revisao ? 'Sem cobertura' : 'Parcial';
  return <section className="min-w-0 space-y-2 rounded-lg border border-linha p-3">
    <h3 className="text-sm font-semibold text-texto">{rotulo}</h3>
    <p className="text-sm">{diaAnalytics(periodo.inicio)} a {diaAnalytics(periodo.fim)}</p>
    <Selo tom={completo ? 'ok' : 'alerta'}>{estado}</Selo>
    <p className="text-sm">{periodo.diasCompletos} de {periodo.diasEsperados} dias com todas as vitrines lidas</p>
    {revisao && <p className="text-sm text-suave">
      O iFood revisa um ou mais dias: o total usa a última publicação confirmada.
    </p>}
  </section>;
}

/** Por que o dia não tem número: quem ficou sem leitura ou, com todas lidas, um total ainda a conferir. */
function semDadoDoDia(dia: DiaDaLoja, incluidas: number): string {
  return dia.semLeitura.length > 0 ? `Sem dado: ${dia.lidas} de ${incluidas} vitrines com leitura` : 'Sem dado: total do dia a conferir';
}

function EvolucaoDoPeriodo({ periodo, loja }: { periodo: PeriodoDaLoja; loja: string }) {
  const pontos: PontoDoGrafico[] = periodo.dias.map(d => {
    const gmv = d.vendas?.gmvConcluido ?? null;
    // O desenho precisa de número (centavos de um dia cabem com folga); a tabela abaixo mostra o texto exato.
    const valor = gmv === null ? null : Number(gmv);
    return {
      chave: d.dia, rotulo: dataCurta(d.dia), rotuloEixo: String(Number(d.dia.slice(8, 10))),
      valores: { gmv: valor }, total: valor,
      nota: d.vendas === null ? semDadoDoDia(d, periodo.incluidas) : gmv === null ? 'Sem dado: o iFood não informou o GMV do dia' : undefined,
      marca: valor === null ? 'falta' : undefined,
    };
  });
  if (!pontos.some(p => p.total !== null)) {
    return <p className="text-sm text-suave">Nenhum dia do período tem o GMV de todas as vitrines incluídas. O gráfico aparece quando houver ao menos um dia com número.</p>;
  }
  return <GraficoDeColunas titulo={`GMV concluído por dia · ${loja} · ${diaAnalytics(periodo.inicio)} a ${diaAnalytics(periodo.fim)}`}
    series={[{ chave: 'gmv', rotulo: 'GMV concluído', cor: 1 }]} pontos={pontos} legendaDaMarca="Sem dado" />;
}

function DiaADia({ periodo, rotulos, nome }: { periodo: PeriodoDaLoja; rotulos: Map<string, string>; nome: string }) {
  const valor = 'p-2 text-right tabular-nums';
  return <div role="region" aria-label={nome} tabIndex={0} className="overflow-x-auto rounded">
    <table className="w-full min-w-[36rem] text-left text-sm">
      <caption className="sr-only">{nome}: {diaAnalytics(periodo.inicio)} a {diaAnalytics(periodo.fim)}</caption>
      <thead className="border-b border-linha text-xs text-suave"><tr>
        <th scope="col" className="py-2 pr-3">Dia</th><th scope="col" className="p-2">Vitrines com leitura</th>
        <th scope="col" className="p-2 text-right">Concluídos</th><th scope="col" className="p-2 text-right">GMV concluído</th>
        <th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
      </tr></thead>
      <tbody className="divide-y divide-linha">{periodo.dias.map(d => <tr key={d.dia} className="align-top">
        <th scope="row" className="whitespace-nowrap py-2 pr-3 font-medium"><time dateTime={d.dia}>{dataCurta(d.dia)}</time></th>
        <td className="p-2">
          {d.lidas} de {periodo.incluidas}
          {d.semLeitura.length > 0 && <span className="block break-words text-xs text-suave">
            Sem leitura: {d.semLeitura.map(chave => rotulos.get(chave) ?? 'vitrine fora do recorte').join(', ')}
          </span>}
          {d.revisaoPendente && <span className="block text-xs text-suave">Revisão do iFood em andamento</span>}
        </td>
        {d.vendas ? <>
          <td className={valor}>{quantidadeAnalytics(d.vendas.concluidos)}</td>
          <td className={`whitespace-nowrap ${valor}`}>{d.vendas.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(d.vendas.gmvConcluido)}</td>
          <td className="py-2 pl-2 text-right tabular-nums">{quantidadeAnalytics(d.vendas.cancelados)}</td>
        </> : <>
          <td className={`${valor} text-suave`}>Sem dado</td>
          <td className={`${valor} text-suave`}>Sem dado</td>
          <td className="py-2 pl-2 text-right text-suave">Sem dado</td>
        </>}
      </tr>)}</tbody>
    </table>
  </div>;
}

/** Comparação da loja no período: renderizada no lugar da mesa do dia quando a consulta é de períodos. */
export function LojaNoPeriodo({ resultado, base, parceiro, loja, fonte, ambiente, intervalo }: {
  resultado: ComparacaoDaLoja; base: string; parceiro: string; loja: { id: string; nome: string }; fonte: string;
  ambiente: 'TEST' | 'PRODUCAO'; intervalo: Intervalo;
}) {
  if (!resultado.ok) {
    const todas = new URLSearchParams({ loja: loja.id, fonte, inicio: intervalo.inicio, fim: intervalo.fim });
    return <Painel id={ID} titulo={TITULO} acessorio={<Selo>Indisponível</Selo>}>
      <p className="text-sm text-suave">{resultado.mensagem}</p>
      {resultado.selecaoIndisponivel && <Link href={`${base}?${todas}`} prefetch={false}
        className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Incluir todas as vitrines liberadas</Link>}
    </Painel>;
  }
  const { vitrines, selecionado, anterior } = resultado;
  const rotulos = rotulosDaMesa(vitrines);
  const incluidas = vitrines.filter(v => v.incluida).length;
  const atual = medidasDoTotal(selecionado.totais), antes = medidasDoTotal(anterior.totais);
  return <Painel id={ID} titulo={TITULO} subtitulo="Soma das vitrines incluídas no período escolhido e no anterior, de mesma duração.">
    <div className="space-y-5">
      <p className="break-words text-sm text-texto">
        {parceiro} › {loja.nome} › {incluidas} de {vitrines.length} {vitrines.length === 1 ? 'vitrine' : 'vitrines'} · iFood Analytics · {ambiente === 'TEST' ? 'TEST' : 'Produção'} · {FUSO_DO_PAINEL}
      </p>
      {vitrines.length > 1 && <form key={`${selecionado.inicio}-${selecionado.fim}-${vitrines.map(v => `${v.chave}:${v.incluida}`).join()}`}
        action={base} method="get" className="flex flex-wrap items-end gap-3" aria-label="Vitrines da loja no período">
        <input type="hidden" name="loja" value={loja.id} />
        <input type="hidden" name="fonte" value={fonte} />
        <input type="hidden" name="inicio" value={selecionado.inicio} />
        <input type="hidden" name="fim" value={selecionado.fim} />
        <fieldset className="min-w-0 space-y-1">
          <legend className={ROTULO}>Vitrines no total</legend>
          {vitrines.map((v, i) => <div key={v.chave} className="min-w-0">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input className={MARCAR} type="checkbox" name="vitrines" value={v.chave} defaultChecked={v.incluida}
                aria-describedby={`${ID}-leitura-${i}`} />
              <span className="min-w-0 break-words">{rotulos.get(v.chave)}</span>
            </label>
            <p id={`${ID}-leitura-${i}`} className="break-words pl-7 text-[12px] text-suave">
              {v.explicacao ? `${LEITURA[v.leitura]}. ${v.explicacao}` : LEITURA[v.leitura]}
            </p>
          </div>)}
          <p className="text-[12px] text-suave">Sem nenhuma marcada, a soma volta a incluir todas.</p>
        </fieldset>
        <button type="submit" className={classeDeBotao('secundario')}>Atualizar vitrines</button>
      </form>}
      <div className="grid gap-3 md:grid-cols-2">
        <CoberturaDaLoja rotulo="Período selecionado" periodo={selecionado} />
        <CoberturaDaLoja rotulo="Período anterior" periodo={anterior} />
      </div>
      <div className="space-y-2">
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">Totais da loja nos dois períodos</caption>
          <thead><tr>
            <th scope="col" className="w-2/5 py-2 text-left">Indicador</th>
            <th scope="col" className="p-2 text-right">Selecionado</th><th scope="col" className="p-2 text-right">Anterior</th>
          </tr></thead>
          <tbody>
            <LinhaDosPeriodos rotulo="Concluídos" selecionado={atual?.concluidos} anterior={antes?.concluidos} formatar={quantidadeAnalytics} />
            <LinhaDosPeriodos rotulo="GMV de pedidos concluídos" selecionado={atual?.gmv} anterior={antes?.gmv} formatar={dinheiroAnalytics} />
            <LinhaDosPeriodos rotulo="Cancelados" selecionado={atual?.cancelados} anterior={antes?.cancelados} formatar={quantidadeAnalytics} />
            <LinhaDosPeriodos rotulo="Ticket dos concluídos" selecionado={atual?.ticket} anterior={antes?.ticket} formatar={ticketAnalytics} />
          </tbody>
        </table>
        <p className="text-sm text-suave">Os dois períodos usam as mesmas vitrines. Incluir ou retirar uma vitrine muda o recorte, não é crescimento.</p>
      </div>
      <section aria-labelledby={`${ID}-evolucao`} className="space-y-3">
        <h3 id={`${ID}-evolucao`} className="text-sm font-semibold text-texto">Evolução do período selecionado</h3>
        <EvolucaoDoPeriodo periodo={selecionado} loja={loja.nome} />
        <h3 className="text-sm font-semibold text-texto">Dia a dia</h3>
        <DiaADia periodo={selecionado} rotulos={rotulos} nome="Dia a dia do período selecionado" />
      </section>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-texto">Conferir os dias do período anterior</summary>
        <DiaADia periodo={anterior} rotulos={rotulos} nome="Dia a dia do período anterior" />
      </details>
    </div>
  </Painel>;
}
