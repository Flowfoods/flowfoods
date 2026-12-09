/**
 * Rede no período: a soma das lojas da Consultoria, cada uma com todas as suas vitrines liberadas ou, com uma marca da rede
 * escolhida, só com as vitrines dela, no período escolhido e no anterior, de mesma duração. Somente leitura, só para quem
 * tem a rede inteira. Loja ou dia sem número fica "Sem dado", nunca zero; loja sem a marca fica fora da soma, pelo nome.
 * Sem participação nem variação: liberar ou retirar uma loja ou vitrine muda o recorte, não é crescimento.
 */
import Link from 'next/link';
import { BarrasHorizontais, type BarraDoGrafico } from '@/components/erp/ui/barras-horizontais';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { GraficoDeColunas, type PontoDoGrafico } from '@/components/erp/ui/grafico-colunas';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import { rotularOrigensDaConsultoria } from '@/lib/erp/consultoria-rotulos';
import {
  MARCA_FORA_DO_RECORTE, type ComparacaoDaRede, type DiaDaRede, type LojaDaRede, type MarcaDaRede, type MarcasDaRede,
  type ParteDaLojaNaRede, type PeriodoDaRede,
} from '@/lib/integracoes/core/consultoria-rede';
import { FUSO_DO_PAINEL } from '@/lib/integracoes/ifood/painel-campos';
import { CamposDaSelecaoDaMesa } from './consultoria-mesa';
import { dataCurta } from './faturamento/formato';
import { diaAnalytics, dinheiroAnalytics, quantidadeAnalytics } from './integracoes/formato-analytics';

const ID = 'consultoria-rede-periodo';
const TITULO = 'Rede no período';

type Intervalo = { inicio: string; fim: string };
type Nomes = Map<string, string>;
/** O que a página tem aberto, além da loja, e o seletor de marca mantém: a marca para consultar, a seleção de vitrines e o período. */
export type PaginaDaRede = { fonte: string; vitrines: string[]; intervalo: Intervalo };

const datas = (p: Intervalo) => `${diaAnalytics(p.inicio)} a ${diaAnalytics(p.fim)}`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const nomesSemNumero = (dia: DiaDaRede, nomes: Nomes) => dia.semNumero.map(id => nomes.get(id) ?? 'loja do recorte');
/** Nome da marca da rede, com "(inativa)" como no seletor de loja. */
const nomeDaMarca = (marca: MarcaDaRede) => marca.inativa ? `${marca.nome} (inativa)` : marca.nome;

/**
 * A marca da rede escolhida: só existe no período, para quem vê a rede. Segue nos formulários e links que recarregam o
 * período; sem marca ou com a marca recusada (fora do recorte), nada segue e a próxima consulta soma todas as vitrines.
 */
export function marcaDaRede(rede: ComparacaoDaRede | undefined): string | undefined {
  return rede?.marcas?.escolhida?.id;
}

/** Campo oculto da marca da rede, nos formulários do período que recarregam a página. */
export function CampoDaMarcaDaRede({ marca }: { marca?: string }) {
  return marca ? <input type="hidden" name="marca" value={marca} /> : null;
}

/**
 * Mesma rota e período. Sem marca, só a loja: marca para consultar e vitrines pertencem à loja, como na troca "Loja para
 * consultar". Com a marca da rede, a loja abre somando só as vitrines da marca, e a marca segue. A marca para consultar é a
 * primeira vitrine da marca com coleta: o período de uma vitrine sem coleta é recusado. Sem nenhuma com coleta, a loja abre
 * pela sua marca padrão, e a soma da loja mostra por que as vitrines da marca estão sem número.
 */
function hrefDaLoja(base: string, loja: LojaDaRede, intervalo: Intervalo, marca: MarcaDaRede | null) {
  const vitrines = marca ? loja.vitrinesDaMarca ?? [] : [];
  const abrir = vitrines.find(v => v.comColeta);
  return `${base}?${new URLSearchParams([
    ['loja', loja.id], ...(abrir ? [['fonte', abrir.chave]] : []), ['inicio', intervalo.inicio], ['fim', intervalo.fim],
    ...vitrines.map(v => ['vitrines', v.chave]), ...(marca ? [['marca', marca.id]] : []),
  ])}`;
}

/** A mesma página sem a marca da rede: a soma de todas as vitrines de cada loja, com a loja aberta como estava. */
function hrefSemAMarca(base: string, loja: string, { fonte, vitrines, intervalo }: PaginaDaRede) {
  return `${base}?${new URLSearchParams([['loja', loja], ['fonte', fonte], ['inicio', intervalo.inicio], ['fim', intervalo.fim],
    ...vitrines.map(v => ['vitrines', v])])}`;
}

/** Há o que mostrar sobre marcas: o seletor, quando há marca vinculada no recorte, ou a nota de que não há vínculo. */
const temMarcasParaMostrar = (marcas: MarcasDaRede) => marcas.opcoes.length > 0 || marcas.vitrinesSemMarca > 0;

/**
 * Marca na rede: a marca comercial do parceiro, pelo vínculo da vitrine gravado no Barney (nunca pelo nome da vitrine).
 * Recarrega a página mantendo a loja aberta, a marca para consultar, o período e a seleção de vitrines. Sem nenhuma marca
 * vinculada no recorte, só a nota.
 */
function MarcaNaRede({ marcas, base, loja, pagina }: { marcas: MarcasDaRede; base: string; loja: string; pagina: PaginaDaRede }) {
  const { opcoes, escolhida, vitrinesSemMarca } = marcas;
  if (opcoes.length === 0) {
    return vitrinesSemMarca > 0 ? <p className="text-sm text-suave">
      Nenhuma vitrine da Consultoria tem marca vinculada no Barney. A visão por marca aparece quando houver o vínculo.
    </p> : null;
  }
  const valor = escolhida?.id ?? '';
  const nota = vitrinesSemMarca > 0 ? `${ID}-marca-nota` : undefined;
  return <div className="space-y-2">
    <form action={base} method="get" className="flex flex-wrap items-end gap-3" aria-label="Filtrar a rede por marca">
      <input type="hidden" name="loja" value={loja} />
      <input type="hidden" name="fonte" value={pagina.fonte} />
      <input type="hidden" name="inicio" value={pagina.intervalo.inicio} />
      <input type="hidden" name="fim" value={pagina.intervalo.fim} />
      <CamposDaSelecaoDaMesa vitrines={pagina.vitrines} />
      {/* O seletor encolhe no celular em vez de alargar a página; o nome comprido fica cortado dentro do campo. */}
      <div className="min-w-0 max-w-full">
        <Campo id={`${ID}-marca`} rotulo="Marca na rede">
          <select key={valor} name="marca" id={`${ID}-marca`} className={CAMPO} defaultValue={valor} aria-describedby={nota}>
            <option value="">Todas as marcas</option>
            {opcoes.map(m => <option value={m.id} key={m.id}>{`${nomeDaMarca(m)} · ${plural(m.lojas, 'loja', 'lojas')}`}</option>)}
          </select>
        </Campo>
      </div>
      <button type="submit" className={classeDeBotao('secundario')}>Atualizar rede</button>
    </form>
    {nota && <p id={nota} className="text-[12px] leading-relaxed text-suave">
      {vitrinesSemMarca === 1
        ? '1 vitrine liberada sem marca vinculada no Barney não entra em nenhuma marca.'
        : `${vitrinesSemMarca} vitrines liberadas sem marca vinculada no Barney não entram em nenhuma marca.`}
    </p>}
  </div>;
}

/** Um total do período; sem número fica "Sem dado", nunca zero. O motivo, quando é só deste total, vem logo abaixo. */
function Total({ rotulo, valor, formatar, motivo, largo = false }: {
  rotulo: string; valor: string | null; formatar: (valor: string) => string; motivo?: string; largo?: boolean;
}) {
  return <div className={`min-w-0 ${largo ? 'col-span-2' : ''}`}>
    <dt className="text-sm font-medium text-suave">{rotulo}</dt>
    <dd>{valor === null
      ? <span className="block space-y-1">
        <span className="block text-lg font-medium text-suave">Sem dado</span>
        {motivo && <span className="block text-[12px] leading-relaxed text-suave">{motivo}</span>}
      </span>
      : <span className="block min-w-0 font-display text-[24px] font-bold leading-tight tabular-nums text-texto [overflow-wrap:anywhere]">{formatar(valor)}</span>}
    </dd>
  </div>;
}

/** Totais e cobertura de um período. Revisão pendente deixa a cobertura parcial, como na loja. */
function CartaoDoPeriodo({ rotulo, periodo, id }: { rotulo: string; periodo: PeriodoDaRede; id: string }) {
  const revisao = periodo.dias.some(d => d.revisaoPendente);
  const completo = periodo.diasEsperados > 0 && periodo.diasCompletos === periodo.diasEsperados && !revisao;
  const estado = completo ? 'Completo' : periodo.diasCompletos === 0 && !revisao ? 'Sem cobertura' : 'Parcial';
  const { totais } = periodo;
  const faltam = periodo.diasEsperados - periodo.diasCompletos;
  return <section aria-labelledby={id} className="min-w-0 space-y-3 rounded-lg border border-linha p-3">
    <div className="space-y-2">
      <h3 id={id} className="text-sm font-semibold text-texto">{rotulo}</h3>
      <p className="text-sm">{datas(periodo)}</p>
      <Selo tom={completo ? 'ok' : 'alerta'}>{estado}</Selo>
      <p className="text-sm">{periodo.diasCompletos} de {periodo.diasEsperados} dias com número em todas as lojas</p>
      {revisao && <p className="text-sm text-suave">O iFood revisa um ou mais dias: o total usa a última publicação confirmada.</p>}
    </div>
    <dl className="grid grid-cols-2 gap-3 border-t border-linha pt-3">
      <Total largo rotulo="GMV de pedidos concluídos" valor={totais ? totais.gmvConcluido : null} formatar={dinheiroAnalytics}
        motivo={totais ? 'O iFood não informou o GMV de um ou mais dias.' : undefined} />
      <Total rotulo="Pedidos concluídos" valor={totais?.concluidos ?? null} formatar={quantidadeAnalytics} />
      <Total rotulo="Cancelados" valor={totais?.cancelados ?? null} formatar={quantidadeAnalytics} />
    </dl>
    {!totais && <p className="text-[12px] leading-relaxed text-suave">
      Sem total: falta número em {faltam} de {plural(periodo.diasEsperados, 'dia', 'dias')}. O dia a dia mostra quais lojas faltam.
    </p>}
  </section>;
}

/** Vitrine liberada sem coleta deixa a loja sem número; o motivo de cada uma está na própria loja. */
function semColetaDaLoja(quantas: number, aberta: boolean) {
  return `${plural(quantas, 'vitrine sem coleta', 'vitrines sem coleta')}: ${aberta ? 'veja o motivo abaixo' : 'abra a loja para ver o motivo'}.`;
}

/** Cobertura própria da loja num período: dias com todas as suas vitrines com número. */
function coberturaDaLoja(parte: ParteDaLojaNaRede | undefined, diasEsperados: number) {
  return `${parte?.diasCompletos ?? 0} de ${diasEsperados} dias com número`;
}

/** GMV concluído do período selecionado por loja. Loja sem total não desenha barra: o texto diz "Sem dado". */
function BarrasPorLoja({ lojas, periodo, aberta, marca }: { lojas: LojaDaRede[]; periodo: PeriodoDaRede; aberta: string; marca: string | null }) {
  const partes = new Map(periodo.porLoja.map(p => [p.lojaId, p]));
  const barras = lojas.map((loja): BarraDoGrafico => {
    const parte = partes.get(loja.id);
    const gmv = parte?.totais?.gmvConcluido ?? null;
    const detalhe = loja.indisponivel ?? (loja.semColeta > 0 ? semColetaDaLoja(loja.semColeta, loja.id === aberta) : null) ?? (parte?.totais && gmv === null
      ? 'O iFood não informou o GMV de um ou mais dias.'
      : `${coberturaDaLoja(parte, periodo.diasEsperados)}${parte?.revisaoPendente ? ' · revisão do iFood em andamento' : ''}`);
    return {
      // A largura precisa de número (centavos cabem com folga); o valor exato está escrito ao lado e na tabela.
      chave: loja.id, rotulo: loja.nome, valor: gmv === null ? 0 : Number(gmv),
      valorTexto: gmv === null ? 'Sem dado' : dinheiroAnalytics(gmv), detalhe,
    };
  });
  // Com a marca da rede, cada barra é só a parte da marca na loja.
  const titulo = marca ? `GMV concluído da marca ${marca} por loja` : 'GMV concluído por loja';
  return <section aria-labelledby={`${ID}-barras`} className="space-y-3">
    <h3 id={`${ID}-barras`} className="text-sm font-semibold text-texto">{titulo} no período selecionado</h3>
    <BarrasHorizontais titulo={`${titulo} · ${datas(periodo)}`} barras={barras} />
  </section>;
}

function EvolucaoDaRede({ periodo, nomes, lojas, marca }: { periodo: PeriodoDaRede; nomes: Nomes; lojas: number; marca: string | null }) {
  const pontos: PontoDoGrafico[] = periodo.dias.map(d => {
    const gmv = d.vendas?.gmvConcluido ?? null;
    // O desenho precisa de número; a tabela abaixo mostra o texto exato.
    const valor = gmv === null ? null : Number(gmv);
    const falta = nomesSemNumero(d, nomes);
    return {
      chave: d.dia, rotulo: dataCurta(d.dia), rotuloEixo: String(Number(d.dia.slice(8, 10))),
      valores: { gmv: valor }, total: valor,
      nota: d.vendas === null
        ? falta.length > 0 ? `Sem dado: ${d.lojasComNumero} de ${lojas} lojas com número. Falta: ${falta.join(', ')}` : 'Sem dado: total do dia a conferir'
        : gmv === null ? 'Sem dado: o iFood não informou o GMV do dia' : undefined,
      marca: valor === null ? 'falta' : undefined,
    };
  });
  if (!pontos.some(p => p.total !== null)) {
    return <p className="text-sm text-suave">Nenhum dia do período tem o GMV de todas as lojas. O gráfico aparece quando houver ao menos um dia com número.</p>;
  }
  return <GraficoDeColunas titulo={`GMV concluído por dia · Rede${marca ? ` · ${marca}` : ''} · ${datas(periodo)}`}
    series={[{ chave: 'gmv', rotulo: 'GMV concluído', cor: 1 }]} pontos={pontos} legendaDaMarca="Sem dado" />;
}

function DiaADiaDaRede({ periodo, nomes, lojas, nome, marca }: {
  periodo: PeriodoDaRede; nomes: Nomes; lojas: number; nome: string; marca: string | null;
}) {
  const valor = 'whitespace-nowrap p-2 text-right tabular-nums';
  const ultimo = 'whitespace-nowrap py-2 pl-2 text-right tabular-nums';
  return <div role="region" aria-label={nome} tabIndex={0} className="overflow-x-auto rounded">
    <table className="w-full min-w-[36rem] text-left text-sm">
      <caption className="sr-only">{nome}{marca ? `, só a marca ${marca}` : ''}: {datas(periodo)}</caption>
      <thead className="border-b border-linha text-xs text-suave"><tr>
        <th scope="col" className="py-2 pr-3">Dia</th><th scope="col" className="p-2">Lojas com número</th>
        <th scope="col" className="p-2 text-right">Concluídos</th><th scope="col" className="p-2 text-right">GMV concluído</th>
        <th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
      </tr></thead>
      <tbody className="divide-y divide-linha">{periodo.dias.map(d => <tr key={d.dia} className="align-top">
        <th scope="row" className="whitespace-nowrap py-2 pr-3 font-medium"><time dateTime={d.dia}>{dataCurta(d.dia)}</time></th>
        <td className="p-2">
          {d.lojasComNumero} de {lojas}
          {d.semNumero.length > 0 && <span className="block break-words text-xs text-suave">Sem número: {nomesSemNumero(d, nomes).join(', ')}</span>}
          {d.revisaoPendente && <span className="block text-xs text-suave">Revisão do iFood em andamento</span>}
        </td>
        {d.vendas ? <>
          <td className={valor}>{quantidadeAnalytics(d.vendas.concluidos)}</td>
          <td className={valor}>{d.vendas.gmvConcluido === null ? 'Sem dado' : dinheiroAnalytics(d.vendas.gmvConcluido)}</td>
          <td className={ultimo}>{quantidadeAnalytics(d.vendas.cancelados)}</td>
        </> : <>
          <td className={`${valor} text-suave`}>Sem dado</td>
          <td className={`${valor} text-suave`}>Sem dado</td>
          <td className={`${ultimo} text-suave`}>Sem dado</td>
        </>}
      </tr>)}</tbody>
    </table>
  </div>;
}

/** Parte da loja num período: a sua própria cobertura e, só com todos os dias com número, os seus totais. */
function CelulasDaLoja({ parte, diasEsperados }: { parte: ParteDaLojaNaRede | undefined; diasEsperados: number }) {
  // Números e "Sem dado" não quebram: no celular a tabela rola de lado, como o Dia a dia.
  const valor = 'whitespace-nowrap p-2 text-right tabular-nums';
  const ultimo = 'whitespace-nowrap py-2 pl-2 text-right tabular-nums';
  const totais = parte?.totais ?? null;
  return <>
    <td className="p-2">
      {/* No celular quebra no máximo em duas linhas ("2 de 2 dias" / "com número"), nunca palavra a palavra. */}
      <span className="whitespace-nowrap">{parte?.diasCompletos ?? 0} de {diasEsperados} dias</span> <span className="whitespace-nowrap">com número</span>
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

/**
 * Vitrines que a loja soma. Com a marca da rede, os nomes das vitrines da marca nesta loja (as únicas somadas), com a
 * referência da origem para homônimos, como no resto da Consultoria.
 */
function VitrinesDaLoja({ loja, marca }: { loja: LojaDaRede; marca: MarcaDaRede | null }) {
  const somadas = !loja.indisponivel && loja.semColeta === 0;
  if (!marca) {
    return <span className="block text-xs font-normal text-suave">
      {somadas ? plural(loja.vitrines, 'vitrine somada', 'vitrines somadas') : plural(loja.vitrines, 'vitrine liberada', 'vitrines liberadas')}
    </span>;
  }
  const nomes = rotularOrigensDaConsultoria((loja.vitrinesDaMarca ?? []).map(v => ({ id: v.chave, rotulo: v.nome }))).map(v => v.rotulo);
  const quantas = somadas
    ? plural(nomes.length, 'vitrine da marca somada', 'vitrines da marca somadas')
    : plural(nomes.length, 'vitrine da marca', 'vitrines da marca');
  return <span className="block break-words text-xs font-normal text-suave">{quantas}: {nomes.join(', ')}</span>;
}

/**
 * Por loja: a parte de cada loja nos dois períodos, na ordem da rede, com o link para abrir a loja no mesmo período. Com a
 * marca da rede, só a parte da marca em cada loja. Sem participação nem variação: com todas completas, as linhas somam o
 * total da rede.
 */
function PorLoja({ lojas, selecionado, anterior, base, aberta, marca }: {
  lojas: LojaDaRede[]; selecionado: PeriodoDaRede; anterior: PeriodoDaRede; base: string; aberta: string; marca: MarcaDaRede | null;
}) {
  const atual = new Map(selecionado.porLoja.map(p => [p.lojaId, p]));
  const antes = new Map(anterior.porLoja.map(p => [p.lojaId, p]));
  const daMarca = marca && nomeDaMarca(marca);
  return <section aria-labelledby={`${ID}-por-loja`} className="space-y-3">
    <h3 id={`${ID}-por-loja`} className="text-sm font-semibold text-texto">Por loja</h3>
    <p className="text-sm text-suave">{daMarca
      ? `A parte da marca ${daMarca} em cada loja, só com as vitrines dela e a sua própria cobertura.`
      : 'A parte de cada loja, com a sua própria cobertura.'} Loja com algum dia sem número fica sem dado, nunca zero.</p>
    <div role="region" aria-label="Por loja nos dois períodos" tabIndex={0} className="overflow-x-auto rounded">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <caption className="sr-only">
          Por loja{daMarca ? `, só a marca ${daMarca}` : ''}: vitrines, cobertura, concluídos, GMV e cancelados de cada loja no período selecionado, {datas(selecionado)}, e no anterior, {datas(anterior)}
        </caption>
        <thead className="border-b border-linha text-xs text-suave"><tr>
          <th scope="col" className="py-2 pr-3">Loja</th><th scope="col" className="p-2">Período</th>
          <th scope="col" className="p-2">Cobertura</th><th scope="col" className="p-2 text-right">Concluídos</th>
          <th scope="col" className="p-2 text-right">GMV concluído</th><th scope="col" className="py-2 pl-2 text-right">Cancelados</th>
        </tr></thead>
        {lojas.map(loja => <tbody key={loja.id} className="border-b border-linha last:border-b-0">
          <tr className="align-top">
            <th scope="rowgroup" rowSpan={2} className="w-48 py-2 pr-3 font-medium">
              <span className="block break-words">{loja.nome}</span>
              <VitrinesDaLoja loja={loja} marca={marca} />
              {loja.indisponivel && <span className="block break-words text-xs font-normal text-suave">{loja.indisponivel}</span>}
              {!loja.indisponivel && loja.semColeta > 0 && <span className="block break-words text-xs font-normal text-suave">
                {semColetaDaLoja(loja.semColeta, loja.id === aberta)}
              </span>}
              {loja.id === aberta
                ? <span className="block text-xs font-normal text-suave">Aberta abaixo</span>
                : <Link href={hrefDaLoja(base, loja, selecionado, marca)} prefetch={false} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
                  Abrir loja<span className="sr-only">{` · ${loja.nome}`}</span>
                </Link>}
            </th>
            <th scope="row" className="p-2 font-normal">Selecionado</th>
            <CelulasDaLoja parte={atual.get(loja.id)} diasEsperados={selecionado.diasEsperados} />
          </tr>
          <tr className="align-top">
            <th scope="row" className="p-2 font-normal">Anterior</th>
            <CelulasDaLoja parte={antes.get(loja.id)} diasEsperados={anterior.diasEsperados} />
          </tr>
        </tbody>)}
      </table>
    </div>
  </section>;
}

/**
 * Comparação da rede no período: acima da loja aberta, quando a pessoa tem a rede inteira e o recorte tem mais de uma loja.
 * Com uma marca da rede escolhida, cada loja soma só as vitrines da marca e a loja sem ela fica fora da soma, pelo nome.
 * Na recusa do filtro ou do teto, o seletor de marca continua para escolher outra.
 */
export function RedeNoPeriodo({ resultado, base, parceiro, aberta, ambiente, pagina }: {
  resultado: ComparacaoDaRede; base: string; parceiro: string; aberta: { id: string; nome: string }; ambiente: 'TEST' | 'PRODUCAO';
  pagina: PaginaDaRede;
}) {
  const { marcas } = resultado;
  const seletor = marcas && temMarcasParaMostrar(marcas) && <MarcaNaRede marcas={marcas} base={base} loja={aberta.id} pagina={pagina} />;
  if (!resultado.ok) {
    // A recusa da marca oferece a soma de todas: o link leva a ela mesmo quando não há seletor (nenhuma marca vinculada).
    return <Painel id={ID} titulo={TITULO} acessorio={<Selo>Indisponível</Selo>}>
      <p className="text-sm text-suave">{resultado.mensagem}</p>
      {resultado.mensagem === MARCA_FORA_DO_RECORTE && <Link href={hrefSemAMarca(base, aberta.id, pagina)} prefetch={false}
        className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Ver a soma de todas as marcas</Link>}
      {seletor && <div className="mt-4">{seletor}</div>}
    </Painel>;
  }
  const { lojas, foraDoRecorte, selecionado, anterior } = resultado;
  const marca = resultado.marcas.escolhida;
  const daMarca = marca && nomeDaMarca(marca);
  const nomes: Nomes = new Map(lojas.map(l => [l.id, l.nome]));
  const semAMarca = marca ? resultado.marcas.semAMarca : [];
  return <Painel id={ID} titulo={daMarca ? `${TITULO} · ${daMarca}` : TITULO} subtitulo={daMarca
    ? `Soma só das vitrines da marca ${daMarca} em cada loja da Consultoria, no período escolhido e no anterior.`
    : 'Soma das lojas da Consultoria, cada uma com todas as suas vitrines liberadas, no período escolhido e no anterior.'}>
    <div className="space-y-5">
      <p className="break-words text-sm text-texto">
        {parceiro} › {daMarca ? `${daMarca} › ` : ''}{plural(lojas.length, 'loja', 'lojas')} · iFood Analytics · {ambiente === 'TEST' ? 'TEST' : 'Produção'} · {FUSO_DO_PAINEL}
      </p>
      {seletor}
      <div className="space-y-2">
        <div className="grid gap-3 md:grid-cols-2">
          <CartaoDoPeriodo rotulo="Período selecionado" periodo={selecionado} id={`${ID}-selecionado`} />
          <CartaoDoPeriodo rotulo="Período anterior" periodo={anterior} id={`${ID}-anterior`} />
        </div>
        {daMarca ? <p className="text-sm text-suave">
          Cada loja entra só com as vitrines liberadas da marca {daMarca}, mesmo quando a loja aberta abaixo soma outras vitrines. Os
          dois períodos usam as mesmas lojas e vitrines: liberar ou retirar uma loja ou vitrine, ou trocar a marca de uma vitrine, muda o
          recorte, não é crescimento.
        </p> : <p className="text-sm text-suave">
          Cada loja entra com todas as suas vitrines liberadas, mesmo quando a loja aberta abaixo soma menos vitrines. Os dois períodos
          usam as mesmas lojas: liberar ou retirar uma loja ou vitrine muda o recorte, não é crescimento.
        </p>}
      </div>
      {daMarca && semAMarca.length > 0 && <section aria-labelledby={`${ID}-sem-a-marca`} className="space-y-2 rounded-lg border border-linha p-3">
        <h3 id={`${ID}-sem-a-marca`} className="text-sm font-semibold text-texto">Lojas sem a marca</h3>
        <p className="text-sm text-suave">
          {semAMarca.length === 1
            ? `Esta loja da Consultoria não tem vitrine liberada da marca ${daMarca} e fica fora da soma.`
            : `Estas lojas da Consultoria não têm vitrine liberada da marca ${daMarca} e ficam fora da soma.`}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-texto">{semAMarca.map(l => <li key={l.id} className="break-words">{l.nome}</li>)}</ul>
      </section>}
      {foraDoRecorte.length > 0 && <section aria-labelledby={`${ID}-fora`} className="space-y-2 rounded-lg border border-linha p-3">
        <h3 id={`${ID}-fora`} className="text-sm font-semibold text-texto">Fora da Consultoria</h3>
        <p className="text-sm text-suave">
          {/* "Vitrine", não "marca": na rede, marca é a marca comercial do filtro acima. */}
          {foraDoRecorte.length === 1 ? 'Esta loja ativa não tem vitrine liberada na Consultoria e não entra' : 'Estas lojas ativas não têm vitrine liberada na Consultoria e não entram'} na
          soma. O total acima não é a rede inteira.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-texto">{foraDoRecorte.map(l => <li key={l.id} className="break-words">{l.nome}</li>)}</ul>
      </section>}
      <BarrasPorLoja lojas={lojas} periodo={selecionado} aberta={aberta.id} marca={daMarca} />
      <PorLoja lojas={lojas} selecionado={selecionado} anterior={anterior} base={base} aberta={aberta.id} marca={marca} />
      <section aria-labelledby={`${ID}-evolucao`} className="space-y-3">
        <h3 id={`${ID}-evolucao`} className="text-sm font-semibold text-texto">Evolução da rede no período selecionado</h3>
        <EvolucaoDaRede periodo={selecionado} nomes={nomes} lojas={lojas.length} marca={daMarca} />
        <h3 className="text-sm font-semibold text-texto">Dia a dia da rede</h3>
        <DiaADiaDaRede periodo={selecionado} nomes={nomes} lojas={lojas.length} nome="Dia a dia da rede no período selecionado" marca={daMarca} />
      </section>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-texto">Conferir os dias da rede no período anterior</summary>
        <DiaADiaDaRede periodo={anterior} nomes={nomes} lojas={lojas.length} nome="Dia a dia da rede no período anterior" marca={daMarca} />
      </details>
    </div>
  </Painel>;
}
