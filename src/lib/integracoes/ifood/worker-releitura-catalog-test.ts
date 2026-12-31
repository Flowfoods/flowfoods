import { processarUmComandoCozinhaTest } from './worker-comando-cozinha-test';
import { processarGestaoCatalogTeste } from './worker-gestao-catalog-test';
import { processarCicloCatalogo } from './worker-ciclo-catalogo-test';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { appPorId } from '../core/apps';
import { armazemDoBanco } from '../core/armazem-token';
import { integracaoIfoodAtiva } from '../core/cofre';
import { ofertaDaReleitura } from '../core/releitura-oferta-catalog-test';
import { consultarOfertaFichaTest, type DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { registrarObservacaoOfertaFicha } from './oferta-ficha';
import { transporteFetch } from './transporte';
import { processarUmaRodadaJanelaEventsTest } from './worker-janela-events-test';
import { processarUmaImportacaoJanelaTest } from './worker-importacao-janela-test';
import { processarUmaReleituraStatusMerchantTest } from './worker-releitura-status-merchant-test';

type Tarefa = { id: string; ofertaId: string; conexaoId: string; consultaSha256: string; tentativas: number };
type Desfecho = { estado: 'VENDAVEL' | 'INDISPONIVEL' | 'INCONCLUSIVA' | 'FALHA'; motivo: string };
const origemIndisponivel: Desfecho = { estado: 'FALHA', motivo: 'A oferta ou sua origem TEST deixou de estar disponível para esta solicitação.' };

async function adquirir(cliente: ClienteDoParceiro, posse: string) {
  return cliente.transacao(async tx => {
    const [tarefa] = await tx.sql<Tarefa>`SELECT id,"ofertaId","conexaoId","consultaSha256",tentativas
      FROM "ReleituraCatalogTest" WHERE "parceiroId"=${tx.parceiroId}
        AND (estado='PENDENTE' OR (estado='EM_EXECUCAO' AND "expiraEm"<=clock_timestamp()))
      ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!tarefa) return null;
    if (tarefa.tentativas >= 3) {
      await tx.releituraCatalogTest.update({ where: { id: tarefa.id }, data: { estado: 'FALHA',
        motivo: 'O worker foi interrompido e as três tentativas expiraram.', concluidoEm: new Date(), expiraEm: null, posse: null } });
      return null;
    }
    await tx.sql`UPDATE "ReleituraCatalogTest" SET estado='EM_EXECUCAO',tentativas=tentativas+1,posse=${posse}::uuid,
      "expiraEm"=clock_timestamp()+interval '5 minutes' WHERE "parceiroId"=${tx.parceiroId} AND id=${tarefa.id} RETURNING id`;
    return tarefa;
  });
}

async function executar(cliente: ClienteDoParceiro, tarefa: Tarefa, posse: string, d: DependenciasLeituraOferta, banco?: PrismaClient): Promise<Desfecho> {
  const oferta = await cliente.transacao(tx => ofertaDaReleitura(tx, tarefa.ofertaId), { repetivel: true });
  if (!oferta?.atual || oferta.consultaSha256 !== tarefa.consultaSha256 || oferta.conexaoId !== tarefa.conexaoId) return origemIndisponivel;
  const args = ['--parceiro',cliente.parceiroId,'--conexao',oferta.conexaoId,'--app',oferta.appId,
    '--item',oferta.itemId,'--catalogo',oferta.catalogoId];
  const leitura = await consultarOfertaFichaTest(args, d, banco, oferta);
  if (leitura.codigo === 1) return leitura.tecnica
    ? { estado: 'FALHA', motivo: 'A consulta ao iFood falhou no transporte, no acesso ou no serviço. A observação anterior foi preservada.' }
    : { estado: 'INCONCLUSIVA', motivo: 'A consulta oficial não retornou todos os dados esperados para esta oferta.' };
  if (leitura.codigo === 2) return leitura.motivo === 'origem-indisponivel' ? origemIndisponivel :
    { estado: 'FALHA', motivo: 'O worker recusou a leitura ao conferir a configuração e a autorização TEST.' };

  let resultado: Desfecho;
  if (oferta.itemContextoId !== leitura.oferta.itemContextoId) {
    const situacao = leitura.vendavelConfirmada ? 'vendável' : 'fora de venda';
    resultado = { estado: 'INCONCLUSIVA', motivo: `O iFood substituiu o contexto desta oferta. Em Fichas, a oferta atual do mesmo item foi observada como ${situacao}.` };
  } else {
    resultado = leitura.vendavelConfirmada
      ? { estado: 'VENDAVEL', motivo: 'O catálogo e a lista de itens vendáveis confirmaram a oferta no contexto consultado.' }
      : { estado: 'INDISPONIVEL', motivo: 'A leitura foi concluída e a oferta estava indisponível ou ausente da lista de itens vendáveis.' };
  }
  const registro = await registrarObservacaoOfertaFicha(cliente, leitura.origem, leitura.oferta, { confirmar: async tx => {
    // Impede gravação tardia de uma tentativa substituída ou de uma oferta que mudou de origem.
    const [atual] = await tx.sql`SELECT r.id FROM "ReleituraCatalogTest" r JOIN "OfertaCatalogFicha" f
      ON f."parceiroId"=r."parceiroId" AND f.id=r."ofertaId" WHERE r."parceiroId"=${tx.parceiroId} AND r.id=${tarefa.id}
      AND r.estado='EM_EXECUCAO' AND r.posse=${posse}::uuid AND r."expiraEm">clock_timestamp() AND f.atual
      AND f."consultaSha256"=r."consultaSha256" AND f."conexaoId"=r."conexaoId" FOR UPDATE OF r`;
    return Boolean(atual);
  }, concluir: async tx => {
    // O recibo e a oferta são confirmados na mesma transação, inclusive ao criar uma sucessora de contexto.
    await tx.releituraCatalogTest.update({ where: { id: tarefa.id }, data: {
      ...resultado, concluidoEm: new Date(), posse: null, expiraEm: null,
    } });
  } });
  if (registro.situacao === 'origem-indisponivel' || registro.situacao === 'invalida') return origemIndisponivel;
  if (registro.situacao === 'anterior') return { estado: 'INCONCLUSIVA', motivo: 'Uma observação mais recente já estava registrada para a oferta.' };
  return resultado;
}

/** Consome no máximo uma solicitação do parceiro. O cofre fica no serviço da integração. */
export async function processarUmaReleituraCatalogTest(parceiroId: string, d: DependenciasLeituraOferta, banco?: PrismaClient) {
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId, banco);
  const posse = randomUUID();
  const tarefa = await adquirir(cliente, posse);
  if (!tarefa) return;
  let desfecho: Desfecho;
  try {
    desfecho = await executar(cliente, tarefa, posse, d, banco);
  } catch {
    desfecho = { estado: 'FALHA', motivo: 'O worker interrompeu a conferência antes de confirmar o resultado.' };
  }
  // O erro de uma tentativa vencida não sobrescreve a execução de outro worker.
  await cliente.sql`UPDATE "ReleituraCatalogTest" SET estado=${desfecho.estado}::"EstadoReleituraCatalogTest",
    motivo=${desfecho.motivo},"concluidoEm"=clock_timestamp(),posse=NULL,"expiraEm"=NULL
    WHERE "parceiroId"=${parceiroId} AND id=${tarefa.id} AND posse=${posse}::uuid AND "expiraEm">clock_timestamp() RETURNING id`;
}

/** Apenas pedidos explícitos entram na fila. O rodízio percorre os parceiros de homologação. */
export async function executarRotinaCatalogTest(signal: AbortSignal, aoFalhar: () => void) {
  let ultimo = '';
  while (!signal.aborted) {
    try {
      if (process.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva()) {
        const parceiro = await prisma.parceiroFlow.findFirst({ where: { id: { gt: ultimo }, status: 'ATIVO', homologacaoDeIntegracao: true },
          select: { id: true }, orderBy: { id: 'asc' } });
        ultimo = parceiro?.id ?? '';
        if (parceiro && !signal.aborted) {
          const deps = { env: process.env, buscarApp: appPorId, armazem: armazemDoBanco, transporte: transporteFetch };
          await processarUmComandoCozinhaTest(parceiro.id, deps).catch(aoFalhar);
          if (!signal.aborted) await processarUmaReleituraCatalogTest(parceiro.id, deps);
          if (!signal.aborted) await processarUmaReleituraStatusMerchantTest(parceiro.id, deps);
          if (!signal.aborted) await processarUmaRodadaJanelaEventsTest(parceiro.id, deps);
          if (!signal.aborted) await processarUmaImportacaoJanelaTest(parceiro.id, deps);
          if (!signal.aborted && deps.env.IFOOD_CATALOG_TEST_ALVO) await processarGestaoCatalogTeste(parceiro.id, deps);
          if (!signal.aborted && deps.env.IFOOD_CATALOG_TEST_ALVO) await processarCicloCatalogo(parceiro.id, deps);
        }
      }
    } catch { aoFalhar(); }
    await esperar(5_000, undefined, { signal }).catch((erro: unknown) => { if (!signal.aborted) throw erro; });
  }
}
