import { spawnSync } from 'node:child_process';
import { isAbsolute, join, relative } from 'node:path';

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

/** Arquivo que devolve a sessão do psql ao estado de uma conexão nova (`DISCARD ALL`). */
export const DESCARTAR_SESSAO = join(process.cwd(), 'tests', 'erp-psql-descartar-sessao.sql');

/** Caminho relativo à pasta do projeto quando o arquivo está nela: linha de comando curta e mensagem de erro legível. */
function caminhoCurto(arquivo: string): string {
  if (!isAbsolute(arquivo)) return arquivo;
  const curto = relative(process.cwd(), arquivo);
  return curto && !curto.startsWith('..') && !isAbsolute(curto) ? curto : arquivo;
}

/**
 * Argumentos para aplicar o prefixo de migrations de um teste numa única chamada do psql: um processo e uma conexão,
 * em vez de um por arquivo. Os arquivos rodam na ordem dada; com ON_ERROR_STOP, o psql para no primeiro erro e o aviso
 * aponta arquivo e linha (`psql:<arquivo>:<linha>: ERROR: ...`). Entre uma migration e a seguinte vai um `DISCARD ALL`,
 * então cada uma começa como numa conexão nova, como no laço de uma chamada por arquivo que esta troca substitui.
 */
export function argumentosDoPrefixo(arquivos: string[]): string[] {
  if (arquivos.length === 0) throw new Error('Prefixo de migrations vazio: confira a pasta e o corte da migration em teste.');
  const descartar = caminhoCurto(DESCARTAR_SESSAO);
  return arquivos.flatMap((arquivo, i) => [...(i === 0 ? [] : ['-f', descartar]), '-f', caminhoCurto(arquivo)]);
}

/** Erro do servidor em inglês ou português, erro do próprio psql (conexão, arquivo). */
const MARCA_DE_ERRO = /\b(ERROR|ERRO|FATAL|PANIC|PÂNICO):|\berror:/;

/**
 * O erro do psql e o que vem depois, sem os NOTICE das migrations anteriores na frente da mensagem do teste. Sem marca
 * de erro reconhecida, devolve o fim do aviso, onde o psql escreve o motivo de ter parado.
 */
export function falhaDoPsql(aviso: string, limite = 2000): string {
  const linhas = aviso.replace(/\r\n/g, '\n').split('\n');
  const inicio = linhas.findIndex((linha) => MARCA_DE_ERRO.test(linha));
  return inicio < 0 ? aviso.slice(-limite) : linhas.slice(inicio).join('\n').slice(0, limite);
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
