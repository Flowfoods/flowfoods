/** `noMaximo` (decisão 549): espera uma operação por um tempo máximo, sem deixar relógio ligado depois. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noMaximo, SemResposta } from '@/lib/tempo-limite';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('noMaximo', () => {
  it('devolve o resultado da operação que termina a tempo e desliga o relógio', async () => {
    await expect(noMaximo(Promise.resolve('pronto'), 5000)).resolves.toBe('pronto');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('repassa o erro da operação que falha a tempo, sem trocar por SemResposta', async () => {
    const erro = new Error('falhou');
    await expect(noMaximo(Promise.reject(erro), 5000)).rejects.toBe(erro);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('operação parada: rejeita com SemResposta só quando o tempo acaba', async () => {
    let resultado: unknown = 'esperando';
    const esperando = noMaximo(new Promise<never>(() => {}), 5000).catch((e: unknown) => { resultado = e; });
    await vi.advanceTimersByTimeAsync(4999);
    expect(resultado).toBe('esperando');
    await vi.advanceTimersByTimeAsync(1);
    await esperando;
    expect(resultado).toBeInstanceOf(SemResposta);
    expect((resultado as Error).name).toBe('SemResposta');
  });

  it('o que a operação parada devolve depois do tempo é ignorado, sem rejeição solta', async () => {
    let falhar!: (e: Error) => void;
    const tarde = new Promise<never>((_, rejeitar) => { falhar = rejeitar; });
    const esperando = noMaximo(tarde, 10);
    const conferido = expect(esperando).rejects.toBeInstanceOf(SemResposta);
    await vi.advanceTimersByTimeAsync(10);
    await conferido;
    vi.useRealTimers(); // a espera abaixo precisa do relógio de verdade
    const soltas: unknown[] = [];
    const registrar = (motivo: unknown) => soltas.push(motivo);
    process.on('unhandledRejection', registrar);
    try {
      falhar(new Error('tarde demais'));
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      process.off('unhandledRejection', registrar);
    }
    expect(soltas).toEqual([]);
  });
});
