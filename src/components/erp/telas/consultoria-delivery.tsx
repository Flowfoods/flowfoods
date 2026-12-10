import Link from 'next/link';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { diaAnalytics, dinheiroAnalytics, instanteAnalytics, quantidadeAnalytics, ticketAnalytics } from '@/components/erp/telas/integracoes/formato-analytics';
import { MedidaDoPainel } from '@/components/erp/telas/integracoes/painel-medidas';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo } from '@/components/erp/ui/superficies';
import { COR } from '@/lib/erp/modulos';
import { rotularOrigensDaConsultoria } from '@/lib/erp/consultoria-rotulos';
import type { ResultadoConsultoriaDelivery, VisaoGeralConsultoria } from '@/lib/integracoes/core/consultoria-delivery';
import { FUSO_DO_PAINEL, ontemDoPainelAnalytics, type IndicadoresAnalytics, type MedidaAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import type { ReactNode } from 'react';
import { CompararPeriodos } from './consultoria-periodos';
import { LojaNoPeriodo } from './consultoria-periodos-loja';
import { CampoDaMarcaDaRede, marcaDaRede, RedeNoPeriodo } from './consultoria-rede';
import { PedidosPorCanalESituacao } from './consultoria-canal-situacao';
import { HistoricoDePublicacoes } from './consultoria-historico-publicacoes';
import { BotaoImprimir } from './compras/botao-imprimir';
import { CamposDaSelecaoDaMesa, MesaDeFechamentoDoDia } from './consultoria-mesa';

const ESTADOS = {
  disponivel: { rotulo: 'Disponível', tom: 'ok' },
  demonstracao: { rotulo: 'Demonstração · TEST', tom: 'neutro' },
  parcial: { rotulo: 'Parcial', tom: 'alerta' },
  'sem-dados': { rotulo: 'Sem dados', tom: 'neutro' },
  atraso: { rotulo: 'Leitura em atraso', tom: 'alerta' },
  falha: { rotulo: 'Falha na leitura', tom: 'erro' },
  pausado: { rotulo: 'Pausado', tom: 'alerta' },
} as const;

const CAPACIDADES_PREVISTAS = [
  { nome: 'Produtos × CMV', dependencia: 'Linhas de pedido vinculadas às fichas técnicas.' },
  { nome: 'Repasses', dependencia: 'Repasses e recebíveis conciliados no Financial.' },
];

const SITUACAO_AVALIACOES = {
  'origem-indisponivel': { titulo: 'Origem indisponível', mensagem: 'A fonte de avaliações desta marca está indisponível para consulta.' },
  'sem-vinculo': { titulo: 'Sem vínculo habilitado', mensagem: 'O módulo Avaliações do iFood ainda não tem vínculo habilitado no ERP para esta marca.' },
  'aguardando-publicacao': { titulo: 'Aguardando publicação', mensagem: 'O vínculo de Avaliações está habilitado. A fonte ainda não tem avaliações de produção publicadas no ERP.' },
  homologacao: { titulo: 'Homologação · TEST', mensagem: 'Esta loja usa o ambiente de homologação do iFood.' },
} satisfies Record<ConsultaLiberada['vozDoCliente'], { titulo: string; mensagem: string }>;

function Indicador<T>({ rotulo, medida, formatar }: { rotulo: string; medida: MedidaAnalytics<T>; formatar: (valor: T) => string }) {
  return (
    <div className="min-w-0 rounded-lg border border-linha p-3">
      <dt className="mb-1 text-sm font-medium text-suave">{rotulo}</dt>
      <dd><MedidaDoPainel medida={medida} formatar={formatar} destaque /></dd>
    </div>
  );
}

function IndicadoresDoDia({ indicadores }: { indicadores: IndicadoresAnalytics }) {
  return (
    <dl className="grid gap-3 min-[360px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
      <Indicador rotulo="GMV de pedidos concluídos" medida={indicadores.gmvConcluido} formatar={dinheiroAnalytics} />
      <Indicador rotulo="Pedidos" medida={indicadores.pedidos} formatar={quantidadeAnalytics} />
      <Indicador rotulo="Concluídos" medida={indicadores.concluidos} formatar={quantidadeAnalytics} />
      <Indicador rotulo="Cancelados" medida={indicadores.cancelados} formatar={quantidadeAnalytics} />
      <Indicador rotulo="Ticket dos concluídos" medida={indicadores.ticketConcluidos} formatar={ticketAnalytics} />
    </dl>
  );
}

function Informacao({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-sm text-suave">{rotulo}</dt><dd className="break-words font-medium text-texto">{children}</dd></div>;
}

type ConsultaLiberada = Extract<ResultadoConsultoriaDelivery, { ok: true }>;

function opcoesDaMarca(fontes: ConsultaLiberada['fontesLiberadas']) {
  return rotularOrigensDaConsultoria(fontes.map(f => ({
    id: f.chave, rotulo: f.marca && f.marca !== f.nome ? `${f.marca} · ${f.nome}` : f.nome,
  })));
}

/** `marca`: a marca da rede escolhida no período, que segue ao trocar a marca para consultar. */
function SelecaoDaMarca({ resultado, base, marca }: { resultado: ConsultaLiberada; base: string; marca?: string }) {
  const { loja, fonte, fontesLiberadas, dia, comparacao } = resultado;
  if (fontesLiberadas.length < 2) return null;
  const intervalo = comparacao?.selecionado;
  const opcoes = opcoesDaMarca(fontesLiberadas);
  return <form action={base} method="get" className="flex flex-wrap items-end gap-3" aria-label="Consultar outra marca">
    <input type="hidden" name="loja" value={loja.id} />
    {intervalo ? <>
      <input type="hidden" name="inicio" value={intervalo.inicio} />
      <input type="hidden" name="fim" value={intervalo.fim} />
    </> : <input type="hidden" name="dia" value={dia} />}
    {/* A seleção de vitrines é da loja: a mesa do dia e a loja no período somam o mesmo recorte ao trocar a marca. */}
    <CamposDaSelecaoDaMesa vitrines={resultado.vitrinesDaMesa} />
    <CampoDaMarcaDaRede marca={marca} />
    <Campo id="consultoria-marca" rotulo="Marca para consultar">
      <select key={fonte.chave} name="fonte" id="consultoria-marca" className={CAMPO} defaultValue={fonte.chave}>
        {opcoes.map(o => <option value={o.id} key={o.id}>{o.rotulo}</option>)}
      </select>
    </Campo>
    <button type="submit" className={classeDeBotao('secundario')}>Ver marca</button>
  </form>;
}

/**
 * Troca de loja quando o recorte tem marcas de mais de uma loja (só as lojas que a pessoa abre). Mantém o dia ou o período;
 * marca e vitrines pertencem à loja, então não seguem: a outra loja abre com a própria marca e todas as vitrines liberadas.
 * No período, a marca da rede escolhida segue: ela filtra a rede, não a loja.
 */
function SelecaoDaLoja({ resultado, base, marca }: { resultado: ConsultaLiberada; base: string; marca?: string }) {
  const { loja, lojasDoRecorte, dia, comparacao } = resultado;
  if (lojasDoRecorte.length < 2) return null;
  const intervalo = comparacao?.selecionado;
  return <form action={base} method="get" className="flex flex-wrap items-end gap-3" aria-label="Consultar outra loja">
    {intervalo ? <>
      <input type="hidden" name="inicio" value={intervalo.inicio} />
      <input type="hidden" name="fim" value={intervalo.fim} />
    </> : <input type="hidden" name="dia" value={dia} />}
    <CampoDaMarcaDaRede marca={marca} />
    <Campo id="consultoria-loja" rotulo="Loja para consultar">
      <select key={loja.id} name="loja" id="consultoria-loja" className={CAMPO} defaultValue={loja.id}>
        {lojasDoRecorte.map(l => <option value={l.id} key={l.id}>{l.inativa ? `${l.nome} (inativa)` : l.nome}</option>)}
      </select>
    </Campo>
    <button type="submit" className={classeDeBotao('secundario')}>Ver loja</button>
  </form>;
}

function VisaoGeral({ resultado, base }: { resultado: Extract<ResultadoConsultoriaDelivery, { visaoGeral: VisaoGeralConsultoria }>; base: string }) {
  const { dia, loja, fonte, visaoGeral, ambiente } = resultado;
  const estado = ESTADOS[visaoGeral.estado];
  const rotuloDaMarca = opcoesDaMarca(resultado.fontesLiberadas).find(opcao => opcao.id === fonte.chave)?.rotulo;
  return (
    <section id="consultoria-relatorio-diario" aria-label="Relatório diário da Consultoria de Delivery">
      <style>{`@media print {
        @page { size: A4 portrait; margin: 14mm; }
        /* Imprime o mesmo painel exibido e retira os demais ramos, inclusive a administração externa do Barney. */
        :has(#consultoria-relatorio-diario) > :not(#consultoria-relatorio-diario, :has(#consultoria-relatorio-diario)) { display: none !important; }
        #consultoria-relatorio-diario { margin: 0 !important; }
        #consultoria-relatorio-diario [role="region"] { max-height: none; overflow: visible; }
        #consultoria-relatorio-diario table { min-width: 0; }
      }`}</style>
      <h1 className="mb-3 hidden text-xl font-semibold print:block">Consultoria de Delivery</h1>
      <Painel titulo="Visão geral" acessorio={<Selo tom={estado.tom}>{estado.rotulo}</Selo>}>
        <div className="space-y-5">
          <div className="ff-nao-imprime flex flex-wrap items-end justify-between gap-3">
            <form key={dia} action={base} method="get" className="flex flex-wrap items-end gap-3" aria-label="Consultar dia da Visão geral">
              <input type="hidden" name="loja" value={loja.id} />
              <input type="hidden" name="fonte" value={fonte.chave} />
              <CamposDaSelecaoDaMesa vitrines={resultado.vitrinesDaMesa} />
              <Campo id="consultoria-dia" rotulo="Consultar dia">
                <input id="consultoria-dia" name="dia" type="date" required max={ontemDoPainelAnalytics()} defaultValue={dia} className={CAMPO} />
              </Campo>
              <button type="submit" className={classeDeBotao('secundario')}>Consultar</button>
            </form>
            <BotaoImprimir />
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
            <Informacao rotulo="Loja">{loja.nome}</Informacao>
            <Informacao rotulo="Marca">{rotuloDaMarca ?? fonte.marca ?? fonte.nome}</Informacao>
            <Informacao rotulo="Dia fechado">{diaAnalytics(dia)}</Informacao>
            <Informacao rotulo="Fuso">{FUSO_DO_PAINEL}</Informacao>
            <Informacao rotulo="Canal e fonte">iFood · Analytics{ambiente === 'TEST' ? ' · TEST' : ''} · todos os canais</Informacao>
            <Informacao rotulo="Última publicação do dia">{visaoGeral.publicadaEm ? instanteAnalytics(visaoGeral.publicadaEm) : 'Sem publicação confirmada'}</Informacao>
            <Informacao rotulo="Cobertura">{visaoGeral.cobertura
              ? `${visaoGeral.cobertura.fontesCobertas}/${visaoGeral.cobertura.fontesEsperadas} fontes com leitura no dia`
              : 'Sem cobertura confirmada'}</Informacao>
          </dl>
          <p className="text-sm leading-relaxed text-suave">{visaoGeral.mensagem}</p>
          {visaoGeral.revisaoPendente && visaoGeral.indicadores && <p className="text-sm text-suave">
            Os indicadores abaixo são da última publicação confirmada deste dia.
          </p>}
          {visaoGeral.ultimaLeituraAnterior && <p className="text-sm text-suave">
            Última leitura anterior em {diaAnalytics(visaoGeral.ultimaLeituraAnterior.dia)}, publicada em {instanteAnalytics(visaoGeral.ultimaLeituraAnterior.publicadaEm)}.
          </p>}
          {visaoGeral.indicadores && <IndicadoresDoDia indicadores={visaoGeral.indicadores} />}
          <PedidosPorCanalESituacao recorte={visaoGeral.canalSituacao} />
          <div className="ff-nao-imprime"><HistoricoDePublicacoes key={`${fonte.chave}-${dia}`} historico={visaoGeral.historicoPublicacoes} /></div>
        </div>
      </Painel>
    </section>
  );
}

export function TelaConsultoriaDelivery({ resultado, base, baseFinanceiro, parceiro, inicio, teste, administracao, linkDemonstracao }: {
  resultado: ResultadoConsultoriaDelivery; base: string; baseFinanceiro: string; parceiro: string; inicio: string; teste: boolean;
  administracao?: ReactNode; linkDemonstracao?: string;
}) {
  const voz = resultado.ok ? SITUACAO_AVALIACOES[resultado.vozDoCliente] : null;
  // A marca da rede só existe no período, para quem vê a rede: segue nos formulários e links que recarregam o período; no dia, nunca.
  const marca = resultado.ok && resultado.comparacao && 'comparacaoDaRede' in resultado ? marcaDaRede(resultado.comparacaoDaRede) : undefined;
  return (
    <div className="space-y-6">
      <Voltar href={inicio}>Voltar para Áreas da Rede</Voltar>
      <PageHeader icone="consultoria" cor={COR.consultoria} titulo="Consultoria de Delivery" subtitulo={teste ? 'Prévia por loja · TEST' : 'Prévia por loja'} />
      {administracao}
      {resultado.ok ? <>
        <SelecaoDaLoja resultado={resultado} base={base} marca={marca} />
        {resultado.mesa && <MesaDeFechamentoDoDia resultado={resultado.mesa} base={base} baseFinanceiro={baseFinanceiro} parceiro={parceiro}
          loja={resultado.loja} fonte={resultado.fonte.chave} dia={resultado.dia} ambiente={resultado.ambiente} />}
        {/* No modo período, com a rede inteira e mais de uma loja no recorte, a rede vem antes da loja aberta. */}
        {resultado.comparacao && 'comparacaoDaRede' in resultado && resultado.comparacaoDaRede && <RedeNoPeriodo
          resultado={resultado.comparacaoDaRede} base={base} parceiro={parceiro} aberta={resultado.loja} ambiente={resultado.ambiente}
          pagina={{ fonte: resultado.fonte.chave, vitrines: resultado.vitrinesDaMesa, intervalo: resultado.comparacao.selecionado }} />}
        {/* No modo período, a loja inteira ocupa o lugar da mesa do dia, acima da marca aberta. */}
        {resultado.comparacao && 'comparacaoDaLoja' in resultado && <LojaNoPeriodo resultado={resultado.comparacaoDaLoja} base={base}
          parceiro={parceiro} loja={resultado.loja} fonte={resultado.fonte.chave} ambiente={resultado.ambiente} intervalo={resultado.comparacao.selecionado}
          marca={marca} />}
        <SelecaoDaMarca resultado={resultado} base={base} marca={marca} />
        {resultado.visaoGeral && <VisaoGeral resultado={resultado} base={base} />}
        <CompararPeriodos resultado={resultado} base={base} marca={marca} />
      </> : (
        <Aviso titulo={resultado.motivo === 'bloqueada' ? 'Prévia bloqueada' : 'Visão geral indisponível'}>
          {resultado.mensagem}
          {resultado.motivo === 'consulta' && <Link href={base} className="ml-2 underline underline-offset-4">Voltar à seleção inicial</Link>}
        </Aviso>
      )}
      {resultado.ok && <div className="grid gap-4 md:grid-cols-3">
        {voz && <Painel titulo="Voz do Cliente" acessorio={<Selo>{voz.titulo}</Selo>}>
          <p className="text-sm leading-relaxed text-suave">{voz.mensagem}</p>
          {resultado.ambiente === 'TEST' && resultado.vozDoCliente === 'homologacao' && linkDemonstracao &&
            <Link href={`${linkDemonstracao}?${new URLSearchParams({ loja: resultado.loja.id, exemplo: '1' })}`}
              prefetch={false} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Abrir demonstração da Voz do Cliente</Link>}
        </Painel>}
        {CAPACIDADES_PREVISTAS.map(({ nome, dependencia }) => (
          <Painel key={nome} titulo={nome} acessorio={<Selo>Previsto</Selo>}>
            <p className="text-sm leading-relaxed text-suave">{dependencia}</p>
          </Painel>
        ))}
      </div>}
    </div>
  );
}
