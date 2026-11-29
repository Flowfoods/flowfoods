import { prisma } from '@/lib/db';
import { appPorId } from '@/lib/integracoes/core/apps';
import { armazemDoBanco } from '@/lib/integracoes/core/armazem-token';
import { executarConferenciaCatalogItemTest } from '@/lib/integracoes/ifood/conferencia-catalog-item-test';
import { transporteFetch } from '@/lib/integracoes/ifood/transporte';

async function principal() {
  try {
    const resultado = await executarConferenciaCatalogItemTest(process.argv.slice(2), {
      env: process.env, buscarApp: appPorId, armazem: armazemDoBanco, transporte: transporteFetch,
    });
    console.log(JSON.stringify(resultado));
    if (resultado.codigo === 2 && resultado.motivo === 'argumentos-invalidos') {
      console.error('Use --app-id <id cadastrado> --loja <UUID> --item <UUID> [--catalogo <id>] [--contexto DEFAULT].');
    }
    process.exitCode = resultado.codigo;
  } catch {
    console.error('A conferência Catalog TEST parou por falha local.');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect().catch(() => { process.exitCode = 1; });
  }
}

void principal();
