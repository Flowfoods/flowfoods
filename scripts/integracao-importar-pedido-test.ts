import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import { appPorId } from '@/lib/integracoes/core/apps';
import { armazemDoBanco } from '@/lib/integracoes/core/armazem-token';
import { comPossePedidoIfoodTest } from '@/lib/integracoes/core/posse-analytics';
import { importarPedidoTest } from '@/lib/integracoes/ifood/importar-pedido-test';
import { gravarPedidoVendaIfood } from '@/lib/integracoes/ifood/pedido-venda';
import { resolverRecebimentoPedidoTest } from '@/lib/integracoes/ifood/recebimento-pedido-test';
import { transporteFetch } from '@/lib/integracoes/ifood/transporte';

async function principal() {
  try {
    const resultado = await importarPedidoTest(process.argv.slice(2), {
      env: process.env, transporte: transporteFetch, armazem: armazemDoBanco, buscarApp: appPorId,
      comPosse: executar => comPossePedidoIfoodTest(process.env.DATABASE_URL ?? '', posse => executar(posse.confirmar)),
      resolver: resolverRecebimentoPedidoTest,
      gravar: (parceiroId, alvo, detalhe) => gravarPedidoVendaIfood(doParceiro(parceiroId), alvo, detalhe),
    });
    console.log(JSON.stringify(resultado));
    if (resultado.motivo === 'argumentos-invalidos') {
      console.error('Use --parceiro <id interno> --recebimento <id da recepção do app na inbox>.');
    }
    process.exitCode = resultado.codigo;
  } catch {
    console.error('A importação TEST não foi concluída. Confira cadastro, recebimento, cofre e identidade do detalhe.');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void principal();
