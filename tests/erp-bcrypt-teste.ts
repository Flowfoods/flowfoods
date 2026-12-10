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

import { vi } from 'vitest';

export const CUSTO_DE_TESTE = 4;

/** Tempo de uma conferência de senha com o custo de produção (~0,25 a 0,3 s), para testes de corrida. */
export const ATRASO_DE_PRODUCAO_MS = 300;

/** Custo pedido pelo código em cada `hash`/`hashSync`, na ordem das chamadas. */
export const custosPedidos: number[] = [];

type Hash = (senha: string, custo: number | string, ...resto: unknown[]) => unknown;
type HashSync = (senha: string, custo?: number | string) => string;

function custoDoTeste(custo: number | string | undefined): number | string | undefined {
  if (typeof custo !== 'number') return custo; // sal pronto: o custo já está nele; não é o caso no código do ERP
  custosPedidos.push(custo);
  return CUSTO_DE_TESTE;
}

/**
 * Testes de corrida que precisam de um login em voo: a conferência de senha volta a demorar o que demora em produção,
 * para a disputa acontecer como antes, sem depender do custo do hash. Devolve o espião (conta as chamadas); restaurar
 * com `mockRestore()`.
 */
export function atrasarComparacao(bcrypt: { compare: (senha: string, hash: string) => Promise<boolean> }, ms = ATRASO_DE_PRODUCAO_MS) {
  const comparar = bcrypt.compare.bind(bcrypt);
  return vi.spyOn(bcrypt, 'compare').mockImplementation(async (senha: string, hash: string) => {
    await new Promise((pronto) => setTimeout(pronto, ms));
    return comparar(senha, hash);
  });
}

export function bcryptDeTeste<M extends { default?: unknown }>(modulo: M): M {
  const original = (modulo.default ?? modulo) as Record<string, unknown> & { hash: Hash; hashSync: HashSync };
  const hash: Hash = (senha, custo, ...resto) => original.hash(senha, custoDoTeste(custo) as number | string, ...resto);
  const hashSync: HashSync = (senha, custo) => original.hashSync(senha, custoDoTeste(custo));
  const bcrypt = { ...original, hash, hashSync };
  return { ...modulo, ...bcrypt, default: bcrypt };
}
