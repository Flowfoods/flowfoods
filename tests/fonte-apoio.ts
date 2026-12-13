import { readFileSync } from 'node:fs';

/**
 * Lê um arquivo do repositório (CSS, TSX…) com as quebras de linha do Git: LF.
 *
 * Os testes que conferem o texto das fontes usam `\n` nas expressões e nos trechos esperados. Num checkout
 * Windows com `core.autocrlf=true` (o padrão do Git para Windows) o disco tem CRLF, e essas conferências
 * falhariam sem que nada tivesse mudado. No Linux do portão o arquivo já vem em LF e a leitura é a mesma.
 */
export function lerFonte(caminho: string): string {
  return readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');
}
