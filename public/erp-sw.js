/* O ERP e o portal continuam consultando o servidor para autenticação e dados. */
const destinos = new Set([
  '/entrar',
  '/rodolfo/portal',
  '/rodolfo/onboarding',
  '/rodolfo/inbox',
  '/erp/compras',
  '/erp/estoque',
  '/erp/compras/pedidos',
  '/erp/estoque/requisicoes',
  '/erp/pedidos-na-cozinha',
]);

function caminhoDoAviso(valor) {
  if (destinos.has(valor)) return valor;
  if (typeof valor !== 'string' || valor.length > 100) return '/entrar';
  const parceiro = /^\/rodolfo\/erp\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(?:compras(?:\/pedidos)?|estoque|pedidos-na-cozinha)$/.exec(valor);
  return parceiro && parceiro[1].length >= 3 && parceiro[1].length <= 48 ? valor : '/entrar';
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let aviso;
  try {
    aviso = event.data?.json();
  } catch {
    // Uma mensagem sem JSON ainda precisa produzir uma notificação visível.
  }
  const titulo = typeof aviso?.title === 'string' && aviso.title.trim() ? aviso.title : 'FlowFoods ERP';
  const corpo = typeof aviso?.body === 'string' && aviso.body.trim() ? aviso.body : 'Abra o ERP para ver a movimentação.';
  event.waitUntil(self.registration.showNotification(titulo, {
    body: corpo,
    icon: '/pwa/icone-192.png',
    tag: typeof aviso?.tag === 'string' ? aviso.tag : undefined,
    data: { url: caminhoDoAviso(aviso?.url) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = new URL(caminhoDoAviso(event.notification.data?.url), self.location.origin).href;
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aberta = janelas.find((janela) => janela.url === destino);
    if (aberta) await aberta.focus();
    else await self.clients.openWindow(destino);
  })());
});
