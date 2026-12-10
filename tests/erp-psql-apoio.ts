import { spawnSync } from 'node:child_process';

const OPCOES = ['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A'];

/** O psql do Windows recebe `-c` pela página ANSI, mesmo quando a conexão é UTF-8. */
export function prepararPsqlDeTeste(url: string, args: string[], plataforma: NodeJS.Platform = process.platform): { args: string[]; input?: string } {
  if (plataforma === 'win32' && args.includes('-c')) {
    if (args.length !== 2 || args[0] !== '-c') throw new Error('O harness Windows aceita um comando -c por chamada.');
    // Uma célula e um \gexec enviam o SQL inteiro como uma consulta, como -c. Não dividir por
    // ponto e vírgula nem abrir outra transação: há CREATE DATABASE e BEGIN/COMMIT explícitos.
    const hex = Buffer.from(args[1], 'utf8').toString('hex');
    return { args: [...OPCOES, '-f', '-', url], input: `SELECT convert_from(decode('${hex}', 'hex'), 'UTF8') \\gexec\n` };
  }
  return { args: [...OPCOES, ...args, url] };
}

/**
 * Argumentos para aplicar o prefixo de migrations de um teste numa única chamada do psql: um processo e uma conexão,
 * em vez de um por arquivo. Os arquivos rodam na ordem dada; com ON_ERROR_STOP, o psql para no primeiro erro e o aviso
 * aponta arquivo e linha (`psql:<arquivo>:<linha>: ERROR: ...`). A mesma sessão serve porque cada migration desfaz o
 * estado de sessão que altera; `erp-psql-apoio.test.ts` confere isso em todas as migrations do projeto.
 * A migration em teste continua sendo aplicada à parte, com o aviso dela conferido pelo próprio teste.
 */
export function argumentosDoPrefixo(arquivos: string[]): string[] {
  if (arquivos.length === 0) throw new Error('Prefixo de migrations vazio: confira a pasta e o corte da migration em teste.');
  return arquivos.flatMap((arquivo) => ['-f', arquivo]);
}

/** O erro do psql e o que vem depois, sem os NOTICE das migrations anteriores na frente da mensagem do teste. */
export function falhaDoPsql(aviso: string, limite = 600): string {
  const linhas = aviso.replace(/\r\n/g, '\n').split('\n');
  const inicio = linhas.findIndex((linha) => /\b(ERROR|FATAL|PANIC):|psql: error:/.test(linha));
  return (inicio < 0 ? aviso : linhas.slice(inicio).join('\n')).slice(0, limite);
}

export function executarPsqlDeTeste(url: string, args: string[], plataforma: NodeJS.Platform = process.platform) {
  const comando = prepararPsqlDeTeste(url, args, plataforma);
  const r = spawnSync('psql', comando.args, {
    encoding: 'utf8',
    ...(comando.input === undefined ? {} : { input: comando.input }),
    // Os arquivos de migration e a saída também são UTF-8; não trocar tudo para WIN1252.
    ...(plataforma === 'win32' ? { env: { ...process.env, PGCLIENTENCODING: 'UTF8' } } : {}),
  });
  return { ok: r.status === 0, saida: (r.stdout ?? '').replace(/\r\n/g, '\n').trim(), aviso: r.stderr ?? '' };
}
