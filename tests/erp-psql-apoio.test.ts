import { beforeEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawnSync: spawn }));

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { argumentosDoPrefixo, DESCARTAR_SESSAO, executarPsqlDeTeste, falhaDoPsql, prepararPsqlDeTeste } from './erp-psql-apoio';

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

  const RAIZ = process.cwd();
  const ARQUIVOS = [join(RAIZ, 'prisma', 'migrations', '20261001000000_a', 'migration.sql'), '/fora/20261002000000_b/migration.sql', 'C:\\m com espaço\\20261003000000_c\\migration.sql'];
  const DESCARTE = relative(RAIZ, DESCARTAR_SESSAO);

  it('mantém a ordem, põe DISCARD ALL só entre uma migration e a seguinte e encurta o caminho dentro do projeto', () => {
    expect(DESCARTE).toBe(join('tests', 'erp-psql-descartar-sessao.sql'));
    expect(argumentosDoPrefixo(ARQUIVOS)).toEqual([
      '-f', join('prisma', 'migrations', '20261001000000_a', 'migration.sql'),
      '-f', DESCARTE, '-f', '/fora/20261002000000_b/migration.sql',
      '-f', DESCARTE, '-f', 'C:\\m com espaço\\20261003000000_c\\migration.sql',
    ]);
    expect(argumentosDoPrefixo([ARQUIVOS[1]])).toEqual(['-f', ARQUIVOS[1]]);
    expect(readFileSync(DESCARTAR_SESSAO, 'utf8').replace(/--[^\n]*\n/g, '').trim()).toBe('DISCARD ALL;');
  });

  it('vai num processo só, sem entrada padrão, em Unix e Windows', () => {
    const args = argumentosDoPrefixo(ARQUIVOS);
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
    const notices = Array.from({ length: 40 }, (_, i) => `psql:prisma/migrations/${i}/migration.sql:3: NOTICE:  relation "T${i}" already exists, skipping`);
    const comErro = (linha: string) => [...notices, linha, 'LINE 1: SELECT x', ''].join('\r\n');
    expect(falhaDoPsql(comErro('psql:prisma/migrations/c/migration.sql:12: ERROR:  column "x" does not exist')))
      .toBe('psql:prisma/migrations/c/migration.sql:12: ERROR:  column "x" does not exist\nLINE 1: SELECT x\n');
    // Servidor em português e conexão perdida no meio do prefixo também apontam arquivo e linha.
    expect(falhaDoPsql(comErro('psql:prisma/migrations/c/migration.sql:12: ERRO:  coluna "x" não existe'))).toMatch(/^psql:prisma\/migrations\/c\/migration\.sql:12: ERRO:/);
    expect(falhaDoPsql(comErro('psql:prisma/migrations/c/migration.sql:7: error: connection to server was lost'))).toMatch(/^psql:prisma\/migrations\/c\/migration\.sql:7: error: connection/);
    expect(falhaDoPsql('psql: error: connection to server at "localhost" failed')).toContain('connection to server');
    // Sem marca reconhecida, o fim do aviso, onde o psql escreve por que parou.
    expect(falhaDoPsql(`${notices.join('\n')}\nmotivo final`, 100)).toMatch(/motivo final$/);
    expect(falhaDoPsql(`ERROR: ${'y'.repeat(3000)}`)).toHaveLength(2000);
  });

  // DISCARD ALL desfaz o estado de sessão entre as migrations, mas não aponta qual delas deixou uma transação aberta
  // e não desfaz ALTER DATABASE/ROLE ... SET, que numa conexão por arquivo já valeria para a migration seguinte.
  it.each(readdirSync(MIGRACOES).filter((n) => /^\d{14}_/.test(n)).sort())('%s fecha as transações que abre e não altera configuração de banco ou papel', (nome) => {
    const texto = readFileSync(join(MIGRACOES, nome, 'migration.sql'), 'utf8').replace(/--[^\n]*/g, '');
    const conta = (re: RegExp) => (texto.match(re) ?? []).length;
    // Só as formas de transação: `BEGIN RAISE ...; END` de um corpo PL/pgSQL numa linha não conta. `COMMIT AND CHAIN`
    // abre outra transação e não conta como fechamento; END/ABORT também não, o que só pode dar falso alarme.
    const abre = conta(/^\s*(BEGIN|START\s+TRANSACTION)(\s+(WORK|TRANSACTION|ISOLATION|LEVEL|READ|WRITE|ONLY|COMMITTED|UNCOMMITTED|REPEATABLE|SERIALIZABLE|NOT|DEFERRABLE)|\s*,)*\s*;/gim);
    const fecha = conta(/^\s*(COMMIT|ROLLBACK)(\s+(WORK|TRANSACTION))?(\s+AND\s+NO\s+CHAIN)?\s*;/gim);
    expect(abre, 'transação aberta no fim do arquivo').toBe(fecha);
    expect(conta(/\bALTER\s+(DATABASE|ROLE|USER)\s+\S+\s+(IN\s+DATABASE\s+\S+\s+)?(SET|RESET)\b/gi), 'ALTER DATABASE/ROLE ... SET').toBe(0);
  });
});
