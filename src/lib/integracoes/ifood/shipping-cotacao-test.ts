import { z } from 'zod';
import { CABECALHO_DE_HOMOLOGACAO } from '../core/ambiente';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import type { Transporte } from './transporte';

type Alvo = { appId: string; ambiente: 'TEST'; merchantId: string; latitude: number; longitude: number };
type Resultado = { ok: true; http: 200; cotacao: {
  id: string; criadaEm: string; expiraEm: string; distanciaMetros: number;
  minSegundos: number; maxSegundos: number; liquidoCentavos: number;
} } | { ok: false; motivo: string; http: number | null };

export function coordenadasShippingValidas(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
}

const uuid = z.uuid().toLowerCase().refine(id => !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id));
const instante = z.iso.datetime({ offset: true }).regex(/T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/);
// Não arredondar frações de centavo. A aritmética da cotação acontece apenas com inteiros seguros.
const inteiroDoRecibo = z.int().nonnegative().max(2_147_483_647);
const centavos = z.number().nonnegative().transform(valor => {
  const [inteiro, fracao = ''] = String(valor).split('.');
  if (!/^\d+$/.test(inteiro) || !/^\d{0,2}$/.test(fracao)) return NaN;
  return Number(inteiro + fracao.padEnd(2, '0'));
}).pipe(z.int().nonnegative());
const resposta = z.object({
  id: uuid, createdAt: instante, expirationAt: instante, distance: inteiroDoRecibo,
  quote: z.object({ grossValue: centavos, discount: centavos, raise: centavos, netValue: centavos.pipe(inteiroDoRecibo) }),
  deliveryTime: z.object({ min: inteiroDoRecibo, max: inteiroDoRecibo }),
  errorType: z.never().optional(), errors: z.never().optional(), success: z.literal(true).optional(),
});

// confirmarMerchantTest cria um cliente por operação. Esta janela é compartilhada entre todas as cotações do processo.
const limiteDoProcesso = new Limitador();

/** O invocador valida parceiro, loja, permissão de Shipping e posse. Aqui só há OAuth, listagem Merchant e cotação Outside. */
export async function consultarCotacaoShippingTest(alvo: Alvo, d: DependenciasMerchantTest): Promise<Resultado> {
  let http: number | null = null;
  const falha = (motivo: string): Resultado => ({ ok: false, motivo, http });
  const merchant = uuid.safeParse(alvo?.merchantId);
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env) || alvo?.ambiente !== 'TEST' ||
      typeof alvo.appId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(alvo.appId) || !merchant.success ||
      !coordenadasShippingValidas(alvo.latitude, alvo.longitude)) return falha('origem-invalida');

  const caminho = `/shipping/v1.0/merchants/${merchant.data}/deliveryAvailabilities`;
  const consulta = { latitude: String(alvo.latitude), longitude: String(alvo.longitude) };
  const urlCotacao = API_IFOOD_PADRAO + caminho + '?' + new URLSearchParams(consulta);
  let autorizado = false;
  let consultou = false;
  const transporte: Transporte = async pedido => {
    const { url, metodo, cabecalhos } = pedido;
    const oauth = metodo === 'POST' && url === API_IFOOD_PADRAO + '/authentication/v1.0/oauth/token';
    const get = metodo === 'GET' && pedido.corpo === undefined && cabecalhos[CABECALHO_DE_HOMOLOGACAO] === 'true';
    const lojas = get && url.startsWith(API_IFOOD_PADRAO + CAMINHO_DAS_LOJAS + '?') &&
      /^\?page=[1-9]\d*&size=100$/.test(new URL(url).search) && !url.includes('#');
    if (!autorizado && (oauth || lojas)) return d.transporte(pedido);
    if (!autorizado || consultou || !get || url !== urlCotacao) throw new Error('Operação fora da consulta Shipping TEST.');
    consultou = true;
    await limiteDoProcesso.esperarVez('shipping');
    const recebido = await d.transporte(pedido);
    http = recebido.status;
    return recebido;
  };

  try {
    const acesso = await confirmarMerchantTest({ appId: alvo.appId, ambiente: 'TEST', merchantId: merchant.data },
      { ...d, transporte, repetirTokenAposLimite: false }, 'ate-encontrar');
    if (acesso.falha) return falha(acesso.falha.motivo);
    autorizado = true;
    const leitura = await acesso.cliente.chamar({ familia: 'shipping', metodo: 'GET', caminho, consulta });
    if (!leitura.ok || http !== 200) return falha('cotacao-indisponivel');
    const parse = resposta.safeParse(leitura.dados);
    if (!parse.success) return falha('cotacao-invalida');
    const { id, createdAt, expirationAt, distance, quote, deliveryTime } = parse.data;
    const bruto = quote.grossValue + quote.raise;
    if (!Number.isSafeInteger(bruto) || bruto - quote.discount !== quote.netValue ||
        deliveryTime.max < deliveryTime.min) return falha('cotacao-invalida');
    const agora = Date.now();
    const inicio = Date.parse(createdAt), fim = Date.parse(expirationAt);
    if (!(inicio <= agora && agora < fim)) return falha('cotacao-fora-da-validade');
    return { ok: true, http: 200, cotacao: { id, criadaEm: createdAt, expiraEm: expirationAt, distanciaMetros: distance,
      minSegundos: deliveryTime.min, maxSegundos: deliveryTime.max, liquidoCentavos: quote.netValue } };
  } catch {
    return falha('consulta-interrompida');
  }
}
