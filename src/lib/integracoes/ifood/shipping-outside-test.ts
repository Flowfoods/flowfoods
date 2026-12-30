import { z } from 'zod';
import { CABECALHO_DE_HOMOLOGACAO } from '../core/ambiente';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import { coordenadasShippingValidas } from './shipping-cotacao-test';
import type { Transporte } from './transporte';

const uuid = z.uuid().toLowerCase().refine(id => !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id));
const texto = (min: number, max: number) => z.string().min(min).max(max)
  .refine(s => s.trim() === s && /^[\p{L}\p{M}\d .,'’()/ºª-]+$/u.test(s));
const endereco = z.strictObject({
  latitude: z.number(), longitude: z.number(), cep: z.string().regex(/^\d{8}$/).refine(s => s !== '00000000'),
  logradouro: texto(1, 50), numero: texto(1, 15), bairro: texto(1, 50), cidade: texto(2, 50),
  uf: z.string().regex(/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/),
}).refine(p => coordenadasShippingValidas(p.latitude, p.longitude));

export type DestinoOutsideTest = Readonly<z.infer<typeof endereco>>;
type Loja = { appId: string; merchantId: string };
type Pedido = Loja & { cotacaoId: string; referencia: string; liquidoCentavos: number; destino: DestinoOutsideTest };
type Falha = { ok: false; motivo: string; http: number | null };
type Reserva = () => Promise<boolean>;
type LojaConfirmada = { ok: true; http: 200 };
type Aceite = { ok: true; http: 202; pedidoId: string };
type Envio = { corpo: ReturnType<typeof corpoDoPedido>; reservar: Reserva };
const loja = z.object({ appId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), merchantId: uuid, ambiente: z.literal('TEST').optional() });
const pedido = loja.extend({
  cotacaoId: uuid, referencia: z.string().regex(/^\d{4}$/),
  liquidoCentavos: z.int().nonnegative().max(2_147_483_647), destino: endereco,
});
const semErro = z.object({
  id: uuid, error: z.never().optional(), errorType: z.never().optional(),
  errors: z.never().optional(), success: z.literal(true).optional(),
});
const detalheTest = semErro.extend({ test: z.literal('TEST') });
const limite = new Limitador();

function falha(motivo: string, http: number | null = null): Falha {
  if (http === 401 || http === 403) motivo = 'sem-permissao';
  if (http === 429) motivo = 'limite-ifood';
  return { ok: false, motivo, http };
}

function ativo(d: DependenciasMerchantTest) {
  return d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env);
}

// https://developer.ifood.com.br/en-US/docs/food/guides/modules/shipping/outside
// O worker fornece a fixture fixa da cotação. Não há dados do consumidor, cartão ou cobrança na entrega.
function corpoDoPedido({ referencia, cotacaoId, destino: p, liquidoCentavos }: Pedido) {
  return {
    displayId: referencia,
    customer: { name: 'PEDIDO FICTÍCIO TEST ' + referencia, phone: { type: 'STORE' } },
    delivery: {
      merchantFee: liquidoCentavos / 100, quoteId: cotacaoId,
      deliveryAddress: {
        postalCode: p.cep, streetName: p.logradouro, streetNumber: p.numero, neighborhood: p.bairro,
        city: p.cidade, state: p.uf, country: 'BR', coordinates: { latitude: p.latitude, longitude: p.longitude },
      },
    },
    items: [{
      id: '90000000-0000-4000-8000-00000000' + referencia, externalCode: 'TEST-' + referencia,
      name: 'Item fictício TEST', quantity: 1, unitPrice: 25, price: 25, optionsPrice: 0, totalPrice: 25,
    }],
  };
}

/** A lista de permissões não prova o ambiente do merchant. Antes de qualquer POST de pedido,
 * o detalhe precisa confirmar tanto o UUID quanto o marcador de teste na mesma credencial. */
async function conferir(alvo: Loja, d: DependenciasMerchantTest): Promise<LojaConfirmada | Falha>;
async function conferir(alvo: Loja, d: DependenciasMerchantTest, envio: Envio): Promise<Aceite | Falha>;
async function conferir(alvo: Loja, d: DependenciasMerchantTest, envio?: Envio): Promise<LojaConfirmada | Aceite | Falha> {
  const entrada = loja.safeParse(alvo);
  if (!entrada.success || !ativo(d)) return falha('origem-invalida');
  const { appId, merchantId } = entrada.data;
  const detalhe = CAMINHO_DAS_LOJAS + '/' + merchantId;
  const caminho = '/shipping/v1.0/merchants/' + merchantId + '/orders';
  let fase: 'lojas' | 'detalhe' | 'pedido' | 'fim' = 'lojas';
  const estado = { http: null as number | null, motivo: 'consulta-merchant' };
  let iniciou = false;
  const transporte: Transporte = async p => {
    if (!ativo(d) || fase === 'fim') throw new Error('Consulta encerrada.');
    const autorizacao = p.metodo === 'POST' && p.url === API_IFOOD_PADRAO + '/authentication/v1.0/oauth/token';
    const permiteToken = !iniciou && fase === 'lojas' && autorizacao;
    iniciou = true;
    if (permiteToken) return d.transporte(p);
    if (p.cabecalhos[CABECALHO_DE_HOMOLOGACAO] !== 'true') throw new Error('Ambiente não confirmado.');
    if (p.metodo === 'GET' && p.corpo === undefined) {
      if (fase === 'lojas' && p.url.startsWith(API_IFOOD_PADRAO + CAMINHO_DAS_LOJAS + '?') &&
          /^\?page=[1-9]\d*&size=100$/.test(new URL(p.url).search) && !p.url.includes('#')) return d.transporte(p);
      if (fase === 'detalhe' && p.url === API_IFOOD_PADRAO + detalhe) return d.transporte(p);
    }
    if (!envio || fase !== 'pedido' || p.metodo !== 'POST' || p.url !== API_IFOOD_PADRAO + caminho ||
        p.corpo !== JSON.stringify(envio.corpo) || p.cabecalhos['Content-Type'] !== 'application/json') throw new Error('Chamada recusada.');
    // Inclusive 401 não pode repetir a mutação. A reserva durável é a última barreira antes do transporte.
    fase = 'fim';
    await limite.esperarVez('shipping');
    if (!ativo(d)) throw new Error('Integração desligada.');
    estado.motivo = 'reserva-incerta';
    if (await envio.reservar() !== true || !ativo(d)) {
      estado.motivo = 'reserva-recusada';
      throw new Error('Reserva recusada.');
    }
    estado.motivo = 'envio-incerto';
    const resposta = await d.transporte(p);
    estado.http = resposta.status;
    return resposta;
  };
  try {
    const acesso = await confirmarMerchantTest({ appId, ambiente: 'TEST', merchantId },
      { ...d, transporte, repetirTokenAposLimite: false }, 'ate-encontrar');
    if (acesso.falha) return falha(acesso.falha.motivo, 'http' in acesso.falha ? acesso.falha.http : null);
    fase = 'detalhe';
    const r = await acesso.cliente.chamar({ metodo: 'GET', caminho: detalhe, familia: 'merchant' });
    if (!r.ok || r.status !== 200) return falha('consulta-merchant', r.status);
    const l = detalheTest.safeParse(r.dados);
    if (!l.success || l.data.id !== merchantId) return falha('loja-nao-test', r.status);
    if (!envio) return { ok: true, http: 200 };
    fase = 'pedido';
    const criado = await acesso.cliente.chamar({ metodo: 'POST', caminho, familia: 'shipping', corpo: envio.corpo });
    const http = estado.http;
    if (!criado.ok || http !== 202 || criado.status !== 202) {
      return falha(http !== null && [400, 403, 404, 422].includes(http) ? 'pedido-recusado' : estado.motivo, http);
    }
    const resposta = semErro.safeParse(criado.dados);
    if (!resposta.success || resposta.data.id === merchantId || resposta.data.id === envio.corpo.delivery.quoteId) {
      return falha('envio-incerto', http);
    }
    return { ok: true, http: 202, pedidoId: resposta.data.id };
  } catch { return falha(estado.motivo, estado.http); }
}

export async function conferirLojaOutsideTest(alvo: Loja, d: DependenciasMerchantTest) {
  return conferir(alvo, d);
}

/** HTTP 202 confirma somente o recebimento do pedido. O worker reconcilia o ID e os eventos oficiais. */
export async function criarPedidoOutsideTest(alvo: Pedido, d: DependenciasMerchantTest, reservarEnvio: Reserva):
  Promise<{ ok: true; http: number; pedidoId: string } | Falha> {
  const p = pedido.safeParse(alvo);
  if (!p.success || typeof reservarEnvio !== 'function') return falha('pedido-invalido');
  return conferir(p.data, d, { corpo: corpoDoPedido(p.data), reservar: reservarEnvio });
}
