import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';

const url = process.env.ERP_DB_TESTE;
const db = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://localhost/sem-banco' } } });

describe.skipIf(!url)('avisos do Barney a partir da movimentação gravada', () => {
  afterAll(() => db.$disconnect());
  it('avisa no primeiro envio, só para a inscrição administrativa ativa, e desfaz a fila com o rollback', async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o Postgres local de teste.');
    const token = randomUUID().replaceAll('-', '');
    const desfazer = new Error('fim da fixture');
    await expect(db.$transaction(async tx => {
      const criar = (area: string, expiraEm: Date) => {
        const id = randomUUID();
        return tx.pwaAssinatura.create({ data: { id, area, expiraEm, usuarioId: id, sessaoId: id,
          parceiroId: area === 'ERP' ? id : null, endpoint: 'https://example.invalid/' + id,
          aparelhoHash: id, auth: 'fixture', p256dh: 'fixture' } });
      };
      const futuro = new Date(Date.now() + 60000);
      const ativa = await criar('BARNEY', futuro);
      const loja = await criar('ERP', futuro);
      const vencida = await criar('BARNEY', new Date(0));
      const cliente = await tx.portalCliente.create({ data: { id: token, slug: token, nome: 'Cliente fictício', token, questionario: 'geral-v1' } });
      const movimento = { where: { id: cliente.id }, data: { finalizadoEm: new Date() } };
      await tx.portalCliente.update(movimento);
      await tx.portalCliente.update(movimento);
      const depois = await criar('BARNEY', futuro);
      await tx.message.create({ data: { direction: 'OUT', kind: 'PWA_FIXTURE', dedupKey: randomUUID() } });
      await tx.message.create({ data: { direction: 'IN', kind: 'PWA_FIXTURE', dedupKey: randomUUID() } });
      const registros = await tx.pwaEntrega.findMany({ where: { assinaturaId: { in: [ativa.id, loja.id, vencida.id, depois.id] } }, select: { tipo: true, assinaturaId: true } });
      expect(registros).toHaveLength(3);
      expect(registros).toEqual(expect.arrayContaining([
        { tipo: 'FORMULARIO', assinaturaId: ativa.id }, { tipo: 'INBOX', assinaturaId: ativa.id }, { tipo: 'INBOX', assinaturaId: depois.id },
      ]));
      throw desfazer;
    })).rejects.toBe(desfazer);
    expect(await db.pwaEntrega.count({ where: { evento: { startsWith: 'FORMULARIO:' + token + ':' } } })).toBe(0);
  });
});
