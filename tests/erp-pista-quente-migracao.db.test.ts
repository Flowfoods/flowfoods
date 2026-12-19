/**
 * Pista quente · as migrations `20261226020000_erp_pista_quente_enum` e `20261226030000_erp_pista_quente` com DADO ANTIGO,
 * como superusuário e como DONO NÃO-SUPERUSUÁRIO (com RLS FORÇADA e sem RLS).
 *
 * Leva cada banco descartável até a migration anterior, planta o que já existia (insumo com prazo no refrigerado, ficha com
 * validade, ficha de consumo imediato) e aplica as duas, em chamadas separadas do psql (o valor novo do enum só pode ser
 * usado depois do commit da primeira):
 *  - nada muda nas linhas antigas (a coluna nova nasce nula), sem aviso; o enum fica na ordem da tela;
 *  - os CHECKs refeitos ficam validados e valem para a pista quente pelo papel do tenant; o gatilho da abertura lê o prazo dela;
 *  - o conferidor pós-deploy não lista pendência;
 *  - (superusuário) dados antigos inválidos não travam o deploy. Cada CHECK pendente fica NOT VALID, gera um WARNING,
 *    vale para escrita nova e aparece no conferidor até a validação.
 *
 *   ERP_DB_TESTE=postgresql://ff:ff@localhost:5432/ff npx vitest run tests/erp-pista-quente-migracao.db.test.ts
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { argumentosDoPrefixo, executarPsqlDeTeste as psql, falhaDoPsql } from './erp-psql-apoio';
import { conferirMigracao } from '../scripts/erp-conferir-migracao';

const URL_TESTE = process.env.ERP_DB_TESTE;
const ENUM = '20261226020000_erp_pista_quente_enum';
const REGRAS = '20261226030000_erp_pista_quente';
const PASTA = join(process.cwd(), 'prisma', 'migrations');
const temPsql = spawnSync('psql', ['--version']).status === 0;
const perfis = [
  { nome: 'superusuário', papel: '', rls: true },
  { nome: 'dono com RLS', papel: 'ff_dono', rls: true },
  { nome: 'dono sem RLS', papel: 'ff_semrls', rls: false },
];
const CHECKS = ['FichaTecnica_validade_principal', 'Insumo_validade_principal', 'FichaTecnica_consumo_imediato_sem_validade', 'Insumo_validadePistaQuente_faixa', 'FichaTecnica_validadePistaQuente_faixa'];

function urlDe(banco: string, papel = '') {
  const url = new URL(URL_TESTE!);
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Banco local obrigatório.');
  url.pathname = `/${banco}`;
  url.search = '';
  if (papel) {
    url.username = papel;
    url.password = papel;
  }
  return url.toString();
}
const papelExiste = (papel: string) => !papel || (!!URL_TESTE && temPsql && psql(urlDe('postgres'), ['-c', `SELECT count(*) FROM pg_roles WHERE rolname='${papel}'`]).saida === '1');

const LEGADO = `INSERT INTO "ParceiroFlow"(id,nome,slug,status) VALUES ('p1','Pista quente','p1','ATIVO'),('p2','Outro','p2','ATIVO');
  INSERT INTO "Loja"(id,"parceiroId",nome,slug) VALUES ('l1','p1','Vila da Penha','vila-da-penha');
  INSERT INTO "Insumo"(id,"parceiroId",nome,unidade,"conteudoMilesimos","precoEmbalagemCentavos","atualizadoEm",conservacao,"validadeRefrigeradoMin")
    VALUES ('i1','p1','Molho pronto','KG',1000,1800,now(),'REFRIGERADO',4320);
  INSERT INTO "FichaTecnica"(id,"parceiroId",nome,tipo,"rendimentoMilesimos","unidadeRendimento","atualizadoEm",conservacao,"validadeRefrigeradoMin","validadeCongeladoMin")
    VALUES ('f1','p1','Arroz da casa','PRE_PREPARO',3000,'KG',now(),'REFRIGERADO',2880,43200);
  INSERT INTO "FichaTecnica"(id,"parceiroId",nome,tipo,"rendimentoMilesimos","unidadeRendimento","atualizadoEm","consumoImediato")
    VALUES ('f2','p1','Prato na hora','PRATO',1000,'UN',now(),true);`;

describe.skipIf(!URL_TESTE || !temPsql)('Pista quente · migrations com dado antigo (Postgres real)', { timeout: 600_000 }, () => {
  const sufixo = crypto.randomUUID().replaceAll('-', '').slice(0, 8);
  const criados: string[] = [];
  afterAll(() => {
    for (const banco of criados) {
      const r = psql(urlDe('postgres'), ['-c', `DROP DATABASE IF EXISTS ${banco} WITH (FORCE)`]);
      expect(r.ok, r.aviso).toBe(true);
    }
  }, 600_000);

  /** Banco novo do perfil, levado até a migration anterior à do enum. */
  function bancoAteAntes(rotulo: string, papel: string) {
    const banco = `ff_migpq_${rotulo}_${sufixo}`;
    const su = urlDe(banco);
    const dono = urlDe(banco, papel);
    const criado = psql(urlDe('postgres'), ['-c', `CREATE DATABASE ${banco}${papel ? ` OWNER ${papel}` : ''}`]);
    expect(criado.ok, criado.aviso).toBe(true);
    criados.push(banco);
    if (papel) expect(psql(su, ['-c', `ALTER SCHEMA public OWNER TO ${papel}`]).ok).toBe(true);
    const anteriores = readdirSync(PASTA).filter((n) => /^\d{14}_/.test(n) && n < ENUM).sort().map((m) => join(PASTA, m, 'migration.sql'));
    const prefixo = psql(dono, argumentosDoPrefixo(anteriores));
    expect(prefixo.ok, falhaDoPsql(prefixo.aviso)).toBe(true);
    const sql = (s: string) => {
      const r = psql(su, ['-c', s]);
      expect(r.ok, r.aviso).toBe(true);
      return r.saida;
    };
    return { su, dono, sql };
  }

  /** As duas migrations, cada uma na sua chamada (transação) do psql, como o deploy faz. */
  function aplicar(dono: string) {
    const avisos: string[] = [];
    for (const m of [ENUM, REGRAS]) {
      const r = psql(dono, ['-f', join(PASTA, m, 'migration.sql')]);
      expect(r.ok, `${m}: ${falhaDoPsql(r.aviso)}`).toBe(true);
      avisos.push(r.aviso);
    }
    return avisos.join('\n');
  }

  async function pendencias(url: string) {
    const db = new PrismaClient({ datasources: { db: { url } } });
    try {
      return await conferirMigracao(db);
    } finally {
      await db.$disconnect();
    }
  }

  for (const perfil of perfis) {
    it.skipIf(!papelExiste(perfil.papel))(`${perfil.nome}: legado intacto, enum na ordem, CHECKs validados e valendo para a pista quente`, async () => {
      const { su, dono, sql } = bancoAteAntes(perfil.papel || 'su', perfil.papel);
      const tenant = (p: string, s: string) => psql(dono, ['-c', perfil.rls ? `SELECT set_config('app.parceiro_id','${p}',true),set_config('role','erp_tenant',true); ${s}` : s]);
      sql(LEGADO);
      const retrato = () =>
        sql(`SELECT jsonb_build_object(
          'insumos',(SELECT jsonb_agg(to_jsonb(i)-'validadePistaQuenteMin' ORDER BY id) FROM "Insumo" i),
          'fichas',(SELECT jsonb_agg(to_jsonb(f)-'validadePistaQuenteMin' ORDER BY id) FROM "FichaTecnica" f))::text`);
      const antes = retrato();

      const avisos = aplicar(dono);
      expect(avisos).not.toMatch(/WARNING|AVISO/);
      expect(retrato()).toBe(antes);
      expect(sql(`SELECT count(*) FROM "Insumo" WHERE "validadePistaQuenteMin" IS NOT NULL`)).toBe('0');
      expect(sql(`SELECT count(*) FROM "FichaTecnica" WHERE "validadePistaQuenteMin" IS NOT NULL`)).toBe('0');
      expect(sql(`SELECT string_agg(enumlabel, ',' ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = '"Conservacao"'::regtype`)).toBe(
        'SECO,PISTA_FRIA,PISTA_QUENTE,REFRIGERADO,CONGELADO',
      );
      expect(sql(`SELECT string_agg(conname || ':' || convalidated, ',' ORDER BY conname) FROM pg_constraint WHERE conname IN (${CHECKS.map((c) => `'${c}'`).join(',')})`)).toBe(
        [...CHECKS].sort().map((c) => `${c}:true`).join(','),
      );

      // Pelo papel do tenant: a pista quente com a sua validade passa; sem ela, fora da faixa ou com consumo imediato, não.
      expect(tenant('p1', `UPDATE "FichaTecnica" SET conservacao='PISTA_QUENTE' WHERE id='f1'`).ok).toBe(false);
      expect(tenant('p1', `UPDATE "FichaTecnica" SET "validadePistaQuenteMin"=0 WHERE id='f1'`).ok).toBe(false);
      expect(tenant('p1', `UPDATE "FichaTecnica" SET "validadePistaQuenteMin"=1051201 WHERE id='f1'`).ok).toBe(false);
      expect(tenant('p1', `UPDATE "FichaTecnica" SET "validadePistaQuenteMin"=240 WHERE id='f2'`).ok).toBe(false);
      expect(tenant('p1', `UPDATE "FichaTecnica" SET conservacao='PISTA_QUENTE',"validadePistaQuenteMin"=240 WHERE id='f1'`).ok).toBe(true);
      expect(tenant('p1', `UPDATE "Insumo" SET conservacao='PISTA_QUENTE' WHERE id='i1'`).ok).toBe(false);
      expect(tenant('p1', `UPDATE "Insumo" SET "validadePistaQuenteMin"=240 WHERE id='i1'`).ok).toBe(true);

      // O gatilho da abertura: o prazo da pista quente do insumo (e não outro).
      const abrir = (prazo: number) =>
        tenant(
          'p1',
          `INSERT INTO "AberturaDeLote"(id,"parceiroId","lojaId","insumoId","insumoNomeSnapshot","unidadeSnapshot",conservacao,"abertoEm","prazoAposAberturaMin","validadeEm","regraDaValidade","abertoPorNome")
           VALUES ('ab${prazo}','p1','l1','i1','Molho pronto','KG','PISTA_QUENTE','2026-12-18 15:00:00','${prazo}','2026-12-18 15:00:00'::timestamp + make_interval(mins => ${prazo}),'PRAZO_APOS_ABERTURA','Duda')`,
        );
      expect(abrir(4320).ok).toBe(false);
      const certo = abrir(240);
      expect(certo.ok, certo.aviso).toBe(true);
      if (perfil.rls) expect(tenant('p2', `SELECT count(*) FROM "FichaTecnica" WHERE "validadePistaQuenteMin" IS NOT NULL`).saida.split('\n').pop()).toBe('0');

      expect(await pendencias(su)).toEqual([]);
    });
  }

  it('superusuário: o conferidor aponta cada CHECK que ficou NOT VALID por dado antigo até a validação', async () => {
    const { su, dono, sql } = bancoAteAntes('aviso', '');
    sql(LEGADO);
    expect(await pendencias(su)).toEqual([]);

    // Simula uma linha inválida para cada uma das três regras, antes da migração.
    sql(`ALTER TABLE "Insumo" DROP CONSTRAINT "Insumo_validade_principal";
      ALTER TABLE "FichaTecnica" DROP CONSTRAINT "FichaTecnica_validade_principal", DROP CONSTRAINT "FichaTecnica_consumo_imediato_sem_validade";
      INSERT INTO "Insumo"(id,"parceiroId",nome,unidade,"conteudoMilesimos","precoEmbalagemCentavos","atualizadoEm",conservacao,"validadeRefrigeradoMin")
        VALUES ('i2','p1','Gravado por fora','KG',1000,100,now(),'SECO',60);
      UPDATE "FichaTecnica" SET conservacao='SECO' WHERE id='f1';
      UPDATE "FichaTecnica" SET conservacao='SECO',"validadeSecoMin"=60 WHERE id='f2'`);
    const avisos = aplicar(dono);
    const falhas = await pendencias(su);
    expect(falhas).toHaveLength(3);
    for (const nome of ['Insumo_validade_principal', 'FichaTecnica_validade_principal', 'FichaTecnica_consumo_imediato_sem_validade']) {
      expect(avisos).toContain(`${nome} ficou NOT VALID`);
      expect(sql(`SELECT convalidated FROM pg_constraint WHERE conname='${nome}'`)).toBe('f');
      expect(falhas).toContainEqual(expect.stringContaining(`CHECK ${nome} ficou NOT VALID`));
    }
    expect(sql(`SELECT nome FROM "Insumo" WHERE id='i2'`)).toBe('Gravado por fora');
    const nova = psql(dono, ['-c', `UPDATE "Insumo" SET conservacao='PISTA_QUENTE' WHERE id='i1'`]);
    expect(nova.ok).toBe(false);
    expect(nova.aviso).toMatch(/Insumo_validade_principal/);

    // Validar uma das regras não pode ocultar as outras duas.
    sql(`UPDATE "FichaTecnica" SET conservacao='REFRIGERADO' WHERE id='f1';
      ALTER TABLE "FichaTecnica" VALIDATE CONSTRAINT "FichaTecnica_validade_principal"`);
    const restantes = await pendencias(su);
    expect(restantes).toHaveLength(2);
    expect(restantes).not.toContainEqual(expect.stringContaining('FichaTecnica_validade_principal'));
    sql(`UPDATE "Insumo" SET conservacao='REFRIGERADO' WHERE id='i2';
      UPDATE "FichaTecnica" SET conservacao=NULL,"validadeSecoMin"=NULL WHERE id='f2';
      ALTER TABLE "Insumo" VALIDATE CONSTRAINT "Insumo_validade_principal";
      ALTER TABLE "FichaTecnica" VALIDATE CONSTRAINT "FichaTecnica_consumo_imediato_sem_validade"`);
    expect(await pendencias(su)).toEqual([]);
  });
});
