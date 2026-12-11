import type { Metadata } from 'next';

export const metadadosPwaErp: Metadata = {
  applicationName: 'FlowFoods ERP',
  manifest: '/pwa/erp.webmanifest',
  appleWebApp: { capable: true, title: 'FlowFoods ERP', statusBarStyle: 'default' },
  icons: {
    icon: { url: '/pwa/icone-192.png', sizes: '192x192', type: 'image/png' },
    apple: { url: '/pwa/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  },
};
