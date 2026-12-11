import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const origem = 'https://erp.exemplo.invalid';
const codigo = readFileSync(new URL('../public/erp-sw.js', import.meta.url), 'utf8');

function worker() {
  const ouvintes = new Map<string, (event: object) => void>();
  const mostrar = vi.fn().mockResolvedValue(undefined);
  const abrir = vi.fn().mockResolvedValue(undefined);
  const focar = vi.fn().mockResolvedValue(undefined);
  runInNewContext(codigo, { URL, self: {
    location: { origin: origem },
    registration: { showNotification: mostrar },
    clients: { openWindow: abrir, matchAll: async () => [{ url: origem + '/rodolfo/portal', focus: focar }] },
    addEventListener: (tipo: string, escutar: (event: object) => void) => ouvintes.set(tipo, escutar),
  } });
  function disparar(tipo: string, evento: object) {
    let tarefa: Promise<unknown> | undefined;
    ouvintes.get(tipo)!({ ...evento, waitUntil: (p: Promise<unknown>) => { tarefa = p; } });
    return tarefa;
  }
  return { ouvintes, mostrar, abrir, focar, disparar };
}

describe('avisos do ERP na tela do celular', () => {
  it('exibe a movimentação e reabre a janela autorizada', async () => {
    const sw = worker();
    const aviso = { title: 'FlowFoods ERP', body: 'Formulário recebido.', url: '/rodolfo/portal' };
    await sw.disparar('push', { data: { json: () => aviso } });
    expect(sw.mostrar).toHaveBeenCalledWith(aviso.title, expect.objectContaining({ body: aviso.body, icon: '/pwa/icone-192.png' }));
    const opcoes = sw.mostrar.mock.calls[0][1];
    const close = vi.fn();
    await sw.disparar('notificationclick', { notification: { close, data: opcoes.data } });
    expect(close).toHaveBeenCalledOnce();
    expect(sw.focar).toHaveBeenCalledOnce();
    expect(sw.abrir).not.toHaveBeenCalled();
  });

  it.each([
    '/rodolfo/onboarding', '/rodolfo/inbox', '/erp/compras', '/erp/compras/pedidos',
    '/erp/estoque', '/erp/estoque/requisicoes', '/erp/pedidos-na-cozinha',
    '/rodolfo/erp/parceiro-teste/compras/pedidos', '/rodolfo/erp/parceiro-teste/compras',
    '/rodolfo/erp/parceiro-teste/estoque', '/rodolfo/erp/parceiro-teste/pedidos-na-cozinha',
  ])(
    'abre a área autenticada %s ao tocar no aviso',
    async (url) => {
      const sw = worker();
      await sw.disparar('push', { data: { json: () => ({ title: 'FlowFoods ERP', url }) } });
      const opcoes = sw.mostrar.mock.calls[0][1];
      await sw.disparar('notificationclick', { notification: { close: vi.fn(), data: opcoes.data } });
      expect(sw.abrir).toHaveBeenCalledWith(origem + url);
    },
  );

  it.each(['/rodolfo/erp/../estoque', '/rodolfo/erp/teste/perfil', '/rodolfo/erp/teste/estoque?loja=1', '//externo.invalid'])(
    'rejeita o destino não previsto %s',
    async (url) => {
      const sw = worker();
      await sw.disparar('notificationclick', { notification: { close: vi.fn(), data: { url } } });
      expect(sw.abrir).toHaveBeenCalledWith(origem + '/entrar');
    },
  );

  it('abre a entrada se o aviso estiver incompleto ou o destino for externo', async () => {
    const sw = worker();
    await sw.disparar('push', { data: { json: () => { throw new SyntaxError(); } } });
    expect(sw.mostrar).toHaveBeenCalledWith('FlowFoods ERP', expect.objectContaining({ data: { url: '/entrar' } }));
    await sw.disparar('notificationclick', { notification: { close: vi.fn(), data: { url: 'https://externo.invalid' } } });
    expect(sw.abrir).toHaveBeenCalledWith(origem + '/entrar');
    expect(sw.ouvintes.has('fetch')).toBe(false);
  });
});
