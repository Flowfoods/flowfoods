import { Prisma, type PrismaClient } from '@prisma/client';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import { concluirImportacaoDaJanela, importacaoDaJanelaAutorizada, reservarImportacaoDaJanela,
  type DesfechoImportacao, type ReservaImportacaoTest } from '../core/importacao-recebimento-janela-test';
import { comPossePedidoIfoodTest, type PosseAnalytics } from '../core/posse-analytics';
import { importarPedidoTest } from './importar-pedido-test';
import type { DependenciasMerchantTest } from './merchant-worker-test';
import { gravarPedidoVendaIfood } from './pedido-venda';
import { resolverRecebimentoPedidoTest } from './recebimento-pedido-test';
import { lerRetryAfter } from './respostas';

function conflitoTransacional(erro: unknown): boolean {
  if (!(erro instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return erro.code === 'P2034' ||
    (erro.code === 'P2010' && (erro.meta?.code === '40001' || erro.meta?.code === '40P01'));
}

/** Repete só a transação desfeita. A mesma reserva usa o detalhe em memória e reconfere a origem em cada gravação. */
async function gravarComRetomada<T>(posse: PosseAnalytics, gravar: () => Promise<T>): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await gravar();
    } catch (erro) {
      if (tentativa >= 3 || !conflitoTransacional(erro) || !await posse.confirmar()) throw erro;
    }
  }
}

async function executar(cliente: ClienteDoParceiro, tarefa: ReservaImportacaoTest, posse: PosseAnalytics, d: DependenciasMerchantTest, banco?: PrismaClient):
Promise<DesfechoImportacao | null> {
  let httpOrders: number | null = null;
  let esperaSegundos = 30;
  let origemVigente = true;
  const conferirOrigem = async (tx: ClienteDoParceiro) => {
    origemVigente = await importacaoDaJanelaAutorizada(tx, tarefa);
    return origemVigente;
  };
  if (!await cliente.transacao(conferirOrigem)) return { estado: 'INDISPONIVEL', httpOrders };
  let rotaDetalhe: string | null = null;
  try {
    const resultado = await importarPedidoTest(['--parceiro', cliente.parceiroId, '--recebimento', tarefa.recebimentoId], {
      ...d,
      comPosse: operacao => operacao(async () => await posse.confirmar() && await cliente.transacao(conferirOrigem)),
      resolver: async (parceiro, id) => {
        const leitura = await resolverRecebimentoPedidoTest(parceiro, id, banco);
        if (leitura.situacao !== 'consultar') return leitura;
        const { alvo } = leitura;
        if (alvo.appId !== tarefa.appId || alvo.conexaoId !== tarefa.conexaoId ||
            alvo.lojaId !== tarefa.lojaId || alvo.merchantId !== tarefa.merchantId) return { situacao: 'indisponivel' };
        rotaDetalhe = API_IFOOD_PADRAO + '/order/v1.0/orders/' + alvo.pedidoId;
        return leitura;
      },
      transporte: async pedido => {
        const restante = tarefa.expiraEm.getTime() - Date.now();
        if (restante <= 0) throw new Error('Prazo de importação encerrado.');
        const resposta = await d.transporte({ ...pedido, tempoMaximoMs: Math.min(restante, pedido.tempoMaximoMs) });
        if (pedido.metodo === 'GET' && pedido.url === rotaDetalhe) httpOrders = resposta.status;
        const prazo = lerRetryAfter(resposta.cabecalhos['retry-after'], Date.now());
        if (prazo.tipo === 'prazo') esperaSegundos = Math.max(esperaSegundos, Math.ceil(prazo.prazo.esperarMs / 1000));
        if (prazo.tipo === 'fora-da-faixa') esperaSegundos = Infinity;
        return resposta;
      },
      gravar: (_parceiro, alvo, detalhe) => gravarComRetomada(posse, () => gravarPedidoVendaIfood(cliente, alvo, detalhe, {
        conferir: async tx => {
          if (!await conferirOrigem(tx)) throw new Error('Origem indisponível para importar o pedido.');
        },
        concluir: async (tx, gravado) => {
          const estado = gravado.situacao === 'reentregue' || gravado.situacao === 'anterior' ? 'JA_IMPORTADO' : 'IMPORTADO';
          if (!await concluirImportacaoDaJanela(tx, tarefa, { estado, httpOrders, revisao: gravado.revisao })) {
            throw new Error('A reserva expirou antes de registrar a revisão do pedido.');
          }
        },
      })),
    });
    if (!origemVigente) return { estado: 'INDISPONIVEL', httpOrders };
    if (resultado.codigo === 0 && 'revisao' in resultado && typeof resultado.revisao === 'number') {
      // A gravação nova inclui o desfecho da fila na mesma transação do pedido e de seus itens.
      if (resultado.situacao !== 'ja-processado') return null;
      const revisao = resultado.revisao;
      await cliente.transacao(async tx => {
        const estado = await conferirOrigem(tx) ? 'JA_IMPORTADO' : 'INDISPONIVEL';
        await concluirImportacaoDaJanela(tx, tarefa, { estado, httpOrders, revisao: estado === 'JA_IMPORTADO' ? revisao : undefined });
      });
      return null;
    }
    if (resultado.motivo === 'fora-da-janela') return { estado: 'FORA_DA_JANELA', httpOrders };
    if (['indisponivel','origem-invalida','merchant-nao-confirmado'].includes(resultado.motivo ?? '')) {
      return { estado: 'INDISPONIVEL', httpOrders };
    }
    const status = 'http' in resultado ? resultado.http : null;
    const transitorio = ['consulta-orders','consulta-merchant'].includes(resultado.motivo ?? '') &&
      (status == null || (resultado.motivo === 'consulta-orders' && status === 404) || status === 408 || status === 429 || status >= 500);
    if (transitorio && esperaSegundos <= 8 * 60 * 60) return { estado: 'PENDENTE', httpOrders, esperaSegundos };
  } catch {
    // Falha de contrato, confirmação ambígua ou acesso revogado termina sem armazenar o corpo da resposta.
  }
  return { estado: origemVigente ? 'FALHA' : 'INDISPONIVEL', httpOrders };
}

/** Uma importação por passagem. A posse de Orders é a mesma do comando privado do worker. */
export async function processarUmaImportacaoJanelaTest(parceiroId: string, d: DependenciasMerchantTest, banco?: PrismaClient) {
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId, banco);
  const pendencias = await cliente.sql`SELECT id FROM "ImportacaoRecebimentoJanelaTest" WHERE "parceiroId"=${parceiroId}
    AND ((estado='PENDENTE' AND "proximaEm"<=clock_timestamp()) OR (estado='EM_EXECUCAO' AND "expiraEm"<=clock_timestamp()))
    LIMIT 1`;
  if (!pendencias.length) return;
  // O comando manual e os demais workers podem estar usando Orders. Só o titular consome tentativa.
  await comPossePedidoIfoodTest(d.env.DATABASE_URL ?? '', async posse => {
    const tarefa = await reservarImportacaoDaJanela(cliente);
    if (!tarefa) return;
    const resultado = await executar(cliente, tarefa, posse, d, banco);
    if (resultado) await concluirImportacaoDaJanela(cliente, tarefa, resultado);
  });
}
