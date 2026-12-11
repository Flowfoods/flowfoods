import { randomBytes, createECDH } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/pwa/assinatura/[area]/route';

const m = vi.hoisted(() => ({ token: vi.fn(), sessao: vi.fn(), ativar: vi.fn(), contar: vi.fn(), apagar: vi.fn(), admin: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: { user: { findFirst: m.admin } } }));
vi.mock('next-auth/jwt', () => ({ getToken: m.token }));
vi.mock('@/lib/erp/sessao', () => ({ sessaoDaRequisicao: m.sessao }));
vi.mock('@/lib/rodolfo/sessao', () => ({ nomeDoCookieAdministrativo: () => 'next-auth.session-token', sessaoAdministrativaSegura: () => true }));
vi.mock('@/lib/pwa/banco', () => ({ bancoPush: () => ({ pwaAssinatura: { updateMany: m.contar, deleteMany: m.apagar } }) }));
vi.mock('@/lib/pwa/assinaturas', async (original) => ({ ...await original<typeof import('@/lib/pwa/assinaturas')>(), ativarAssinatura: m.ativar }));

const origem = 'https://erp.example.test';
const endpoint = 'https://updates.push.services.mozilla.com/exemplo-sintetico';
const assinatura = { endpoint, keys: { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
  auth: randomBytes(16).toString('base64url') } };
const post = (dados: object, headers: Record<string, string> = {}, area = 'erp') => POST(
  new NextRequest(origem + '/api/pwa/assinatura/' + area, { method: 'POST',
    headers: { Origin: origem, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(dados) }),
  { params: Promise.resolve({ area }) });
const get = (area: string) => GET(new NextRequest(origem + '/api/pwa/assinatura/' + area), { params: Promise.resolve({ area }) });

describe('inscrição Web Push vinculada à sessão atual', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('PWA_VAPID_SEED', 'a'.repeat(64));
    vi.stubEnv('NEXTAUTH_URL', origem);
    m.sessao.mockResolvedValue({ usuario: { id: 'u' }, parceiro: { id: 'p' }, alcance: {}, sessaoId: 's', criadaEm: new Date() });
    m.ativar.mockResolvedValue(true);
    m.admin.mockResolvedValue({ senhaHash: 'hash-sintetico' });
    vi.stubEnv('NEXTAUTH_SECRET', 'segredo-sintetico-do-teste');
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('entrega somente a chave pública e requer uma sessão própria da área', async () => {
    expect((await get('barney')).status).toBe(401);
    const r = await get('erp');
    const dados = await r.json();
    expect(Object.keys(dados)).toEqual(['chavePublica']);
    expect(Buffer.from(dados.chavePublica, 'base64url')).toHaveLength(65);
    vi.stubEnv('PWA_VAPID_SEED', '');
    expect((await get('erp')).status).toBe(503);
  });

  it('recusa outra origem, envelope grande e contexto de aba anterior', async () => {
    const dados = { acao: 'ativar', contexto: 'p:u', assinatura };
    expect((await post(dados, { origin: 'https://origem.example.invalid' })).status).toBe(403);
    expect((await post({ ...dados, extra: 'x'.repeat(5000) })).status).toBe(400);
    expect((await post({ ...dados, contexto: 'p:outro' })).status).toBe(409);
    expect(m.ativar).not.toHaveBeenCalled();
  });

  it('grava o escopo lido da sessão, marca a instalação e revoga só o seu vínculo', async () => {
    const r = await post({ acao: 'ativar', contexto: 'p:u', assinatura, parceiroId: 'outro', usuarioId: 'outro' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ativa: true });
    const cookie = r.cookies.get('ff_pwa_aparelho')!;
    expect(cookie.httpOnly).toBe(true);
    expect(m.ativar).toHaveBeenCalledWith(expect.objectContaining({ parceiroId: 'p', usuarioId: 'u', sessaoId: 's', area: 'ERP' }),
      expect.stringMatching(/^[a-f0-9]{64}$/), expect.objectContaining({ endpoint }));
    await post({ acao: 'desativar', contexto: 'p:u', endpoint }, { cookie: cookie.name + '=' + cookie.value });
    expect(m.apagar).toHaveBeenCalledWith({ where: { aparelhoHash: expect.any(String), endpoint, area: 'ERP', usuarioId: 'u', parceiroId: 'p', sessaoId: 's' } });
  });

  it('usa o id imutável e a validade do JWT do Barney, sem aceitar id do cliente', async () => {
    const exp = Math.floor(Date.now() / 1000) + 600;
    m.token.mockResolvedValue({ uid: 'r', exp, pwaSid: 'origem-do-login', jti: 'identificador-renovado' });
    const r = await post({ acao: 'ativar', contexto: 'n1:r', assinatura }, {}, 'barney');
    expect(r.status).toBe(200);
    expect(m.ativar.mock.calls[0][0]).toEqual({ area: 'BARNEY', provaAdmin: expect.any(String), usuarioId: 'r', parceiroId: null, sessaoId: 'origem-do-login', expiraEm: new Date(exp * 1000) });
  });
});
