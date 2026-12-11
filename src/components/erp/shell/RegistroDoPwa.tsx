'use client';

import { useEffect } from 'react';
import { registrarPwaErp } from '@/lib/erp/pwa-cliente';

/** Registra sem pedir permissão. O sino apresenta o resultado ao ativar os avisos. */
export function RegistroDoPwa() {
  useEffect(() => {
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      void registrarPwaErp().catch(() => {});
    }
  }, []);
  return null;
}
