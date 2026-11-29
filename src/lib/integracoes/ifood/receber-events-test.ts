import { z } from 'zod';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import type { enviarAckPendenteIfood } from './events-inbox';
import { conferirRecepcaoEventsIfood, ErroContratoEvents } from './events-recepcao';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import { ESTADOS_OPERACIONAIS_IFOOD } from './pedido-venda-estados';
import type { Transporte } from './transporte';

const idInterno = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const argumentos = z.strictObject({ '--parceiro': idInterno, '--conexao': idInterno, '--app': idInterno });
const alvoSchema = z.strictObject({
  lojaId: idInterno, conexaoId: idInterno, appId: idInterno,
  ambiente: z.literal('TEST'), merchantId: z.guid().transform(id => id.toLowerCase()),
});
export type AlvoEventsTest = z.infer<typeof alvoSchema>;
type EnviarAck = Parameters<typeof enviarAckPendenteIfood>[2];

export interface DependenciasReceberEventsTest extends DependenciasMerchantTest {
  resolver: (parceiroId: string, conexaoId: string, appId: string) => Promise<AlvoEventsTest | null>;
  gravar: (parceiroId: string, alvo: AlvoEventsTest, resposta: { status: number; dados?: unknown }) =>
    Promise<{ novos: number; reentregues: number }>;
  ack: (parceiroId: string, alvo: AlvoEventsTest, enviar: EnviarAck) => ReturnType<typeof enviarAckPendenteIfood>;
  recibos: (parceiroId: string, alvo: AlvoEventsTest, eventoIds: string[]) => Promise<string[]>;
}

const POLLING = '/events/v1.0/events:polling';
const ACK = '/events/v1.0/events/acknowledgment';
const estadosKds = new Set<string>(ESTADOS_OPERACIONAIS_IFOOD);

/** Recebe um único lote. Somente a inbox, após o commit, determina quais IDs entram no ACK deste app. */
export async function receberEventsTest(args: readonly string[], d: DependenciasReceberEventsTest) {
  const entrada = args.length === 6 && argumentos.safeParse({
    [args[0]]: args[1], [args[2]]: args[3], [args[4]]: args[5],
  });
  if (!entrada || !entrada.success) return { codigo: 2, motivo: 'argumentos-invalidos' };
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return { codigo: 2, motivo: 'worker-inativo' };
  const { '--parceiro': parceiroId, '--conexao': conexaoId, '--app': appId } = entrada.data;
  const lido = alvoSchema.safeParse(await d.resolver(parceiroId, conexaoId, appId));
  if (!lido.success || lido.data.conexaoId !== conexaoId || lido.data.appId !== appId) return { codigo: 2, motivo: 'origem-invalida' };
  const alvo = lido.data;

  const operacoesRealizadas = new Set<string>();
  const transporte: Transporte = pedido => {
    if ((pedido.metodo === 'POST' && pedido.url === API_IFOOD_PADRAO + '/authentication/v1.0/oauth/token') ||
        (pedido.metodo === 'GET' && pedido.url === API_IFOOD_PADRAO + CAMINHO_DAS_LOJAS)) return d.transporte(pedido);
    const polling = pedido.metodo === 'GET' && pedido.url === API_IFOOD_PADRAO + POLLING + '?categories=FOOD';
    const ack = pedido.metodo === 'POST' && pedido.url === API_IFOOD_PADRAO + ACK;
    if ((!polling && !ack) || operacoesRealizadas.has(pedido.url)) {
      throw new Error('Operação fora da rodada de Events autorizada.');
    }
    operacoesRealizadas.add(pedido.url);
    return d.transporte(polling
      ? { ...pedido, cabecalhos: { ...pedido.cabecalhos, 'x-polling-merchants': alvo.merchantId } }
      : pedido);
  };
  const acesso = await confirmarMerchantTest(alvo, { ...d, transporte });
  if (acesso.falha) return acesso.falha;
  const polling = await acesso.cliente.chamar({
    metodo: 'GET', familia: 'events', caminho: POLLING, consulta: { categories: 'FOOD' }, preservarCorpo: true,
  });
  if (!polling.ok || (polling.status !== 200 && polling.status !== 204)) {
    return { codigo: 1, motivo: 'consulta-events', http: polling.status };
  }
  if (polling.status === 204 && polling.corpoOriginal !== '') return { codigo: 1, motivo: 'lote-invalido' };
  let lote;
  try {
    lote = conferirRecepcaoEventsIfood({ merchantId: alvo.merchantId, ambiente: alvo.ambiente }, polling);
  } catch (erro) {
    if (!(erro instanceof ErroContratoEvents)) throw erro;
    return { codigo: 1, motivo: 'lote-invalido' };
  }
  const { novos, reentregues } = await d.gravar(parceiroId, alvo, {
    status: lote.status, dados: lote.status === 204 ? null : lote.eventos,
  });
  const operacionais = lote.eventos.filter(evento => estadosKds.has(evento.fullCode)).map(evento => evento.id);
  const recebimentos = operacionais.length ? await d.recibos(parceiroId, alvo, operacionais) : [];
  const ack = await d.ack(parceiroId, alvo, async chamada => {
    if (chamada.appId !== alvo.appId || chamada.ambiente !== alvo.ambiente || chamada.merchantId !== alvo.merchantId ||
        chamada.metodo !== 'POST' || chamada.caminho !== ACK || !chamada.corpo.length || chamada.corpo.length > 2000) {
      throw new Error('A reserva de ACK diverge do escopo da rodada.');
    }
    const resposta = await acesso.cliente.chamar({
      metodo: 'POST', familia: 'events', caminho: ACK, corpo: chamada.corpo.map(({ id }) => ({ id })),
    });
    return { status: resposta.status };
  });
  const codigo = ack.situacao === 'pendente' || ack.situacao === 'inconclusivo' ? 1 : 0;
  return { codigo, situacao: lote.situacao, novos, reentregues, ack, recebimentos };
}
