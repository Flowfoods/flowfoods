import Link from 'next/link';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import type { ResultadoConsultoriaDelivery } from '@/lib/integracoes/core/consultoria-delivery';
import { MAX_DIAS_COMPARACAO, type PeriodoDaConsultoria } from '@/lib/integracoes/core/consultoria-periodos';
import {
  deslocarDiaDoPainel, FUSO_DO_PAINEL, ontemDoPainelAnalytics, type EstadoCoberturaAnalytics, type MedidaAnalytics,
} from '@/lib/integracoes/ifood/painel-campos';
import { diaAnalytics, dinheiroAnalytics, instanteAnalytics, quantidadeAnalytics, ticketAnalytics } from './integracoes/formato-analytics';
import { MedidaDoPainel } from './integracoes/painel-medidas';
import { CamposDaSelecaoDaMesa } from './consultoria-mesa';
import { CampoDaMarcaDaRede } from './consultoria-rede';

const ESTADOS_DO_DIA: Record<EstadoCoberturaAnalytics, string> = {
  publicado: 'Leitura publicada', 'vazio-oficial': 'Zero confirmado', ausente: 'Sem leitura',
  'vinculo-ambiguo': 'Vínculo a conferir', 'identidade-incompativel': 'Identidade da leitura a conferir',
  'versao-pendente': 'Aguardando publicação',
};

function Cobertura({ rotulo, periodo }: { rotulo: string; periodo: PeriodoDaConsultoria }) {
  const completa = periodo.diasCobertos === periodo.diasEsperados;
  const revisao = periodo.dias.some(d => d.revisaoPendente);
  const haFalha = periodo.dias.some(d => d.falhaDaTentativa);
  const estado = haFalha ? 'Falha na leitura' : completa && !revisao ? 'Completo' : periodo.diasCobertos === 0 && !revisao ? 'Sem cobertura' : 'Parcial';
  return <section className="min-w-0 space-y-2 rounded-lg border border-linha p-3">
    <h3 className="text-sm font-semibold text-texto">{rotulo}</h3>
    <p className="text-sm">{diaAnalytics(periodo.inicio)} a {diaAnalytics(periodo.fim)}</p>
    <Selo tom={haFalha ? 'erro' : estado === 'Completo' ? 'ok' : 'alerta'}>{estado}</Selo>
    <p className="text-sm">{periodo.diasCobertos} de {periodo.diasEsperados} dias com leitura publicada</p>
    {revisao && <p className="text-sm text-suave">Há revisão pendente. Os dias cobertos usam a última versão publicada.</p>}
    {haFalha && <p className="text-sm text-suave">A última tentativa falhou em pelo menos um dia. A cobertura considera as publicações já confirmadas.</p>}
    <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-texto">Conferir dias e publicações</summary>
      <ul className="space-y-2 text-sm text-suave">{periodo.dias.map(d => <li key={d.dia}>
        <time dateTime={d.dia}>{diaAnalytics(d.dia)}</time> · {ESTADOS_DO_DIA[d.estado]}
        {d.publicadaEm && <> · {instanteAnalytics(d.publicadaEm)}</>}
        {d.revisaoPendente && ' · Revisão pendente'}
        {d.falhaDaTentativa && <> · Falha na última tentativa. {d.falhaDaTentativa}</>}
      </li>)}</ul>
    </details>
  </section>;
}

/** Uma medida nos dois períodos; sem medida, a cobertura do período não fechou (nunca zero). */
export function LinhaDosPeriodos<T>({ rotulo, selecionado, anterior, formatar }: {
  rotulo: string; selecionado?: MedidaAnalytics<T>; anterior?: MedidaAnalytics<T>; formatar: (valor: T) => string;
}) {
  return <tr className="border-t border-linha align-top">
    <th scope="row" className="py-3 pr-2 text-left font-medium">{rotulo}</th>
    {[selecionado, anterior].map((medida, i) => <td key={i} className="break-words p-2 text-right tabular-nums">
      {medida ? <MedidaDoPainel medida={medida} formatar={formatar} /> : 'Cobertura incompleta'}
    </td>)}
  </tr>;
}

/** `marca`: a marca da rede escolhida no período; segue ao trocar o período e não volta ao dia. */
export function CompararPeriodos({ resultado, base, marca }: {
  resultado: Extract<ResultadoConsultoriaDelivery, { ok: true }>; base: string; marca?: string;
}) {
  const { comparacao, loja, fonte, dia, ambiente, vitrinesDaMesa } = resultado;
  const datas = comparacao?.selecionado;
  const atual = comparacao?.selecionado.indicadores, anterior = comparacao?.anterior.indicadores;
  // A seleção de vitrines passa do dia ao período e volta: a mesa e a loja no período somam o mesmo recorte.
  const retorno = new URLSearchParams([['loja', loja.id], ['fonte', fonte.chave], ['dia', dia], ...vitrinesDaMesa.map(v => ['vitrines', v])]);
  const ultimaData = ontemDoPainelAnalytics();
  return <Painel titulo="Comparação de períodos" subtitulo={`Escolha até ${MAX_DIAS_COMPARACAO} dias concluídos. A comparação usa os dias imediatamente anteriores, com a mesma duração.`}>
    <div className="space-y-4">
      <form key={`${dia}-${datas?.inicio}-${datas?.fim}`} action={base} method="get" className="flex flex-wrap items-end gap-3" aria-label="Comparar períodos">
        <input type="hidden" name="loja" value={loja.id} />
        <input type="hidden" name="fonte" value={fonte.chave} />
        <CamposDaSelecaoDaMesa vitrines={vitrinesDaMesa} />
        <CampoDaMarcaDaRede marca={marca} />
        <Campo id="consultoria-inicio" rotulo="De">
          <input id="consultoria-inicio" name="inicio" type="date" required max={ultimaData} defaultValue={datas?.inicio ?? deslocarDiaDoPainel(dia, -6)} className={CAMPO} />
        </Campo>
        <Campo id="consultoria-fim" rotulo="Até">
          <input id="consultoria-fim" name="fim" type="date" required max={ultimaData} defaultValue={datas?.fim ?? dia} className={CAMPO} />
        </Campo>
        <button type="submit" className={classeDeBotao('secundario')}>Comparar períodos</button>
      </form>
      {comparacao && <>
        <p className="break-words text-sm text-texto">{loja.nome} · {fonte.marca && fonte.marca !== fonte.nome ? `${fonte.marca} · ` : ''}{fonte.nome} · iFood Analytics · {ambiente === 'TEST' ? 'TEST' : 'Produção'} · {FUSO_DO_PAINEL}</p>
        <div className="grid gap-3 md:grid-cols-2">
          <Cobertura rotulo="Período selecionado" periodo={comparacao.selecionado} />
          <Cobertura rotulo="Período anterior" periodo={comparacao.anterior} />
        </div>
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">Indicadores dos dois períodos da mesma origem</caption>
          <thead><tr><th scope="col" className="w-2/5 py-2 text-left">Indicador</th><th scope="col" className="p-2 text-right">Selecionado</th><th scope="col" className="p-2 text-right">Anterior</th></tr></thead>
          <tbody>
            <LinhaDosPeriodos rotulo="GMV de pedidos concluídos" selecionado={atual?.gmvConcluido} anterior={anterior?.gmvConcluido} formatar={dinheiroAnalytics} />
            <LinhaDosPeriodos rotulo="Pedidos" selecionado={atual?.pedidos} anterior={anterior?.pedidos} formatar={quantidadeAnalytics} />
            <LinhaDosPeriodos rotulo="Concluídos" selecionado={atual?.concluidos} anterior={anterior?.concluidos} formatar={quantidadeAnalytics} />
            <LinhaDosPeriodos rotulo="Cancelados" selecionado={atual?.cancelados} anterior={anterior?.cancelados} formatar={quantidadeAnalytics} />
            <LinhaDosPeriodos rotulo="Ticket dos concluídos" selecionado={atual?.ticketConcluidos} anterior={anterior?.ticketConcluidos} formatar={ticketAnalytics} />
          </tbody>
        </table>
        <Link href={`${base}?${retorno}`} className={LINK_DE_TEXTO}>Consultar o último dia do período</Link>
      </>}
    </div>
  </Painel>;
}
