import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { PrismaClient } from '@prisma/client';
import { doParceiro } from '@/lib/erp/tenant';
import { consumoCatalog } from './leitura-catalog-producao';
import { buscarOrigemCatalogProducao } from './origem-catalog-producao';

// A ordem dos campos vem do contrato estrito. Sem token, segredo ou conteúdo do catálogo.
export function identificarLeituraCatalog(entrada: unknown) {
  const { operacao, origem } = consumoCatalog.parse(entrada);
  return createHash('sha256').update(JSON.stringify([operacao, origem])).digest('hex');
}

/** Somente consome uma decisão prévia. A chamada do leitor jamais cria a própria autorização.
 * O UPDATE condicional é o ponto de exclusão entre processos. O commit precede qualquer saída HTTP.
 * Revogar o módulo ou alterar o vínculo depois do consumo ainda interrompe a leitura nas revalidações. */
export async function consumirLeituraCatalog(entrada: unknown, banco?: PrismaClient) {
  const dados = consumoCatalog.safeParse(entrada);
  if (!dados.success) return null;
  const pedido = dados.data;
  const { alvo, moduloId } = pedido.origem;
  const atual = await buscarOrigemCatalogProducao(alvo, banco);
  if (!isDeepStrictEqual(atual, pedido.origem)) return null;
  const hash = identificarLeituraCatalog(pedido);
  const linhas = await doParceiro(alvo.parceiroId, banco).sql<{ expiraEm: Date }>`
    UPDATE "AutorizacaoLeituraCatalog"
       SET "consumidaEm" = clock_timestamp()
     WHERE "parceiroId" = ${alvo.parceiroId} AND "moduloId" = ${moduloId}
       AND id = ${pedido.autorizacaoId} AND "origemSha256" = ${hash}
       AND "consumidaEm" IS NULL AND "revogadaEm" IS NULL
       AND "criadaEm" <= clock_timestamp() AND "expiraEm" > clock_timestamp()
     RETURNING "expiraEm"`;
  return linhas.length === 1 ? { ...pedido, expiraEm: linhas[0].expiraEm.getTime() } : null;
}
