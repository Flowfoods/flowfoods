/**
 * O detector do ERP atualizado com a tela aberta (INS-SALVAR-CONFIRMACAO), comum aos cadastros e às telas de entrada.
 * Fica fora de `anuncio.tsx` porque lá é 'use client', e um módulo sem a diretiva só importa de um módulo de cliente
 * componentes e tipos (`tests/erp-fronteira-cliente.test.ts`); `entrar/falhas.ts` não tem a diretiva.
 */

/**
 * A ação desta tela não existe no servidor: o cliente e o servidor são de deploys diferentes. O Next 16 lança
 * `UnrecognizedActionError` (resposta com `x-nextjs-action-not-found`) e diz que só recarregar resolve. Pelo nome que o
 * próprio Next dá ao erro, sem importar de `next/navigation` (um teste com a classe real confere que os dois concordam).
 */
export function ehVersaoNova(e: unknown): boolean {
  return e instanceof Error && e.name === 'UnrecognizedActionError';
}
