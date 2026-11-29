/** Estados observados em Events FOOD que podem acompanhar a hidratação do pedido. */
export const ESTADOS_OPERACIONAIS_IFOOD = [
  'PLACED', 'CONFIRMED', 'PREPARATION_STARTED', 'READY_TO_PICKUP', 'DISPATCHED', 'CONCLUDED', 'CANCELLED',
] as const;

interface Observacao {
  eventoId: string;
  codigoCompleto: string;
  criadoNoIfoodEm: string;
}

function instante(data: string): string {
  // Date converte o offset, mas perde os dígitos abaixo do milissegundo.
  const fracao = (data.match(/\.(\d+)/)?.[1] ?? '').replace(/0+$/, '');
  return new Date(data).toISOString().slice(0, 19) + '.' + fracao;
}

export function compararObservacoesIfood(candidata: Observacao, atual: Observacao): 'posterior' | 'mesma' | 'anterior' | 'conflito' {
  if (candidata.eventoId === atual.eventoId) return 'mesma';
  const estados: readonly string[] = ESTADOS_OPERACIONAIS_IFOOD;
  const nova = estados.indexOf(candidata.codigoCompleto), antiga = estados.indexOf(atual.codigoCompleto);
  if (nova < 0 || antiga < 0 || (nova >= 5 && antiga >= 5 && nova !== antiga)) return 'conflito';
  const a = instante(candidata.criadoNoIfoodEm), b = instante(atual.criadoNoIfoodEm);
  if ((a > b && nova < antiga) || (a < b && nova > antiga)) return 'conflito';
  if (a !== b) return a > b ? 'posterior' : 'anterior';
  if (nova !== antiga) return nova > antiga ? 'posterior' : 'anterior';
  return candidata.eventoId > atual.eventoId ? 'posterior' : 'anterior';
}
