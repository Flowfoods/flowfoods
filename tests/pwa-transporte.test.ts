import { createECDH, randomBytes } from 'node:crypto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { chavesVapid, endpointDePush, lerAssinatura, provaDaConta } from '@/lib/pwa/assinaturas';
import { enviarPush } from '@/lib/pwa/envio';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';

const m = vi.hoisted(() => ({
  buscar: vi.fn(), travar: vi.fn(), apagar: vi.fn(), conta: vi.fn(), sessao: vi.fn(), liberado: vi.fn(), rede: vi.fn(),
}));
vi.mock('@/lib/pwa/banco', () => ({ bancoPush: () => ({
  pwaAssinatura: { findUnique: m.buscar, deleteMany: m.apagar },
  $transaction: (fn: (tx: { $queryRaw: typeof m.travar }) => unknown) => fn({ $queryRaw: m.travar }),
}) }));
vi.mock('@/lib/db', () => ({ prisma: { user: { findFirst: m.conta } } }));
vi.mock('@/lib/erp/credenciais', () => ({ validarSessaoDaAssinatura: m.sessao }));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: m.liberado }));
vi.mock('@/lib/erp/tenant', () => ({ doParceiro: () => ({}) }));

const par = createECDH('prime256v1');
const p256dh = par.generateKeys().toString('base64url');
const auth = randomBytes(16).toString('base64url');
const endpoint = 'https://fcm.googleapis.com/fcm/send/aparelho-ficticio';
const assinatura = { id: 'a', usuarioId: 'u', area: 'ERP', sessaoId: 's', parceiroId: 'p', expiraEm: new Date('2099-01-01'), endpoint, auth, p256dh };
const publico = { area: 'ERP' as const, parceiroId: 'p', lojaId: 'l', permissao: 'kds.ver' as const, modulo: 'pedidos-na-cozinha' as const };
const aviso = { title: 'ERP', body: 'Há uma atualização.', url: '/erp' };

describe('transporte web push', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', m.rede);
    vi.stubEnv('PWA_VAPID_SEED', 'b'.repeat(64));
    m.buscar.mockResolvedValue(assinatura);
    m.travar.mockResolvedValue([{ id: "a" }]);
    m.sessao.mockResolvedValue({ usuario: { id: 'u' }, parceiro: { id: 'p' }, alcance: ALCANCE_FLOWFOODS });
    m.liberado.mockResolvedValue(true);
    m.rede.mockResolvedValue(new Response(null, { status: 201 }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('aceita apenas destinos HTTPS dos provedores e chaves válidas para cifragem', () => {
    for (const url of [endpoint, 'https://web.push.apple.com/token', 'https://updates.push.services.mozilla.com/token', 'https://a.notify.windows.com/token']) expect(endpointDePush(url)).toBe(true);
    for (const url of ['http://fcm.googleapis.com/t', 'https://fcm.googleapis.com:8080/t', 'https://google.example.invalid/t',
      'https://fcm.googleapis.com.evil.invalid/t', 'https://alguem@fcm.googleapis.com/t', 'https://127.0.0.1/t']) expect(endpointDePush(url)).toBe(false);
    expect(lerAssinatura({ endpoint, keys: { auth, p256dh } })).toEqual({ endpoint, auth, p256dh });
    expect(lerAssinatura({ endpoint, keys: { auth, p256dh: Buffer.alloc(65, 4).toString('base64url') } })).toBeNull();
    expect(lerAssinatura({ endpoint, keys: { auth: 'curto', p256dh } })).toBeNull();
    expect(chavesVapid('x')).toBeNull();
    expect(chavesVapid('b'.repeat(64))).toEqual(chavesVapid());
  });

  it('assina e cifra antes da entrega sem seguir redirecionamento', async () => {
    expect(await enviarPush('a', aviso, publico)).toBe('enviado');
    const [url, opcoes] = m.rede.mock.calls[0];
    expect(url).toBe(endpoint);
    expect(opcoes).toMatchObject({ method: 'POST', redirect: 'manual' });
    expect(opcoes.headers.Authorization).toMatch(/^vapid /);
    expect(opcoes.headers['Content-Encoding']).toBe('aes128gcm');
    expect(Buffer.from(opcoes.body).includes(Buffer.from(aviso.body))).toBe(false);
  });

  it('recusa parceiro, loja, permissão, módulo ou sessão trocados antes de procurar o provedor', async () => {
    expect(await enviarPush('a', aviso, { ...publico, parceiroId: 'outro' })).toBe('recusado');
    m.liberado.mockResolvedValue(false);
    expect(await enviarPush('a', aviso, publico)).toBe('recusado');
    m.sessao.mockResolvedValue({ usuario: { id: 'u' }, parceiro: { id: 'p' }, alcance: { ...ALCANCE_FLOWFOODS, lojas: ['outra'] } });
    expect(await enviarPush('a', aviso, publico)).toBe('recusado');
    m.sessao.mockResolvedValue(null);
    expect(await enviarPush('a', aviso, publico)).toBe('expirado');
    expect(m.apagar).toHaveBeenCalledWith({ where: { id: 'a' } });
    expect(m.rede).not.toHaveBeenCalled();
  });


  it('revoga o vínculo administrativo quando a chave da sessão ou a credencial muda', async () => {
    vi.stubEnv('NEXTAUTH_SECRET', 'chave-da-fixture');
    const provaAdmin = provaDaConta('u', 's', 'hash-anterior');
    m.buscar.mockResolvedValue({ ...assinatura, area: 'BARNEY', parceiroId: null, provaAdmin });
    m.conta.mockResolvedValue({ senhaHash: 'hash-anterior' });
    expect(await enviarPush('a', aviso, { area: 'BARNEY' })).toBe('enviado');
    m.conta.mockResolvedValue({ senhaHash: 'hash-alterado' });
    expect(await enviarPush('a', aviso, { area: 'BARNEY' })).toBe('expirado');
    m.conta.mockResolvedValue({ senhaHash: 'hash-anterior' });
    vi.stubEnv('NEXTAUTH_SECRET', 'outra-chave');
    expect(await enviarPush('a', aviso, { area: 'BARNEY' })).toBe('expirado');
    expect(m.rede).toHaveBeenCalledTimes(1);
  });

  it('descarta a entrega se a instalação mudou enquanto as permissões eram verificadas', async () => {
    m.travar.mockResolvedValue([]);
    expect(await enviarPush('a', aviso, publico)).toBe('expirado');
    expect(m.rede).not.toHaveBeenCalled();
  });

  it.each([[410, 'expirado'], [404, 'expirado'], [429, 'repetir'], [503, 'repetir'], [307, 'recusado']])('trata HTTP %i sem exibir endpoint no erro', async (status, resultado) => {
    m.rede.mockResolvedValue(new Response(null, { status: Number(status) }));
    expect(await enviarPush('a', aviso, publico)).toBe(resultado);
    expect(m.apagar).toHaveBeenCalledTimes(resultado === 'expirado' ? 1 : 0);
  });
});
