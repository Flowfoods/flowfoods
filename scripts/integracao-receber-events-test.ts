import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import { appPorId } from '@/lib/integracoes/core/apps';
import { armazemDoBanco } from '@/lib/integracoes/core/armazem-token';
import { enviarAckPendenteIfood, gravarLoteEventsIfood } from '@/lib/integracoes/ifood/events-inbox';
import { listarRecebimentosEventsTest, resolverOrigemEventsTest } from '@/lib/integracoes/ifood/origem-events-test';
import { receberEventsTest } from '@/lib/integracoes/ifood/receber-events-test';
import { transporteFetch } from '@/lib/integracoes/ifood/transporte';

async function principal() {
  try {
    const resultado = await receberEventsTest(process.argv.slice(2), {
      env: process.env, transporte: transporteFetch, armazem: armazemDoBanco, buscarApp: appPorId,
      resolver: resolverOrigemEventsTest, recibos: listarRecebimentosEventsTest,
      gravar: (parceiroId, alvo, lote) => gravarLoteEventsIfood(doParceiro(parceiroId), alvo, lote),
      ack: (parceiroId, alvo, enviar) => enviarAckPendenteIfood(doParceiro(parceiroId), alvo, enviar),
    });
    console.log(JSON.stringify(resultado));
    process.exitCode = resultado.codigo;
  } catch {
    console.error('Não foi possível concluir a recepção de Events em TEST. Confira o vínculo e a inbox no worker.');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void principal();
