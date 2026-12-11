import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.ERP_DB_TESTE;
const db = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://localhost/sem-banco' } } });

describe.skipIf(!url)('avisos do Barney a partir da movimentação gravada', () => {
  beforeAll(() => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o Postgres local de teste.');
  });
  afterAll(() => db.$disconnect());
  it('avisa o Barney sobre formulário, acesso novo e mensagem recebida, e desfaz a fila com o rollback', async () => {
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
      const pedido = await tx.pedidoParceiro.create({ data: {
        origem: 'LANDING', status: 'NOVO', nomeGrupo: 'Grupo fictício', responsavel: 'Responsável fictício',
        email: token + '@example.invalid', whatsapp: '5521900000000', lojas: 1, marcas: 1, cidade: 'Rio de Janeiro',
        consentimentoEm: new Date(), consentimentoVersao: 'teste',
      } });
      await tx.pedidoParceiro.update({ where: { id: pedido.id }, data: { status: 'EM_CONVERSA' } });
      await tx.message.create({ data: { direction: 'OUT', kind: 'PWA_FIXTURE', dedupKey: randomUUID() } });
      await tx.message.create({ data: { direction: 'IN', kind: 'PWA_FIXTURE', dedupKey: randomUUID() } });
      const registros = await tx.pwaEntrega.findMany({ where: { assinaturaId: { in: [ativa.id, loja.id, vencida.id, depois.id] } }, select: { tipo: true, assinaturaId: true } });
      expect(registros).toHaveLength(5);
      expect(registros).toEqual(expect.arrayContaining([
        { tipo: 'FORMULARIO', assinaturaId: ativa.id },
        { tipo: 'ACESSO', assinaturaId: ativa.id }, { tipo: 'ACESSO', assinaturaId: depois.id },
        { tipo: 'INBOX', assinaturaId: ativa.id }, { tipo: 'INBOX', assinaturaId: depois.id },
      ]));
      throw desfazer;
    })).rejects.toBe(desfazer);
    expect(await db.pwaEntrega.count({ where: { evento: { startsWith: 'FORMULARIO:' + token + ':' } } })).toBe(0);
  });

  it('distingue uma repetição imediata do reenvio após editar e do reenvio após o intervalo', async () => {
    const clienteId = randomUUID().replaceAll('-', '');
    const assinaturaId = randomUUID();
    const origem = { startsWith: 'FORMULARIO:' + clienteId + ':' };
    const onde = { id: clienteId };
    const contar = () => db.pwaEntrega.count({ where: { assinaturaId, evento: origem } });
    const em = (segundos: number) => new Date(inicio + segundos * 1000);
    const inicio = Date.now() - 10 * 60_000;
    const enviar = (segundos: number) => db.portalCliente.update({ where: onde, data: {
      finalizadoEm: em(segundos), ultimaAtividadeEm: em(segundos),
    } });
    try {
      await db.pwaAssinatura.create({ data: { id: assinaturaId, area: 'BARNEY', usuarioId: assinaturaId,
        sessaoId: assinaturaId, aparelhoHash: assinaturaId, endpoint: 'https://example.invalid/' + assinaturaId,
        p256dh: 'fixture', auth: 'fixture', expiraEm: new Date(Date.now() + 60_000) } });
      await db.portalCliente.create({ data: { id: clienteId, slug: clienteId, nome: 'Cliente fictício',
        token: clienteId, questionario: 'geral-v1' } });
      // Cada requisição é uma transação própria, como no portal.
      await enviar(0);
      expect(await contar()).toBe(1);
      await enviar(1);
      expect(await contar()).toBe(1);
      await db.portalCliente.update({ where: onde, data: { ultimaAtividadeEm: em(30) } });
      await enviar(31);
      expect(await contar()).toBe(2);
      await enviar(332);
      expect(await contar()).toBe(3);
    } finally {
      await db.$transaction([
        db.pwaEntrega.deleteMany({ where: { evento: origem } }),
        db.pwaAssinatura.deleteMany({ where: { id: assinaturaId } }),
        db.portalCliente.deleteMany({ where: onde }),
      ]);
    }
  });
});
