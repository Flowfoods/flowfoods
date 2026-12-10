/**
 * bcrypt dos testes com banco que entram e trocam senha dezenas de vezes.
 *
 * O custo de produção (`CUSTO_BCRYPT`, 12) leva ~0,3 s por operação. Aqui o hash usa o custo 4 e guarda o custo que o
 * código pediu em `custosPedidos`, para o teste conferir que o fluxo continua pedindo o de produção. Que o bcrypt real
 * grava com o custo pedido fica provado sem simulação em `tests/erp-acesso.test.ts`.
 *
 * Uso, no topo do arquivo de teste (o `vi.mock` só vale no próprio arquivo):
 *
 *   vi.mock('bcryptjs', async (original) => (await import('./erp-bcrypt-teste')).bcryptDeTeste(await original()));
 *
 * O módulo devolvido tem um único objeto `default`, o mesmo que o código importa: `vi.spyOn(bcrypt, 'compare')` no teste
 * enxerga as chamadas do código.
 */

export const CUSTO_DE_TESTE = 4;

/** Custo pedido pelo código em cada `hash`/`hashSync`, na ordem das chamadas. */
export const custosPedidos: number[] = [];

type Hash = (senha: string, custo: number | string, ...resto: unknown[]) => unknown;
type HashSync = (senha: string, custo?: number | string) => string;

function custoDoTeste(custo: number | string | undefined): number | string | undefined {
  if (typeof custo !== 'number') return custo; // sal pronto: o custo já está nele; não é o caso no código do ERP
  custosPedidos.push(custo);
  return CUSTO_DE_TESTE;
}

export function bcryptDeTeste<M extends { default?: unknown }>(modulo: M): M {
  const original = (modulo.default ?? modulo) as Record<string, unknown> & { hash: Hash; hashSync: HashSync };
  const hash: Hash = (senha, custo, ...resto) => original.hash(senha, custoDoTeste(custo) as number | string, ...resto);
  const hashSync: HashSync = (senha, custo) => original.hashSync(senha, custoDoTeste(custo));
  const bcrypt = { ...original, hash, hashSync };
  return { ...modulo, ...bcrypt, default: bcrypt };
}
