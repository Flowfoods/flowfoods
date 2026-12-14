import Link from 'next/link';
import type { ReactNode } from 'react';
import { Campo, CAMPO, MARCAR, ROTULO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Painel, Selo, type Tom } from '@/components/erp/ui/superficies';
import { rotularOrigensDaConsultoria } from '@/lib/erp/consultoria-rotulos';
import {
  contribuicoesForaDaSelecao, somarVendas, vitrineAConferir, vitrineComDiferenca, vitrineLida,
  type LeituraDaVitrine, type MesaDeFechamento, type ResultadoDaMesa, type SituacaoDaMesa, type VitrineDaMesa,
} from '@/lib/integracoes/core/consultoria-mesa';
import { FUSO_DO_PAINEL, ontemDoPainelAnalytics, type VendasDaFonteAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import { APRESENTACAO_DA_COBERTURA, diaAnalytics, dinheiroAnalytics, instanteAnalytics, quantidadeAnalytics } from './integracoes/formato-analytics';
import { DoPedidoAoDinheiroDaMesa } from './consultoria-mesa-financeiro';

/**
 * Na mesa, os estados de cobertura têm nomes distintos: coleta não ativa, sem leitura, zero confirmado.
 * "Coleta não ativa" cobre vínculo desligado, módulo pausado, autorização pendente e erro de permissão; a explicação diz qual.
 */
const LEITURA: Record<LeituraDaVitrine, { texto: string; tom: Tom }> = {
  ...APRESENTACAO_DA_COBERTURA,
  'vazio-oficial': { texto: 'Leitura confirmada: zero', tom: 'ok' },
  ausente: { texto: 'Sem leitura', tom: 'neutro' },
  'sem-autorizacao': { texto: 'Coleta não ativa', tom: 'neutro' },
  'identificacao-a-conferir': { texto: 'Identificação a conferir', tom: 'alerta' },
};

const SITUACAO: Record<SituacaoDaMesa, { rotulo: string; tom: Tom }> = {
  pronto: { rotulo: 'Pronto para conferir', tom: 'ok' },
  parcial: { rotulo: 'Cobertura parcial', tom: 'alerta' },
  diferenca: { rotulo: 'Diferença a explicar', tom: 'alerta' },
};

type Recorte = { base: string; loja: { id: string; nome: string }; fonte: string; dia: string; ambiente: 'TEST' | 'PRODUCAO' };

/** Mesmo rótulo da seleção de marca, inclusive para homônimos. A comparação da loja no período usa o mesmo. */
export function rotulosDaMesa(vitrines: ReadonlyArray<Pick<VitrineDaMesa, 'chave' | 'nome' | 'marca'>>): Map<string, string> {
  return new Map(rotularOrigensDaConsultoria(vitrines.map(v => ({
    id: v.chave, rotulo: v.marca && v.marca !== v.nome ? `${v.marca} · ${v.nome}` : v.nome,
  }))).map(o => [o.id, o.rotulo]));
}

export function CamposDaSelecaoDaMesa({ vitrines }: { vitrines: string[] }) {
  return <>{vitrines.map(chave => <input key={chave} type="hidden" name="vitrines" value={chave} />)}</>;
}

function hrefDoRecorte({ base, loja, fonte, dia }: Recorte, vitrines: string[]) {
  return `${base}?${new URLSearchParams([['loja', loja.id], ['fonte', fonte], ['dia', dia], ...vitrines.map(v => ['vitrines', v])])}`;
}

const pedidos = (valor: string | null) => valor === null ? 'sem total' : `${quantidadeAnalytics(valor)} concluídos`;

/** Números da publicação anterior que a releitura substituiu, para comparar com o que já foi conferido. */
function antesDaReleitura(r: NonNullable<VitrineDaMesa['releitura']>): string {
  const partes = [pedidos(r.concluidosAnterior)];
  partes.push(r.gmvConcluidoAnterior === null ? 'GMV sem dado' : `${dinheiroAnalytics(r.gmvConcluidoAnterior)} de GMV`);
  if (r.canceladosAnterior !== null) partes.push(`${quantidadeAnalytics(r.canceladosAnterior)} cancelados`);
  return partes.join(', ');
}

function motivoDaPendencia(v: VitrineDaMesa): string {
  if (vitrineLida(v) && v.revisaoPendente) return 'Há uma releitura em revisão. Os valores são da última publicação confirmada.';
  if (vitrineLida(v) && v.releitura) {
    return `O iFood revisou o dia depois da publicação anterior. O total usa a geração ${v.releitura.geracaoAtual}; antes, na geração ${v.releitura.geracaoAnterior}: ${antesDaReleitura(v.releitura)}. Se o dia já foi conferido, compare com a versão anterior.`;
  }
  const leitura = LEITURA[v.leitura].texto;
  return v.explicacao ? `${leitura}. ${v.explicacao}` : `${leitura}.`;
}

function OQuePossoConferir({ mesa, rotulos, recorte }: { mesa: MesaDeFechamento; rotulos: Map<string, string>; recorte: Recorte }) {
  const incluidas = mesa.vitrines.filter(v => v.incluida);
  const lidas = incluidas.filter(vitrineLida);
  const pendentes = incluidas.filter(v => !vitrineLida(v) || vitrineComDiferenca(v));
  const { cobertura } = mesa;
  const aEncaminhar = incluidas.some(vitrineAConferir);
  // Revisão pendente ainda não entrou no total; releitura publicada já entrou. As duas mensagens não se misturam.
  const emRevisao = incluidas.some(v => vitrineLida(v) && v.revisaoPendente);
  const relidas = incluidas.some(v => vitrineLida(v) && v.releitura !== null);
  return <section aria-labelledby="mesa-agora" className="space-y-2 rounded-lg border border-linha p-3">
    <h3 id="mesa-agora" className="text-sm font-semibold text-texto">O que posso conferir agora?</h3>
    {mesa.situacao === 'pronto' && <p className="text-sm leading-relaxed text-texto">
      {cobertura.incluidas === 1 ? 'A vitrine incluída tem' : `As ${cobertura.incluidas} vitrines incluídas têm`} leitura publicada do dia.
      Abra um total para ver de onde vem o número.
    </p>}
    {mesa.situacao === 'diferenca' && <p className="text-sm leading-relaxed text-texto">
      Antes de fechar, confira {pendentes.length === 1 ? 'a pendência abaixo' : 'as pendências abaixo'}.
      {aEncaminhar && ' Encaminhe a identificação a conferir ao responsável pela integração.'}
      {relidas && ' Releitura publicada pelo iFood: o total usa a versão mais recente.'}
      {emRevisao && ' Revisão do iFood em andamento: o total usa a última publicação confirmada.'}
    </p>}
    {cobertura.lidas < cobertura.incluidas && <p className="text-sm leading-relaxed text-texto">
      {cobertura.lidas} de {cobertura.incluidas} vitrines incluídas têm leitura. Sem leitura não é zero: o total fica sem dado até a cobertura fechar.
    </p>}
    {pendentes.length > 0 && <ul className="space-y-1 text-sm text-suave">{pendentes.map(v => <li key={v.chave} className="break-words">
      <span className="font-medium text-texto">{rotulos.get(v.chave)}</span>: {motivoDaPendencia(v)}
    </li>)}</ul>}
    {mesa.situacao !== 'pronto' && lidas.length > 0 && lidas.length < incluidas.length && <Link
      href={hrefDoRecorte(recorte, lidas.map(v => v.chave))} prefetch={false} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
      Conferir só {lidas.length === 1 ? 'a vitrine' : `as ${lidas.length} vitrines`} com leitura
    </Link>}
  </section>;
}

function Informacao({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-suave">{rotulo}</dt><dd className="break-words text-texto">{children}</dd></div>;
}

function TotalComOrigem({ rotulo, metrica, valor, parcelas, mesa, dia }: {
  rotulo: string; metrica: string; valor: string | null;
  parcelas: { chave: string; rotulo: string; valor: string }[]; mesa: MesaDeFechamento; dia: string;
}) {
  const { cobertura } = mesa;
  return <details className="min-w-0 rounded-lg border border-linha p-3">
    <summary className="min-h-11 cursor-pointer">
      <span className="text-sm font-medium text-suave">{rotulo}</span>
      <span className="block font-display text-[24px] font-bold leading-tight tabular-nums text-texto [overflow-wrap:anywhere]">{valor ?? 'Sem dado'}</span>
      <span className="block text-[12px] text-suave">Abrir origem do número</span>
    </summary>
    <div className="mt-3 space-y-3 text-sm">
      {valor === null && <p className="text-suave">Falta leitura de uma ou mais vitrines incluídas.</p>}
      <dl className="space-y-2">
        <Informacao rotulo="Métrica">{metrica}</Informacao>
        <Informacao rotulo="Período">Dia fechado {diaAnalytics(dia)} · {FUSO_DO_PAINEL}</Informacao>
        <Informacao rotulo="Vitrines">{cobertura.esperadas} liberadas · {cobertura.incluidas} incluídas · {cobertura.lidas} com leitura</Informacao>
        <Informacao rotulo="Última publicação">{mesa.ultimaPublicacao ? instanteAnalytics(mesa.ultimaPublicacao) : 'Sem publicação confirmada'}</Informacao>
      </dl>
      {parcelas.length > 0 && <ul className="space-y-1" aria-label={`Composição de ${rotulo}`}>{parcelas.map(p => <li key={p.chave} className="flex justify-between gap-3">
        <span className="min-w-0 break-words">{p.rotulo}</span><span className="shrink-0 tabular-nums">{p.valor}</span>
      </li>)}</ul>}
    </div>
  </details>;
}

const gmv = (vendas: VendasDaFonteAnalytics) => vendas.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(vendas.gmvConcluido);

function TotaisDoFechamento({ mesa, rotulos, dia }: { mesa: MesaDeFechamento; rotulos: Map<string, string>; dia: string }) {
  const lidas = mesa.vitrines.filter(v => v.incluida && vitrineLida(v));
  const parcelas = (valor: (vendas: VendasDaFonteAnalytics) => string) =>
    lidas.map(v => ({ chave: v.chave, rotulo: rotulos.get(v.chave)!, valor: valor(v.vendas!) }));
  const { totais } = mesa;
  return <div className="grid gap-3 md:grid-cols-3">
    <TotalComOrigem rotulo="Concluídos" mesa={mesa} dia={dia} valor={totais && quantidadeAnalytics(totais.concluidos)}
      metrica="Pedidos com situação concluída no iFood Analytics, em todos os canais da vitrine."
      parcelas={parcelas(v => quantidadeAnalytics(v.concluidos))} />
    <TotalComOrigem rotulo="GMV dos concluídos" mesa={mesa} dia={dia} valor={totais && gmv(totais)}
      metrica="GMV com entrega dos pedidos concluídos, informado pelo iFood Analytics. Não é repasse nem crédito."
      parcelas={parcelas(gmv)} />
    <TotalComOrigem rotulo="Cancelados" mesa={mesa} dia={dia} valor={totais && quantidadeAnalytics(totais.cancelados)}
      metrica="Pedidos com situação cancelada no mesmo recorte."
      parcelas={parcelas(v => quantidadeAnalytics(v.cancelados))} />
  </div>;
}

/** "De 323 para 347 concluídos": o total do recorte atual e o que ele seria com a vitrine incluída. */
function totalComInclusao(totais: VendasDaFonteAnalytics | null, vendas: VendasDaFonteAnalytics): string {
  if (!totais) return 'O total atual está sem dado; a cobertura do recorte precisa fechar antes da comparação.';
  const novo = somarVendas([totais, vendas]);
  const gmvDe = totais.gmvConcluido === null || novo.gmvConcluido === null ? ''
    : ` e de ${dinheiroAnalytics(totais.gmvConcluido)} para ${dinheiroAnalytics(novo.gmvConcluido)}`;
  return `O total iria de ${quantidadeAnalytics(totais.concluidos)} para ${quantidadeAnalytics(novo.concluidos)} concluídos${gmvDe}.`;
}

function semLeituraFora(v: VitrineDaMesa): string {
  if (vitrineAConferir(v)) return `${LEITURA[v.leitura].texto}; incluir abriria uma diferença a explicar`;
  return `${LEITURA[v.leitura].texto}; o total ficaria sem dado`;
}

/** Vitrine lida fora da seleção, mas com revisão: incluir também abre uma diferença a explicar. */
const avisoDeDiferenca = (v: VitrineDaMesa) => vitrineComDiferenca(v) ? ' Incluir abriria uma diferença a explicar: o iFood revisou este dia.' : '';

function OQueMudaNoTotal({ mesa, rotulos }: { mesa: MesaDeFechamento; rotulos: Map<string, string> }) {
  const fora = contribuicoesForaDaSelecao(mesa);
  if (!fora.length) return null;
  return <section aria-labelledby="mesa-mudanca" className="space-y-2">
    <h3 id="mesa-mudanca" className="text-sm font-semibold text-texto">O que muda no total?</h3>
    <p className="text-sm text-suave">Vitrines liberadas fora da seleção. Incluir muda o recorte; não indica crescimento.</p>
    <ul className="space-y-1 text-sm">{fora.map(({ vitrine, vendas }) => <li key={vitrine.chave} className="break-words">
      <span className="font-medium">Ao incluir {rotulos.get(vitrine.chave)}</span>: {vendas
        ? `+${quantidadeAnalytics(vendas.concluidos)} concluídos · ${vendas.gmvConcluido === null ? 'GMV sem dado' : `+${dinheiroAnalytics(vendas.gmvConcluido)} de GMV`} · +${quantidadeAnalytics(vendas.cancelados)} cancelados. ${totalComInclusao(mesa.totais, vendas)}${avisoDeDiferenca(vitrine)}`
        : `${semLeituraFora(vitrine)}.`}
    </li>)}</ul>
  </section>;
}

function DetalheDaLeitura({ v }: { v: VitrineDaMesa }) {
  return <>
    {v.publicadaEm && <span className="block text-xs text-suave">Publicada em {instanteAnalytics(v.publicadaEm)}</span>}
    {v.revisaoPendente && <span className="block text-xs text-suave">Revisão pendente</span>}
    {v.releitura && <span className="block text-xs text-suave">
      Releitura publicada (geração {v.releitura.geracaoAtual}). Antes, na geração {v.releitura.geracaoAnterior}: {antesDaReleitura(v.releitura)}.
    </span>}
    {v.falhaDaTentativa && <span className="block text-xs text-suave">Última tentativa falhou. {v.falhaDaTentativa}</span>}
    {!vitrineLida(v) && v.explicacao && <span className="block text-xs text-suave">{v.explicacao}</span>}
  </>;
}

function ComposicaoDoFechamento({ mesa, rotulos, dia }: { mesa: MesaDeFechamento; rotulos: Map<string, string>; dia: string }) {
  const { totais } = mesa;
  return <div role="region" aria-label="Composição do fechamento por vitrine" tabIndex={0} className="overflow-x-auto rounded">
    <table className="w-full min-w-[42rem] text-left text-sm">
      <caption className="sr-only">Leitura, pedidos e GMV de cada vitrine liberada da loja em {diaAnalytics(dia)}</caption>
      <thead className="border-b border-linha text-xs text-suave"><tr>
        <th scope="col" className="py-2 pr-3">Vitrine</th><th scope="col" className="p-2">No total</th>
        <th scope="col" className="p-2">Leitura</th><th scope="col" className="p-2 text-right">Concluídos</th>
        <th scope="col" className="p-2 text-right">GMV dos concluídos</th><th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
      </tr></thead>
      <tbody className="divide-y divide-linha">{mesa.vitrines.map(v => <tr key={v.chave} className="align-top">
        <th scope="row" className="break-words py-2 pr-3 font-medium">{rotulos.get(v.chave)}</th>
        <td className="p-2">{v.incluida ? 'Incluída' : 'Fora da seleção'}</td>
        <td className="p-2">
          <Selo tom={vitrineComDiferenca(v) ? 'alerta' : LEITURA[v.leitura].tom}>{LEITURA[v.leitura].texto}</Selo>
          <DetalheDaLeitura v={v} />
        </td>
        {v.vendas && vitrineLida(v) ? <>
          <td className="p-2 text-right tabular-nums">{quantidadeAnalytics(v.vendas.concluidos)}</td>
          <td className="whitespace-nowrap p-2 text-right tabular-nums">{gmv(v.vendas)}</td>
          <td className="py-2 pl-2 text-right tabular-nums">{quantidadeAnalytics(v.vendas.cancelados)}</td>
        </> : <td colSpan={3} className="p-2 text-center text-suave">Sem dado</td>}
      </tr>)}</tbody>
      <tfoot className="border-t border-linha-forte font-semibold"><tr>
        <th scope="row" colSpan={3} className="py-2 pr-3">Total das vitrines incluídas</th>
        {totais ? <>
          <td className="p-2 text-right tabular-nums">{quantidadeAnalytics(totais.concluidos)}</td>
          <td className="whitespace-nowrap p-2 text-right tabular-nums">{gmv(totais)}</td>
          <td className="py-2 pl-2 text-right tabular-nums">{quantidadeAnalytics(totais.cancelados)}</td>
        </> : <td colSpan={3} className="p-2 text-center font-normal text-suave">Sem dado · cobertura parcial</td>}
      </tr></tfoot>
    </table>
  </div>;
}

/** Fatia A do Fechamento do Delivery: um dia real, somente leitura, tabela como base. */
export function MesaDeFechamentoDoDia({ resultado, parceiro, baseFinanceiro, ...recorte }: Recorte & {
  resultado: ResultadoDaMesa; parceiro: string; baseFinanceiro: string;
}) {
  const { base, loja, fonte, dia, ambiente } = recorte;
  if (!resultado.ok) {
    return <Painel id="consultoria-mesa" titulo="Fechamento do dia" acessorio={<Selo>Indisponível</Selo>}>
      <p className="text-sm text-suave">{resultado.mensagem}</p>
      {resultado.selecaoIndisponivel && <Link href={hrefDoRecorte(recorte, [])} prefetch={false}
        className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Incluir todas as vitrines liberadas</Link>}
    </Painel>;
  }
  const { mesa } = resultado;
  const rotulos = rotulosDaMesa(mesa.vitrines);
  const situacao = SITUACAO[mesa.situacao];
  return <Painel id="consultoria-mesa" titulo="Fechamento do dia"
    subtitulo="Somente leitura: o que já dá para conferir, o que está parcial e o que não bate."
    acessorio={<Selo tom={situacao.tom}>{situacao.rotulo}{mesa.cobertura.lidas < mesa.cobertura.incluidas ? ` · ${mesa.cobertura.lidas}/${mesa.cobertura.incluidas} vitrines` : ''}{ambiente === 'TEST' ? ' · TEST' : ''}</Selo>}>
    <div className="space-y-5">
      <p className="break-words text-sm text-texto">
        {parceiro} › {loja.nome} › {mesa.cobertura.incluidas} de {mesa.cobertura.esperadas} {mesa.cobertura.esperadas === 1 ? 'vitrine liberada' : 'vitrines liberadas'} · {diaAnalytics(dia)} · iFood · todos os canais{ambiente === 'TEST' ? ' · TEST' : ''}
      </p>
      <form key={`${dia}-${mesa.vitrines.map(v => `${v.chave}:${v.incluida}`).join()}`} action={base} method="get"
        className="flex flex-wrap items-end gap-3" aria-label="Recorte do fechamento">
        <input type="hidden" name="loja" value={loja.id} />
        <input type="hidden" name="fonte" value={fonte} />
        <Campo id="consultoria-mesa-dia" rotulo="Dia do fechamento">
          <input id="consultoria-mesa-dia" name="dia" type="date" required max={ontemDoPainelAnalytics()} defaultValue={dia} className={CAMPO} />
        </Campo>
        {mesa.vitrines.length > 1 && <fieldset className="min-w-0 space-y-1">
          <legend className={ROTULO}>Vitrines no total</legend>
          {mesa.vitrines.map(v => <label key={v.chave} className="flex min-h-11 items-center gap-2 text-sm">
            <input className={MARCAR} type="checkbox" name="vitrines" value={v.chave} defaultChecked={v.incluida} />
            <span className="min-w-0 break-words">{rotulos.get(v.chave)}</span>
          </label>)}
          <p className="text-[12px] text-suave">Sem nenhuma marcada, o fechamento volta a incluir todas.</p>
        </fieldset>}
        <button type="submit" className={classeDeBotao('secundario')}>Atualizar fechamento</button>
      </form>
      <OQuePossoConferir mesa={mesa} rotulos={rotulos} recorte={recorte} />
      <TotaisDoFechamento mesa={mesa} rotulos={rotulos} dia={dia} />
      <OQueMudaNoTotal mesa={mesa} rotulos={rotulos} />
      <ComposicaoDoFechamento mesa={mesa} rotulos={rotulos} dia={dia} />
      {resultado.dinheiro && <DoPedidoAoDinheiroDaMesa dinheiro={resultado.dinheiro} rotulos={rotulos} baseFinanceiro={baseFinanceiro} />}
    </div>
  </Painel>;
}
