import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { drenarEntregas } from '@/lib/pwa/movimentacoes';

const operacao = { id: 'e1', assinaturaId: 'a1', tipo: 'ESTOQUE', evento: 'ESTOQUE:origem',
  parceiroId: 'parceiro', lojaId: 'loja', area: 'ERP', slug: 'restaurante-teste', tentativas: 1 };

function banco(lote: (typeof operacao)[]) {
  return { $executeRaw: vi.fn(), $queryRaw: vi.fn().mockResolvedValue(lote),
    pwaEntrega: { deleteMany: vi.fn(), updateMany: vi.fn() } };
}

describe('entrega das movimentações do ERP', () => {
  it('envia o mesmo fato nas rotas de cada área, com permissão e loja exigidas no ERP', async () => {
    const db = banco([operacao, { ...operacao, id: 'e2', assinaturaId: 'a2', area: 'BARNEY' }]);
    const enviar = vi.fn().mockResolvedValue('enviado');
    expect(await drenarEntregas(db as unknown as PrismaClient, enviar)).toBe(2);
    expect(enviar).toHaveBeenCalledWith('a1', expect.objectContaining({ url: '/erp/estoque' }),
      expect.objectContaining({ area: 'ERP', permissao: 'estoque.ver', parceiroId: 'parceiro', lojaId: 'loja' }));
    expect(enviar).toHaveBeenCalledWith('a2', expect.objectContaining({ url: '/rodolfo/erp/restaurante-teste/estoque' }), { area: 'BARNEY' });
    expect(db.pwaEntrega.deleteMany).toHaveBeenCalledTimes(2);
  });
  it('não entrega alerta administrativo a perfil de loja, e desiste depois do limite de falhas', async () => {
    const db = banco([{ ...operacao, tipo: 'INBOX' }, { ...operacao, id: 'e2', tentativas: 8 }]);
    const enviar = vi.fn().mockResolvedValue('repetir');
    await drenarEntregas(db as unknown as PrismaClient, enviar);
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(db.pwaEntrega.updateMany).not.toHaveBeenCalled();
    expect(db.pwaEntrega.deleteMany).toHaveBeenCalledTimes(2);
  });
  it('reagenda uma falha temporária usando a posse da tentativa atual', async () => {
    const db = banco([operacao]);
    await drenarEntregas(db as unknown as PrismaClient, vi.fn().mockResolvedValue('repetir'));
    expect(db.pwaEntrega.updateMany).toHaveBeenCalledWith({ where: { id: operacao.id, tentativas: 1 }, data: { proximaEm: expect.any(Date) } });
    expect(db.pwaEntrega.deleteMany).not.toHaveBeenCalled();
  });
});
