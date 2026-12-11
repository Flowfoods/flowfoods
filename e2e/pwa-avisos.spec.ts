import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { sessaoDe } from './apoio';
import { entrarNoBarney, prepararOperador } from './voz-do-cliente-apoio';

test.use({ storageState: sessaoDe('dono') });

async function simularPermissao(page: Page, inicial: NotificationPermission) {
  const par = createECDH('prime256v1');
  const assinatura = {
    endpoint: `https://fcm.googleapis.com/fcm/send/fixture-${randomUUID()}`,
    keys: { p256dh: par.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  };
  await page.addInitScript(({ permissaoInicial, assinatura }) => {
    let permissao = permissaoInicial;
    Object.defineProperty(Notification, 'permission', { get: () => permissao });
    Object.defineProperty(Notification, 'requestPermission', {
      value: async () => {
        document.documentElement.dataset.permissaoPedida = navigator.userActivation.isActive ? 'toque' : 'automatica';
        permissao = 'granted';
        return permissao;
      },
    });
    const inscricao = {
      endpoint: assinatura.endpoint,
      options: { applicationServerKey: null },
      toJSON: () => assinatura,
    };
    let assinada = false;
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      get: () => ({
        getSubscription: async () => assinada ? inscricao : null,
        subscribe: async () => {
          assinada = true;
          return inscricao;
        },
      }),
    });
  }, { permissaoInicial: inicial, assinatura });
  return assinatura.endpoint;
}

function bancoLocal() {
  if (!process.env.DATABASE_URL || !['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)) {
    throw new Error('Use o banco local de testes para validar os avisos no aparelho.');
  }
  return new PrismaClient();
}

test('avisos no aparelho exigem um toque e vínculo confirmado com a conta', async ({ page }) => {
  // Apenas a Push API do aparelho é simulada. A inscrição, a consulta e a revogação usam o servidor e o banco reais.
  const endpoint = await simularPermissao(page, 'default');
  const db = bancoLocal();
  const acoes: string[] = [];
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/pwa/assinatura/erp' && req.method() === 'POST') acoes.push(req.postDataJSON().acao);
  });
  try {
    await page.goto('/erp');
    const sino = page.getByRole('button', { name: /^Notificações/ });
    await sino.click();
    const ativar = page.getByRole('button', { name: 'Ativar avisos' });
    const desativar = page.getByRole('button', { name: 'Desativar avisos' });
    await expect(ativar).toBeVisible({ timeout: 20_000 });
    expect(await page.locator('html').getAttribute('data-permissao-pedida')).toBeNull();
    expect(acoes).toEqual([]);
    await ativar.click();
    await expect(desativar).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-permissao-pedida', 'toque');
    expect(acoes).toEqual(['ativar', 'consultar']);
    const vinculo = await db.pwaAssinatura.findUniqueOrThrow({ where: { endpoint } });
    expect(vinculo.area).toBe('ERP');
    expect(vinculo.parceiroId).toBeTruthy();
    await desativar.click();
    await expect(ativar).toBeVisible({ timeout: 20_000 });

    // A permissão do aparelho continua concedida. Reabrir só consulta e não reinscreve a conta.
    await sino.click();
    await sino.click();
    await expect(ativar).toBeVisible({ timeout: 20_000 });
    expect(acoes.filter(acao => acao === 'ativar')).toHaveLength(1);
    expect(acoes.filter(acao => acao === 'desativar')).toHaveLength(1);
    expect(await db.pwaAssinatura.count({ where: { endpoint } })).toBe(0);
  } finally {
    await db.pwaAssinatura.deleteMany({ where: { endpoint } });
    await db.$disconnect();
  }
});

test('permissão bloqueada no aparelho dá orientação sem refazer o pedido', async ({ page }) => {
  await simularPermissao(page, 'denied');
  await page.goto('/erp');
  await page.getByRole('button', { name: /^Notificações/ }).click();
  await expect(page.getByText(/Os avisos estão bloqueados/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ativar avisos' })).toHaveCount(0);
  expect(await page.locator('html').getAttribute('data-permissao-pedida')).toBeNull();
});

test('no iPhone fora da tela inicial o sino explica como abrir o PWA', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' }));
  await page.goto('/erp');
  await page.getByRole('button', { name: /^Notificações/ }).click();
  await expect(page.getByText(/No Safari, toque em Compartilhar/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ativar avisos' })).toHaveCount(0);
});

test.describe('Barney', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('sair do Barney revoga os avisos daquele aparelho', async ({ page }) => {
    const db = bancoLocal();
    const usuario = await prepararOperador(db);
    const endpoint = await simularPermissao(page, 'default');
    try {
      await entrarNoBarney(page, usuario);
      const sino = page.getByRole('button', { name: /^Notificações/ });
      await sino.click();
      await page.getByRole('button', { name: 'Ativar avisos' }).click();
      await expect(page.getByRole('button', { name: 'Desativar avisos' })).toBeVisible();
      const vinculo = await db.pwaAssinatura.findUniqueOrThrow({ where: { endpoint } });
      expect(vinculo).toMatchObject({ area: 'BARNEY', usuarioId: usuario.id, parceiroId: null });
      await sino.click();
      await page.getByRole('button', { name: /^Conta de / }).first().click();
      await page.getByRole('button', { name: 'Sair', exact: true }).click();
      await expect(page).toHaveURL(/\/entrar\?saiu=1$/);
      expect(await db.pwaAssinatura.count({ where: { endpoint } })).toBe(0);
    } finally {
      await db.pwaAssinatura.deleteMany({ where: { endpoint } });
      await db.auditLog.deleteMany({ where: { userId: usuario.id } });
      await db.user.delete({ where: { id: usuario.id } });
      await db.$disconnect();
    }
  });
});
