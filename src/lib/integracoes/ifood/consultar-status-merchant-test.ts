import { integracaoIfoodAtiva } from '../core/cofre';
import { chamadaDoStatusMerchant, conferirCanalDoStatusMerchant, ErroContratoMerchantStatus,
  resumirValidacoesStatusMerchant } from './merchant-status';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import type { Transporte } from './transporte';

export type ResultadoStatusMerchantTest =
  | { estado: 'OBSERVADA'; httpStatus: number; canalRecebido: 'ifood-app' | 'MARKETPLACE'; disponivel: boolean;
      estadoCanal: 'OK' | 'WARNING' | 'CLOSED' | 'ERROR' | 'UNAVAILABLE';
      quantidadeValidacoes: number; validacoes: { codigo: string; estado: string }[] }
  | { estado: 'INCONCLUSIVA' | 'FALHA'; motivo: string; httpStatus: number | null };

/** A fila verifica o vínculo local antes e depois desta leitura. O grant remoto é provado com o token do GET de status. */
export async function consultarStatusMerchantTest(origem: { appId: string; merchantId: string }, d: DependenciasMerchantTest):
Promise<ResultadoStatusMerchantTest> {
  let httpStatus: number | null = null;
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) {
    return { estado: 'FALHA', motivo: 'A leitura exige o worker TEST ativo.', httpStatus };
  }
  try {
    const consulta = { merchantId: origem.merchantId };
    const chamada = chamadaDoStatusMerchant(consulta);
    const transporte: Transporte = async pedido => {
      const resposta = await d.transporte(pedido);
      // Um HTTP do OAuth ou da listagem de lojas não é um recibo da consulta de status.
      if (pedido.metodo === 'GET' && new URL(pedido.url).pathname === chamada.caminho) httpStatus = resposta.status;
      return resposta;
    };
    const acesso = await confirmarMerchantTest({ ...origem, ambiente: 'TEST' }, { ...d, transporte }, 'ate-encontrar');
    if (acesso.falha) {
      const motivo = acesso.falha.motivo === 'merchant-nao-confirmado'
        ? 'A listagem do iFood não confirmou esta loja com a credencial TEST.'
        : 'O worker não confirmou a autorização Merchant do app TEST para esta loja.';
      return { estado: 'FALHA', motivo, httpStatus };
    }
    const resposta = await acesso.cliente.chamar(chamada);
    if (httpStatus !== 200 || !resposta.ok) {
      if (httpStatus === 200) return { estado: 'INCONCLUSIVA', motivo: 'O iFood não retornou um status válido do canal.', httpStatus };
      return { estado: 'FALHA', motivo: 'A consulta de status do canal não foi concluída pelo iFood.', httpStatus };
    }
    const leitura = conferirCanalDoStatusMerchant(consulta, resposta.dados);
    if (leitura.canalRecebido === null) {
      const motivo = leitura.resultado.motivo === 'canal-ausente'
        ? 'A resposta não identificou o canal de entrega pelo app do iFood.'
        : 'A resposta identificou mais de uma entrada para o canal de entrega pelo app do iFood.';
      return { estado: 'INCONCLUSIVA', motivo, httpStatus };
    }
    const { available, state, validations } = leitura.resultado;
    return { estado: 'OBSERVADA', httpStatus, canalRecebido: leitura.canalRecebido, disponivel: available,
      estadoCanal: state, quantidadeValidacoes: validations.length, validacoes: resumirValidacoesStatusMerchant(validations) };
  } catch (erro) {
    if (erro instanceof ErroContratoMerchantStatus && erro.codigo === 'ESQUEMA') {
      return { estado: 'INCONCLUSIVA', motivo: 'A resposta de disponibilidade do iFood está fora do formato esperado.', httpStatus };
    }
    return { estado: 'FALHA', motivo: 'O worker não conseguiu concluir a consulta com a credencial TEST.', httpStatus };
  }
}
