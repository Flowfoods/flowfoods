import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { argumentosDoPrefixo, executarPsqlDeTeste as psql, falhaDoPsql } from './erp-psql-apoio';

const base = process.env.ERP_DB_TESTE;
const temPsql = spawnSync('psql', ['--version']).status === 0;
const perfis = [
  { nome: 'superusuário', papel: '', rls: true },
  { nome: 'dono com RLS', papel: 'ff_dono', rls: true },
  { nome: 'dono sem RLS', papel: 'ff_semrls', rls: false },
];
function urlDoBanco(banco: string, papel = '') {
  const url = new URL(base!);
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Banco local obrigatório.');
  url.pathname = '/' + banco;
  url.search = '';
  if (papel) { url.username = papel; url.password = papel; }
  return url.href;
}
function sql(url: string, consulta: string) {
  const resultado = psql(url, ['-c', consulta]);
  expect(resultado.ok, falhaDoPsql(resultado.aviso)).toBe(true);
  return resultado.saida;
}
const papelDisponivel = (papel: string) => !papel || (!!base && temPsql
  && psql(urlDoBanco('postgres'), ['-c', `SELECT count(*) FROM pg_roles WHERE rolname='${papel}'`]).saida === '1');

describe.skipIf(!base || !temPsql)('fila de avisos das operações no Postgres', { timeout: 360_000 }, () => {
  const sufixo = randomUUID().slice(0, 8);
  const criados: string[] = [];
  afterAll(() => {
    for (const banco of criados) sql(urlDoBanco('postgres'), `DROP DATABASE ${banco} WITH (FORCE)`);
  }, 360_000);

  for (const perfil of perfis) it.skipIf(!papelDisponivel(perfil.papel))(perfil.nome, () => {
    const banco = `ff_pwa_${perfil.papel || 'su'}_${sufixo}`;
    sql(urlDoBanco('postgres'), `CREATE DATABASE ${banco}${perfil.papel ? ' OWNER ' + perfil.papel : ''}`);
    criados.push(banco);
    const admin = urlDoBanco(banco);
    const dono = urlDoBanco(banco, perfil.papel);
    if (perfil.papel) sql(admin, `ALTER SCHEMA public OWNER TO ${perfil.papel}`);
    const pasta = join(process.cwd(), 'prisma', 'migrations');
    const arquivos = readdirSync(pasta).filter(n => /^\d{14}_/.test(n) && n <= '20261225010000_pwa_entregas')
      .sort().map(n => join(pasta, n, 'migration.sql'));
    const migracao = psql(dono, argumentosDoPrefixo(arquivos));
    expect(migracao.ok, falhaDoPsql(migracao.aviso)).toBe(true);
    expect(sql(admin, `SELECT relforcerowsecurity FROM pg_class WHERE oid='"MovimentoEstoque"'::regclass`)).toBe(perfil.rls ? 't' : 'f');
    expect(sql(admin, `SELECT has_table_privilege('erp_tenant','"PwaEntrega"','INSERT')
      OR has_table_privilege('erp_tenant','"PwaAssinatura"','SELECT')`)).toBe('f');
    sql(admin, `
      INSERT INTO "ParceiroFlow"(id,nome,slug,status) VALUES ('pa','Marca A','marca-a','ATIVO'), ('pb','Marca B','marca-b','ATIVO');
      INSERT INTO "Loja"(id,"parceiroId",nome,slug) VALUES ('la','pa','Loja A','loja-a'), ('la2','pa','Segunda loja A','loja-a2');
      INSERT INTO "Insumo"(id,"parceiroId",nome,unidade,"conteudoMilesimos","precoEmbalagemCentavos","atualizadoEm")
        VALUES ('ia','pa','Insumo fictício','KG',1000,100,now());
      INSERT INTO "Fornecedor"(id,"parceiroId",nome,"atualizadoEm") VALUES ('fa','pa','Fornecedor fictício',now());
      INSERT INTO "PwaAssinatura"(id,area,"usuarioId","parceiroId","sessaoId","aparelhoHash",endpoint,p256dh,auth,"expiraEm")
        SELECT id, area, id, parceiro, id, id, 'https://example.invalid/' || id, 'fixture', 'fixture', expira
        FROM (VALUES ('central','BARNEY',NULL,now()+interval '1 day'),('erp-a','ERP','pa',now()+interval '1 day'),
          ('erp-b','ERP','pb',now()+interval '1 day'),('expirada','ERP','pa',now()-interval '1 day')) AS a(id,area,parceiro,expira);
    `);
    const contexto = perfil.rls ? "SET LOCAL ROLE erp_tenant; SET LOCAL app.parceiro_id TO 'pa';" : '';
    const movimentos = `INSERT INTO "MovimentoEstoque"(id,"parceiroId","lojaId","insumoId",tipo,"quantidadeMilesimos",
      "valorCentavos","saldoAntesMilesimos","saldoDepoisMilesimos","insumoNomeSnapshot","unidadeSnapshot")
      VALUES ('m1','pa','la','ia','AJUSTE',1,0,0,1,'Insumo','KG'),('m2','pa','la','ia','AJUSTE',1,0,1,2,'Insumo','KG'),
      ('m3','pa','la2','ia','AJUSTE',1,0,0,1,'Insumo','KG');`;
    const pedido = `INSERT INTO "PedidoCompra"(id,"parceiroId","lojaId","fornecedorId","fornecedorNomeSnapshot","chaveEnvio","autorNome")
      VALUES ('pedido','pa','la','fa','Fornecedor fictício','chave-teste','Operador fictício');`;
    sql(dono, `BEGIN; ${contexto} ${movimentos} ${pedido} ROLLBACK;`);
    expect(sql(admin, 'SELECT count(*) FROM "PwaEntrega"')).toBe('0');
    sql(dono, `BEGIN; ${contexto} ${movimentos} ${pedido} COMMIT;`);
    expect(sql(admin, `SELECT "assinaturaId" || ':' || tipo || ':' || "lojaId" FROM "PwaEntrega" ORDER BY 1`)).toBe([
      'central:ESTOQUE:la', 'central:ESTOQUE:la2', 'central:PEDIDO_COMPRA:la',
      'erp-a:ESTOQUE:la', 'erp-a:ESTOQUE:la2', 'erp-a:PEDIDO_COMPRA:la',
    ].join('\n'));
  });
});
