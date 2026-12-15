import { lerIdDaLojaIfood } from '../core/campos';
import { consultarLiquidacoesFinancialV3, percorrerEventosMensaisV3 } from './financial-v3-consultas';
import { conferirEcosDaPagina } from './financial-v3-pacote-fontes';
import { diaDoPainelValido } from './painel-campos';
import type { Transporte } from './transporte';

type Base = { merchantId: string; competencia: string; paginas: number; eventos: number };
type Grupo = {
  inicio: string; fim: string; eventos: number; comImpacto: number;
  soma: bigint; pendencias: Set<string>;
};
type Objeto = Readonly<Record<string, unknown>>;
function objeto(item: unknown): Objeto {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) throw new Error('estrutura-invalida');
  return item as Objeto;
}

// Nenhum texto livre, valor, identificador ou dado bancário pode sair da conferência.
function conferirEscopo(item: Objeto, merchant: string, pendencias: Set<string>) {
  if (Object.hasOwn(item, 'currency') && item.currency !== 'BRL') pendencias.add('MOEDA_LIQUIDACAO_DIVERGENTE');
  if (Object.hasOwn(item, 'merchantId') && lerIdDaLojaIfood(item.merchantId) !== merchant) throw new Error('loja-divergente');
  if (Object.hasOwn(item, 'product') && item.product !== 'IFOOD') pendencias.add('PRODUTO_DIVERGENTE');
}

async function comparar(grupo: Grupo, merchantId: string, transportar: Transporte, competencia: string) {
  const { inicio, fim, eventos, comImpacto, soma, pendencias } = grupo;
  let titulos: number | null = null;
  let comparacao: 'BLOQUEADA' | 'IGUAL' | 'EVENTOS_MAIOR' | 'SALDO_MAIOR' = 'BLOQUEADA';
  if (inicio.slice(0, 7) !== competencia || fim.slice(0, 7) !== competencia) {
    // Nunca estender as datas autorizadas para completar semanas de outra competência.
    pendencias.add('APURACAO_PARCIAL');
  } else if (!pendencias.has('APURACOES_SOBREPOSTAS')) {
    const { liquidacoes } = await consultarLiquidacoesFinancialV3({
      merchantId, inicio, fim, filtro: 'APURACAO',
    }, transportar, corpo => {
      if (corpo.currency !== 'BRL') pendencias.add('MOEDA_LIQUIDACAO_NAO_COMPROVADA');
      conferirEscopo(corpo, merchantId, pendencias);
      for (const linha of corpo.settlements as unknown[]) {
        const item = objeto(linha);
        conferirEscopo(item, merchantId, pendencias);
        if (Array.isArray(item.closingItems)) {
          for (const titulo of item.closingItems) conferirEscopo(objeto(titulo), merchantId, pendencias);
        }
      }
    });
    if (liquidacoes.consolidacao !== 'SOMENTE_CONSULTADO' || liquidacoes.quantidadeMerchantsConsolidados !== 1) {
      pendencias.add('CONSOLIDACAO_NAO_COMPROVADA');
    }
    const [linha] = liquidacoes.lancamentos;
    if (liquidacoes.lancamentos.length !== 1 || linha?.natureza !== 'GRUPO_APURACAO'
        || linha.inicioApuracao !== inicio || linha.fimApuracao !== fim || !linha.itens.length) {
      pendencias.add('APURACAO_NAO_COMPROVADA');
    } else {
      titulos = linha.itens.length;
      if (linha.itens.some(t => t.produto !== 'IFOOD')) pendencias.add('PRODUTO_DIVERGENTE');
    }
    // balance é o saldo do intervalo. Os títulos podem representar componentes repetidos.
    if (!pendencias.size) {
      comparacao = soma === liquidacoes.saldoCentavos ? 'IGUAL' : soma > liquidacoes.saldoCentavos ? 'EVENTOS_MAIOR' : 'SALDO_MAIOR';
    }
  }
  return { inicio, fim, eventos, comImpacto, titulos, comparacao, pendencias: [...pendencias] };
}

/** Leitura pontual, separada da coleta mensal. Não emite recibo, lançamento ou confirmação de crédito. */
export async function conferirApuracoesV3(base: Base, transportar: Transporte) {
  const merchantId = lerIdDaLojaIfood(base.merchantId);
  const { competencia } = base;
  const inicio = competencia + '-01';
  if (!merchantId || !diaDoPainelValido(inicio) || !Number.isSafeInteger(base.paginas) || base.paginas < 1
      || !Number.isSafeInteger(base.eventos) || base.eventos < 1) throw new Error('recibo-invalido');
  const data = new Date(inicio + 'T00:00:00Z');
  data.setUTCMonth(data.getUTCMonth() + 1, 0);
  const consulta = { merchantId, inicio, fim: data.toISOString().slice(0, 10) };
  const grupos = new Map<string, Grupo>();
  let eventos = 0, comImpacto = 0, semImpacto = 0, semMoeda = 0, semPeriodo = 0, moedaSoNoEvento = 0;
  // Conferir os campos descartados pela projeção, retendo apenas os indicadores desta página.
  let provas: { moeda: boolean; recebedor: boolean }[] = [];
  const { paginasLidas } = await percorrerEventosMensaisV3(consulta, transportar, lote => {
    if (lote.paginasLidas > base.paginas || eventos + lote.eventos.length > base.eventos) throw new Error('leitura-alterada');
    for (const [i, evento] of lote.eventos.entries()) {
      if (evento.recebedorForaDaLoja || evento.competencia !== competencia) throw new Error('origem-ou-competencia-divergente');
      eventos++;
      if (evento.impactoNoRepasse === true) {
        comImpacto++;
        if (!provas[i].moeda) semMoeda++;
      } else if (evento.impactoNoRepasse === false) semImpacto++;
      const de = evento.periodo?.inicio, ate = evento.periodo?.fim;
      if (!de || !ate) { semPeriodo++; continue; }
      const chave = de + '/' + ate;
      if (!grupos.has(chave)) {
        if (grupos.size >= 31) throw new Error('apuracoes-incompativeis');
        grupos.set(chave, { inicio: de, fim: ate, eventos: 0, comImpacto: 0, soma: 0n, pendencias: new Set() });
      }
      const grupo = grupos.get(chave)!;
      grupo.eventos++;
      if (evento.produto !== 'IFOOD') grupo.pendencias.add('PRODUTO_DIVERGENTE');
      if (!provas[i].recebedor) grupo.pendencias.add('RECEBEDOR_NAO_COMPROVADO');
      if (evento.impactoNoRepasse === null) grupo.pendencias.add('IMPACTO_DESCONHECIDO');
      if (evento.impactoNoRepasse !== true) continue;
      grupo.comImpacto++;
      if (!provas[i].moeda) grupo.pendencias.add('MOEDA_EVENTOS_NAO_COMPROVADA');
      if (evento.valorCentavos === null) grupo.pendencias.add('VALOR_INDISPONIVEL');
      else grupo.soma += evento.valorCentavos;
    }
  }, pagina => {
    conferirEcosDaPagina(pagina, consulta, competencia);
    provas = (pagina.financialEvents as unknown[]).map(valor => {
      const e = objeto(valor);
      if (Object.hasOwn(e, 'merchantId') && lerIdDaLojaIfood(e.merchantId) !== merchantId) throw new Error('loja-divergente');
      const moeda = pagina.currency === 'BRL' || (e.amount != null && objeto(e.amount).currency === 'BRL');
      if (!moeda && e.hasTransferImpact === true && e.currency === 'BRL') moedaSoNoEvento++;
      return { moeda, recebedor: e.receiver != null && lerIdDaLojaIfood(objeto(e.receiver).merchantId) === merchantId };
    });
  });
  if (paginasLidas !== base.paginas || eventos !== base.eventos) throw new Error('leitura-alterada');
  const periodos = [...grupos.values()].sort((a, b) => a.inicio.localeCompare(b.inicio));
  for (const periodo of periodos) {
    if (semPeriodo) periodo.pendencias.add('EVENTOS_SEM_PERIODO');
    if (periodos.some(p => p !== periodo && p.inicio <= periodo.fim && p.fim >= periodo.inicio)) {
      periodo.pendencias.add('APURACOES_SOBREPOSTAS');
    }
  }
  const apuracoes = [];
  for (const grupo of periodos) apuracoes.push(await comparar(grupo, merchantId, transportar, competencia));
  return {
    competencia, paginas: paginasLidas, eventos, comImpacto, semImpacto, impactoIndefinido: eventos - comImpacto - semImpacto,
    semMoeda, moedaSoNoEvento, semPeriodo, apuracoes, coberturaMensal: 'NAO_COMPROVADA', creditoBancario: 'NAO_VERIFICADO',
  };
}
