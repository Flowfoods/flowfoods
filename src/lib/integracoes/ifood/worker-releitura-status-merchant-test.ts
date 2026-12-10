import { randomUUID } from 'node:crypto';
import type { PrismaClient, ReleituraStatusMerchantTest } from '@prisma/client';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { integracaoIfoodAtiva } from '../core/cofre';
import { ofertaDaReleitura } from '../core/releitura-oferta-catalog-test';
import type { DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { consultarStatusMerchantTest } from './consultar-status-merchant-test';
import { mesmaOrigemOferta } from './oferta-ficha';
import type { Transporte } from './transporte';

type Tarefa = Pick<ReleituraStatusMerchantTest, 'id' | 'ofertaId' | 'lojaId' | 'marcaId' | 'appId' | 'conexaoId' | 'merchantId' | 'tentativas'>;
type Desfecho = Awaited<ReturnType<typeof consultarStatusMerchantTest>>;
const origemIndisponivel: Desfecho = { estado: 'FALHA', httpStatus: null, motivo: 'A origem Merchant TEST deixou de estar elegível para a consulta.' };

async function adquirir(cliente: ClienteDoParceiro, posse: string) {
  return cliente.transacao(async tx => {
    const [tarefa] = await tx.sql<Tarefa>`SELECT id,"ofertaId","lojaId","marcaId","appId","conexaoId","merchantId",tentativas
      FROM "ReleituraStatusMerchantTest" WHERE "parceiroId"=${tx.parceiroId}
        AND (estado='PENDENTE' OR (estado='EM_EXECUCAO' AND "expiraEm"<=clock_timestamp()))
      ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!tarefa) return null;
    if (tarefa.tentativas >= 3) {
      await tx.releituraStatusMerchantTest.update({ where: { id: tarefa.id }, data: { estado: 'FALHA',
        motivo: 'O worker foi interrompido e as três tentativas expiraram.', concluidoEm: new Date(), posse: null, expiraEm: null } });
      return null;
    }
    await tx.sql`UPDATE "ReleituraStatusMerchantTest" SET estado='EM_EXECUCAO',tentativas=tentativas+1,
      posse=${posse}::uuid,"expiraEm"=clock_timestamp()+interval '5 minutes' WHERE "parceiroId"=${tx.parceiroId} AND id=${tarefa.id} RETURNING id`;
    return tarefa;
  });
}

async function origemVigente(tx: ClienteDoParceiro, tarefa: Tarefa) {
  const atual = await ofertaDaReleitura(tx, tarefa.ofertaId);
  return atual?.atual && mesmaOrigemOferta(tarefa, atual);
}

async function concluir(tx: ClienteDoParceiro, id: string, posse: string, resultado: Desfecho) {
  const observada = resultado.estado === 'OBSERVADA' ? resultado : null;
  const motivo = resultado.estado === 'OBSERVADA' ? null : resultado.motivo;
  // Uma tentativa vencida ou já substituída não publica o recibo, mesmo se o HTTP terminou.
  await tx.sql`UPDATE "ReleituraStatusMerchantTest" SET estado=${resultado.estado}::"EstadoReleituraStatusMerchantTest",
    motivo=${motivo},"httpStatus"=${resultado.httpStatus},"canalRecebido"=${observada?.canalRecebido ?? null},
    disponivel=${observada?.disponivel ?? null},"estadoCanal"=${observada?.estadoCanal ?? null},
    "quantidadeValidacoes"=${observada?.quantidadeValidacoes ?? null},validacoes=${JSON.stringify(observada?.validacoes ?? [])}::jsonb,
    "concluidoEm"=clock_timestamp(),posse=NULL,"expiraEm"=NULL
    WHERE "parceiroId"=${tx.parceiroId} AND id=${id} AND estado='EM_EXECUCAO'
      AND posse=${posse}::uuid AND "expiraEm">clock_timestamp() RETURNING id`;
}

export async function processarUmaReleituraStatusMerchantTest(parceiroId: string, d: DependenciasLeituraOferta, banco?: PrismaClient) {
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId, banco);
  const posse = randomUUID();
  const tarefa = await adquirir(cliente, posse);
  if (!tarefa) return;
  try {
    const elegivel = await cliente.transacao(tx => origemVigente(tx, tarefa), { repetivel: true });
    // Uma revogação durante a paginação de /merchants deve parar o próximo GET.
    const transporte: Transporte = async pedido => {
      const autorizado = await cliente.transacao(async tx => {
        const [dono] = await tx.sql`SELECT id FROM "ReleituraStatusMerchantTest" WHERE "parceiroId"=${parceiroId}
          AND id=${tarefa.id} AND estado='EM_EXECUCAO' AND posse=${posse}::uuid AND "expiraEm">clock_timestamp()`;
        return dono && await origemVigente(tx, tarefa);
      }, { repetivel: true });
      if (!autorizado) throw new Error('Solicitação Merchant TEST sem autorização vigente.');
      return d.transporte(pedido);
    };
    const leitura = elegivel ? await consultarStatusMerchantTest(tarefa, { ...d, transporte }) : origemIndisponivel;
    await cliente.transacao(async tx => {
      const resultado = await origemVigente(tx, tarefa) ? leitura : origemIndisponivel;
      await concluir(tx, tarefa.id, posse, resultado);
    });
  } catch {
    await concluir(cliente, tarefa.id, posse, { estado: 'FALHA', httpStatus: null,
      motivo: 'O worker interrompeu a consulta antes de confirmar o resultado.' });
  }
}
