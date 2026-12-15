import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import { armazemDoBanco } from '@/lib/integracoes/core/armazem-token';
import { comPosseFinancialMensal } from '@/lib/integracoes/core/posse-analytics';
import { conferirApuracoesFinancialProducao } from '@/lib/integracoes/ifood/leitura-financial-producao';
import { buscarOrigemFinancialProducao } from '@/lib/integracoes/ifood/origem-financial-producao';
import { transporteFetch } from '@/lib/integracoes/ifood/transporte';

const id = z.string().regex(/^(?!--)[A-Za-z0-9_-]{1,128}$/);
const parametros = z.strictObject({
  '--grupo': id, '--loja': id, '--conexao': id,
  '--competencia': z.string().regex(/^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/),
});

// Operação explícita no worker. Não é parte do agendamento e não chama o registrador da coleta.
async function executar() {
  const args = process.argv.slice(2);
  const dados = args.length === 8 && parametros.safeParse({
    [args[0]]: args[1], [args[2]]: args[3], [args[4]]: args[5], [args[6]]: args[7],
  });
  if (!dados || !dados.success) {
    console.error('Use --grupo <slug> --loja <id> --conexao <id> --competencia YYYY-MM.');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url || process.env.SERVICO_DA_INTEGRACAO !== '1' || process.env.INTEGRACAO_IFOOD_ATIVA !== 'true') {
    console.error('O comando exige o serviço de integração ativo.');
    return 2;
  }
  const { '--grupo': slug, '--loja': lojaId, '--conexao': conexaoId, '--competencia': competencia } = dados.data;
  const parceiro = await prisma.parceiroFlow.findFirst({
    where: { slug, status: 'ATIVO', homologacaoDeIntegracao: false }, select: { id: true },
  });
  if (!parceiro) throw new Error();
  const parceiroId = parceiro.id;
  const r = await comPosseFinancialMensal(url, posse =>
    conferirApuracoesFinancialProducao({ parceiroId, conexaoId, competencia }, {
      env: process.env, armazem: armazemDoBanco, transporte: transporteFetch,
      origem: async entrada => {
        if (!await posse.confirmar()) return null;
        const origem = await buscarOrigemFinancialProducao(entrada);
        return origem && origem.lojaId === lojaId && origem.marcaId ? origem : null;
      },
      recibo: async (_, origem) => {
        const hash = createHash('sha256').update(JSON.stringify([parceiroId, conexaoId, origem.app.id, origem.merchantId])).digest('hex');
        return doParceiro(parceiroId, undefined, { somenteLeitura: true }).integracaoEvidenciaEventosFinancial.findFirst({
          where: { parceiroId, lojaId, conexaoId, competencia, marcaId: origem.marcaId, moduloId: origem.moduloId,
            appId: origem.app.id, origemSha256: hash, revisaoApp: new Date(origem.revisaoApp), revisaoModulo: new Date(origem.revisaoModulo) },
          orderBy: [{ observadoEm: 'desc' }, { id: 'desc' }], select: { paginas: true, eventos: true },
        });
      },
    }));
  if (!r) {
    console.error('Há outra leitura Financial em andamento.');
    return 1;
  }
  if ('resumo' in r) console.log(JSON.stringify(r.resumo));
  else console.error(JSON.stringify({ motivo: r.recibo.motivo, http: r.recibo.http }));
  return r.codigo;
}

executar().then(codigo => { process.exitCode = codigo; }).catch(() => {
  console.error('A conferência parou sem confirmar o resultado.');
  process.exitCode = 1;
}).finally(() => prisma.$disconnect().catch(() => { process.exitCode = 1; }));
