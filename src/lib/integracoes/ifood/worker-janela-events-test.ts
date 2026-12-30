import type { PrismaClient } from '@prisma/client';
import { doParceiro } from '@/lib/erp/tenant';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import { amostraMerchantJanelaEventsTestVigente, registrarAmostraMerchantJanelaEventsTest,
  registrarRodadaJanelaEventsTest, reservarRodadaJanelaEventsTest, rodadaJanelaEventsTestVigente,
  type ResultadoRodadaJanelaEventsTest } from '../core/janela-events-test';
import { consultarStatusMerchantTest } from './consultar-status-merchant-test';
import { enviarAckPendenteIfood, gravarLoteEventsIfood } from './events-inbox';
import type { DependenciasMerchantTest } from './merchant-worker-test';
import { listarRecebimentosEventsTest, resolverOrigemEventsTest } from './origem-events-test';
import { receberEventsTest } from './receber-events-test';
import { enfileirarRecebimentosDaJanela } from '../core/importacao-recebimento-janela-test';
import type { Transporte } from './transporte';

const pollingFood = API_IFOOD_PADRAO + '/events/v1.0/events:polling?categories=FOOD';

/** Uma rodada por passagem do worker. A fila decide o intervalo e o encerramento da janela. */
export async function processarUmaRodadaJanelaEventsTest(parceiroId: string, d: DependenciasMerchantTest, banco?: PrismaClient) {
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId, banco);
  const tarefa = await reservarRodadaJanelaEventsTest(cliente);
  if (!tarefa) return;

  const resultado: ResultadoRodadaJanelaEventsTest = {
    situacao: 'FALHA', novos: 0, reentregues: 0, ack: null, httpPolling: null,
  };
  // Mesmo com autenticação lenta, deixar tempo para registrar o resultado do
  // acompanhamento antes do fim da posse. A janela manual conserva seu prazo.
  const margemReciboMs = tarefa.acompanhamentoPedidoId === null ? 0 : 3_000;
  const prazoDeRede = Math.min(tarefa.expiraEm.getTime(), tarefa.limiteEm.getTime()) - margemReciboMs;
  const exigirPosse = async () => {
    // Depois do commit do lote terminal ainda é preciso concluir o ACK desta mesma rodada.
    const loteGravado = resultado.novos + resultado.reentregues > 0;
    if (!await rodadaJanelaEventsTestVigente(cliente, tarefa, loteGravado)) {
      throw new Error('A rodada de Events TEST perdeu a posse ou a origem autorizada.');
    }
  };
  const transporte: Transporte = async pedido => {
    await exigirPosse();
    const restante = prazoDeRede - Date.now();
    if (restante <= 0) throw new Error('O prazo da rodada de Events TEST terminou.');
    const resposta = await d.transporte({ ...pedido, tempoMaximoMs: Math.min(pedido.tempoMaximoMs, restante) });
    if (pedido.metodo === 'GET' && pedido.url === pollingFood) resultado.httpPolling = resposta.status;
    return resposta;
  };

  try {
    const rodada = await receberEventsTest(['--parceiro', parceiroId, '--conexao', tarefa.conexaoId, '--app', tarefa.appId], {
      ...d, transporte,
      resolver: async (parceiro, conexao, app) => {
        const alvo = await resolverOrigemEventsTest(parceiro, conexao, app, banco);
        return alvo?.lojaId === tarefa.lojaId && alvo.merchantId === tarefa.merchantId ? alvo : null;
      },
      gravar: async (_parceiro, alvo, lote) => {
        await exigirPosse();
        const contagem = await gravarLoteEventsIfood(cliente, alvo, lote, tarefa.acompanhamentoPedidoId === null
          ? (tx, eventos) => enfileirarRecebimentosDaJanela(tx, tarefa, eventos) : undefined);
        resultado.novos = contagem.novos;
        resultado.reentregues = contagem.reentregues;
        return contagem;
      },
      recibos: (parceiro, alvo, ids) => listarRecebimentosEventsTest(parceiro, alvo, ids, banco),
      ack: async (_parceiro, alvo, enviar) => {
        await exigirPosse();
        const ack = await enviarAckPendenteIfood(cliente, alvo, enviar);
        resultado.ack = ack.situacao;
        return ack;
      },
    });
    const recebeu = resultado.novos + resultado.reentregues > 0;
    if (rodada.codigo === 0 && (!recebeu || resultado.ack === 'aceito')) {
      resultado.situacao = 'OK';
    }
  } catch {
    // A contagem e o ACK já confirmados sobrevivem a uma falha posterior; o corpo não vira recibo.
  }
  const salvo = await registrarRodadaJanelaEventsTest(cliente, tarefa, resultado);
  const primeiraComLote = tarefa.tentativas === 1 && resultado.novos + resultado.reentregues > 0;
  if (!salvo || tarefa.acompanhamentoPedidoId !== null || resultado.situacao !== 'OK' || (tarefa.tentativas !== 2 && !primeiraComLote)) return;

  // A medição posterior tem uma posse só para Merchant. Uma interrupção aqui preserva o recibo já salvo.
  const lerCanal: Transporte = async pedido => {
    if (!await amostraMerchantJanelaEventsTestVigente(cliente, tarefa)) throw new Error('A medição do canal venceu.');
    const restante = prazoDeRede - Date.now() - 3_000;
    if (restante <= 0) throw new Error('Prazo insuficiente para medir o canal.');
    return d.transporte({ ...pedido, tempoMaximoMs: Math.min(pedido.tempoMaximoMs, restante) });
  };
  try {
    const status = await consultarStatusMerchantTest(tarefa, { ...d, transporte: lerCanal });
    if (status.estado === 'OBSERVADA') {
      await registrarAmostraMerchantJanelaEventsTest(cliente, tarefa, { disponivel: status.disponivel, estadoCanal: status.estadoCanal });
    }
  } catch {
    // Sem amostra verificável. A ação normal de releitura de Merchant permanece disponível ao operador.
  }
}
