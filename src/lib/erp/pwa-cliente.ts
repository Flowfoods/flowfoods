export async function registrarPwaErp(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/erp-sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}
