import { recorteDaConsultoria, type LojaDoRecorte } from '@/lib/erp/liberacao';
import { Prisma, type EstadoDoModuloDeIntegracao } from '@prisma/client';
import { pode, type Alcance } from '@/lib/erp/permissoes';
import { ErroDeRelatorio, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { diasDoPainel, type ConferenciaCanalSituacaoAnalytics, type IndicadoresAnalytics } from '../ifood/painel-campos';
import { lerPainelAnalytics } from './painel-analytics';
import { MAX_DIAS_COMPARACAO, periodosDaConsultoria, resumirPeriodoDaConsultoria, type PeriodoDaConsultoria } from './consultoria-periodos';
import { resumirPeriodoDaLoja, type ComparacaoDaLoja, type VitrineDoPeriodo } from './consultoria-periodos-loja';
import { filtrarMarcaDaRede, recusaDaRede, resumirPeriodoDaRede, type ComparacaoDaRede, type LojaDaRede, type MarcasDaRede } from './consultoria-rede';
import { montarMesaDeFechamento, selecaoDaMesa, type ResultadoDaMesa, type VitrineDaMesa } from './consultoria-mesa';
import { financeiroIndisponivel, lerDoPedidoAoDinheiro } from './consultoria-financeiro';
import { lerSituacaoAnalyticsDaLoja } from './situacao-analytics';
import { mensagemDaTentativaAnalytics, type ContextoServidorAnalytics, type FonteDaSituacaoAnalytics } from './situacao-analytics-campos';

type FonteDaConsultoria = Pick<FonteDaSituacaoAnalytics, 'chave' | 'nome' | 'marca'>;
/** `inativa` só aparece quando a loja do recorte foi desativada depois da liberação: o seletor avisa antes de abrir. */
type LojaDaConsultoria = { id: string; nome: string; inativa?: true };
type VersaoPublicada = { geracao: number; publicadaEm: string; concluidos: string | null; gmvConcluido: string | null; cancelados: string | null };
type HistoricoPublicacoes = { versoes: VersaoPublicada[]; temMais: boolean };
type EstadoVozDoCliente = 'origem-indisponivel' | 'sem-vinculo' | 'aguardando-publicacao' | 'homologacao';

function estadoVozDoCliente(origemDisponivel: boolean, ambiente: 'TEST' | 'PRODUCAO', estado?: EstadoDoModuloDeIntegracao): EstadoVozDoCliente {
  if (!origemDisponivel) return 'origem-indisponivel';
  if (ambiente === 'TEST') return 'homologacao';
  return estado === 'AUTORIZADO' || estado === 'ATIVO' ? 'aguardando-publicacao' : 'sem-vinculo';
}

const LIMITE_VERSOES = 10;

/** A mesma transação de leitura já verificou o vínculo, a identidade e a cobertura do módulo/dia. */
async function lerHistoricoPublicacoes(tx: ClienteDoParceiro, moduloId: string, dia: string): Promise<HistoricoPublicacoes> {
  const candidatas = await tx.integracaoSnapshot.findMany({
    where: { situacao: 'PUBLICADO', execucao: { parceiroId: tx.parceiroId, moduloId, perfil: 'diario', dia: new Date(dia) } },
    orderBy: { geracao: 'desc' }, take: LIMITE_VERSOES + 1,
    select: { id: true, geracao: true, criadoEm: true, vazioOficial: true, numeroGrupos: true, pedidos: true },
  });
  const visiveis = candidatas.slice(0, LIMITE_VERSOES);
  const ids = visiveis.map(v => v.id);
  // Cada linha do snapshot é uma partição disjunta do dia. SUM(bigint) fica em numeric até a saída em texto.
  const somas = ids.length ? await tx.sql<{
    snapshotId: string; grupos: bigint; pedidos: string; concluidos: string; gmvConcluido: string | null; cancelados: string;
  }>`SELECT k."snapshotId", COUNT(*) AS grupos, SUM(k.pedidos)::text AS pedidos,
      COALESCE(SUM(k.pedidos) FILTER (WHERE k."orderStatus" = 'CONCLUDED'), 0)::text AS concluidos,
      COALESCE(SUM(k.pedidos) FILTER (WHERE k."orderStatus" = 'CANCELLED'), 0)::text AS cancelados,
      CASE WHEN COUNT(*) FILTER (WHERE k."orderStatus" = 'CONCLUDED' AND k.gmv IS NULL) = 0
        THEN COALESCE(SUM(k.gmv) FILTER (WHERE k."orderStatus" = 'CONCLUDED'), 0)::text END AS "gmvConcluido"
    FROM "KpiIfoodDia" k WHERE k."parceiroId" = ${tx.parceiroId} AND k."snapshotId" = ANY(${ids}::text[])
    GROUP BY k."snapshotId"` : [];
  const porVersao = new Map(somas.map(s => [s.snapshotId, s]));
  return {
    temMais: candidatas.length > LIMITE_VERSOES,
    versoes: visiveis.map(v => {
      const soma = porVersao.get(v.id);
      const completa = !v.vazioOficial && soma && soma.grupos === BigInt(v.numeroGrupos) && soma.pedidos === v.pedidos.toString();
      const vazio = v.vazioOficial && !soma && v.numeroGrupos === 0 && v.pedidos === 0n;
      return {
        geracao: v.geracao, publicadaEm: v.criadoEm.toISOString(),
        concluidos: completa ? soma.concluidos : vazio ? '0' : null,
        gmvConcluido: completa ? soma.gmvConcluido : vazio ? '0' : null,
        cancelados: completa ? soma.cancelados : vazio ? '0' : null,
      };
    }),
  };
}

const IDENTIFICACAO_A_CONFERIR = 'A identificação desta fonte precisa ser conferida.';
const SELECAO_INDISPONIVEL = 'As vitrines escolhidas não estão disponíveis nesta loja.';
const mesmosNumeros = (a: VersaoPublicada, b: VersaoPublicada) =>
  a.concluidos === b.concluidos && a.gmvConcluido === b.gmvConcluido && a.cancelados === b.cancelados;

/** Conexões das vitrines nesta loja e ambiente, com o módulo Analytics quando há exatamente um. */
async function lerConexoesDasVitrines(
  tx: ClienteDoParceiro, lojaId: string, ambiente: 'TEST' | 'PRODUCAO', fontes: readonly FonteDaSituacaoAnalytics[],
) {
  const conexoes = fontes.length ? await tx.integracaoConexao.findMany({
    where: { id: { in: fontes.map(f => f.chave) }, lojaId, provedor: 'IFOOD', ambiente },
    select: { id: true, idExterno: true, modulos: { where: { modulo: 'ANALYTICS' }, select: { id: true, estado: true } } },
  }) : [];
  return new Map(conexoes.map(c => [c.id, { idExterno: c.idExterno, analytics: c.modulos.length === 1 ? c.modulos[0] : null }]));
}
type ConexoesDasVitrines = Awaited<ReturnType<typeof lerConexoesDasVitrines>>;

/** Mesma regra da mesa: só entra na soma a vitrine vinculada, com conexão nesta loja e Analytics ATIVO. */
function vitrineDoPeriodo(fonte: FonteDaSituacaoAnalytics, conexoes: ConexoesDasVitrines, incluida: boolean): VitrineDoPeriodo {
  const base = { chave: fonte.chave, nome: fonte.nome, marca: fonte.marca, incluida };
  const conexao = conexoes.get(fonte.chave);
  if (!fonte.vinculada) return { ...base, leitura: 'sem-autorizacao', explicacao: fonte.acesso.explicacao };
  if (!conexao || !conexao.analytics) return { ...base, leitura: 'identificacao-a-conferir', explicacao: IDENTIFICACAO_A_CONFERIR };
  if (conexao.analytics.estado !== 'ATIVO') return { ...base, leitura: 'sem-autorizacao', explicacao: fonte.acesso.explicacao };
  return { ...base, leitura: 'com-coleta', explicacao: null };
}

/**
 * Comparação da loja: as vitrines incluídas somadas nos dois períodos, na mesma fotografia da consulta.
 * Uma vitrine incluída sem coleta deixa os dias sem número; a soma nunca a trata como zero.
 */
async function lerComparacaoDaLoja(
  tx: ClienteDoParceiro, alcance: Alcance, contexto: ContextoServidorAnalytics,
  entrada: {
    lojaId: string; ambiente: 'TEST' | 'PRODUCAO'; fontes: FonteDaSituacaoAnalytics[]; incluidas: ReadonlySet<string>;
    periodos: { selecionado: { inicio: string; fim: string }; anterior: { inicio: string; fim: string } };
  },
): Promise<ComparacaoDaLoja> {
  const { lojaId, ambiente, fontes, incluidas, periodos } = entrada;
  if (fontes.length && !fontes.some(f => incluidas.has(f.chave))) {
    return { ok: false, mensagem: SELECAO_INDISPONIVEL, selecaoIndisponivel: true };
  }
  const conexoes = await lerConexoesDasVitrines(tx, lojaId, ambiente, fontes);
  const vitrines = fontes.map(f => vitrineDoPeriodo(f, conexoes, incluidas.has(f.chave)));
  const lidas = vitrines.filter(v => v.incluida).map(v => ({
    chave: v.chave, merchant: v.leitura === 'com-coleta' ? conexoes.get(v.chave)!.idExterno : null,
  }));
  const merchants = [...new Set(lidas.flatMap(v => v.merchant === null ? [] : [v.merchant]))];
  const diasSelecionados = diasDoPainel(periodos.selecionado.inicio, periodos.selecionado.fim);
  const diasAnteriores = diasDoPainel(periodos.anterior.inicio, periodos.anterior.fim);
  if (!diasSelecionados || !diasAnteriores) return { ok: false, mensagem: 'Escolha um período válido para comparar a loja.' };
  // Os períodos são contíguos (o anterior termina na véspera do selecionado): uma leitura só cobre os dois.
  let painel = null;
  if (merchants.length) {
    const leitura = await lerPainelAnalytics(tx, alcance, contexto, {
      lojaId, merchants, inicio: periodos.anterior.inicio, fim: periodos.selecionado.fim,
    }, 'fontes-por-dia');
    if (!leitura.ok) return { ok: false, mensagem: leitura.mensagem };
    if (!leitura.painel) return { ok: false, mensagem: 'Não foi possível conferir as vitrines desta loja.' };
    painel = leitura.painel;
  }
  return {
    ok: true, vitrines,
    selecionado: resumirPeriodoDaLoja(periodos.selecionado, diasSelecionados, lidas, painel),
    anterior: resumirPeriodoDaLoja(periodos.anterior, diasAnteriores, lidas, painel),
  };
}

/** As duas listas vêm sem repetição: mesmo tamanho e todas as de uma na outra. */
const mesmasVitrines = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(chave => b.includes(chave));

/**
 * Rede no período: cada loja do recorte com todas as suas vitrines liberadas ou, com uma marca escolhida, só com as
 * vitrines dela, nos mesmos dois períodos e na mesma fotografia da consulta. Só para quem tem a rede inteira. Loja
 * inativa, sem leitura ou com leitura recusada fica sem número, com a explicação; nunca vira zero. A loja aberta
 * reaproveita a sua comparação quando a seleção dela é exatamente o conjunto a somar.
 */
async function lerComparacaoDaRede(
  tx: ClienteDoParceiro, alcance: Alcance, contexto: ContextoServidorAnalytics,
  entrada: {
    lojas: readonly LojaDoRecorte[]; ambiente: 'TEST' | 'PRODUCAO'; marca: unknown;
    periodos: { selecionado: { inicio: string; fim: string }; anterior: { inicio: string; fim: string } };
    aberta: { lojaId: string; nome: string; incluidas: readonly string[]; comparacao: ComparacaoDaLoja };
  },
): Promise<ComparacaoDaRede> {
  const { lojas, ambiente, periodos, aberta } = entrada;
  const diasSelecionados = diasDoPainel(periodos.selecionado.inicio, periodos.selecionado.fim);
  const diasAnteriores = diasDoPainel(periodos.anterior.inicio, periodos.anterior.fim);
  if (!diasSelecionados || !diasAnteriores) return { ok: false, mensagem: 'Escolha um período válido para comparar a rede.' };
  // Uma consulta só, antes do teto e de qualquer loja: a marca de cada vitrine é o vínculo gravado na conexão, nunca o nome.
  const conexoesDoRecorte = await tx.integracaoConexao.findMany({
    where: { id: { in: lojas.flatMap(l => l.conexoes) }, provedor: 'IFOOD', ambiente },
    select: { id: true, lojaId: true, nomeExterno: true, marca: { select: { id: true, nome: true, ativa: true } } },
  });
  const filtro = filtrarMarcaDaRede(lojas, conexoesDoRecorte.map(c => ({ chave: c.id, lojaId: c.lojaId, nome: c.nomeExterno, marca: c.marca })), entrada.marca);
  const semAMarca = filtro.ok && filtro.semAMarca.length ? await tx.loja.findMany({
    where: { id: { in: filtro.semAMarca } }, select: { id: true, nome: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  }) : [];
  const marcas: MarcasDaRede = { opcoes: filtro.opcoes, escolhida: filtro.ok ? filtro.escolhida : null, semAMarca, vitrinesSemMarca: filtro.vitrinesSemMarca };
  if (!filtro.ok) return { ok: false, mensagem: filtro.mensagem, marcas };
  const grandeDemais = recusaDaRede(filtro.lojas.length);
  if (grandeDemais) return { ok: false, mensagem: grandeDemais, marcas };
  const lidas: Array<{ loja: LojaDaRede; comparacao: ComparacaoDaLoja | null }> = [];
  for (const { lojaId, conexoes, vitrinesDaMarca } of filtro.lojas) {
    // Com a marca, cada vitrine dela diz se esta consulta confirmou a coleta: "Abrir loja" abre a marca por uma que tenha.
    const daMarca = (comColeta: ReadonlySet<string>) => vitrinesDaMarca
      ? { vitrinesDaMarca: vitrinesDaMarca.map(v => ({ ...v, comColeta: comColeta.has(v.chave) })) } : {};
    const semNumero = (nome: string, indisponivel: string) => lidas.push({
      loja: { id: lojaId, nome, vitrines: conexoes.length, indisponivel, semColeta: 0, ...daMarca(new Set()) }, comparacao: null,
    });
    const daLoja = (nome: string, comparacao: ComparacaoDaLoja) => {
      const incluidas = comparacao.ok ? comparacao.vitrines.filter(v => v.incluida) : [];
      lidas.push({
        loja: {
          id: lojaId, nome, vitrines: conexoes.length, indisponivel: comparacao.ok ? null : comparacao.mensagem,
          semColeta: incluidas.filter(v => v.leitura !== 'com-coleta').length,
          ...daMarca(new Set(incluidas.filter(v => v.leitura === 'com-coleta').map(v => v.chave))),
        },
        comparacao,
      });
    };
    if (lojaId === aberta.lojaId && mesmasVitrines(aberta.incluidas, conexoes)) {
      daLoja(aberta.nome, aberta.comparacao);
      continue;
    }
    const leitura = await lerSituacaoAnalyticsDaLoja(tx, alcance, contexto, { lojaId, dia: periodos.selecionado.fim });
    const situacao = leitura.ok ? leitura.situacao : null;
    if (!leitura.ok || !situacao || situacao.loja.id !== lojaId) {
      const nome = (await tx.loja.findUnique({ where: { id: lojaId }, select: { nome: true } }))?.nome ?? 'Loja do recorte';
      semNumero(nome, leitura.ok ? 'Não foi possível conferir as vitrines desta loja.' : leitura.mensagem);
      continue;
    }
    if (!situacao.loja.ativa) { semNumero(situacao.loja.nome, 'A loja está inativa.'); continue; }
    const somadas = new Set(conexoes);
    daLoja(situacao.loja.nome, await lerComparacaoDaLoja(tx, alcance, contexto, {
      lojaId, ambiente, fontes: situacao.fontes.filter(f => somadas.has(f.chave)), incluidas: somadas, periodos,
    }));
  }
  lidas.sort((a, b) => a.loja.nome.localeCompare(b.loja.nome, 'pt-BR') || (a.loja.id < b.loja.id ? -1 : 1));
  const foraDoRecorte = await tx.loja.findMany({
    where: { ativa: true, id: { notIn: lojas.map(l => l.lojaId) } }, select: { id: true, nome: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  });
  const periodoDe = (qual: 'selecionado' | 'anterior') => lidas.map(l => ({
    lojaId: l.loja.id, periodo: l.comparacao?.ok ? l.comparacao[qual] : null,
  }));
  return {
    ok: true, marcas, lojas: lidas.map(l => l.loja), foraDoRecorte,
    selecionado: resumirPeriodoDaRede(periodos.selecionado, diasSelecionados, periodoDe('selecionado')),
    anterior: resumirPeriodoDaRede(periodos.anterior, diasAnteriores, periodoDe('anterior')),
  };
}

/**
 * Mesa de fechamento: todas as vitrines liberadas da loja no mesmo dia e na mesma fotografia da consulta.
 * Lê apenas conexões do recorte; uma vitrine sem vínculo ou com Analytics fora de ATIVO não entra na soma.
 */
async function lerMesaDeFechamento(
  tx: ClienteDoParceiro, alcance: Alcance, contexto: ContextoServidorAnalytics,
  entrada: { lojaId: string; dia: string; ambiente: 'TEST' | 'PRODUCAO'; fontes: FonteDaSituacaoAnalytics[]; incluidas: ReadonlySet<string> },
): Promise<ResultadoDaMesa> {
  const { lojaId, dia, ambiente, fontes, incluidas } = entrada;
  // Uma seleção válida no recorte, mas sem nenhuma vitrine presente nesta loja, não vira "0 de 0".
  if (fontes.length && !fontes.some(f => incluidas.has(f.chave))) {
    return { ok: false, mensagem: SELECAO_INDISPONIVEL, selecaoIndisponivel: true };
  }
  const porConexao = await lerConexoesDasVitrines(tx, lojaId, ambiente, fontes);
  const legiveis = fontes.filter(f => f.vinculada && porConexao.get(f.chave)?.analytics?.estado === 'ATIVO');
  const merchants = [...new Set(legiveis.map(f => porConexao.get(f.chave)!.idExterno))];
  let painel = null;
  if (merchants.length) {
    const leitura = await lerPainelAnalytics(tx, alcance, contexto, { lojaId, inicio: dia, fim: dia, merchants }, 'fontes-do-dia');
    // Tempo esgotado já sobe como erro e torna a consulta inteira indisponível. Uma fotografia inconsistente
    // ('leitura-indisponivel') bloqueia só a mesa: a visão da marca escolhida continua legível.
    if (!leitura.ok) return { ok: false, mensagem: leitura.mensagem };
    if (!leitura.painel?.vendasPorFonte) return { ok: false, mensagem: 'Não foi possível conferir as vitrines desta loja.' };
    painel = leitura.painel;
  }
  const coberturaDoDia = new Map((painel?.cobertura.dias[0]?.fontes ?? []).map(f => [f.chave, f]));
  const vitrines: VitrineDaMesa[] = [];
  for (const fonte of fontes) {
    const conexao = porConexao.get(fonte.chave);
    const base: VitrineDaMesa = {
      chave: fonte.chave, nome: fonte.nome, marca: fonte.marca, incluida: incluidas.has(fonte.chave),
      leitura: 'sem-autorizacao', explicacao: fonte.acesso.explicacao, publicadaEm: null, revisaoPendente: false,
      falhaDaTentativa: fonte.tentativa?.estado === 'FALHA' ? fonte.tentativa.mensagem.explicacao : null,
      vendas: null, releitura: null,
    };
    if (!fonte.vinculada) { vitrines.push(base); continue; }
    if (!conexao || !conexao.analytics) {
      vitrines.push({ ...base, leitura: 'identificacao-a-conferir', explicacao: IDENTIFICACAO_A_CONFERIR });
      continue;
    }
    if (conexao.analytics.estado !== 'ATIVO') { vitrines.push(base); continue; }
    const cobertura = coberturaDoDia.get(conexao.idExterno);
    if (!cobertura) {
      vitrines.push({ ...base, leitura: 'identificacao-a-conferir', explicacao: IDENTIFICACAO_A_CONFERIR });
      continue;
    }
    const lida = cobertura.estado === 'publicado' || cobertura.estado === 'vazio-oficial';
    const vendas = lida ? painel?.vendasPorFonte?.[conexao.idExterno] ?? null : null;
    const vitrine: VitrineDaMesa = {
      ...base, leitura: cobertura.estado, explicacao: null, publicadaEm: cobertura.publicadaEm,
      revisaoPendente: cobertura.revisaoPendente, vendas,
    };
    if (vendas) {
      // A releitura publicada fica separada: a publicação anterior mais recente com outros números explica a
      // diferença com o que já foi conferido, mesmo quando uma geração intermediária repetiu a atual.
      const [atual, ...anteriores] = (await lerHistoricoPublicacoes(tx, conexao.analytics.id, dia)).versoes;
      const anterior = atual && anteriores.find(v => !mesmosNumeros(v, atual));
      if (atual && anterior) {
        vitrine.releitura = {
          geracaoAnterior: anterior.geracao, geracaoAtual: atual.geracao, concluidosAnterior: anterior.concluidos,
          gmvConcluidoAnterior: anterior.gmvConcluido, canceladosAnterior: anterior.cancelados,
        };
      }
    }
    vitrines.push(vitrine);
  }
  return { ok: true, mesa: montarMesaDeFechamento(vitrines) };
}

export interface VisaoGeralConsultoria {
  estado: 'disponivel' | 'demonstracao' | 'parcial' | 'sem-dados' | 'atraso' | 'falha' | 'pausado';
  mensagem: string;
  publicadaEm: string | null;
  revisaoPendente: boolean;
  ultimaLeituraAnterior: FonteDaSituacaoAnalytics['ultimaLeituraAnterior'];
  cobertura: { fontesCobertas: number; fontesEsperadas: number } | null;
  indicadores: IndicadoresAnalytics | null;
  canalSituacao: ConferenciaCanalSituacaoAnalytics | null;
  historicoPublicacoes: HistoricoPublicacoes | null;
}

export type ResultadoConsultoriaDelivery =
  | { ok: false; motivo: 'bloqueada' | 'consulta'; mensagem: string }
  | ({
      ok: true;
      dia: string;
      ambiente: 'TEST' | 'PRODUCAO';
      loja: LojaDaConsultoria;
      /** Lojas do recorte que a pessoa abre, a aberta primeiro. Uma só quando o recorte é de uma loja. */
      lojasDoRecorte: LojaDaConsultoria[];
      fonte: FonteDaConsultoria;
      vozDoCliente: EstadoVozDoCliente;
      fontesLiberadas: FonteDaConsultoria[];
      /** Seleção da mesa já validada no recorte; vazia quando inclui todas. Preservada mesmo se a mesa falhar. */
      vitrinesDaMesa: string[];
    } & (
      | { visaoGeral: VisaoGeralConsultoria; comparacao?: never; mesa?: ResultadoDaMesa }
      | {
          visaoGeral?: never; mesa?: never;
          comparacao: { selecionado: PeriodoDaConsultoria; anterior: PeriodoDaConsultoria };
          /**
           * Soma das vitrines incluídas (seleção da mesa) nos mesmos dois períodos. Lida depois da marca aberta: marca sem
           * coleta recusa a consulta de período inteira, como antes desta comparação existir.
           */
          comparacaoDaLoja: ComparacaoDaLoja;
          /**
           * Soma das lojas do recorte nos mesmos dois períodos. Só para quem tem a rede inteira e quando o recorte tem mais
           * de uma loja; ausente nos demais casos.
           */
          comparacaoDaRede?: ComparacaoDaRede;
        }
    ));

const consultaRecusada = (mensagem: string): ResultadoConsultoriaDelivery => ({ ok: false, motivo: 'consulta', mensagem });

/**
 * Lojas do recorte que esta pessoa pode abrir (as três leituras na loja), para trocar de loja sem sair da Consultoria.
 * A loja aberta vem primeiro; as demais, por nome. Loja fora do alcance não aparece, nem pelo nome.
 */
async function lojasQueAPessoaAbre(
  tx: ClienteDoParceiro, alcance: Alcance, lojas: readonly string[], aberta: { id: string; nome: string; ativa: boolean },
): Promise<LojaDaConsultoria[]> {
  const permitidas = lojas.filter(lojaId => lojaId !== aberta.id && (['consultoria.ver', 'integracao.ver', 'faturamento.ver'] as const)
    .every(permissao => pode(alcance, permissao, { lojaId })));
  const outras = permitidas.length ? await tx.loja.findMany({
    where: { id: { in: permitidas } }, select: { id: true, nome: true, ativa: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  }) : [];
  const daLista = ({ id, nome, ativa }: { id: string; nome: string; ativa: boolean }): LojaDaConsultoria =>
    ativa ? { id, nome } : { id, nome, inativa: true };
  return [daLista(aberta), ...outras.map(daLista)];
}
const resumirFonte = ({ chave, nome, marca }: FonteDaSituacaoAnalytics): FonteDaConsultoria => ({ chave, nome, marca });

export async function lerConsultoriaDelivery(
  cliente: ClienteDoParceiro,
  alcance: Alcance,
  contexto: ContextoServidorAnalytics,
  filtros: { lojaId?: unknown; fonteId?: unknown; dia?: unknown; inicio?: unknown; fim?: unknown; vitrines?: unknown; marca?: unknown },
): Promise<ResultadoConsultoriaDelivery> {
  if (cliente.parceiroId !== contexto.parceiroId || typeof contexto.homologacaoDeIntegracao !== 'boolean' ||
      !pode(alcance, 'consultoria.ver')) return consultaRecusada('Esta consulta não está incluída no seu acesso.');
  let vendasSemFinanceiro: ResultadoConsultoriaDelivery | undefined;
  try {
    const lerVendas = async (tx: ClienteDoParceiro): Promise<ResultadoConsultoriaDelivery> => {
      const recorte = await recorteDaConsultoria(tx);
      if (!recorte?.liberado || !recorte.consultoriaLojaId || !recorte.consultoriaConexaoId) {
        return { ok: false, motivo: 'bloqueada', mensagem: 'A prévia da Consultoria está bloqueada neste parceiro.' };
      }
      // O recorte pode ter marcas de mais de uma loja. Sem loja na URL, abre a primeira que a pessoa alcança (a da principal
      // vem primeiro); a loja pedida precisa estar no recorte. Cada loja confere as permissões de novo, e as marcas e a
      // seleção da mesa valem só dentro da loja aberta.
      const lojaDoRecorte = filtros.lojaId === undefined
        ? recorte.lojas.find(l => pode(alcance, 'consultoria.ver', { lojaId: l.lojaId })) ?? recorte.lojas[0]
        : recorte.lojas.find(l => l.lojaId === filtros.lojaId);
      if (!lojaDoRecorte) return consultaRecusada('Esta loja ou marca não está incluída no recorte liberado para o seu acesso.');
      const lojaId = lojaDoRecorte.lojaId;
      const liberadas = new Set(lojaDoRecorte.conexoes);
      const selecaoDaMesaNaUrl = selecaoDaMesa(filtros.vitrines, lojaDoRecorte.conexoes);
      if ((filtros.fonteId !== undefined && (typeof filtros.fonteId !== 'string' || !liberadas.has(filtros.fonteId))) ||
          !selecaoDaMesaNaUrl || !pode(alcance, 'consultoria.ver', { lojaId })) {
        return consultaRecusada('Esta loja ou marca não está incluída no recorte liberado para o seu acesso.');
      }
      if (!pode(alcance, 'integracao.ver', { lojaId }) || !pode(alcance, 'faturamento.ver', { lojaId })) {
        return consultaRecusada('A Visão geral usa as permissões de leitura de Integração e Faturamento.');
      }
      const comparar = filtros.inicio !== undefined || filtros.fim !== undefined;
      const periodos = comparar ? periodosDaConsultoria(filtros.inicio, filtros.fim) : null;
      if (comparar && (!periodos || filtros.dia !== undefined)) {
        return consultaRecusada(`Escolha um intervalo de até ${MAX_DIAS_COMPARACAO} dias concluídos com um período anterior válido.`);
      }
      const leitura = await lerSituacaoAnalyticsDaLoja(tx, alcance, contexto, { lojaId, dia: periodos?.selecionado.fim ?? filtros.dia });
      if (!leitura.ok) return consultaRecusada(leitura.mensagem);
      const { situacao, ambiente, dia } = leitura;
      // Na loja da principal, a principal abre primeiro; nas outras lojas, a primeira marca liberada na ordem da loja.
      const fonteId = typeof filtros.fonteId === 'string' ? filtros.fonteId
        : lojaId === recorte.consultoriaLojaId ? recorte.consultoriaConexaoId : situacao?.fontes.find(f => liberadas.has(f.chave))?.chave;
      const fonte = situacao?.fontes.find(f => f.chave === fonteId);
      if (!situacao || situacao.loja.id !== lojaId || !fonte) {
        return consultaRecusada('A origem liberada está indisponível. Confira o vínculo desta loja.');
      }
      const { loja } = situacao;
      // As permissões de Analytics e Review pertencem a módulos independentes da mesma marca.
      const conexao = loja.ativa && fonte.vinculada ? await tx.integracaoConexao.findFirst({
        where: { id: fonte.chave, lojaId: loja.id, provedor: 'IFOOD', ambiente },
        select: { idExterno: true, modulos: { where: { modulo: { in: ['ANALYTICS', 'REVIEW'] } }, select: { id: true, modulo: true, estado: true } } },
      }) : null;
      const review = conexao?.modulos.find(m => m.modulo === 'REVIEW');
      // Uma ambiguidade em outra marca da loja não muda o vínculo de Avaliações desta fonte.
      const origemRepetida = conexao && situacao.cobertura === 'vinculo-ambiguo' && await tx.integracaoConexao.findFirst({
        where: { provedor: 'IFOOD', ambiente, idExterno: conexao.idExterno, id: { not: fonte.chave } }, select: { id: true },
      });
      // A mesa é da loja e do dia: independe de a marca aberta abaixo estar disponível. No período, a comparação da
      // loja soma as mesmas vitrines, mas só depois de a marca aberta passar.
      const fontesDaLoja = situacao.fontes.filter(f => liberadas.has(f.chave));
      const mesa = periodos || !loja.ativa ? undefined : await lerMesaDeFechamento(tx, alcance, contexto, {
        lojaId: loja.id, dia, ambiente, fontes: fontesDaLoja, incluidas: new Set(selecaoDaMesaNaUrl),
      });
      const selecaoIndisponivel = mesa?.ok === false && mesa.selecaoIndisponivel;
      const base = {
        ok: true, dia, ambiente, loja: { id: loja.id, nome: loja.nome }, fonte: resumirFonte(fonte),
        lojasDoRecorte: await lojasQueAPessoaAbre(tx, alcance, recorte.lojas.map(l => l.lojaId), loja),
        vozDoCliente: estadoVozDoCliente(!!conexao && !origemRepetida, ambiente, review?.estado),
        fontesLiberadas: fontesDaLoja.map(resumirFonte),
        // Seleção que não serve nesta loja não volta aos formulários: a próxima consulta inclui todas.
        vitrinesDaMesa: selecaoDaMesaNaUrl.length === liberadas.size || selecaoIndisponivel ? [] as string[] : selecaoDaMesaNaUrl,
      } as const;

      const estadoSemValores: VisaoGeralConsultoria = {
        estado: 'pausado', mensagem: fonte.acesso.explicacao, publicadaEm: fonte.versaoDisponivel?.publicadaEm ?? null,
        revisaoPendente: fonte.revisaoPendente,
        ultimaLeituraAnterior: fonte.ultimaLeituraAnterior, cobertura: null, indicadores: null, canalSituacao: null, historicoPublicacoes: null,
      };
      if (!loja.ativa) {
        return periodos ? consultaRecusada('A loja deste recorte está inativa.')
          : { ...base, visaoGeral: { ...estadoSemValores, mensagem: 'A loja deste recorte está inativa.' } };
      }
      const indisponivel = (visaoGeral: VisaoGeralConsultoria): ResultadoConsultoriaDelivery =>
        periodos ? consultaRecusada(visaoGeral.mensagem) : { ...base, visaoGeral, mesa };
      if (!fonte.vinculada) return indisponivel(estadoSemValores);

      if (!conexao) {
        return indisponivel({ ...estadoSemValores, estado: 'parcial', mensagem: 'A identificação desta fonte precisa ser conferida.' });
      }
      const modulo = conexao.modulos.find(m => m.modulo === 'ANALYTICS');
      if (modulo?.estado !== 'ATIVO') {
        const estado = modulo?.estado === 'PAUSADO' || modulo?.estado === 'ERRO_PERMISSAO' ? 'pausado' : 'sem-dados';
        return indisponivel({ ...estadoSemValores, estado });
      }
      if (periodos) {
        const lerPeriodo = (periodo: { inicio: string; fim: string }) => lerPainelAnalytics(tx, alcance, contexto, {
          lojaId, merchants: conexao.idExterno, ...periodo,
        });
        const selecionado = await lerPeriodo(periodos.selecionado);
        if (!selecionado.ok) return consultaRecusada(selecionado.mensagem);
        const anterior = await lerPeriodo(periodos.anterior);
        if (!anterior.ok) return consultaRecusada(anterior.mensagem);
        if (!selecionado.painel || !anterior.painel) return consultaRecusada('Não foi possível conferir os dois períodos.');
        // Uma execução vigente por parceiro, módulo, dia e perfil. O snapshot pode sobreviver à falha.
        const falhas = await tx.integracaoExecucao.findMany({
          where: { moduloId: modulo.id, perfil: 'diario', estado: 'FALHA', dia: {
            gte: new Date(periodos.anterior.inicio), lte: new Date(periodos.selecionado.fim),
          } },
          select: { dia: true, ultimoErro: true },
        });
        const nivel1 = alcance.nivel === 'FLOWFOODS' && ambiente === 'PRODUCAO';
        const falhasPorDia = new Map(falhas.map(f => [
          f.dia.toISOString().slice(0, 10), mensagemDaTentativaAnalytics('FALHA', f.ultimoErro, nivel1).explicacao,
        ]));
        // A loja só é lida depois de a marca aberta passar: uma recusa da marca não gasta leituras da loja.
        const comparacaoDaLoja = await lerComparacaoDaLoja(tx, alcance, contexto, {
          lojaId: loja.id, ambiente, fontes: fontesDaLoja, incluidas: new Set(selecaoDaMesaNaUrl), periodos,
        });
        // A rede inteira só aparece para quem responde por todas as lojas; com uma loja no recorte, a loja já é o total.
        const verRede = alcance.lojas === 'todas' && recorte.lojas.length > 1 &&
          recorte.lojas.every(l => (['consultoria.ver', 'integracao.ver', 'faturamento.ver'] as const).every(p => pode(alcance, p, { lojaId: l.lojaId })));
        // A marca da rede só vale aqui: sem a rede inteira ou fora do período, ela não lê nada.
        const comparacaoDaRede = verRede ? await lerComparacaoDaRede(tx, alcance, contexto, {
          lojas: recorte.lojas, ambiente, periodos, marca: filtros.marca,
          aberta: { lojaId: loja.id, nome: loja.nome, incluidas: selecaoDaMesaNaUrl, comparacao: comparacaoDaLoja },
        }) : undefined;
        return {
          ...base,
          vitrinesDaMesa: comparacaoDaLoja.ok === false && comparacaoDaLoja.selecaoIndisponivel ? [] : base.vitrinesDaMesa,
          comparacao: {
            selecionado: resumirPeriodoDaConsultoria(selecionado.painel, falhasPorDia),
            anterior: resumirPeriodoDaConsultoria(anterior.painel, falhasPorDia),
          },
          comparacaoDaLoja,
          ...(comparacaoDaRede ? { comparacaoDaRede } : {}),
        };
      }
      const resultado = await lerPainelAnalytics(tx, alcance, contexto, {
        lojaId: loja.id, inicio: dia, fim: dia, merchants: conexao.idExterno,
      }, 'canal-situacao');
      if (!resultado.ok || !resultado.painel) {
        return { ...base, mesa, visaoGeral: {
          ...estadoSemValores, estado: 'falha',
          mensagem: resultado.ok ? 'Não foi possível conferir a cobertura desta fonte.' : resultado.mensagem,
        } };
      }
      const { cobertura, resumo } = resultado.painel;
      const fonteDoDia = cobertura.dias[0]?.fontes[0];
      // Uma tentativa posterior pode falhar ou aguardar revisão; só as versões já publicadas compõem o histórico.
      const historicoPublicacoes = cobertura.completa ? await lerHistoricoPublicacoes(tx, modulo.id, dia)
        : fonteDoDia?.estado === 'ausente' || fonteDoDia?.estado === 'versao-pendente' ? { versoes: [], temMais: false } : null;
      const baseDaLeitura = {
        ...estadoSemValores,
        publicadaEm: fonteDoDia?.publicadaEm ?? null,
        revisaoPendente: fonte.revisaoPendente || fonteDoDia?.revisaoPendente === true,
        cobertura: { fontesCobertas: cobertura.paresCobertos, fontesEsperadas: cobertura.paresEsperados },
        indicadores: cobertura.completa ? resumo.indicadores : null,
        historicoPublicacoes,
      };

      let visaoGeral: VisaoGeralConsultoria;
      if (fonte.tentativa?.estado === 'FALHA') {
        visaoGeral = { ...baseDaLeitura, estado: 'falha', mensagem: fonte.tentativa.mensagem.explicacao };
      } else if (baseDaLeitura.revisaoPendente) {
        visaoGeral = { ...baseDaLeitura, estado: 'parcial', mensagem: 'A revisão deste dia está pendente.' };
      } else if (cobertura.completa) {
        visaoGeral = {
          ...baseDaLeitura,
          estado: ambiente === 'TEST' ? 'demonstracao' : 'disponivel',
          canalSituacao: resultado.painel.canalSituacao ?? null,
          mensagem: fonteDoDia?.estado === 'vazio-oficial'
            ? 'A fonte confirmou que não houve movimento no dia.'
            : 'Leitura disponível para a marca e o dia consultados.',
        };
      } else if (fonteDoDia?.estado !== 'ausente') {
        visaoGeral = { ...baseDaLeitura, estado: 'parcial', mensagem: 'A fonte ainda não tem cobertura confirmada para o dia.' };
      } else if (fonte.tentativa?.estado === 'AGUARDANDO' || fonte.ultimaLeituraAnterior) {
        visaoGeral = { ...baseDaLeitura, estado: 'atraso', mensagem: 'A leitura deste dia continua pendente.' };
      } else {
        visaoGeral = { ...baseDaLeitura, estado: 'sem-dados', mensagem: 'Nenhuma leitura foi publicada para a marca nesse dia.' };
      }
      return { ...base, visaoGeral, mesa };
    };

    return await cliente.transacao(async tx => {
      const vendas = await lerVendas(tx);
      if (!vendas.ok || !vendas.mesa?.ok) return vendas;
      // A consulta financeira vem por último, na mesma fotografia. Só as vendas já autorizadas e
      // completas desta requisição podem sobreviver à falha. Não reutilizar a transação abortada.
      const { loja, dia, ambiente, mesa } = vendas;
      const incluidas = mesa.mesa.vitrines.filter(v => v.incluida).map(v => v.chave);
      try {
        const dinheiro = await lerDoPedidoAoDinheiro(tx, alcance, { lojaId: loja.id, dia, ambiente, incluidas });
        return { ...vendas, mesa: { ...mesa, dinheiro } };
      } catch (erro) {
        vendasSemFinanceiro = { ...vendas, mesa: { ...mesa, dinheiro: financeiroIndisponivel(dia) } };
        throw erro;
      }
    }, { repetivel: true, relatorio: {} });
  } catch (erro) {
    if (vendasSemFinanceiro && (erro instanceof ErroDeRelatorio || erro instanceof Prisma.PrismaClientKnownRequestError)) {
      return vendasSemFinanceiro;
    }
    if (erro instanceof ErroDeRelatorio) return consultaRecusada('A consulta está indisponível no momento. Tente novamente mais tarde.');
    throw erro;
  }
}
