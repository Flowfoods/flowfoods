/**
 * Login unificado · `/api/auth/session` fechado (decisão de 10/12/2026: a administração fecha com o navegador).
 *
 * O next-auth, nesse endereço, regrava o cookie da administração com validade de 7 dias e renova o JWT. A rota do app
 * responde 404 ali, no GET e no POST, sem consultar o next-auth; as outras rotas dele continuam passando. Sem banco.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// O núcleo do next-auth (o mesmo que a rota real usa) não é exportado pelo pacote: carregado pelo caminho do arquivo.
type Resposta = { cookies?: { name: string; options: { expires?: Date | string } }[] };
const exigir = createRequire(import.meta.url);
const { AuthHandler } = exigir(join(dirname(exigir.resolve('next-auth')), 'core', 'index.js')) as {
  AuthHandler: (p: { req: Record<string, unknown>; options: Record<string, unknown> }) => Promise<Resposta>;
};

const m = vi.hoisted(() => ({ handler: vi.fn(async () => new Response('{"csrfToken":"x"}', { status: 200 })) }));

// A rota do app recebe o handler do next-auth simulado: dá para ver se ele foi ou não consultado.
vi.mock('next-auth', () => ({ default: () => m.handler }));

const SEGREDO = 'segredo-de-teste-publico-nao-secreto';
const conta = { id: 'admin-sintetico', email: 'pessoa@example.test' };
const contexto = (...nextauth: string[]) => ({ params: Promise.resolve({ nextauth }) });
const pedido = (caminho: string, metodo = 'GET') => new Request(`http://localhost:3100/api/auth/${caminho}`, { method: metodo });

describe('login unificado · /api/auth/session fechado', () => {
  it('o motivo: o next-auth, em session, regrava o cookie da administração com validade de 7 dias', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3100');
    const { tokenDaAdministracao } = await import('@/lib/rodolfo/sessao');
    const { authOptions } = await import('@/lib/rodolfo/auth');
    const token = await tokenDaAdministracao(conta, { NEXTAUTH_SECRET: SEGREDO });
    const r = await AuthHandler({
      req: {
        method: 'GET', action: 'session', query: {}, body: {},
        cookies: { 'next-auth.session-token': token },
        headers: { host: 'localhost:3100' },
      },
      options: { ...authOptions, secret: SEGREDO },
    });
    const cookie = r.cookies?.find((c) => c.name === 'next-auth.session-token');
    expect(cookie?.options.expires).toBeInstanceOf(Date);
    const dias = ((cookie!.options.expires as Date).getTime() - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(6.9);
  });

  it('GET e POST em /api/auth/session: 404, sem cookie, sem corpo e sem consultar o next-auth', async () => {
    const { GET, POST } = await import('@/app/api/auth/[...nextauth]/route');
    m.handler.mockClear();
    for (const [rota, metodo] of [[GET, 'GET'], [POST, 'POST']] as const) {
      const r = await rota(pedido('session', metodo), contexto('session'));
      expect(r.status).toBe(404);
      expect(r.headers.get('set-cookie')).toBeNull();
      expect(await r.text()).toBe('');
    }
    expect(m.handler).not.toHaveBeenCalled();
  });

  it('as outras rotas do next-auth seguem com ele, com o mesmo pedido e o mesmo contexto', async () => {
    const { GET, POST } = await import('@/app/api/auth/[...nextauth]/route');
    m.handler.mockClear();
    for (const [rota, caminho, metodo] of [[GET, 'csrf', 'GET'], [POST, 'signout', 'POST'], [GET, 'providers', 'GET']] as const) {
      const req = pedido(caminho, metodo);
      const ctx = contexto(caminho);
      const r = await rota(req, ctx);
      expect(r.status).toBe(200);
      expect(m.handler).toHaveBeenLastCalledWith(req, ctx);
    }
    expect(m.handler).toHaveBeenCalledTimes(3);
  });
});
