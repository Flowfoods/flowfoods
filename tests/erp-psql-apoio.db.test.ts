/**
 * O prefixo de migrations numa chamada do psql (argumentosDoPrefixo), no PostgreSQL descartável dos testes: cada
 * migration começa como numa conexão nova, o primeiro erro para a chamada e a mensagem aponta arquivo e linha.
 * Só estado de sessão: nada fica gravado no banco.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { argumentosDoPrefixo, executarPsqlDeTeste, falhaDoPsql } from './erp-psql-apoio';

const URL_TESTE = process.env.ERP_DB_TESTE;
if (URL_TESTE && !['localhost', '127.0.0.1'].includes(new URL(URL_TESTE).hostname)) throw new Error('Teste de psql exige banco local.');
const temPsql = spawnSync('psql', ['--version']).status === 0;
/** Como nos demais testes de banco: o psql recusa parâmetros do Prisma na URL, como `?schema=public`. */
const URL_PSQL = (() => {
  if (!URL_TESTE) return '';
  const u = new URL(URL_TESTE);
  u.search = '';
  return u.toString();
})();

describe.skipIf(!URL_TESTE || !temPsql)('prefixo de migrations numa chamada do psql (Postgres real)', () => {
  // A pasta só nasce quando a suíte roda; pulada sem banco, não deixa nada no disco.
  let pasta = '', deixaEstado = '', leEstado = '';
  const arquivo = (nome: string, sql: string) => {
    const caminho = join(pasta, nome);
    writeFileSync(caminho, sql);
    return caminho;
  };
  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'ff-prefixo-'));
    // Uma migration que deixasse estado de sessão: caminho de busca, configuração, tabela temporária e comando preparado.
    deixaEstado = arquivo('deixa-estado.sql', `SET search_path = pg_catalog;
SET flowfoods.sobra = 'sim';
CREATE TEMP TABLE sobra_da_anterior(x int);
PREPARE sobra_preparada AS SELECT 1;
`);
    leEstado = arquivo('le-estado.sql', `SELECT current_setting('search_path')
  || '|' || (to_regclass('pg_temp.sobra_da_anterior') IS NOT NULL)::int
  || '|' || coalesce(current_setting('flowfoods.sobra', true), '')
  || '|' || (SELECT count(*) FROM pg_catalog.pg_prepared_statements);
`);
  });
  afterAll(() => { if (pasta) rmSync(pasta, { recursive: true, force: true }); });

  it('a migration seguinte começa como numa conexão nova; sem o DISCARD ALL, herdaria o estado da anterior', () => {
    const conexaoNova = executarPsqlDeTeste(URL_PSQL, ['-f', leEstado]);
    expect(conexaoNova.ok, conexaoNova.aviso).toBe(true);
    expect(conexaoNova.saida).toMatch(/\|0\|\|0$/);

    const prefixo = executarPsqlDeTeste(URL_PSQL, argumentosDoPrefixo([deixaEstado, leEstado]));
    expect(prefixo.ok, falhaDoPsql(prefixo.aviso)).toBe(true);
    expect(prefixo.saida).toBe(conexaoNova.saida);

    // Controle: os mesmos arquivos lado a lado, sem o descarte, mostram o que a conferência evita.
    const semDescarte = executarPsqlDeTeste(URL_PSQL, ['-f', deixaEstado, '-f', leEstado]);
    expect(semDescarte.ok, semDescarte.aviso).toBe(true);
    expect(semDescarte.saida).toBe('pg_catalog|1|sim|1');
  });

  it('transação deixada aberta derruba a chamada no descarte, antes da migration seguinte', () => {
    const r = executarPsqlDeTeste(URL_PSQL, argumentosDoPrefixo([arquivo('abre-transacao.sql', 'BEGIN;\nSELECT 1;\n'), leEstado]));
    expect(r.ok).toBe(false);
    expect(r.saida).toBe('1');
    expect(falhaDoPsql(r.aviso)).toMatch(/erp-psql-descartar-sessao\.sql:\d+: ERROR: {2}DISCARD ALL cannot run inside a transaction block/);
  });

  it('o primeiro erro para a chamada; a mensagem começa nele, com arquivo e linha, depois dos NOTICE das anteriores', () => {
    const avisa = arquivo('avisa.sql', "DO $$ BEGIN RAISE NOTICE 'aviso de uma migration anterior'; END $$;\n");
    const falha = arquivo('falha.sql', 'SELECT 1;\nSELECT coluna_que_nao_existe;\n');
    const r = executarPsqlDeTeste(URL_PSQL, argumentosDoPrefixo([avisa, falha, leEstado]));
    expect(r.ok).toBe(false);
    expect(r.saida).toBe('1');
    expect(r.aviso).toContain('aviso de uma migration anterior');
    // O psql do Windows escreve o caminho do arquivo com '/' (canonicaliza a barra invertida); no Linux já é '/'.
    const caminho = falha.split(sep).join('/');
    expect(falhaDoPsql(r.aviso)).toMatch(new RegExp(`^psql:${caminho.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:2: ERROR: {2}column "coluna_que_nao_existe" does not exist`));
  });
});
