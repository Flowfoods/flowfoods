import { compararInstantes, lerInstante } from './instante-iso';

/** Estados observados em Events FOOD que podem acompanhar a hidratação do pedido. */
export const ESTADOS_OPERACIONAIS_IFOOD = [
  'PLACED', 'CONFIRMED', 'PREPARATION_STARTED', 'READY_TO_PICKUP', 'DISPATCHED', 'CONCLUDED', 'CANCELLED',
] as const;

interface Observacao {
  eventoId: string;
  codigoCompleto: string;
  criadoNoIfoodEm: string;
}

export function compararObservacoesIfood(candidata: Observacao, atual: Observacao): 'posterior' | 'mesma' | 'anterior' | 'conflito' {
  if (candidata.eventoId === atual.eventoId) return 'mesma';
  const estados: readonly string[] = ESTADOS_OPERACIONAIS_IFOOD;
  const nova = estados.indexOf(candidata.codigoCompleto), antiga = estados.indexOf(atual.codigoCompleto);
  if (nova < 0 || antiga < 0 || (nova >= 5 && antiga >= 5 && nova !== antiga)) return 'conflito';
  const tempo = compararInstantes(lerInstante(candidata.criadoNoIfoodEm), lerInstante(atual.criadoNoIfoodEm));
  if ((tempo > 0 && nova < antiga) || (tempo < 0 && nova > antiga)) return 'conflito';
  if (tempo !== 0) return tempo > 0 ? 'posterior' : 'anterior';
  if (nova !== antiga) return nova > antiga ? 'posterior' : 'anterior';
  return candidata.eventoId > atual.eventoId ? 'posterior' : 'anterior';
}
