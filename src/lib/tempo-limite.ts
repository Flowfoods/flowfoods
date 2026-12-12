/** Rejeição de `noMaximo` quando a operação não terminou no tempo dado. */
export class SemResposta extends Error {
  constructor(ms: number) {
    super(`sem resposta em ${ms} ms`);
    this.name = 'SemResposta';
  }
}

/**
 * Espera `promessa` por no máximo `ms`. Se o tempo acabar antes, rejeita com `SemResposta`. A operação continua por
 * conta própria, e o que ela devolver depois disso é ignorado. Se ela terminar antes, o relógio é desligado.
 */
export async function noMaximo<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rejeitar) => {
    relogio = setTimeout(() => rejeitar(new SemResposta(ms)), ms);
  });
  try {
    return await Promise.race([promessa, limite]);
  } finally {
    clearTimeout(relogio);
  }
}
