import { z } from 'zod';
import { integracaoIfoodAtiva } from '../core/cofre';
import {
  ACOES_COZINHA_TEST, acoesCozinhaTest, esquemaMotivosCancelamentoTest, podeConsultarCancelamentoTest,
  type AcaoDoFluxoTest, type MotivoCancelamentoTest,
} from './cozinha-regras-test';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import { conferirDetalhePedidoIfood } from './orders-detalhe';
import { projetarPedidoVendaIfood } from './pedido-venda';
import type { Transporte } from './transporte';

const uuid = z.guid().transform(id => id.toLowerCase());
const alvoSchema = z.object({
  appId: z.string().min(1).max(128), ambiente: z.literal('TEST'), merchantId: uuid, pedidoExternoId: uuid,
  numeroExibicao: z.string().nullable(), criadoNoIfoodEm: z.date(), estado: z.string(), modalidade: z.string(),
  orderTiming: z.string().nullable(), deliveredBy: z.string().nullable(),
  acao: z.enum([...ACOES_COZINHA_TEST, 'MOTIVOS', 'CANCELAR']), detalheSha256: z.string().regex(/^[a-f0-9]{64}$/),
  motivoCancelamento: esquemaMotivosCancelamentoTest.element.optional(),
}).refine(a => (a.acao === 'CANCELAR') === (a.motivoCancelamento !== undefined));
// Order v1 publica uma lista na referência OpenAPI e um envelope no guia Food.
// Normalizar só as leituras. Na escrita há um único contrato (CancellationRequest).
const motivosOficiais = z.union([
  z.array(z.strictObject({ cancelCodeId: z.string(), description: z.string() })
    .transform(m => ({ codigo: m.cancelCodeId, descricao: m.description }))).max(100),
  z.strictObject({ reasons: z.array(z.strictObject({ code: z.string(), description: z.string() })
    .transform(m => ({ codigo: m.code, descricao: m.description }))).max(100) }).transform(r => r.reasons),
]).pipe(esquemaMotivosCancelamentoTest);
const rotas: Record<Exclude<AcaoDoFluxoTest, 'MOTIVOS'>, string> = {
  CONFIRMAR: 'confirm', PREPARAR: 'startPreparation', PRONTO: 'readyToPickup', DESPACHAR: 'dispatch',
  CANCELAR: 'requestCancellation',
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
  situacao: 'ACEITO' | 'RECUSADO' | 'INCERTO' | 'BLOQUEADO' | 'CONSULTADO';
  motivo: string;
  http: number | null;
  motivos?: MotivoCancelamentoTest[];
}

function bloqueado(motivo: string, http: number | null = null): ResultadoComandoCozinhaTest {
  return { situacao: 'BLOQUEADO', motivo, http };
}

function semAceite(http: number | null, acao: AcaoDoFluxoTest): ResultadoComandoCozinhaTest {
  // Um cancelamento em andamento ou já concluído também pode retornar 400.
  if ((http === 400 && acao !== 'CANCELAR') || (http !== null && [401, 403, 404, 422, 429].includes(http))) {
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
  const permitido = () => {
    const agora = d.agora?.() ?? new Date();
    return alvo.acao === 'MOTIVOS' || alvo.acao === 'CANCELAR'
      ? podeConsultarCancelamentoTest(alvo, agora) : acoesCozinhaTest(alvo, agora).includes(alvo.acao);
  };
  const caminho = `/order/v1.0/orders/${alvo.pedidoExternoId}`;
  const motivos = `${caminho}/cancellationReasons`;
  const comando = alvo.acao === 'MOTIVOS' ? null : `${caminho}/${rotas[alvo.acao]}`;
  let reservado = false;
  let semCorpo = false;
  let http: number | null = null;
  let httpMotivos: number | null = null;
  let listaParcial = false;
  let motivo = 'consulta-merchant';
  const semMotivos = (causa: string): ResultadoComandoCozinhaTest => ({
    situacao: reservado ? 'RECUSADO' : 'BLOQUEADO', motivo: causa, http: httpMotivos,
  });

  // A trava é conferida já depois da espera no limitador e da obtenção do token.
  // O cliente pode renovar a credencial em 401. Não se autoriza nenhum outro envio após o primeiro POST de Orders.
  const transporte: Transporte = async pedido => {
    if (reservado || !ativo() || !await d.confirmar()) throw new Error('Execução interrompida.');
    const url = new URL(pedido.url);
    if (pedido.metodo === 'GET' && url.pathname === motivos) {
      if ((alvo.acao !== 'MOTIVOS' && alvo.acao !== 'CANCELAR') || url.search || pedido.corpo !== undefined ||
          !permitido()) throw new Error('Consulta bloqueada.');
      // Na consulta independente, este GET é a operação reservada. Em CANCELAR
      // ele só revalida a escolha. A reserva desse comando ainda precede o POST.
      if (alvo.acao === 'MOTIVOS') {
        if (!await d.antesDeEnviar()) throw new Error('Consulta bloqueada.');
        reservado = true;
        if (!ativo() || !permitido()) throw new Error('Consulta expirada.');
      }
      const r = await d.transporte(pedido);
      httpMotivos = r.status;
      listaParcial = /rel\s*=\s*"?next\b/i.test(r.cabecalhos.link ?? '') ||
        Boolean(r.cabecalhos['x-next-page'] || r.cabecalhos['x-next-cursor']);
      return r;
    }
    if (pedido.metodo === 'GET' && pedido.corpo === undefined &&
        (url.pathname === CAMINHO_DAS_LOJAS || (url.pathname === caminho && !url.search))) {
      return d.transporte(pedido);
    }
    if (pedido.metodo === 'POST' && url.pathname === '/authentication/v1.0/oauth/token' && !url.search) {
      return d.transporte(pedido);
    }
    if (pedido.metodo !== 'POST' || url.pathname !== comando || url.search || !permitido() ||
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

    let escolha: MotivoCancelamentoTest | undefined;
    if (alvo.acao === 'MOTIVOS' || alvo.acao === 'CANCELAR') {
      motivo = 'consulta-motivos';
      const lista = await acesso.cliente.chamar({ metodo: 'GET', familia: 'orders', caminho: motivos });
      if (lista.status !== 200) return semMotivos(motivo);
      if (!lista.ok || listaParcial) return semMotivos('motivos-invalidos');
      const opcoes = motivosOficiais.safeParse(lista.dados);
      if (!opcoes.success) return semMotivos('motivos-invalidos');
      if (alvo.acao === 'MOTIVOS') {
        return { situacao: 'CONSULTADO', motivo: 'motivos-consultados', http: 200, motivos: opcoes.data };
      }
      const selecionado = alvo.motivoCancelamento;
      escolha = opcoes.data.find(m => m.codigo === selecionado?.codigo && m.descricao === selecionado.descricao);
      if (!escolha) return bloqueado('motivo-indisponivel', 200);
    }
    if (!comando) return bloqueado('acao-indisponivel');
    motivo = 'envio-bloqueado';
    const resposta = await acesso.cliente.chamar({
      metodo: 'POST', familia: 'orders', caminho: comando,
      ...(alvo.acao === 'DESPACHAR' && { corpo: { deliveredBy: 'MERCHANT' } }),
      ...(escolha && { corpo: { cancellationCode: escolha.codigo, reason: escolha.descricao } }),
    });
    if (!reservado) return bloqueado(motivo, resposta.status);
    if (resposta.ok && resposta.status === 202 && (semCorpo || aceite.safeParse(resposta.dados).success)) {
      return { situacao: 'ACEITO', motivo: 'aguardando-evento', http: 202 };
    }
    return semAceite(http, alvo.acao);
  } catch {
    if (motivo === 'consulta-motivos') return semMotivos(motivo);
    return reservado ? semAceite(http, alvo.acao) : bloqueado(motivo);
  }
}
