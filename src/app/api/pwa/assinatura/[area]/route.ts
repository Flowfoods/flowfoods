import { randomBytes } from 'node:crypto';
import { getToken } from 'next-auth/jwt';
import { type NextRequest, NextResponse } from 'next/server';
import { bancoPush } from '@/lib/pwa/banco';
import { VALIDADE_DA_SESSAO_MS } from '@/lib/erp/acesso';
import { sessaoDaRequisicao } from '@/lib/erp/sessao';
import { nomeDoCookieAdministrativo, sessaoAdministrativaSegura } from '@/lib/rodolfo/sessao';
import { prisma } from '@/lib/db';
import { COOKIE_PUSH, hashDoAparelho } from '@/lib/pwa/aparelho';
import { ativarAssinatura, chavesVapid, donoDoVinculo, endpointDePush, lerAssinatura, provaDaConta, type VinculoPush } from '@/lib/pwa/assinaturas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Parametros = { params: Promise<{ area: string }> };

function json(dados: object, status = 200) {
  return NextResponse.json(dados, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function vinculoDaRequisicao(req: NextRequest, area: string): Promise<VinculoPush | null> {
  if (area === 'erp') {
    const s = await sessaoDaRequisicao();
    if (!s?.parceiro || !s.alcance) return null;
    return { area: 'ERP', usuarioId: s.usuario.id, parceiroId: s.parceiro.id, sessaoId: s.sessaoId,
      expiraEm: new Date(s.criadaEm.getTime() + VALIDADE_DA_SESSAO_MS) };
  }
  if (area !== 'barney' || req.headers.has('authorization')) return null;
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET,
    cookieName: nomeDoCookieAdministrativo(), secureCookie: sessaoAdministrativaSegura() });
  const sid = token?.pwaSid ?? token?.jti;
  if (typeof token?.uid !== 'string' || typeof sid !== 'string' || typeof token.exp !== 'number' || token.exp * 1000 <= Date.now()) return null;
  const admin = await prisma.user.findFirst({ where: { id: token.uid, role: 'ADMIN' }, select: { senhaHash: true } });
  const provaAdmin = provaDaConta(token.uid, sid, admin?.senhaHash);
  if (!provaAdmin) return null;
  return { area: 'BARNEY', provaAdmin, usuarioId: token.uid, parceiroId: null, sessaoId: sid, expiraEm: new Date(token.exp * 1000) };
}

export async function GET(req: NextRequest, { params }: Parametros) {
  const v = await vinculoDaRequisicao(req, (await params).area);
  if (!v) return json({ erro: 'Entre novamente no ERP.' }, 401);
  const chaves = chavesVapid();
  return chaves ? json({ chavePublica: chaves.publicKey }) : json({ erro: 'Avisos indisponíveis no momento.' }, 503);
}

/** Envelope pequeno. Limita também pedidos sem Content-Length. */
async function lerPedido(req: NextRequest): Promise<Record<string, unknown> | null> {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const partes: Buffer[] = [];
  let tamanho = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      tamanho += value.length;
      if (tamanho > 4096) { await reader.cancel(); return null; }
      partes.push(Buffer.from(value));
    }
    const pedido = JSON.parse(Buffer.concat(partes).toString('utf8'));
    return pedido && typeof pedido === 'object' && !Array.isArray(pedido) ? pedido : null;
  } catch { return null; }
}

export async function POST(req: NextRequest, { params }: Parametros) {
  const origem = new URL(process.env.NEXTAUTH_URL || req.url).origin;
  if (req.headers.get('origin') !== origem) return json({ erro: 'Origem diferente da aplicação.' }, 403);
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return json({ erro: 'Use JSON.' }, 415);
  const v = await vinculoDaRequisicao(req, (await params).area);
  if (!v) return json({ erro: 'Entre novamente no ERP.' }, 401);
  const pedido = await lerPedido(req);
  if (!pedido) return json({ erro: 'Pedido de notificação inválido.' }, 400);
  const contexto = v.area === 'BARNEY' ? 'n1:' + v.usuarioId : v.parceiroId + ':' + v.usuarioId;
  if (pedido.contexto !== contexto) return json({ erro: 'O acesso mudou. Atualize a página.' }, 409);
  const cookie = req.cookies.get(COOKIE_PUSH)?.value;
  const aparelhoHash = hashDoAparelho(cookie);
  if (pedido.acao === 'ativar') {
    if (!chavesVapid()) return json({ erro: 'Avisos indisponíveis no momento.' }, 503);
    const recebido = lerAssinatura(pedido.assinatura);
    if (!recebido) return json({ erro: 'Inscrição de push inválida ou provedor incompatível.' }, 400);
    const codigo = aparelhoHash ? cookie! : randomBytes(32).toString('hex');
    const ok = await ativarAssinatura(v, hashDoAparelho(codigo)!, recebido);
    if (!ok) return json({ erro: 'Atualize a inscrição deste aparelho.' }, 409);
    const resposta = json({ ativa: true });
    resposta.cookies.set(COOKIE_PUSH, codigo, { path: '/', httpOnly: true, secure: origem.startsWith('https:'),
      sameSite: 'lax', maxAge: 365 * 86400 });
    return resposta;
  }
  if ((pedido.acao !== 'consultar' && pedido.acao !== 'desativar') || !endpointDePush(pedido.endpoint)) {
    return json({ erro: 'Pedido de notificação inválido.' }, 400);
  }
  if (!aparelhoHash) return json({ ativa: false });
  const where = { endpoint: pedido.endpoint, aparelhoHash, ...donoDoVinculo(v) };
  if (pedido.acao === 'desativar') {
    await bancoPush().pwaAssinatura.deleteMany({ where });
    return json({ ativa: false });
  }
  const ativa = await bancoPush().pwaAssinatura.updateMany({ where: { ...where, provaAdmin: v.provaAdmin ?? null, expiraEm: { gt: new Date() } }, data: { expiraEm: v.expiraEm } });
  return json({ ativa: ativa.count > 0 });
}
