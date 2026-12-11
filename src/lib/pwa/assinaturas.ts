import { createECDH, createHash, createHmac, ECDH } from 'node:crypto';
import { travarVinculoDaAssinatura } from '@/lib/erp/credenciais';
import { bancoPush } from '@/lib/pwa/banco';

export type VinculoPush = {
  area: 'BARNEY' | 'ERP';
  usuarioId: string;
  sessaoId: string;
  provaAdmin?: string;
  parceiroId: string | null;
  expiraEm: Date;
};

export type ChavesDoAparelho = { endpoint: string; p256dh: string; auth: string };

/** Revogar a credencial administrativa ou a chave da sessão encerra o vínculo já autorizado. */
export function provaDaConta(usuarioId: string, sessaoId: string, credencial: string | null | undefined) {
  const segredo = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET;
  if (!credencial || !segredo) return null;
  return createHmac('sha256', segredo).update(JSON.stringify(['pwa-admin', usuarioId, sessaoId, credencial])).digest('hex');
}

export function chavesVapid(semente = process.env.PWA_VAPID_SEED) {
  if (!semente || !/^[a-f0-9]{64}$/i.test(semente)) return null;
  const par = createECDH('prime256v1');
  let chave = Buffer.from(semente, 'hex');
  // A semente persistente vem de /dev/urandom. Escalares fora da curva são rederivados.
  for (;;) {
    try {
      par.setPrivateKey(chave);
      break;
    } catch {
      chave = Buffer.from(createHash('sha256').update(chave).digest());
    }
  }
  return { publicKey: par.getPublicKey().toString('base64url'), privateKey: chave.toString('base64url') };
}

export function endpointDePush(valor: unknown): valor is string {
  if (typeof valor !== 'string' || valor.length > 2048) return false;
  let url: URL;
  try { url = new URL(valor); } catch { return false; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || url.pathname === '/') return false;
  const host = url.hostname;
  return host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com'
    || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
}

function chaveDoNavegador(valor: unknown, bytes: number): valor is string {
  if (typeof valor !== 'string' || valor.length > 90 || !/^[A-Za-z0-9_-]+$/.test(valor)) return false;
  const buf = Buffer.from(valor, 'base64url');
  return buf.length === bytes && buf.toString('base64url') === valor;
}

export function lerAssinatura(obj: unknown): ChavesDoAparelho | null {
  if (!obj || typeof obj !== 'object' || !('endpoint' in obj) || !endpointDePush(obj.endpoint)
    || !('keys' in obj) || !obj.keys || typeof obj.keys !== 'object') return null;
  const keys = obj.keys;
  if (!('auth' in keys) || !chaveDoNavegador(keys.auth, 16)
    || !('p256dh' in keys) || !chaveDoNavegador(keys.p256dh, 65)) return null;
  const original = Buffer.from(keys.p256dh, 'base64url');
  if (original[0] !== 4) return null;
  try { ECDH.convertKey(original, 'prime256v1'); } catch { return null; }
  return { endpoint: obj.endpoint, auth: keys.auth, p256dh: keys.p256dh };
}

export function donoDoVinculo(v: VinculoPush) {
  return { area: v.area, usuarioId: v.usuarioId, parceiroId: v.parceiroId, sessaoId: v.sessaoId };
}

export async function ativarAssinatura(v: VinculoPush, aparelhoHash: string, chaves: ChavesDoAparelho) {
  return bancoPush().$transaction(async (tx) => {
    // Mesma ordem de travas para cadastros concorrentes neste aparelho ou endpoint.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pwa-aparelho:' + aparelhoHash}, 0))::text`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pwa-endpoint:' + chaves.endpoint}, 0))::text`;
    if (v.area === 'ERP') {
      if (!v.parceiroId || !await travarVinculoDaAssinatura(tx, v.sessaoId, v.usuarioId, v.parceiroId)) return false;
    } else {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pwa-sessao:' + v.sessaoId}, 0))::text`;
      if (await tx.pwaSessaoEncerrada.findUnique({ where: { id: v.sessaoId } })) return false;
      const admin = await tx.user.findFirst({ where: { id: v.usuarioId, role: 'ADMIN' }, select: { senhaHash: true } });
      const prova = provaDaConta(v.usuarioId, v.sessaoId, admin?.senhaHash);
      if (!prova || prova !== v.provaAdmin || v.expiraEm <= new Date()) return false;
    }
    const anterior = await tx.pwaAssinatura.findUnique({ where: { endpoint: chaves.endpoint } });
    // Um endpoint já ligado a outra instalação só pode ser assumido por quem tem as chaves dela.
    if (anterior && anterior.aparelhoHash !== aparelhoHash
      && (anterior.auth !== chaves.auth || anterior.p256dh !== chaves.p256dh)) return false;
    const mesma = anterior && anterior.expiraEm > new Date() && anterior.provaAdmin === (v.provaAdmin ?? null)
      && anterior.aparelhoHash === aparelhoHash && anterior.area === v.area
      && anterior.sessaoId === v.sessaoId && anterior.usuarioId === v.usuarioId && anterior.parceiroId === v.parceiroId;
    if (mesma) {
      await tx.pwaAssinatura.update({ where: { id: anterior.id }, data: { ...chaves, expiraEm: v.expiraEm } });
    } else {
      // A fila pertence ao id antigo. A nova sessão começa sem entregas do usuário anterior.
      await tx.pwaAssinatura.deleteMany({ where: { OR: [{ aparelhoHash }, { endpoint: chaves.endpoint }] } });
      await tx.pwaAssinatura.create({ data: { ...v, ...chaves, aparelhoHash } });
    }
    return true;
  });
}
