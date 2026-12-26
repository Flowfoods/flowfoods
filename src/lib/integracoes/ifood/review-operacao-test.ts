import { setTimeout as esperar } from 'node:timers/promises';
import { versaoDosFatos } from '../core/caso-review-test';
import { integracaoIfoodAtiva } from '../core/cofre';
import type { ChamadaIfood } from './http';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import { lerRetryAfter } from './respostas';
import { acompanharPaginacaoReview, chamadaDoDetalheReview, conferirDetalheReview, conferirPaginaReviewDaLoja, itemDoReciboReviewTest } from './review-leitura';
import {
  avaliacaoAceitaOperacao, AVALIACAO_INEXISTENTE, chamadaDaRespostaReview, chamadasDoLimiteReview, desfechoDaRespostaReview,
  enviaRespostaReview, lerRespostaDaLojaReview, type LeituraDaResposta, type SituacaoOperacaoReview, type TipoOperacaoReview,
} from './review-resposta';
import type { Transporte } from './transporte';

export type EtapaOperacaoReview = 'ACESSO' | 'LOJA' | 'DETALHE' | 'RESPOSTA' | 'RELEITURA' | 'INEXISTENTE' | 'ACIMA_DO_LIMITE' | 'NO_LIMITE';
/** Uma linha por chamada, para conferir com o registro do iFood Developer. Nunca guarda corpo, texto ou token. */
export type ChamadaDaOperacaoReview = {
  etapa: EtapaOperacaoReview; metodo: string; http: number | null; inicio: string; ms: number; requestId: string | null;
};
export type AlvoOperacaoReview = {
  operacao: TipoOperacaoReview; appId: string; merchantId: string; avaliacaoId: string; de: string; ate: string;
  /** Texto e fatos da revisão aprovada. Só as leituras de erro dispensam. */
  texto: string | null; fatosVersao: string | null;
};
export type ResultadoOperacaoReview = {
  situacao: Exclude<SituacaoOperacaoReview, 'PENDENTE' | 'ENVIANDO'>; motivo: string; http: number | null;
  chamadas: ChamadaDaOperacaoReview[]; retomarEm: Date | null;
};
export interface DependenciasOperacaoReview extends DependenciasMerchantTest {
  /** Reconfere autorização, prazo e posse, inclusive nas leituras após o envio. */
  confirmar: (aposEnvio: boolean) => Promise<boolean>;
  /** Grava ENVIANDO. Depois deste ponto, nem uma queda do serviço autoriza repetir o envio. */
  antesDeEnviar: () => Promise<boolean>;
  aguardar?: (ms: number) => Promise<unknown>;
  /** Encerramento do serviço: só ainda sai a chamada que já estava sendo conferida ou reservada, e o recibo fecha com o que se sabe. */
  signal?: AbortSignal;
}

const TOKEN = '/authentication/v1.0/oauth/token';
const RELEITURAS = 3;
const TEMPO_DAS_RELEITURAS_MS = 40_000;

/** Executa uma única operação manual na loja TEST. Só RESPONDER e CONFLITO fazem POST, e no máximo um. */
export async function executarOperacaoReview(alvo: AlvoOperacaoReview, d: DependenciasOperacaoReview): Promise<ResultadoOperacaoReview> {
  const chamadas: ChamadaDaOperacaoReview[] = [];
  const envia = enviaRespostaReview(alvo.operacao);
  const ids = { merchantId: alvo.merchantId, reviewId: alvo.avaliacaoId };
  const ativo = () => !d.signal?.aborted && d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env);
  let etapa: EtapaOperacaoReview = 'LOJA';
  let motivo = 'origem-indisponivel';
  let enviada = false;
  let encerrada = false;
  let http: number | null = null;
  let retomarEm: Date | null = null;

  const finalizar = (situacao: ResultadoOperacaoReview['situacao'], porque: string): ResultadoOperacaoReview =>
    ({ situacao, motivo: porque, http, chamadas, retomarEm });

  const resposta = envia && alvo.texto !== null ? chamadaDaRespostaReview({ ...ids, texto: alvo.texto }) : null;
  const transporte: Transporte = async pedido => {
    const caminho = new URL(pedido.url).pathname;
    const autentica = pedido.metodo === 'POST' && caminho === TOKEN;
    const responde = pedido.metodo === 'POST' && resposta !== null && caminho === resposta.caminho;
    if (!ativo()) {
      motivo = 'servico-parado';
      throw new Error('Serviço encerrado ou integração desligada.');
    }
    // Depois do envio só passam leituras. Acesso recusado ou limite de chamadas encerra a operação.
    if (encerrada || (pedido.metodo !== 'GET' && !autentica && !responde) || (enviada && pedido.metodo !== 'GET')) {
      throw new Error('Chamada bloqueada.');
    }
    if (!await (responde ? d.antesDeEnviar() : d.confirmar(enviada))) {
      encerrada = true;
      motivo = 'origem-indisponivel';
      throw new Error('Operação sem autorização vigente.');
    }
    if (responde) enviada = true;
    const inicio = Date.now();
    let status: number | null = null;
    let requestId: string | null = null;
    try {
      const r = await d.transporte(pedido);
      status = r.status;
      const id = r.cabecalhos['x-request-id'] ?? r.cabecalhos['x-trace-id'] ?? '';
      requestId = /^[A-Za-z0-9._:-]{1,128}$/.test(id) ? id : null;
      if (status === 401 || status === 403 || status === 429) encerrada = true;
      if (status === 429) {
        const espera = lerRetryAfter(r.cabecalhos['retry-after'], Date.now());
        if (espera.tipo === 'prazo') retomarEm = new Date(espera.prazo.naoAntesDe);
      }
      return r;
    } finally {
      if (!enviada || responde) http = status;
      if (!autentica || status !== 200) {
        chamadas.push({ etapa: autentica ? 'ACESSO' : etapa, metodo: pedido.metodo, http: status,
          inicio: new Date(inicio).toISOString(), ms: Date.now() - inicio, requestId });
      }
    }
  };

  try {
    motivo = 'consulta-merchant';
    const acesso = await confirmarMerchantTest({ appId: alvo.appId, ambiente: 'TEST', merchantId: alvo.merchantId },
      { ...d, transporte, repetirTokenAposLimite: false }, 'ate-encontrar');
    if (acesso.falha) return finalizar('BLOQUEADA', ativo() ? acesso.falha.motivo : 'servico-parado');
    const chamar = (nome: EtapaOperacaoReview, chamada: ChamadaIfood) => { etapa = nome; return acesso.cliente.chamar(chamada); };
    const lerDetalhe = async (nome: EtapaOperacaoReview) => {
      const r = await chamar(nome, chamadaDoDetalheReview(ids));
      return r.ok && r.status === 200 ? r.dados : null;
    };
    const conferido = (dados: unknown) => dados !== null && conferirDetalheReview(ids, dados).estado === 'conferido';

    if (alvo.operacao === 'LIMITE') {
      motivo = 'limite-divergente';
      const consulta = chamadasDoLimiteReview(alvo);
      const acima = await chamar('ACIMA_DO_LIMITE', consulta.acima);
      const aceita = await chamar('NO_LIMITE', consulta.aceita);
      http = acima.status;
      if (aceita.ok && aceita.status === 200) {
        const pagina = conferirPaginaReviewDaLoja(consulta.parametros, aceita.dados);
        acompanharPaginacaoReview(consulta.parametros.tamanho)(consulta.parametros.pagina, pagina.paginaInformada);
      }
      const ok = acima.status === 400 && aceita.ok && aceita.status === 200;
      return finalizar(ok ? 'CONFIRMADA' : 'INCERTA', ok ? 'limite-conferido' : motivo);
    }
    if (alvo.operacao === 'AUSENTE') {
      motivo = 'leitura-indisponivel';
      if (!conferido(await lerDetalhe('DETALHE'))) return finalizar('INCERTA', motivo);
      motivo = 'ausente-divergente';
      const ausente = await chamar('INEXISTENTE', chamadaDoDetalheReview({ ...ids, reviewId: AVALIACAO_INEXISTENTE }));
      const ok = ausente.status === 404 && conferido(await lerDetalhe('RELEITURA'));
      http = ausente.status;
      return finalizar(ok ? 'CONFIRMADA' : 'INCERTA', ok ? 'ausente-conferida' : motivo);
    }
    motivo = 'leitura-indisponivel';
    if (alvo.texto === null) return finalizar('BLOQUEADA', 'origem-invalida');
    const { texto } = alvo;
    if (alvo.operacao === 'CONFERIR') {
      const dados = await lerDetalhe('DETALHE');
      const leitura = dados === null ? 'leitura-indisponivel' : lerRespostaDaLojaReview(ids, texto, dados);
      return finalizar(leitura === 'encontrada' ? 'CONFIRMADA' : 'INCERTA', leitura === 'encontrada' ? 'resposta-encontrada' : leitura);
    }

    // A aprovação vale para os fatos que a pessoa viu. Qualquer mudança desde então pede nova revisão.
    const dados = await lerDetalhe('DETALHE');
    const atual = dados === null ? null : conferirDetalheReview(ids, dados);
    if (atual?.estado !== 'conferido' || !resposta) return finalizar('BLOQUEADA', motivo);
    const item = itemDoReciboReviewTest(atual.avaliacao);
    if (versaoDosFatos(item) !== alvo.fatosVersao) return finalizar('BLOQUEADA', 'avaliacao-mudou');
    if (!avaliacaoAceitaOperacao(alvo.operacao, item)) return finalizar('BLOQUEADA', 'avaliacao-indisponivel');
    motivo = 'envio-interrompido';
    // Uma exceção aqui não diz se o iFood recebeu o texto. Quem decide é o HTTP registrado com a leitura seguinte.
    await chamar('RESPOSTA', resposta).catch(() => null);
    if (!enviada) return finalizar('BLOQUEADA', motivo);

    let leitura: LeituraDaResposta = 'leitura-indisponivel';
    const recusada = http !== null && http >= 400 && http < 500;
    const ate = Date.now() + TEMPO_DAS_RELEITURAS_MS;
    for (let n = 0; n < (recusada ? 1 : RELEITURAS) && !encerrada && ativo() && Date.now() < ate; n++) {
      if (n > 0) await (d.aguardar ?? esperar)(2_000);
      const lido = await lerDetalhe('RELEITURA').catch(() => null);
      leitura = lido === null ? 'leitura-indisponivel' : lerRespostaDaLojaReview(ids, texto, lido);
      if (alvo.operacao === 'CONFLITO' && recusada && leitura === 'sem-resposta') {
        const depois = conferirDetalheReview(ids, lido);
        if (depois.estado !== 'conferido' || versaoDosFatos(itemDoReciboReviewTest(depois.avaliacao)) !== alvo.fatosVersao) {
          return finalizar('INCERTA', 'avaliacao-mudou');
        }
      }
      if (leitura === 'encontrada' || leitura === 'outra-resposta') break;
    }
    const desfecho = desfechoDaRespostaReview(alvo.operacao, http, leitura);
    return finalizar(desfecho.situacao, desfecho.motivo);
  } catch {
    if (enviada) return finalizar('INCERTA', 'sem-confirmacao');
    // Leituras que chegaram ao iFood ficam no recibo como não confirmadas; sem chamada de Avaliações, nada foi feito.
    const leu = !envia && chamadas.some(c => c.etapa !== 'LOJA' && c.etapa !== 'ACESSO');
    return finalizar(leu ? 'INCERTA' : 'BLOQUEADA', motivo);
  }
}
