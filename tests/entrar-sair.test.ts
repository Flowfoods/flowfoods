/**
 * Sair pela porta única quando o banco falha (decisão 549), sem banco de verdade:
 *
 * - os cookies das duas sessões saem sem esperar o banco, e saem mesmo quando ele falha: a próxima pessoa do aparelho não
 *   herda nem o ERP nem a administração;
 * - a falha ao encerrar a sessão do ERP ou ao desligar as notificações do aparelho fica no log só com o tipo do erro, sem
 *   token nem aparelho;
 * - quando as notificações podem não ter sido desligadas, a tela de entrar recebe `?saiu=avisos` (e diz o que fazer);
 * - na entrada de outra pessoa, o cookie da administração anterior sai antes do banco, e a falha sobe para a entrada parar.
 */
import { encode } from 'next-auth/jwt';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { COOKIE_DO_ERP } from '@/lib/erp/sessao-cookie';
import { COOKIE_PUSH } from '@/lib/pwa/aparelho';

const m = vi.hoisted(() => ({
  eventos: [] as string[],
  jar: new Map<string, string>(),
  encerrarSessao: vi.fn(),
  revogarPush: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: m.redirect }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (m.jar.has(name) ? { name, value: m.jar.get(name)! } : undefined),
    getAll: () => [...m.jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, opcoes?: { maxAge?: number }) => {
      m.eventos.push(`cookie ${name}`);
      if (opcoes?.maxAge === 0) m.jar.delete(name);
      else m.jar.set(name, value);
    },
  }),
}));
vi.mock('@/lib/erp/credenciais', () => ({
  definirSenhaPeloLink: vi.fn(),
  encerrarSessao: m.encerrarSessao,
  entrarComRosto: vi.fn(),
  entrarPelaPortaUnica: vi.fn(),
  escolherParceiro: vi.fn(),
  iniciarEntradaComRosto: vi.fn(),
  LimiteDoRosto: class LimiteDoRosto extends Error {},
  validarSessao: vi.fn(),
}));
vi.mock('@/lib/pwa/aparelho', async (original) => ({
  ...(await original<typeof import('@/lib/pwa/aparelho')>()),
  revogarPushDoAparelho: m.revogarPush,
}));

const SEGREDO = 'segredo-sintetico-do-teste-de-sair';
const COOKIE_ADM = 'next-auth.session-token';
const TOKEN_ERP = 'e'.repeat(64);
const APARELHO = 'a'.repeat(64);
let tokenAdm = '';
let log: MockInstance<typeof console.error>;

/** Erro com a cara do Prisma: nome, código e uma mensagem que repete o que foi pedido ao banco. */
function erroDoBanco(codigo: string, ...pedido: string[]): Error {
  const e = new Error(`falha ao gravar ${pedido.join(' ')}`);
  e.name = 'PrismaClientKnownRequestError';
  return Object.assign(e, { code: codigo });
}

async function sair() {
  const { acaoSair } = await import('@/app/entrar/actions');
  return acaoSair();
}

const saiuDoAparelho = () => !m.jar.has(COOKIE_DO_ERP) && !m.jar.has(COOKIE_ADM);

beforeEach(async () => {
  vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3100');
  vi.stubEnv('ERP_WEBAUTHN_ORIGIN', '');
  vi.stubEnv('NEXTAUTH_SECRET', SEGREDO);
  tokenAdm = await encode({
    secret: SEGREDO,
    maxAge: 3600,
    token: { sub: 'adm-sintetico', uid: 'adm-sintetico', email: 'adm@example.test', pwaSid: 'sessao-push-sintetica' },
  });
  m.eventos.length = 0;
  m.jar.clear();
  m.jar.set(COOKIE_DO_ERP, TOKEN_ERP);
  m.jar.set(COOKIE_ADM, tokenAdm);
  m.jar.set(COOKIE_PUSH, APARELHO);
  m.jar.set('ff_tema', 'escuro');
  m.encerrarSessao.mockReset().mockImplementation(async () => {
    m.eventos.push('banco: sessão do ERP');
  });
  m.revogarPush.mockReset().mockImplementation(async () => {
    m.eventos.push('banco: notificações');
  });
  m.redirect.mockReset().mockImplementation((destino: string) => {
    throw new Error(`REDIRECT:${destino}`);
  });
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  log.mockRestore();
});

describe('Sair · as sessões saem do aparelho sem depender do banco (decisão 549)', () => {
  it('banco bem: apaga as duas sessões, encerra a do ERP, desliga as notificações e vai para /entrar?saiu=1', async () => {
    await expect(sair()).rejects.toThrow('REDIRECT:/entrar?saiu=1');
    expect(saiuDoAparelho()).toBe(true);
    // O aparelho continua identificado para as notificações (a próxima entrada também as desliga) e o tema fica.
    expect([...m.jar.keys()].sort()).toEqual([COOKIE_PUSH, 'ff_tema'].sort());
    expect(m.encerrarSessao).toHaveBeenCalledWith(TOKEN_ERP);
    expect(m.revogarPush).toHaveBeenCalledWith(
      APARELHO,
      expect.objectContaining({ id: 'sessao-push-sintetica', usuarioId: 'adm-sintetico' }),
    );
    // Cada cookie sai antes da ida ao banco da própria sessão.
    expect(m.eventos.indexOf(`cookie ${COOKIE_DO_ERP}`)).toBeLessThan(m.eventos.indexOf('banco: sessão do ERP'));
    expect(m.eventos.indexOf(`cookie ${COOKIE_ADM}`)).toBeLessThan(m.eventos.indexOf('banco: notificações'));
    expect(log).not.toHaveBeenCalled();
  });

  it('banco fora ao encerrar a sessão do ERP: as duas saem do aparelho, e o log não leva o token', async () => {
    m.encerrarSessao.mockRejectedValue(erroDoBanco('P1001', TOKEN_ERP));
    await expect(sair()).rejects.toThrow('REDIRECT:/entrar?saiu=1');
    expect(saiuDoAparelho()).toBe(true);
    expect(m.revogarPush).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[sair] sessão do ERP não encerrada no banco:', 'PrismaClientKnownRequestError P1001');
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN_ERP);
  });

  it('banco fora ao desligar as notificações: as duas saem, e a tela de entrar avisa (?saiu=avisos)', async () => {
    m.revogarPush.mockRejectedValue(erroDoBanco('P2021', APARELHO, tokenAdm));
    await expect(sair()).rejects.toThrow('REDIRECT:/entrar?saiu=avisos');
    expect(saiuDoAparelho()).toBe(true);
    expect(m.encerrarSessao).toHaveBeenCalledWith(TOKEN_ERP);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[sair] notificações do aparelho não desligadas:', 'PrismaClientKnownRequestError P2021');
    const registrado = JSON.stringify(log.mock.calls);
    expect(registrado).not.toContain(APARELHO);
    expect(registrado).not.toContain(tokenAdm);
  });

  it('banco fora nas duas idas: o aparelho sai do mesmo jeito e a tela avisa', async () => {
    m.encerrarSessao.mockRejectedValue(erroDoBanco('P1001'));
    m.revogarPush.mockRejectedValue(erroDoBanco('P1001'));
    await expect(sair()).rejects.toThrow('REDIRECT:/entrar?saiu=avisos');
    expect(saiuDoAparelho()).toBe(true);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('o log leva só o tipo do erro: sem mensagem, e sem código fora do formato', async () => {
    m.encerrarSessao.mockRejectedValue(Object.assign(new TypeError(`token ${TOKEN_ERP}`), { code: `${TOKEN_ERP} ` }));
    m.revogarPush.mockRejectedValue(`aparelho ${APARELHO}`);
    await expect(sair()).rejects.toThrow('REDIRECT:/entrar?saiu=avisos');
    expect(log.mock.calls).toEqual([
      ['[sair] sessão do ERP não encerrada no banco:', 'TypeError'],
      ['[sair] notificações do aparelho não desligadas:', 'erro'],
    ]);
  });

  it('sem sessão nenhuma no aparelho: vai para /entrar?saiu=1 sem erro', async () => {
    m.jar.clear();
    await expect(sair()).rejects.toThrow('REDIRECT:/entrar?saiu=1');
    expect(log).not.toHaveBeenCalled();
  });
});

describe('troca de pessoa no aparelho · a administração anterior sai antes do banco', () => {
  it('com o banco fora, o cookie da administração já saiu e a falha sobe (a entrada da outra pessoa para)', async () => {
    m.revogarPush.mockImplementation(async () => {
      m.eventos.push('banco: notificações');
      throw erroDoBanco('P1001');
    });
    const { apagarSessaoAdministrativa } = await import('@/lib/rodolfo/sessao');
    await expect(apagarSessaoAdministrativa()).rejects.toThrow('falha ao gravar');
    expect(m.jar.has(COOKIE_ADM)).toBe(false);
    // Não mexe na sessão do ERP nem na identificação do aparelho.
    expect(m.jar.get(COOKIE_DO_ERP)).toBe(TOKEN_ERP);
    expect(m.jar.get(COOKIE_PUSH)).toBe(APARELHO);
    expect(m.eventos.indexOf(`cookie ${COOKIE_ADM}`)).toBeLessThan(m.eventos.indexOf('banco: notificações'));
  });
});
