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
  ComparacaoDaLoja, ComposicaoDaVitrine, DiaDaLoja, LeituraDaVitrineNoPeriodo, PeriodoDaLoja, VitrineDoPeriodo,
} from '@/lib/integracoes/core/consultoria-periodos-loja';
import { FUSO_DO_PAINEL, type FracaoAnalytics, type MedidaAnalytics, type VendasDaFonteAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { rotulosDaMesa } from './consultoria-mesa';
import { LinhaDosPeriodos } from './consultoria-periodos';
import { CampoDaMarcaDaRede } from './consultoria-rede';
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
/** `marca`: a marca da rede escolhida no período, que segue em toda recarga do período. */
type Recorte = { base: string; loja: { id: string; nome: string }; intervalo: Intervalo; marca?: string };

/** Mesma rota, loja e período, com a marca aberta, a seleção de vitrines (vazia quando inclui todas) e a marca da rede. */
function hrefDoPeriodo({ base, loja, intervalo, marca }: Recorte, fonte: string, vitrines: readonly string[]) {
  return `${base}?${new URLSearchParams([['loja', loja.id], ['fonte', fonte], ['inicio', intervalo.inicio], ['fim', intervalo.fim],
    ...vitrines.map(v => ['vitrines', v]), ...(marca ? [['marca', marca]] : [])])}`;
}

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

/** Parte da vitrine num período: a sua própria cobertura e, só com todos os dias lidos, os seus números. */
function CelulasDaVitrine({ parte, diasEsperados }: { parte: ComposicaoDaVitrine | undefined; diasEsperados: number }) {
  // Números e "Sem dado" não quebram: no celular a tabela rola de lado, como o Dia a dia.
  const valor = 'whitespace-nowrap p-2 text-right tabular-nums';
  const ultimo = 'whitespace-nowrap py-2 pl-2 text-right tabular-nums';
  const totais = parte?.totais ?? null;
  return <>
    <td className="p-2">
      {parte?.diasLidos ?? 0} de {diasEsperados} dias com leitura
      {parte?.revisaoPendente && <span className="block text-xs text-suave">Revisão do iFood em andamento</span>}
    </td>
    {totais ? <>
      <td className={valor}>{quantidadeAnalytics(totais.concluidos)}</td>
      <td className={valor}>{totais.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(totais.gmvConcluido)}</td>
      <td className={ultimo}>{quantidadeAnalytics(totais.cancelados)}</td>
    </> : <>
      <td className={`${valor} text-suave`}>Sem dado</td>
      <td className={`${valor} text-suave`}>Sem dado</td>
      <td className={`${ultimo} text-suave`}>Sem dado</td>
    </>}
  </>;
}

/** Abrir a vitrine como marca no mesmo período; a marca aberta e a vitrine sem coleta não têm link. */
function AcaoDaVitrine({ vitrine, rotulo, fonte, href }: { vitrine: VitrineDoPeriodo | undefined; rotulo: string; fonte: string; href: string }) {
  if (vitrine?.chave === fonte) return <span className="block text-xs font-normal text-suave">Aberta abaixo</span>;
  if (vitrine?.leitura === 'com-coleta') {
    return <Link href={href} prefetch={false} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
      Abrir no período<span className="sr-only">{` · ${rotulo}`}</span>
    </Link>;
  }
  if (!vitrine) return null;
  return <span className="block break-words text-xs font-normal text-suave">
    {vitrine.explicacao ? `${LEITURA[vitrine.leitura]}. ${vitrine.explicacao}` : LEITURA[vitrine.leitura]}
  </span>;
}

/**
 * Por vitrine: a parte de cada vitrine incluída nos dois períodos, na ordem do recorte. Sem participação nem variação:
 * com todas completas, as linhas somam o total da loja; vitrine com dia sem leitura fica sem dado, nunca zero.
 */
function PorVitrine({ vitrines, selecionado, anterior, rotulos, fonte, recorte }: {
  vitrines: VitrineDoPeriodo[]; selecionado: PeriodoDaLoja; anterior: PeriodoDaLoja; rotulos: Map<string, string>; fonte: string; recorte: Recorte;
}) {
  const porChave = new Map(vitrines.map(v => [v.chave, v]));
  const antes = new Map(anterior.composicao.map(c => [c.chave, c]));
  const fora = vitrines.filter(v => !v.incluida);
  // A mesma seleção dos formulários: vazia quando todas estão incluídas.
  const selecao = fora.length ? vitrines.filter(v => v.incluida).map(v => v.chave) : [];
  const datas = (p: PeriodoDaLoja) => `${diaAnalytics(p.inicio)} a ${diaAnalytics(p.fim)}`;
  return <div className="space-y-3">
    <h3 className="text-sm font-semibold text-texto">Por vitrine</h3>
    <p className="text-sm text-suave">A parte de cada vitrine incluída, com a sua própria cobertura. Vitrine com algum dia sem leitura fica sem dado, nunca zero.</p>
    <div role="region" aria-label="Por vitrine nos dois períodos" tabIndex={0} className="overflow-x-auto rounded">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <caption className="sr-only">
          Por vitrine: cobertura, concluídos, GMV e cancelados de cada vitrine incluída no período selecionado, {datas(selecionado)}, e no anterior, {datas(anterior)}
        </caption>
        <thead className="border-b border-linha text-xs text-suave"><tr>
          <th scope="col" className="py-2 pr-3">Vitrine</th><th scope="col" className="p-2">Período</th>
          <th scope="col" className="p-2">Cobertura</th><th scope="col" className="p-2 text-right">Concluídos</th>
          <th scope="col" className="p-2 text-right">GMV concluído</th><th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
        </tr></thead>
        {selecionado.composicao.map(parte => {
          const rotulo = rotulos.get(parte.chave) ?? 'vitrine fora do recorte';
          return <tbody key={parte.chave} className="border-b border-linha last:border-b-0">
            <tr className="align-top">
              <th scope="rowgroup" rowSpan={2} className="w-44 py-2 pr-3 font-medium">
                <span className="block break-words">{rotulo}</span>
                <AcaoDaVitrine vitrine={porChave.get(parte.chave)} rotulo={rotulo} fonte={fonte}
                  href={hrefDoPeriodo(recorte, parte.chave, selecao)} />
              </th>
              <th scope="row" className="p-2 font-normal">Selecionado</th>
              <CelulasDaVitrine parte={parte} diasEsperados={selecionado.diasEsperados} />
            </tr>
            <tr className="align-top">
              <th scope="row" className="p-2 font-normal">Anterior</th>
              <CelulasDaVitrine parte={antes.get(parte.chave)} diasEsperados={anterior.diasEsperados} />
            </tr>
          </tbody>;
        })}
      </table>
    </div>
    {fora.length > 0 && <p className="break-words text-sm text-suave">Fora da soma: {fora.map(v => rotulos.get(v.chave)).join(', ')}.</p>}
  </div>;
}

/** Comparação da loja no período: renderizada no lugar da mesa do dia quando a consulta é de períodos. */
export function LojaNoPeriodo({ resultado, base, parceiro, loja, fonte, ambiente, intervalo, marca }: {
  resultado: ComparacaoDaLoja; base: string; parceiro: string; loja: { id: string; nome: string }; fonte: string;
  ambiente: 'TEST' | 'PRODUCAO'; intervalo: Intervalo; marca?: string;
}) {
  if (!resultado.ok) {
    return <Painel id={ID} titulo={TITULO} acessorio={<Selo>Indisponível</Selo>}>
      <p className="text-sm text-suave">{resultado.mensagem}</p>
      {resultado.selecaoIndisponivel && <Link href={hrefDoPeriodo({ base, loja, intervalo, marca }, fonte, [])} prefetch={false}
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
        <CampoDaMarcaDaRede marca={marca} />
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
      {/* Logo abaixo do total que compõe: quem fez o número vem antes da evolução no tempo. */}
      {selecionado.composicao.length > 0 && <PorVitrine vitrines={vitrines} selecionado={selecionado} anterior={anterior}
        rotulos={rotulos} fonte={fonte} recorte={{ base, loja, intervalo: selecionado, marca }} />}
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
