import { z } from 'zod';
import { prisma } from '@/lib/db';
import { conferirFinancialProducao } from '@/lib/integracoes/ifood/leitura-financial-producao';

const idInterno = z.string().regex(/^(?!--)[A-Za-z0-9_-]{1,128}$/);
const argumentos = z.strictObject({
  '--parceiro': idInterno,
  '--conexao': idInterno,
  '--competencia': z.string().regex(/^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/),
});

async function principal() {
  try {
    const args = process.argv.slice(2);
    const entrada = args.length === 6 && argumentos.safeParse({
      [args[0]]: args[1], [args[2]]: args[3], [args[4]]: args[5],
    });
    if (!entrada || !entrada.success) {
      console.error('Use --parceiro <id interno> --conexao <id interno> --competencia YYYY-MM.');
      process.exitCode = 2;
      return;
    }
    const { '--parceiro': parceiroId, '--conexao': conexaoId, '--competencia': competencia } = entrada.data;
    const resultado = await conferirFinancialProducao({ parceiroId, conexaoId, competencia });
    console.log(JSON.stringify(resultado.recibo));
    process.exitCode = resultado.codigo;
  } catch {
    console.error('A conferência Financial em produção parou por falha local.');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect().catch(() => { process.exitCode = 1; });
  }
}

void principal();
