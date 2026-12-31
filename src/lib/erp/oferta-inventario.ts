import { createHash } from 'node:crypto';
import type { CapturaCatalog } from '@/lib/integracoes/core/inventario-salvo';

const hash = (dados: unknown) => createHash('sha256').update(JSON.stringify(dados)).digest('hex');

// Uma nova captura pode reordenar itens e manter a associação. Troca de origem,
// produto, contexto, categoria ou descrição exige nova confirmação. Pausa não troca a receita.
export function ofertaDoInventario(salvo: Pick<CapturaCatalog, 'dados' | 'origemSha256'>, chave: string) {
  const [i, j] = chave.split('-').map(Number);
  const { catalogoId, grupoId, categorias } = salvo.dados;
  const categoria = categorias[i];
  const item = categoria?.itens[j];
  if (!item) return null;
  const assinatura = hash([salvo.origemSha256, catalogoId, grupoId, categoria.id, categoria.nome, item.id,
    item.produtoId, item.itemContextoId, item.nome, item.nomeProduto, item.codigoExterno, item.pendencia]);
  return { itemId: item.id, assinatura, bloqueada: !!item.pendencia || !item.produtoId };
}
