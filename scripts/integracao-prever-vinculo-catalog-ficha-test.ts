import { prisma } from '@/lib/db';
import { appPorId } from '@/lib/integracoes/core/apps';
import { armazemDoBanco } from '@/lib/integracoes/core/armazem-token';
import { executarPreviaCatalogFichaTest } from '@/lib/integracoes/ifood/previa-catalog-ficha-test';
import { transporteFetch } from '@/lib/integracoes/ifood/transporte';

async function principal() {
  try {
    const resultado = await executarPreviaCatalogFichaTest(process.argv.slice(2), {
      env: process.env, buscarApp: appPorId, armazem: armazemDoBanco, transporte: transporteFetch,
    });
    console.log(JSON.stringify(resultado));
    if ('motivo' in resultado && resultado.motivo === 'argumentos-invalidos') {
      console.error('Use --parceiro <id> --conexao <id> --app <id> --item <UUID> [--catalogo <id>].');
    }
    process.exitCode = resultado.codigo;
  } catch {
    console.error('Não foi possível concluir a prévia de Catalog e Fichas no worker TEST.');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect().catch(() => { process.exitCode = 1; });
  }
}

void principal();
