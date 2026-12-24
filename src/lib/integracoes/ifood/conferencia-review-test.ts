import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ehAppIfoodDeTeste, type appPorId } from '../core/apps';
import { lerIdDaLojaIfood, segredoCombinaComAmbiente } from '../core/campos';
import { ErroDeCofre, exigirConfiguracao, integracaoIfoodAtiva, lerSegredo } from '../core/cofre';
import { ErroDeAutenticacao, ServicoDeToken, type AppParaToken, type ArmazemDeToken } from './auth';
import { criarClienteIfood, type ChamadaIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import {
  acompanharPaginacaoReview, chamadaDaListagemReview, chamadaDoDetalheReview, chamadaDoResumoReview,
  conferirDetalheReviewDaAmostra, conferirDetalheReviewPorPedido, conferirPaginaReviewDaLoja, conferirPaginaReviewPorPedido,
  conferirResumoReview, ErroContratoReview,
} from './review-leitura';
import type { Transporte } from './transporte';

const OPCOES = ['--app-id', '--loja', '--de', '--ate', '--pedido'];
const PAGINAS_POR_CONFERENCIA = 20;
const TAMANHO_POR_PEDIDO = 50;
const hash = (id: string) => createHash('sha256').update(id).digest('hex');
const ID_DO_APP = /^[A-Za-z0-9_-]{1,60}$/;
const ID_DE_CORRELACAO = /^[A-Za-z0-9_.:-]{1,120}$/;

function prepararConsulta(args: readonly string[]) {
  if (args.length !== 8 && args.length !== 10) return null;
  const opcoes = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const [opcao, valor] = [args[i], args[i + 1]];
    if (!OPCOES.includes(opcao) || opcoes.has(opcao) || !valor) return null;
    opcoes.set(opcao, valor);
  }
  const appId = opcoes.get('--app-id');
  const merchantId = lerIdDaLojaIfood(opcoes.get('--loja'));
  const de = opcoes.get('--de');
  const ate = opcoes.get('--ate');
  const pedido = z.guid().optional().safeParse(opcoes.get('--pedido'));
  if (!pedido.success) return null;
  if (!appId || !ID_DO_APP.test(appId) || !merchantId || !de || !ate) return null;
  const parametros = { merchantId, de, ate, pagina: 1, tamanho: 10 };
  try {
    return { appId, parametros, pedidoId: pedido.data?.toLowerCase(), chamada: chamadaDaListagemReview(parametros) };
  } catch (erro) {
    if (erro instanceof ErroContratoReview || erro instanceof RangeError) return null;
    throw erro;
  }
}

type Passo = 'lojas' | 'listagem' | 'detalhe' | 'resumo';

type RegistroHttp = {
  http: number | null;
  requestId: string | null;
  origem: 'endpoint' | 'autenticacao' | null;
};

type LeituraDoPasso = {
  estado: 'nao-consultado' | 'loja-confirmada' | 'loja-nao-confirmada'
    | 'observada' | 'vazia' | 'contagem-incompleta' | 'fora-das-paginas' | 'sem-avaliacao-na-pagina'
    | 'conferido' | 'acesso-negado' | 'autenticacao-inconclusiva' | 'indisponivel' | 'sem-metricas'
    | 'erro-http' | 'sem-resposta' | 'erro-contrato' | 'erro-identidade';
  codigoContrato?: ErroContratoReview['codigo'];
  lojasRecebidas?: number;
  paginaInformada?: number;
  tamanhoInformado?: number;
  avaliacoesRecebidas?: number;
  total?: number | null;
  paginas?: number | null;
  totalAvaliacoes?: number | null;
  avaliacoesValidas?: number | null;
  notaDisponivel?: boolean;
  nota?: number | null;
  criadaEm?: string;
};

export type EvidenciaConferenciaReviewTest = {
  ambiente: 'TEST';
  appId: string;
  merchantId: string;
  quando: string;
  periodoDaListagem: { de: string; ate: string };
  paginaSolicitada: 1;
  pedido?: {
    sha256: string;
    paginasConferidas: number;
    cobertura: 'nao-conferida' | 'parcial' | 'completa';
    localizacao: 'nao-conferida' | 'ausente' | 'indeterminada' | 'localizada';
    motivoIndeterminacao?: 'limite-de-paginas' | 'contagem-nao-informada' | 'paginacao-divergente'
      | 'vinculo-com-pedido-omitido' | 'listagem-interrompida';
    reviewSha256?: string;
  };
  resultado: 'amostra-conferida' | 'janela-vazia-confirmada' | 'pedido-conferido' | 'inconclusiva';
  passos: Record<Passo, RegistroHttp & LeituraDoPasso>;
};

type MotivoDaRecusa = 'argumentos-invalidos' | 'fora-do-worker' | 'integracao-desligada' | 'app-nao-encontrado'
  | 'app-fora-do-teste' | 'review-nao-cadastrado' | 'segredo-fora-do-teste' | 'cofre-incompleto';

type ResultadoDaConferencia = { codigo: 2; motivo: MotivoDaRecusa } | {
  codigo: 0 | 1;
  evidencia: EvidenciaConferenciaReviewTest;
  auditoria: 'registrada' | 'nao-registrada' | 'falhou';
};

interface DependenciasDaConferencia {
  env: Readonly<Record<string, string | undefined>>;
  buscarApp: typeof appPorId;
  armazem: ArmazemDeToken;
  transporte: Transporte;
  agora?: () => number;
  registrar?: (evidencia: EvidenciaConferenciaReviewTest) => Promise<void>;
}

const recusar = (motivo: MotivoDaRecusa) => ({ codigo: 2 as const, motivo });
const semConsulta = () => ({ estado: 'nao-consultado', http: null, requestId: null, origem: null }) as const;

class TransporteInterrompido extends ErroDeAutenticacao {
  constructor() {
    super('A conferência precisa ser reiniciada a partir da lista de lojas.');
  }
}

function registrarPagina(pagina: Omit<ReturnType<typeof conferirPaginaReviewDaLoja>, 'avaliacoes'> & { avaliacoes: readonly unknown[] }) {
  return {
    estado: pagina.estado, paginaInformada: pagina.paginaInformada, tamanhoInformado: pagina.tamanhoInformado,
    avaliacoesRecebidas: pagina.avaliacoes.length, total: pagina.total, paginas: pagina.paginas,
  };
}

export async function executarConferenciaReviewTest(
  args: readonly string[], d: DependenciasDaConferencia,
): Promise<ResultadoDaConferencia> {
  const consulta = prepararConsulta(args);
  if (!consulta) return recusar('argumentos-invalidos');
  const { appId, parametros, chamada, pedidoId } = consulta;
  const { merchantId, de, ate } = parametros;
  if (d.env.SERVICO_DA_INTEGRACAO !== '1') return recusar('fora-do-worker');
  if (!integracaoIfoodAtiva(d.env)) return recusar('integracao-desligada');

  const app = await d.buscarApp(appId);
  if (!app || app.id !== appId) return recusar('app-nao-encontrado');
  if (!ehAppIfoodDeTeste(app)) return recusar('app-fora-do-teste');
  if (!app.modulos.includes('REVIEW')) return recusar('review-nao-cadastrado');
  if (!segredoCombinaComAmbiente('TEST', app.nomeDoSegredo)) return recusar('segredo-fora-do-teste');
  try {
    if (!exigirConfiguracao([app.nomeDoSegredo], d.env)) return recusar('integracao-desligada');
  } catch (erro) {
    if (erro instanceof ErroDeCofre) return recusar('cofre-incompleto');
    throw erro;
  }

  const agora = d.agora ?? Date.now;
  const evidencia: EvidenciaConferenciaReviewTest = {
    ambiente: 'TEST', appId, merchantId, quando: new Date(agora()).toISOString(),
    periodoDaListagem: { de, ate }, paginaSolicitada: 1, resultado: 'inconclusiva',
    passos: { lojas: semConsulta(), listagem: semConsulta(), detalhe: semConsulta(), resumo: semConsulta() },
  };
  if (pedidoId) evidencia.pedido = { sha256: hash(pedidoId), paginasConferidas: 0, cobertura: 'nao-conferida', localizacao: 'nao-conferida' };

  const segredo = lerSegredo(app.nomeDoSegredo, d.env);
  let credencialDaLista: string | undefined;
  let falhaHttp: RegistroHttp | null = null;
  let houveRespostaDeConsulta = false;
  const idSeguro = (id: string | null) => {
    if (!id || !ID_DE_CORRELACAO.test(id)) return null;
    const protegidos = [segredo, d.env.INTEGRACAO_CHAVE_CIFRAGEM, credencialDaLista?.slice('Bearer '.length)];
    if (protegidos.some(valor => valor && id.includes(valor))) return null;
    return pedidoId ? hash(id) : id;
  };
  const transporte: Transporte = async pedido => {
    // A prova da loja vale para o mesmo token. Uma renovação automática exige nova execução, desde /merchants.
    if (falhaHttp || (credencialDaLista && pedido.cabecalhos.Authorization !== credencialDaLista)) {
      throw new TransporteInterrompido();
    }
    const consulta = pedido.metodo === 'GET';
    if (consulta) credencialDaLista ??= pedido.cabecalhos.Authorization;
    const resposta = await d.transporte(pedido);
    if (consulta) houveRespostaDeConsulta = true;
    if (resposta.status < 200 || resposta.status >= 300) {
      falhaHttp = {
        http: resposta.status, origem: consulta ? 'endpoint' : 'autenticacao',
        requestId: idSeguro(resposta.cabecalhos['x-request-id'] ?? resposta.cabecalhos['x-trace-id'] ?? null),
      };
    }
    return resposta;
  };
  const appDoToken: AppParaToken = {
    id: appId, ambiente: 'TEST', clientId: app.clientId,
    nomeDoSegredo: app.nomeDoSegredo, homologacao: app.estadoHomologacao,
  };
  const limitador = new Limitador(agora);
  const tokens = new ServicoDeToken({
    armazem: d.armazem, transporte, limitador, env: d.env, relogio: agora,
    dormir: async () => { throw new ErroDeAutenticacao('A autenticação do app de teste não completou nesta conferência.'); },
  });
  const cliente = criarClienteIfood({
    app: appDoToken, tokens, limitador, transporte, env: d.env, relogio: agora, maxTentativas: 1,
  });

  async function consultar<T>(nome: Passo, chamada: ChamadaIfood, ler: (dados: unknown) => LeituraDoPasso & { valor: T }) {
    const resposta = await cliente.chamar(chamada).catch((erro: unknown) => {
      if (erro instanceof TransporteInterrompido) return null;
      throw erro;
    });
    if (falhaHttp) {
      const { http, origem } = falhaHttp;
      const estado = http === 401 || http === 403 ? 'acesso-negado'
        : nome === 'resumo' && origem === 'endpoint' && http === 404 ? 'indisponivel' : 'erro-http';
      evidencia.passos[nome] = { ...falhaHttp, estado };
      return null;
    }
    if (!resposta) {
      evidencia.passos[nome] = { ...semConsulta(), estado: 'autenticacao-inconclusiva' };
      return null;
    }
    const registro: RegistroHttp = {
      http: resposta.status, requestId: idSeguro(resposta.requestId), origem: resposta.status === null ? null : 'endpoint',
    };
    if (!resposta.ok || resposta.status !== 200) {
      const estado = resposta.status !== null ? 'erro-contrato'
        : !resposta.ok && resposta.classificacao.tipo === 'nao-autenticado' ? 'autenticacao-inconclusiva' : 'sem-resposta';
      evidencia.passos[nome] = { ...registro, estado };
      return null;
    }
    try {
      const { valor, ...campos } = ler(resposta.dados);
      evidencia.passos[nome] = { ...registro, ...campos };
      return valor;
    } catch (erro) {
      if (!(erro instanceof ErroContratoReview)) throw erro;
      evidencia.passos[nome] = {
        ...registro, estado: erro.codigo === 'IDENTIDADE' ? 'erro-identidade' : 'erro-contrato',
        codigoContrato: erro.codigo,
      };
      return null;
    }
  }

  function conferirResumo() {
    return consultar('resumo', chamadaDoResumoReview({ merchantId }), dados => {
      const resumo = conferirResumoReview({ merchantId }, dados);
      const semMetricas = resumo.totalAvaliacoes === null && resumo.avaliacoesValidas === null && resumo.nota === null;
      return {
        estado: semMetricas ? 'sem-metricas' : 'conferido',
        totalAvaliacoes: resumo.totalAvaliacoes, avaliacoesValidas: resumo.avaliacoesValidas,
        notaDisponivel: resumo.nota !== null, ...(pedidoId ? { nota: resumo.nota } : {}), valor: !semMetricas,
      };
    });
  }

  async function conferirPorPedido(alvo: string, busca: NonNullable<EvidenciaConferenciaReviewTest['pedido']>) {
    // O resumo pertence à loja. Uma resposta sem avaliação ou um detalhe inválido não apagam essa leitura.
    const resumiu = await conferirResumo();
    if (!resumiu) {
      const { origem, estado, http } = evidencia.passos.resumo;
      if (origem === 'autenticacao' || estado === 'acesso-negado' || estado === 'autenticacao-inconclusiva' || http === 429) return;
      // O erro desse endpoint já está no seu próprio recibo. A prova do Merchant continua vinculada ao token.
      falhaHttp = null;
    }

    const encontradas: ReturnType<typeof conferirPaginaReviewPorPedido>['avaliacoes'] = [];
    let haPedidoOmitido = false;
    let totalAnterior: number | null = null;
    const vistas = new Set<string>();
    const conferirNumeracao = acompanharPaginacaoReview(TAMANHO_POR_PEDIDO);
    busca.localizacao = 'indeterminada';
    busca.cobertura = 'parcial';
    for (let pagina = 1; pagina <= PAGINAS_POR_CONFERENCIA; pagina++) {
      const params = { merchantId, de, ate, pagina, tamanho: TAMANHO_POR_PEDIDO, ordem: 'ASC' as const };
      const resposta = await consultar('listagem', chamadaDaListagemReview(params), dados => {
        const recebida = conferirPaginaReviewPorPedido(params, dados);
        conferirNumeracao(pagina, recebida.paginaInformada);
        if (totalAnterior !== null && recebida.total !== null && recebida.total !== totalAnterior) {
          throw new ErroContratoReview('PAGINACAO', 'A contagem da busca por pedido mudou entre as páginas.');
        }
        totalAnterior = recebida.total;
        for (const avaliacao of recebida.avaliacoes) {
          if (vistas.has(avaliacao.id)) throw new ErroContratoReview('IDENTIDADE', 'A busca repetiu uma avaliação entre páginas.');
          vistas.add(avaliacao.id);
          if (avaliacao.pedidoId === null) haPedidoOmitido = true;
          if (avaliacao.pedidoId !== alvo) continue;
          if (encontradas.length > 0) throw new ErroContratoReview('IDENTIDADE', 'A busca identificou mais de uma avaliação do pedido.');
          encontradas.push(avaliacao);
        }
        return { ...registrarPagina(recebida), valor: recebida };
      });
      if (!resposta) {
        busca.motivoIndeterminacao = evidencia.passos.listagem.codigoContrato === 'PAGINACAO'
          ? 'paginacao-divergente' : 'listagem-interrompida';
        return;
      }
      busca.paginasConferidas++;
      if (resposta.total === null || resposta.paginas === null) {
        busca.motivoIndeterminacao = 'contagem-nao-informada';
        return;
      }
      if (pagina >= resposta.paginas) {
        if (vistas.size !== resposta.total) {
          busca.motivoIndeterminacao = 'paginacao-divergente';
          return;
        }
        busca.cobertura = 'completa';
        break;
      }
    }
    if (busca.cobertura !== 'completa') {
      busca.motivoIndeterminacao = 'limite-de-paginas';
      return;
    }
    if (haPedidoOmitido) {
      busca.motivoIndeterminacao = 'vinculo-com-pedido-omitido';
      return;
    }
    const [listada] = encontradas;
    if (!listada) {
      busca.localizacao = 'ausente';
      return;
    }
    busca.localizacao = 'localizada';
    busca.reviewSha256 = hash(listada.id);
    const chamadaDetalhe = chamadaDoDetalheReview({ merchantId, reviewId: listada.id });
    const conferiu = await consultar('detalhe', chamadaDetalhe, dados => {
      const recebido = conferirDetalheReviewPorPedido({ merchantId, listada, pedidoId: alvo, de, ate }, dados);
      return { ...recebido, valor: recebido.estado === 'conferido' };
    });
    if (conferiu && resumiu) evidencia.resultado = 'pedido-conferido';
  }

  async function conferirPassos() {
    const achouLoja = await consultar('lojas', { metodo: 'GET', caminho: CAMINHO_DAS_LOJAS, familia: 'merchant' }, dados => {
      if (!Array.isArray(dados)) throw new ErroContratoReview('ESQUEMA', 'Lista de lojas em formato inesperado.');
      const ids = dados.map((loja: unknown) => lerIdDaLojaIfood((loja as { id?: unknown } | null)?.id));
      if (ids.includes(null)) throw new ErroContratoReview('ESQUEMA', 'Lista de lojas sem identificadores válidos.');
      const valor = ids.filter(id => id === merchantId).length === 1;
      return { estado: valor ? 'loja-confirmada' : 'loja-nao-confirmada', lojasRecebidas: ids.length, valor };
    });
    if (!achouLoja) return;
    if (pedidoId && evidencia.pedido) return conferirPorPedido(pedidoId, evidencia.pedido);

    const pagina = await consultar('listagem', chamada, dados => {
      const recebida = conferirPaginaReviewDaLoja(parametros, dados);
      const conferirNumeracao = acompanharPaginacaoReview(parametros.tamanho);
      conferirNumeracao(parametros.pagina, recebida.paginaInformada);
      return {
        ...registrarPagina(recebida),
        valor: { estado: recebida.estado, listada: recebida.avaliacoes[0] },
      };
    });
    if (!pagina) return;

    const { listada } = pagina;
    if (listada) {
      const detalhe = { merchantId, reviewId: listada.id };
      const conferiu = await consultar('detalhe', chamadaDoDetalheReview(detalhe), dados => {
        const estado = conferirDetalheReviewDaAmostra({ merchantId, listada, de, ate }, dados);
        return { estado, valor: estado === 'conferido' };
      });
      if (!conferiu) return;
    } else {
      evidencia.passos.detalhe.estado = 'sem-avaliacao-na-pagina';
    }

    const resumiu = await conferirResumo();
    if (!resumiu) return;
    if (pagina.estado === 'observada') evidencia.resultado = 'amostra-conferida';
    if (pagina.estado === 'vazia') evidencia.resultado = 'janela-vazia-confirmada';
  }

  await conferirPassos();
  let auditoria: 'registrada' | 'nao-registrada' | 'falhou' = 'nao-registrada';
  if (houveRespostaDeConsulta && d.registrar) {
    try {
      await d.registrar(evidencia);
      auditoria = 'registrada';
    } catch {
      auditoria = 'falhou';
    }
  }
  return { codigo: evidencia.resultado === 'inconclusiva' || auditoria === 'falhou' ? 1 : 0, evidencia, auditoria };
}
