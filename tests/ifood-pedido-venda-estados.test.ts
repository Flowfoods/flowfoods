import { expect, it } from 'vitest';
import { compararObservacoesIfood } from '@/lib/integracoes/ifood/pedido-venda-estados';

it('ordena o evento na origem preservando fuso e fração, e recusa estados operacionais contraditórios', () => {
  const atual = { eventoId: 'evento-b', codigoCompleto: 'CONFIRMED', criadoNoIfoodEm: '2026-11-28T10:00:00.0000002-03:00' };
  const candidata = (codigoCompleto: string, criadoNoIfoodEm: string, eventoId = 'evento-a') => ({ eventoId, codigoCompleto, criadoNoIfoodEm });
  expect(compararObservacoesIfood(atual, atual)).toBe('mesma');
  expect(compararObservacoesIfood(candidata('PLACED', '2026-11-28T13:00:00.0000001Z'), atual)).toBe('anterior');
  expect(compararObservacoesIfood(candidata('DISPATCHED', '2026-11-28T13:00:00.00000020Z'), atual)).toBe('posterior');
  expect(compararObservacoesIfood(candidata('PLACED', '2026-11-28T13:00:00.0000003Z'), atual)).toBe('conflito');
  expect(compararObservacoesIfood(candidata('DISPATCHED', '2026-11-28T13:00:00.0000001Z'), atual)).toBe('conflito');
  expect(compararObservacoesIfood(candidata('CANCELLED', '2026-11-28T13:06:00Z'), { ...atual, codigoCompleto: 'CONCLUDED' })).toBe('conflito');
});
