import { generateRequestDetails } from 'web-push';
import { prisma } from '@/lib/db';
import { bancoPush } from './banco';
import { validarSessaoDaAssinatura } from '@/lib/erp/credenciais';
import { moduloLiberado, type ModuloComLiberacao } from '@/lib/erp/liberacao';
import { pode, type Permissao } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { chavesVapid, lerAssinatura, provaDaConta } from './assinaturas';

export type PublicoPush = { area: 'BARNEY' } | {
  area: 'ERP'; parceiroId: string; lojaId: string; permissao: Permissao; modulo?: ModuloComLiberacao;
};
export type AvisoPush = { title: string; body: string; url: string; tag?: string };
export type ResultadoPush = 'enviado' | 'expirado' | 'recusado' | 'repetir';

export async function enviarPush(id: string, aviso: AvisoPush, publico: PublicoPush): Promise<ResultadoPush> {
  const a = await bancoPush().pwaAssinatura.findUnique({ where: { id } });
  if (!a) return 'expirado';
  const expirar = async (): Promise<ResultadoPush> => {
    await bancoPush().pwaAssinatura.deleteMany({ where: { id } });
    return 'expirado';
  };
  if (a.expiraEm <= new Date()) return expirar();
  if (a.area !== publico.area) return 'recusado';
  if (publico.area === 'ERP') {
    const s = await validarSessaoDaAssinatura(a.sessaoId);
    if (!s?.parceiro || !s.alcance || s.usuario.id !== a.usuarioId || s.parceiro.id !== a.parceiroId) return expirar();
    if (a.parceiroId !== publico.parceiroId || !publico.lojaId || !pode(s.alcance, publico.permissao, { lojaId: publico.lojaId })) return 'recusado';
    if (publico.modulo && !(await moduloLiberado(doParceiro(s.parceiro.id), publico.modulo))) return 'recusado';
  } else {
    const admin = await prisma.user.findFirst({ where: { id: a.usuarioId, role: 'ADMIN' }, select: { senhaHash: true } });
    const prova = provaDaConta(a.usuarioId, a.sessaoId, admin?.senhaHash);
    if (!prova || prova !== a.provaAdmin) return expirar();
  }

  const dados = { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } };
  if (!lerAssinatura(dados)) return expirar();
  const chaves = chavesVapid();
  if (!chaves) return 'repetir';
  const pedido = generateRequestDetails(dados, JSON.stringify(aviso), {
    TTL: 0, urgency: 'normal', vapidDetails: { subject: 'https://consultoriaflowfoods.com.br', ...chaves },
  });
  // Logout ou troca de dono apaga esta linha. Se a troca já terminou, abandona o aviso.
  // Enquanto o provedor recebe o envelope, o bloqueio permite outros envios, mas serializa a revogação.
  let status: number | null;
  try {
    status = await bancoPush().$transaction(async (tx) => {
      const presente = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "PwaAssinatura"
        WHERE id = ${id} AND "expiraEm" > CURRENT_TIMESTAMP FOR KEY SHARE`;
      if (!presente.length) return null;
      const resposta = await fetch(a.endpoint, { method: 'POST', headers: pedido.headers,
        body: Uint8Array.from(pedido.body!), redirect: 'manual', signal: AbortSignal.timeout(7000), cache: 'no-store' });
      await resposta.body?.cancel();
      return resposta.status;
    }, { timeout: 12000 });
  } catch { return 'repetir'; }
  if (status === null || status === 404 || status === 410) return expirar();
  if (status >= 200 && status < 300) return 'enviado';
  if (status === 408 || status === 429 || status >= 500) return 'repetir';
  return 'recusado';
}
