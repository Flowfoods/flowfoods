import { createHash } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { PrismaClient } from '@prisma/client';
import { bancoPush } from './banco';
import { enviarPush } from './envio';

const ADMINISTRATIVAS = {
  FORMULARIO: ['Formulário de cliente enviado', '/rodolfo/portal'],
  ACESSO: ['Nova solicitação de acesso', '/rodolfo/onboarding'],
  INBOX: ['Nova mensagem recebida', '/rodolfo/inbox'],
} as const;

const OPERACIONAIS = {
  VENDA: { titulo: 'Atualização nos pedidos de venda', rota: '/pedidos-na-cozinha', permissao: 'kds.ver', modulo: 'pedidos-na-cozinha' },
  PEDIDO_COMPRA: { titulo: 'Pedido de compra registrado', rota: '/compras/pedidos', permissao: 'compras.ver' },
  COMPRAS: { titulo: 'Movimentação em compras', rota: '/compras', permissao: 'compras.ver' },
  ESTOQUE: { titulo: 'Movimentação no estoque', rota: '/estoque', permissao: 'estoque.ver' },
} as const;

type Entrega = {
  id: string; assinaturaId: string; tipo: string; evento: string; parceiroId: string | null;
  lojaId: string | null; area: string; slug: string | null; tentativas: number;
};

function montarEnvio(e: Entrega) {
  const body = 'Abra o FlowFoods ERP para consultar.';
  // A mesma tentativa repetida substitui o aviso anterior naquele aparelho.
  const tag = createHash('sha256').update(e.evento).digest('hex').slice(0, 32);
  if (Object.hasOwn(ADMINISTRATIVAS, e.tipo) && e.area === 'BARNEY') {
    const [title, url] = ADMINISTRATIVAS[e.tipo as keyof typeof ADMINISTRATIVAS];
    return { aviso: { title, url, body, tag }, publico: { area: 'BARNEY' as const } };
  }
  if (!Object.hasOwn(OPERACIONAIS, e.tipo) || !e.parceiroId || !e.lojaId || !e.slug) return null;
  const op = OPERACIONAIS[e.tipo as keyof typeof OPERACIONAIS];
  const base = e.area === 'BARNEY' ? '/rodolfo/erp/' + encodeURIComponent(e.slug) : '/erp';
  const aviso = { title: op.titulo, url: base + op.rota, body, tag };
  if (e.area === 'BARNEY') return { aviso, publico: { area: 'BARNEY' as const } };
  if (e.area !== 'ERP') return null;
  return { aviso, publico: { area: 'ERP' as const, parceiroId: e.parceiroId, lojaId: e.lojaId,
    permissao: op.permissao, modulo: 'modulo' in op ? op.modulo : undefined } };
}

export async function drenarEntregas(db: PrismaClient = bancoPush(), enviar = enviarPush): Promise<number> {
  // A posse expira se o worker cair. Condicionar a escrita ao número da tentativa evita
  // que um worker atrasado apague ou reagende a entrega já assumida por outro.
  const lote = await db.$queryRaw<Entrega[]>`
    WITH selecionadas AS (
      SELECT id FROM "PwaEntrega" WHERE "proximaEm" <= CURRENT_TIMESTAMP AND "criadoEm" >= CURRENT_TIMESTAMP - INTERVAL '1 day'
      ORDER BY "proximaEm",id LIMIT 8 FOR UPDATE SKIP LOCKED
    ), reservadas AS (
      UPDATE "PwaEntrega" e SET tentativas=e.tentativas+1, "proximaEm"=CURRENT_TIMESTAMP + INTERVAL '2 minutes'
      FROM selecionadas s WHERE e.id=s.id RETURNING e.*
    )
    SELECT e.*, a.area, p.slug FROM reservadas e
    JOIN "PwaAssinatura" a ON a.id=e."assinaturaId" LEFT JOIN "ParceiroFlow" p ON p.id=e."parceiroId"`;
  await Promise.all(lote.map(async e => {
    const envio = montarEnvio(e);
    const resultado = envio
      ? await enviar(e.assinaturaId, envio.aviso, envio.publico).catch(() => 'repetir' as const)
      : 'recusado';
    const where = { id: e.id, tentativas: e.tentativas };
    if (resultado === 'repetir' && e.tentativas < 8) {
      const segundos = Math.min(3600, 30 * 2 ** (e.tentativas - 1));
      await db.pwaEntrega.updateMany({ where, data: { proximaEm: new Date(Date.now() + segundos * 1000) } });
    } else {
      await db.pwaEntrega.deleteMany({ where });
    }
  }));
  return lote.length;
}

export async function executarRotinaPush(signal: AbortSignal) {
  let proximaLimpeza = 0;
  while (!signal.aborted) {
    let pausa = 15000;
    try {
      if (Date.now() >= proximaLimpeza) {
        const db = bancoPush();
        await db.$transaction([
          db.$executeRaw`DELETE FROM "PwaAssinatura" WHERE "expiraEm" <= CURRENT_TIMESTAMP`,
          db.$executeRaw`DELETE FROM "PwaSessaoEncerrada" WHERE "expiraEm" <= CURRENT_TIMESTAMP`,
          db.$executeRaw`DELETE FROM "PwaEntrega" WHERE "criadoEm" < CURRENT_TIMESTAMP - INTERVAL '1 day'`,
        ]);
        proximaLimpeza = Date.now() + 60 * 60 * 1000;
      }
      if (await drenarEntregas() === 8) pausa = 100;
    } catch {
      console.warn('Falha ao processar a fila de notificações do ERP.');
    }
    await esperar(pausa, undefined, { signal }).catch(() => {});
  }
}
