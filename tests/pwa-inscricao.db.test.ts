import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ativarAssinatura, provaDaConta, type VinculoPush } from '@/lib/pwa/assinaturas';
import { hashDoAparelho, revogarPushDoAparelho } from '@/lib/pwa/aparelho';

const url = process.env.ERP_DB_TESTE;
if (url && !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Use um banco de teste local.');
const db = new PrismaClient({ datasourceUrl: url || 'postgresql://teste:teste@localhost/teste' });
vi.mock('@/lib/pwa/banco', () => ({ bancoPush: () => db }));

describe.skipIf(!url)('inscrição real e revogação concorrente', () => {
  const ids: string[] = [];
  const sessoes: string[] = [];
  const chave = () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomUUID(), auth: randomBytes(16).toString('base64url'),
    p256dh: createECDH('prime256v1').generateKeys().toString('base64url') });
  async function login(): Promise<VinculoPush> {
    const uid = randomUUID(), sid = randomUUID(), credencial = randomUUID();
    ids.push(uid);
    sessoes.push(sid);
    await db.user.create({ data: { id: uid, email: uid + '@example.invalid', senhaHash: credencial } });
    return { area: 'BARNEY', parceiroId: null, usuarioId: uid, sessaoId: sid, expiraEm: new Date(Date.now() + 600000),
      provaAdmin: provaDaConta(uid, sid, credencial)! };
  }
  beforeEach(() => { vi.stubEnv('NEXTAUTH_SECRET', 'segredo-sintetico-da-suite-pwa'); });
  afterEach(async () => {
    await db.pwaAssinatura.deleteMany({ where: { usuarioId: { in: ids } } });
    await db.pwaSessaoEncerrada.deleteMany({ where: { id: { in: sessoes } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    ids.length = 0;
    sessoes.length = 0;
    vi.unstubAllEnvs();
  });
  afterAll(() => db.$disconnect());

  it('preserva inscrição repetida; troca explícita apaga entregas antigas e POST encerrado não toma a nova', async () => {
    const anterior = await login(), novo = await login(), chaves = chave();
    const cookie = randomBytes(32).toString('hex'), hash = hashDoAparelho(cookie)!;
    expect(await ativarAssinatura(anterior, hash, chaves)).toBe(true);
    const a = await db.pwaAssinatura.findUniqueOrThrow({ where: { endpoint: chaves.endpoint } });
    await db.pwaEntrega.create({ data: { assinaturaId: a.id, evento: randomUUID(), tipo: 'FORMULARIO' } });
    expect(await ativarAssinatura(anterior, hash, chaves)).toBe(true);
    expect(await db.pwaAssinatura.findUnique({ where: { id: a.id } })).not.toBeNull();
    await revogarPushDoAparelho(cookie, { id: anterior.sessaoId, usuarioId: anterior.usuarioId, expiraEm: anterior.expiraEm });
    expect(await ativarAssinatura(novo, hash, chaves)).toBe(true);
    expect(await ativarAssinatura(anterior, hash, chaves)).toBe(false);
    const b = await db.pwaAssinatura.findUniqueOrThrow({ where: { endpoint: chaves.endpoint } });
    expect(b.id).not.toBe(a.id);
    expect(b.usuarioId).toBe(novo.usuarioId);
    expect(await db.pwaEntrega.count({ where: { assinaturaId: a.id } })).toBe(0);
  });

  it('primeira ativação concorrente com logout deixa o aparelho desvinculado mesmo sem cookie PWA prévio', async () => {
    const v = await login(), chaves = chave();
    const hash = hashDoAparelho(randomBytes(32).toString('hex'))!;
    await Promise.all([ativarAssinatura(v, hash, chaves),
      revogarPushDoAparelho(undefined, { id: v.sessaoId, usuarioId: v.usuarioId, expiraEm: v.expiraEm })]);
    expect(await db.pwaAssinatura.findUnique({ where: { endpoint: chaves.endpoint } })).toBeNull();
  });
});
