import { createHash } from 'node:crypto';
import { z } from 'zod';
import { armazemDoBanco } from '../core/armazem-token';
import { registrarEvidenciaEventosFinancial } from '../core/evidencias-eventos-financial';
import { ErroDeCofre, exigirConfiguracao } from '../core/cofre';
import { ehDiagnosticoDoColetor } from '../core/diagnostico-coletor';
import { lerIdDaLojaIfood } from '../core/campos';
import { ServicoDeToken, type ArmazemDeToken } from './auth';
import { percorrerEventosMensaisV3, ErroConsultaFinancialV3 } from './financial-v3-consultas';
import { somarEventosMensaisV3, type MotivoEventosMensaisV3 } from './financial-v3-eventos-mensais';
import { conferirEcosDaPagina, ErroPacoteFontesFinancial } from './financial-v3-pacote-fontes';
import { criarClienteIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import { buscarOrigemFinancialProducao } from './origem-financial-producao';
import { diaDoPainelValido } from './painel-campos';
import { transporteFetch, type Transporte } from './transporte';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const parametros = z.strictObject({ parceiroId: id, conexaoId: id,
  competencia: z.string().length(7).refine(mes => diaDoPainelValido(mes + '-01')) });
type Entrada = z.infer<typeof parametros>;
type Origem = NonNullable<Awaited<ReturnType<typeof buscarOrigemFinancialProducao>>>;
type Dependencias = { origem: (entrada: Entrada) => Promise<Origem | null>; armazem: ArmazemDeToken;
  registrar: typeof registrarEvidenciaEventosFinancial; transporte: Transporte; limitador?: Limitador; env: Readonly<Record<string, string | undefined>> };
// Compartilha a janela de chamadas entre as marcas atendidas pelo mesmo worker.
const limitadorMensal = new Limitador();
const detalheDaLoja = z.object({ id: z.guid() });

function mesmaOrigem(a: Origem, b: Origem | null) {
  return b !== null && a.merchantId === b.merchantId && a.lojaId === b.lojaId && a.marcaId === b.marcaId
    && a.moduloId === b.moduloId && a.revisaoModulo === b.revisaoModulo && a.revisaoApp === b.revisaoApp
    && a.app.id === b.app.id && a.app.clientId === b.app.clientId && a.app.nomeDoSegredo === b.app.nomeDoSegredo;
}

/** Consulta uma marca e registra a evidência agregada que o ERP pode exibir. */
export async function conferirFinancialProducao(entrada: Entrada, d: Dependencias = {
  origem: buscarOrigemFinancialProducao, registrar: registrarEvidenciaEventosFinancial,
  armazem: armazemDoBanco, transporte: transporteFetch, limitador: limitadorMensal, env: process.env,
}) {
  const fonte = 'FINANCIAL_EVENTS_V3' as const;
  const coberturaMensal = 'NAO_COMPROVADA' as const;
  const recusar = (codigo: 1 | 2, motivo: string, http: number | null = null) => ({
    codigo, recibo: { fonte, coberturaMensal, estado: codigo === 2 ? 'RECUSADA' : 'INCONCLUSIVA', motivo, http, impactoCentavos: null },
  });
  if (!parametros.safeParse(entrada).success) return recusar(2, 'parametros-invalidos');
  if (d.env.SERVICO_DA_INTEGRACAO !== '1') return recusar(2, 'fora-do-worker');
  if (d.env.INTEGRACAO_IFOOD_ATIVA !== 'true') return recusar(2, 'integracao-desligada');
  let fase: 'origem' | 'preparo' | 'merchant' | 'eventos' = 'origem';
  let bloqueio: 'origem-alterada' | 'credencial-alterada' | undefined;
  let http: number | null = null;
  try {
    const origem = await d.origem(entrada);
    if (!origem) return recusar(2, 'origem-nao-autorizada');
    fase = 'preparo';
    if (!exigirConfiguracao([origem.app.nomeDoSegredo], d.env)) return recusar(2, 'configuracao-indisponivel');
    let credencial: string | undefined;
    const transporte: Transporte = async pedido => {
      // Revalida imediatamente antes de cada saída, inclusive se o cliente tentar trocar o token.
      if (!mesmaOrigem(origem, await d.origem(entrada))) bloqueio = 'origem-alterada';
      if (credencial && pedido.cabecalhos.Authorization !== credencial) bloqueio ??= 'credencial-alterada';
      if (bloqueio) throw new Error(bloqueio);
      const resposta = await d.transporte(pedido);
      if (fase === 'merchant' && pedido.metodo === 'GET' && resposta.status === 200) credencial = pedido.cabecalhos.Authorization;
      return resposta;
    };
    const limitador = d.limitador ?? new Limitador();
    const tokens = new ServicoDeToken({ armazem: d.armazem, transporte, limitador, env: d.env, emitidoDesde: origem.tokenDesde });
    const cliente = criarClienteIfood({ app: origem.app, transporte, tokens, limitador, env: d.env, maxTentativas: 1 });
    fase = 'merchant';
    const loja = await cliente.chamar({ metodo: 'GET', familia: 'merchant', caminho: CAMINHO_DAS_LOJAS + '/' + origem.merchantId });
    if (!loja.ok || loja.status !== 200) return recusar(1, bloqueio ?? 'consulta-merchant', loja.status);
    const detalhe = detalheDaLoja.safeParse(loja.dados);
    if (!detalhe.success || lerIdDaLojaIfood(detalhe.data.id) !== origem.merchantId) {
      return recusar(1, 'merchant-nao-confirmado');
    }

    fase = 'eventos';
    const inicio = entrada.competencia + '-01';
    const ultimo = new Date(inicio + 'T00:00:00Z');
    ultimo.setUTCMonth(ultimo.getUTCMonth() + 1, 0);
    const consulta = { merchantId: origem.merchantId, inicio, fim: ultimo.toISOString().slice(0, 10) };
    let moedaComprovada = true;
    let contagem = 0;
    let soma = 0n;
    const motivos = new Set<MotivoEventosMensaisV3>();
    const { paginasLidas } = await percorrerEventosMensaisV3(consulta, async pedido => {
      const url = new URL(pedido.url);
      const pagina = await cliente.chamar({ metodo: 'GET', familia: 'financial', caminho: url.pathname,
        consulta: Object.fromEntries(url.searchParams), preservarCorpo: true });
      if (!pagina.ok || pagina.corpoOriginal === undefined) {
        http = pagina.status;
        throw new Error('consulta-eventos');
      }
      return { status: pagina.status, cabecalhos: {}, corpo: pagina.corpoOriginal };
    }, lote => {
      soma += somarEventosMensaisV3(lote, { merchantId: origem.merchantId, competencia: entrada.competencia }, 'IFOOD', motivos);
      contagem += lote.eventos.length;
    }, pagina => {
      if (!conferirEcosDaPagina(pagina, consulta, entrada.competencia)) moedaComprovada = false;
    });
    if (!mesmaOrigem(origem, await d.origem(entrada))) return recusar(1, 'origem-alterada');
    if (motivos.has('RECEBEDOR_FORA_DA_LOJA')) return recusar(1, 'recebedor-fora-da-loja');
    const pendencias: string[] = [...motivos];
    if (!contagem) pendencias.push('SEM_EVENTOS');
    if (!moedaComprovada) pendencias.push('MOEDA_NAO_COMPROVADA');
    const somaDisponivel = pendencias.length === 0;
    const leituraConfirmada = contagem > 0 && !motivos.has('COMPETENCIA_EVENTO_INCOMPATIVEL');
    const origemSha256 = createHash('sha256').update(JSON.stringify([entrada.parceiroId, entrada.conexaoId,
      origem.app.id, origem.merchantId])).digest('hex');
    const recibo = {
      fonte, coberturaMensal, estado: leituraConfirmada ? 'EVENTOS_OBSERVADOS' : 'INCONCLUSIVA', origemSha256,
      competencia: entrada.competencia, inicio, fim: consulta.fim,
      observadoEm: new Date().toISOString(), paginacao: 'CONCLUIDA', paginas: paginasLidas,
      eventos: contagem, impactoCentavos: somaDisponivel ? soma.toString() : null, pendencias,
    };
    if (!leituraConfirmada) return { codigo: 1 as const, recibo };
    try {
      const registro = await d.registrar(entrada, origem, recibo);
      if (registro === 'recusada') return recusar(1, 'registro-erp-recusado');
      return { codigo: 0 as const, recibo: { ...recibo, registroERP: 'CONFIRMADO' as const } };
    } catch {
      return recusar(1, 'registro-erp-nao-confirmado');
    }
  } catch (erro) {
    if (bloqueio) return recusar(1, bloqueio);
    if (fase === 'origem') return recusar(2, 'consulta-origem-indisponivel');
    if (fase === 'preparo') {
      // O recibo e o log só recebem códigos conhecidos, nunca a mensagem do cofre.
      const motivo = erro instanceof ErroDeCofre && ehDiagnosticoDoColetor(erro.codigo) ? erro.codigo : 'preparo-indisponivel';
      return recusar(2, motivo);
    }
    if (erro instanceof ErroPacoteFontesFinancial) return recusar(1, 'escopo-ou-moeda-divergente');
    if (erro instanceof ErroConsultaFinancialV3 && erro.codigo === 'LIMITE_EVENTOS') return recusar(1, 'limite-paginas-eventos');
    if (erro instanceof ErroConsultaFinancialV3 && erro.codigo === 'PAGINACAO') return recusar(1, 'paginacao-inconclusiva');
    return recusar(1, fase === 'merchant' ? 'consulta-merchant' : 'consulta-eventos-inconclusiva',
      http ?? (erro instanceof ErroConsultaFinancialV3 ? erro.status ?? null : null));
  }
}
