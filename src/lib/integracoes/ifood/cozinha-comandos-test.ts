import { z } from 'zod';
import { integracaoIfoodAtiva } from '../core/cofre';
import { ACOES_COZINHA_TEST, acoesCozinhaTest, type AcaoCozinhaTest } from './cozinha-regras-test';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import { conferirDetalhePedidoIfood } from './orders-detalhe';
import { projetarPedidoVendaIfood } from './pedido-venda';
import type { Transporte } from './transporte';

const uuid = z.guid().transform(id => id.toLowerCase());
const alvoSchema = z.object({
  appId: z.string().min(1).max(128), ambiente: z.literal('TEST'), merchantId: uuid, pedidoExternoId: uuid,
  numeroExibicao: z.string().nullable(), criadoNoIfoodEm: z.date(), estado: z.string(), modalidade: z.string(),
  orderTiming: z.string().nullable(), deliveredBy: z.string().nullable(),
  acao: z.enum(ACOES_COZINHA_TEST), detalheSha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const rotas: Record<AcaoCozinhaTest, string> = {
  CONFIRMAR: 'confirm', PREPARAR: 'startPreparation', PRONTO: 'readyToPickup', DESPACHAR: 'dispatch',
};
const semFalha = z.object({ success: z.literal(true).optional(), errors: z.array(z.unknown()).max(0).nullish() });
const aceite = z.strictObject({ status: z.literal('ACCEPTED') });

export type AlvoComandoCozinhaTest = z.input<typeof alvoSchema>;

export interface DependenciasComandoCozinhaTest extends DependenciasMerchantTest {
  confirmar: () => Promise<boolean>;
  antesDeEnviar: () => Promise<boolean>;
  agora?: () => Date;
}

export interface ResultadoComandoCozinhaTest {
  situacao: 'ACEITO' | 'RECUSADO' | 'INCERTO' | 'BLOQUEADO';
  motivo: string;
  http: number | null;
}

function bloqueado(motivo: string, http: number | null = null): ResultadoComandoCozinhaTest {
  return { situacao: 'BLOQUEADO', motivo, http };
}

function semAceite(http: number | null): ResultadoComandoCozinhaTest {
  if (http !== null && [400, 401, 403, 404, 422, 429].includes(http)) {
    return { situacao: 'RECUSADO', motivo: 'comando-recusado', http };
  }
  return { situacao: 'INCERTO', motivo: 'conferir-eventos', http };
}

/** Revalida a identidade, os itens e a logística da mesma venda, sem conservar o corpo de Orders. */
function conferirPedido(alvo: AlvoComandoCozinhaTest, resposta: unknown) {
  if (!semFalha.safeParse(resposta).success) return false;
  const pedido = conferirDetalhePedidoIfood({
    orderId: alvo.pedidoExternoId, merchantId: alvo.merchantId, ambiente: alvo.ambiente,
  }, resposta);
  const { cabecalho, itens, detalheSha256 } = projetarPedidoVendaIfood(pedido);
  return itens.length > 0 && alvo.detalheSha256 === detalheSha256 &&
    alvo.numeroExibicao === cabecalho.numeroExibicao && alvo.modalidade === cabecalho.modalidade &&
    alvo.criadoNoIfoodEm.getTime() === cabecalho.criadoNoIfoodEm.getTime() &&
    alvo.orderTiming === pedido.orderTiming && alvo.deliveredBy === pedido.delivery?.deliveredBy;
}

/** Executa uma intenção manual do worker. Somente Events confirma a mudança de estado. */
export async function enviarComandoCozinhaTest(entrada: AlvoComandoCozinhaTest,
  d: DependenciasComandoCozinhaTest): Promise<ResultadoComandoCozinhaTest> {
  const ativo = () => d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env);
  if (!ativo()) return bloqueado('worker-inativo');
  const validado = alvoSchema.safeParse(entrada);
  if (!validado.success) return bloqueado('origem-invalida');
  const alvo = validado.data;
  const permitido = () => acoesCozinhaTest(alvo, d.agora?.() ?? new Date()).includes(alvo.acao);
  const caminho = `/order/v1.0/orders/${alvo.pedidoExternoId}`;
  const comando = `${caminho}/${rotas[alvo.acao]}`;
  let reservado = false;
  let semCorpo = false;
  let http: number | null = null;
  let motivo = 'consulta-merchant';

  // A trava é conferida já depois da espera no limitador e da obtenção do token.
  // O cliente pode renovar a credencial em 401. Não se autoriza nenhum outro envio após o primeiro POST de Orders.
  const transporte: Transporte = async pedido => {
    if (reservado || !ativo() || !await d.confirmar()) throw new Error('Execução interrompida.');
    if (pedido.metodo === 'GET' || new URL(pedido.url).pathname === '/authentication/v1.0/oauth/token') {
      return d.transporte(pedido);
    }
    if (pedido.metodo !== 'POST' || new URL(pedido.url).pathname !== comando || !permitido() ||
        !await d.antesDeEnviar()) throw new Error('Comando bloqueado.');
    // A fila já persistiu ENVIANDO. Qualquer interrupção daqui em diante exige reconciliação.
    reservado = true;
    if (!ativo() || !permitido()) throw new Error('Comando expirado.');
    const resposta = await d.transporte({ ...pedido, cabecalhos: { ...pedido.cabecalhos, 'Content-Type': 'application/json' } });
    http = resposta.status;
    semCorpo = resposta.corpo === '';
    return resposta;
  };

  try {
    if (!permitido()) return bloqueado('acao-indisponivel');
    const acesso = await confirmarMerchantTest(alvo, { ...d, transporte, repetirTokenAposLimite: false }, 'ate-encontrar');
    if (acesso.falha) return bloqueado(acesso.falha.motivo, 'http' in acesso.falha ? acesso.falha.http : null);
    motivo = 'consulta-orders';
    const detalhe = await acesso.cliente.chamar({ metodo: 'GET', familia: 'orders', caminho });
    if (!detalhe.ok || detalhe.status !== 200) return bloqueado(motivo, detalhe.status);
    motivo = 'pedido-divergente';
    if (!conferirPedido(alvo, detalhe.dados)) return bloqueado(motivo);

    motivo = 'envio-bloqueado';
    const resposta = await acesso.cliente.chamar({
      metodo: 'POST', familia: 'orders', caminho: comando,
      ...(alvo.acao === 'DESPACHAR' && { corpo: { deliveredBy: 'MERCHANT' } }),
    });
    if (!reservado) return bloqueado(motivo, resposta.status);
    if (resposta.ok && resposta.status === 202 && (semCorpo || aceite.safeParse(resposta.dados).success)) {
      return { situacao: 'ACEITO', motivo: 'aguardando-evento', http: 202 };
    }
    return semAceite(http);
  } catch {
    return reservado ? semAceite(http) : bloqueado(motivo);
  }
}
