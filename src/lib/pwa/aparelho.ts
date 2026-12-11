import { createHash } from 'node:crypto';
import type { JWT } from 'next-auth/jwt';
import { bancoPush } from '@/lib/pwa/banco';

export const COOKIE_PUSH = 'ff_pwa_aparelho';

export function hashDoAparelho(cookie: string | undefined) {
  return cookie && /^[a-f0-9]{64}$/.test(cookie)
    ? createHash('sha256').update(cookie).digest('hex') : null;
}

export function sessaoDoTokenPush(token: JWT | null | undefined) {
  const id = token?.pwaSid ?? token?.jti;
  if (typeof id !== 'string' || typeof token?.uid !== 'string' || typeof token.exp !== 'number'
    || token.exp * 1000 <= Date.now()) return null;
  return { id, usuarioId: token.uid, expiraEm: new Date(token.exp * 1000) };
}

export async function revogarPushDoAparelho(cookie?: string, sessaoAdmin?: ReturnType<typeof sessaoDoTokenPush>) {
  const aparelhoHash = hashDoAparelho(cookie);
  if (!aparelhoHash && !sessaoAdmin) return;
  await bancoPush().$transaction(async (tx) => {
    if (aparelhoHash) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pwa-aparelho:' + aparelhoHash}, 0))::text`;
    }
    if (sessaoAdmin) {
      // O JWT continuaria criptograficamente válido. Impede um primeiro POST atrasado, mesmo quando
      // a instalação ainda não tinha cookie. A retenção cobre o prazo máximo de um JWT renovado em paralelo.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pwa-sessao:' + sessaoAdmin.id}, 0))::text`;
      const expiraEm = new Date(Math.max(sessaoAdmin.expiraEm.getTime(), Date.now() + 7 * 86400_000));
      await tx.pwaSessaoEncerrada.upsert({ where: { id: sessaoAdmin.id }, create: { id: sessaoAdmin.id, expiraEm }, update: { expiraEm } });
      await tx.pwaAssinatura.deleteMany({ where: { area: 'BARNEY', sessaoId: sessaoAdmin.id } });
    }
    if (aparelhoHash) await tx.pwaAssinatura.deleteMany({ where: { aparelhoHash } });
  });
}
