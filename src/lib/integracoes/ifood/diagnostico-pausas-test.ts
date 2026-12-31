import { DateTime } from 'luxon';
import { z } from 'zod';
import type { referenciaPausaPendente } from '../core/ciclo-merchant-test';
import { alvoCiclo } from './ciclo-merchant-tipos';
import { instante, uuidMerchant, type OrigemDaLeitura } from './merchant-recibo-test';

// O diagnóstico sozinho nunca autoriza remover uma pausa.
// Nenhuma chave desconhecida ou valor do provedor atravessa o limite do worker.
const campos = new Set(['merchantId', 'storeId', 'id', 'description', 'start', 'end']);
const local = z.iso.datetime({ local: true });
const iso = z.iso.datetime({ offset: true });

export type LeitorPausaPendente = () => ReturnType<typeof referenciaPausaPendente>;
const relogio = z.iso.datetime({ local: true })
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.0{1,3})?$/)
  .transform(t => t.split('.')[0]);
const unica = z.tuple([z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), description: z.string(),
  start: relogio, end: relogio, merchantId: uuidMerchant.optional(), storeId: uuidMerchant.optional(),
})]);

// A projeção no horário do Acre é apenas diagnóstica.
export function compararPausaSemFuso(merchantId: string, bruto: unknown,
  referencia: Awaited<ReturnType<LeitorPausaPendente>>) {
  if (!referencia) return 'pausas-local';
  const dados = unica.safeParse(bruto);
  if (!dados.success) return 'pausas-local-incompativel';
  const [p] = dados.data;
  if ([p.merchantId, p.storeId].some(id => id !== undefined && id !== merchantId)) return 'pausas-loja';
  const { proposta, idPausa } = referencia;
  if (idPausa && p.id !== idPausa) return 'pausas-local-id';
  if (p.description !== proposta.description) return 'pausas-local-marcador';
  if (p.start >= p.end) return 'pausas-ordem';
  if (![proposta.start, proposta.end].every(t => z.iso.datetime({ precision: 0 }).safeParse(t).success)) {
    return 'pausas-local-incompativel';
  }
  if (p.start === proposta.start.slice(0, -1) && p.end === proposta.end.slice(0, -1)) {
    return 'pausas-local-literal';
  }
  const noAcre = (t: string) => DateTime.fromISO(t, { zone: 'America/Rio_Branco' })
    .toISO({ includeOffset: false, suppressMilliseconds: true });
  const inicio = noAcre(proposta.start);
  const fim = noAcre(proposta.end);
  if (!inicio || !fim) return 'pausas-local-incompativel';
  return p.start === inicio && p.end === fim
    ? 'pausas-local-acre' : 'pausas-local-divergente';
}

// Orientação técnica do iFood para a loja TEST. UTC vale para /interruptions, nunca para a grade.
// Aplicar somente na TEST autorizada, ao único intervalo que reproduz exatamente
// o marcador e os dois instantes da proposta. Só admite frações nulas.
export function pausaUtcDaProposta(origem: OrigemDaLeitura, bruto: unknown,
  referencia: Awaited<ReturnType<LeitorPausaPendente>>) {
  if (origem.ambiente !== 'TEST' || !alvoCiclo(origem.lojaId, origem.merchantId) ||
      compararPausaSemFuso(origem.merchantId, bruto, referencia) !== 'pausas-local-literal') return null;
  const [p] = unica.parse(bruto);
  return [{ ...p, start: p.start + 'Z', end: p.end + 'Z' }];
}

function tempo(t: unknown) {
  if (instante.safeParse(t).success) return 'ok';
  if (typeof t !== 'string') return 'tipo';
  if (iso.safeParse(t).success) return 'precisao';
  if (local.safeParse(t).success) return 'local';
  return 'formato';
}

export function diagnosticarPausaRecusada(merchantId: string, bruto: unknown) {
  if (!Array.isArray(bruto) || bruto.length !== 1) return 'pausas-invalidas';
  const p: unknown = bruto[0];
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'pausas-invalidas';
  const registro = p as Record<string, unknown>;
  for (const chave of ['merchantId', 'storeId']) {
    if (!(chave in registro)) continue;
    const loja = uuidMerchant.safeParse(registro[chave]);
    if (!loja.success || loja.data !== merchantId) return 'pausas-loja';
  }
  const { start, end, description, id } = registro;
  const extra = Object.keys(registro).some(c => !campos.has(c));
  const inicio = tempo(start);
  const fim = tempo(end);
  if (inicio !== fim) return 'pausas-tempos-distintos';
  if (inicio === 'local') return extra ? 'pausas-local-extras' : 'pausas-local';
  if (inicio === 'precisao') return 'pausas-precisao';
  if (inicio === 'tipo') return 'pausas-tempos-ausentes';
  if (inicio !== 'ok') return 'pausas-formato';
  if (typeof id !== 'string' || !id || id.trim() !== id) return 'pausas-id';
  if (typeof description !== 'string' || !description.trim() || description.length > 255) return 'pausas-descricao';
  if (Date.parse(start as string) >= Date.parse(end as string)) return 'pausas-ordem';
  return extra ? 'pausas-extras' : 'pausas-invalidas';
}
