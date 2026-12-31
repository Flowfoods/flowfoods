import { z } from 'zod';
import { instante, uuidMerchant } from './merchant-recibo-test';

// Só para explicar um GET já recusado. Não converte horários nem identifica uma pausa para exclusão.
// Nenhuma chave desconhecida ou valor do provedor atravessa o limite do worker.
const campos = new Set(['merchantId', 'storeId', 'id', 'description', 'start', 'end']);
const local = z.iso.datetime({ local: true });
const iso = z.iso.datetime({ offset: true });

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
