import { beforeEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawnSync: spawn }));

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { argumentosDoPrefixo, executarPsqlDeTeste, falhaDoPsql, prepararPsqlDeTeste } from './erp-psql-apoio';

const MIGRACOES = join(process.cwd(), 'prisma', 'migrations');

const URL = 'postgresql://teste@localhost/banco_descartavel';

describe('psql dos testes em Windows e Unix', () => {
  beforeEach(() => spawn.mockReset());

  it('Unix mantém o comando como um argumento e coloca a URL depois de todas as opções', () => {
    const sql = "SELECT 'Integração!'; SELECT 'a;b'";
    expect(prepararPsqlDeTeste(URL, ['-c', sql], 'linux')).toEqual({ args: ['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', '-c', sql, URL] });
  });

  it('Windows transporta o SQL inteiro por ASCII sem alterar acentos, aspas ou transações explícitas', () => {
    const sql = "BEGIN; SELECT 'Integração!', 'a;b', 'd''água'; -- comentário\nSELECT '😀'; COMMIT;";
    const r = prepararPsqlDeTeste(URL, ['-c', sql], 'win32');
    expect(r.args).toEqual(['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', '-f', '-', URL]);
    expect(r.input).toMatch(/^[\x00-\x7f]+$/);
    const hex = r.input!.match(/decode\('([0-9a-f]+)', 'hex'\)/)![1];
    expect(Buffer.from(hex, 'hex').toString('utf8')).toBe(sql);
    expect(r.input!.match(/\\gexec/g)).toHaveLength(1);
    expect(r.input).not.toMatch(/\bBEGIN\b|\bCOMMIT\b/);
  });

  it('Windows preserva o arquivo de migration e força UTF-8 sem usar stdin', () => {
    spawn.mockReturnValue({ status: 0, stdout: '1\r\n', stderr: '' });
    const arquivo = 'C:\\projeto com espaço\\migration.sql';
    expect(executarPsqlDeTeste(URL, ['-f', arquivo], 'win32')).toEqual({ ok: true, saida: '1', aviso: '' });
    const [, args, options] = spawn.mock.calls[0];
    expect(args).toEqual(['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', '-f', arquivo, URL]);
    expect(options.input).toBeUndefined();
    expect(options.encoding).toBe('utf8');
    expect(options.env.PGCLIENTENCODING).toBe('UTF8');
  });

  it.each(['\n', '\r\n'])('a saída com quebra %j conserva os valores exatos de todas as linhas', (quebra) => {
    spawn.mockReturnValue({ status: 0, stdout: `invalido=false${quebra}valido=true${quebra}`, stderr: '' });
    const r = executarPsqlDeTeste(URL, ['-c', 'SELECT conname, convalidated FROM pg_constraint'], 'win32');
    expect(r.saida).toBe('invalido=false\nvalido=true');
    expect(Object.fromEntries(r.saida.split('\n').map((linha) => linha.split('=')))).toEqual({ invalido: 'false', valido: 'true' });
  });

  it('normalizar a quebra não remove espaços dos valores, linhas vazias ou retorno de carro isolado', () => {
    spawn.mockReturnValue({ status: 0, stdout: 'a=  nome  \r\n\r\nb=parte\rparte\r\n', stderr: '' });
    const r = executarPsqlDeTeste(URL, ['-c', 'SELECT valor FROM dados'], 'win32');
    expect(r.saida).toBe('a=  nome  \n\nb=parte\rparte');
  });

  it('erros SQL e falhas de processo continuam sendo falhas e preservam o diagnóstico', () => {
    spawn.mockReturnValueOnce({ status: 3, stdout: '', stderr: 'psql:<stdin>:1: ERROR: divisão por zero\n' });
    expect(executarPsqlDeTeste(URL, ['-c', 'SELECT 1/0'], 'win32')).toEqual({ ok: false, saida: '', aviso: 'psql:<stdin>:1: ERROR: divisão por zero\n' });
    spawn.mockReturnValueOnce({ status: null });
    expect(executarPsqlDeTeste(URL, ['-c', 'SELECT 1'], 'win32').ok).toBe(false);
  });

  it('não mistura silenciosamente vários comandos -c e arquivos em um único stdin', () => {
    expect(() => prepararPsqlDeTeste(URL, ['-c', 'SELECT 1', '-f', 'outro.sql'], 'win32')).toThrow('um comando -c por chamada');
  });
});

describe('prefixo de migrations numa chamada do psql', () => {
  beforeEach(() => spawn.mockReset());

  const ARQUIVOS = ['/m/20261001000000_a/migration.sql', 'C:\\m com espaço\\20261002000000_b\\migration.sql', '/m/20261003000000_c/migration.sql'];

  it('mantém a ordem e passa cada arquivo com o seu -f, num processo só, em Unix e Windows', () => {
    const args = argumentosDoPrefixo(ARQUIVOS);
    expect(args).toEqual(['-f', ARQUIVOS[0], '-f', ARQUIVOS[1], '-f', ARQUIVOS[2]]);
    for (const plataforma of ['linux', 'win32'] as const) {
      spawn.mockReturnValueOnce({ status: 0, stdout: '', stderr: '' });
      expect(executarPsqlDeTeste(URL, args, plataforma).ok).toBe(true);
    }
    expect(spawn).toHaveBeenCalledTimes(2);
    for (const [, chamados, opcoes] of spawn.mock.calls) {
      expect(chamados).toEqual(['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', ...args, URL]);
      expect(opcoes.input).toBeUndefined();
    }
  });

  it('recusa prefixo vazio, que sem -f faria o psql ler a entrada padrão', () => {
    expect(() => argumentosDoPrefixo([])).toThrow('Prefixo de migrations vazio');
  });

  it('a mensagem de falha começa no erro, não nos NOTICE das migrations anteriores', () => {
    const notices = Array.from({ length: 20 }, (_, i) => `psql:/m/${i}/migration.sql:3: NOTICE:  relation "T${i}" already exists, skipping`);
    const aviso = [...notices, 'psql:/m/20261003000000_c/migration.sql:12: ERROR:  column "x" does not exist', 'LINE 1: SELECT x', ''].join('\r\n');
    expect(falhaDoPsql(aviso)).toBe('psql:/m/20261003000000_c/migration.sql:12: ERROR:  column "x" does not exist\nLINE 1: SELECT x\n');
    expect(falhaDoPsql('psql: error: connection to server at "localhost" failed')).toContain('connection to server');
    expect(falhaDoPsql('só aviso, sem erro')).toBe('só aviso, sem erro');
    expect(falhaDoPsql(`${'x'.repeat(50)}\nERROR: ${'y'.repeat(900)}`)).toHaveLength(600);
  });

  // A chamada única roda o prefixo numa sessão; sem esta conferência, uma migration futura que deixasse estado de
  // sessão (search_path, papel, transação aberta, tabela temporária) mudaria o banco das migrations seguintes só no teste.
  it.each(readdirSync(MIGRACOES).filter((n) => /^\d{14}_/.test(n)).sort())('%s não deixa estado de sessão para a próxima migration', (nome) => {
    const texto = readFileSync(join(MIGRACOES, nome, 'migration.sql'), 'utf8').replace(/--[^\n]*/g, '');
    const conta = (re: RegExp) => (texto.match(re) ?? []).length;
    const searchPathNaSessao = conta(/^\s*SET\s+(SESSION\s+)?search_path\b/gim) + conta(/EXECUTE\s+format\(\s*'SET\s+(SESSION\s+)?search_path\b/gi);
    expect(conta(/^\s*RESET\s+search_path\s*;/gim), 'cada SET search_path de sessão tem o seu RESET').toBe(searchPathNaSessao);
    expect(conta(/^\s*(SET|RESET)\s+(SESSION\s+AUTHORIZATION|ROLE)\b/gim), 'troca de papel na sessão').toBe(0);
    expect(conta(/set_config\s*\([^;]*?,\s*false\s*\)/gi), 'set_config de sessão').toBe(0);
    expect(conta(/\bCREATE\s+(TEMP|TEMPORARY)\b/gi), 'tabela temporária').toBe(0);
    expect(conta(/^\s*(BEGIN|START\s+TRANSACTION)\s*;/gim), 'transação aberta no fim do arquivo').toBe(conta(/^\s*(COMMIT|ROLLBACK)\s*;/gim));
  });
});
