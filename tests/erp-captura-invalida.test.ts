import { describe, expect, it, vi } from 'vitest';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import type { CapturaCatalog } from '@/lib/integracoes/core/inventario-salvo';
import { projetarGradeSalva } from '@/lib/integracoes/core/grade-salva';
import { ErroContratoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';

const inventario = { catalogoId: 'catalogo', grupoId: null, categorias: [] };
const captura: CapturaCatalog = {
  autorizacaoId: 'leitura', origemSha256: 'a'.repeat(64), envelope: undefined,
  dados: inventario, observadoEm: new Date('2027-01-01T10:15:00Z'), lojaId: 'loja',
  marcaId: null, loja: 'Centro', vitrine: 'Cardápio', merchantId: '4122317a-e047-4b75-8514-ee80dc5bbeb8',
};

function contexto() {
  const buscar = vi.fn().mockResolvedValue([]);
  const tx = { parceiroId: 'parceiro', vinculoInventarioCatalog: { findMany: buscar } } as unknown as ClienteDoParceiro;
  const projetar = (envelope: CapturaCatalog['envelope']) =>
    projetarGradeSalva(tx, { ...captura, envelope }, 'modulo', 'vitrine', false);
  return { buscar, projetar };
}

describe('Releitura da captura usada nas telas do Cardápio', () => {
  it('distingue um detalhe ausente de um valor inválido, inclusive nulo ou falso', async () => {
    const { buscar, projetar } = contexto();
    for (const detalhe of [null, false, {}, inventario]) expect(await projetar(detalhe)).toBeNull();
    expect(buscar).not.toHaveBeenCalled();
    expect(await projetar(undefined)).toEqual([]);
    expect(buscar).toHaveBeenCalledOnce();
  });

  it('propaga falhas do banco e dos vínculos, mesmo quando o tipo do erro coincide com o do contrato', async () => {
    const { buscar, projetar } = contexto();
    for (const falha of [new Error('Conexão interrompida'), new ErroContratoCatalog('ESQUEMA', 'Falha fora da projeção')]) {
      buscar.mockRejectedValueOnce(falha);
      await expect(projetar(undefined)).rejects.toBe(falha);
    }
  });
});
