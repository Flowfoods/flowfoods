import { z } from 'zod';
import { type AppDeIntegracao, ehAppIfoodDeTeste } from '../core/apps';
import { segredoCombinaComAmbiente } from '../core/campos';
import { exigirConfiguracao, integracaoIfoodAtiva } from '../core/cofre';
import { ErroDeAutenticacao, ServicoDeToken, type ArmazemDeToken } from './auth';
import { criarClienteIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import type { Transporte } from './transporte';

export interface AlvoPedidoTest {
  appId: string;
  ambiente: 'TEST';
  merchantId: string;
  lojaId: string;
  conexaoId: string;
  eventoId: string;
  pedidoId: string;
}

export type RecebimentoParaOrders =
  | { situacao: 'consultar'; alvo: AlvoPedidoTest }
  | { situacao: 'ja-processado'; revisao: number }
  | { situacao: 'indisponivel' | 'fora-da-janela' };

interface Dependencias {
  env: Readonly<Record<string, string | undefined>>;
  transporte: Transporte;
  armazem: ArmazemDeToken;
  resolver: (parceiroId: string, recebimentoId: string) => Promise<RecebimentoParaOrders>;
  buscarApp: (appId: string) => Promise<AppDeIntegracao | null>;
  gravar: (parceiroId: string, alvo: AlvoPedidoTest, detalhe: unknown) => Promise<{ situacao: string; revisao: number }>;
}

const idInterno = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const argumentos = z.strictObject({ '--parceiro': idInterno, '--recebimento': idInterno });
const uuid = z.guid().transform(id => id.toLowerCase());
const lojasAutorizadas = z.array(z.object({ id: uuid }));

/** Um recebimento da inbox determina o app, a loja e o pedido. O operador não fornece UUIDs para o GET. */
export async function importarPedidoTest(args: readonly string[], d: Dependencias) {
  const entrada = args.length === 4 && argumentos.safeParse({ [args[0]]: args[1], [args[2]]: args[3] });
  if (!entrada || !entrada.success) return { codigo: 2, motivo: 'argumentos-invalidos' };
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) {
    return { codigo: 2, motivo: 'worker-inativo' };
  }
  const { '--parceiro': parceiroId, '--recebimento': recebimentoId } = entrada.data;
  const recebimento = await d.resolver(parceiroId, recebimentoId);
  if (recebimento.situacao === 'ja-processado') return { codigo: 0, ...recebimento };
  if (recebimento.situacao !== 'consultar') return { codigo: 2, motivo: recebimento.situacao };
  const { alvo } = recebimento;
  const app = await d.buscarApp(alvo.appId);
  if (alvo.ambiente !== 'TEST' || !uuid.safeParse(alvo.pedidoId).success || !uuid.safeParse(alvo.merchantId).success ||
      !app || app.id !== alvo.appId || !ehAppIfoodDeTeste(app) || !app.modulos.includes('MERCHANT') ||
      !segredoCombinaComAmbiente('TEST', app.nomeDoSegredo)) return { codigo: 2, motivo: 'origem-invalida' };
  exigirConfiguracao([app.nomeDoSegredo], d.env);

  // O mesmo Bearer deve confirmar o merchant e ler o pedido. Uma renovação reinicia a prova a partir da lista.
  let credencial: string | undefined;
  const transporte: Transporte = pedido => {
    if (credencial && pedido.cabecalhos.Authorization !== credencial) {
      throw new ErroDeAutenticacao('A autorização da loja precisa ser conferida novamente.');
    }
    if (pedido.metodo === 'GET') credencial ??= pedido.cabecalhos.Authorization;
    return d.transporte(pedido);
  };
  const limitador = new Limitador();
  const tokens = new ServicoDeToken({ armazem: d.armazem, transporte, limitador, env: d.env });
  const cliente = criarClienteIfood({ app: { ...app, homologacao: app.estadoHomologacao }, tokens, transporte, limitador,
    env: d.env, maxTentativas: 1 });
  const lojas = await cliente.chamar({ metodo: 'GET', familia: 'merchant', caminho: CAMINHO_DAS_LOJAS });
  if (!lojas.ok || lojas.status !== 200) return { codigo: 1, motivo: 'consulta-merchant', http: lojas.status };
  const lista = lojasAutorizadas.safeParse(lojas.dados);
  if (!lista.success || lista.data.filter(loja => loja.id === alvo.merchantId).length !== 1) {
    return { codigo: 1, motivo: 'merchant-nao-confirmado' };
  }
  const detalhe = await cliente.chamar({ metodo: 'GET', familia: 'orders', caminho: `/order/v1.0/orders/${alvo.pedidoId}` });
  if (!detalhe.ok || detalhe.status !== 200) return { codigo: 1, motivo: 'consulta-orders', http: detalhe.status };
  const { situacao, revisao } = await d.gravar(parceiroId, alvo, detalhe.dados);
  return { codigo: 0, situacao, revisao };
}
