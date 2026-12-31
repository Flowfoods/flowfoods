'use client';

import { useSyncExternalStore } from 'react';

const assinar = () => () => {};
const noCliente = () => true;
const noServidor = () => false;

// O HTML inicial ainda não escuta eventos. Liberar o controle só depois que
// o React assumir o formulário evita perder uma edição ou uma confirmação.
export function useInteracaoPronta() {
  return useSyncExternalStore(assinar, noCliente, noServidor);
}
