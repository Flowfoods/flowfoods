/**
 * Impressão do código (ENG-IA, decisão 550): um resumo sha256 do que o commit traz para a imagem.
 *
 * O Dockerfile calcula o resumo logo depois do `COPY . .` do estágio de build, antes de qualquer arquivo gerado, e a
 * imagem o serve em /api/versao. O CI calcula o mesmo resumo do commit aprovado, montando o contexto com o próprio
 * Docker (o mesmo `.dockerignore`), e confere depois do deploy que o site está servindo exatamente esse código.
 *
 * Entra no resumo o caminho e o conteúdo de cada arquivo regular, não permissões, datas ou dono. Fica de fora o que não
 * vem do commit: `node_modules` e `.next` da raiz (outros estágios do build), `.git`, os arquivos de compose da raiz (o
 * painel de deploy pode reescrevê-los com rótulos de rede) e o próprio arquivo de saída. Link simbólico, arquivo
 * especial ou nome com quebra de linha interrompe o cálculo: o build segue sem impressão ("indisponivel").
 *
 * Uso: node scripts/impressao-do-codigo.mjs --json [pasta]   (resumo em JSON)
 *      node scripts/impressao-do-codigo.mjs --lista [pasta]  (uma linha "sha256  caminho" por arquivo, para comparar)
 */
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const VERSAO_DA_IMPRESSAO = 'v1';
export const ARQUIVO_DA_IMPRESSAO = 'impressao-do-codigo.json';
export const PARTE_DA_RAIZ = '(arquivos da raiz)';
const FORA_NA_RAIZ = new Set(['node_modules', '.next', '.git', ARQUIVO_DA_IMPRESSAO]);
const COMPOSE = /^(?:docker-)?compose(?:\.[\w.-]+)?\.ya?ml$/i;

const sha256 = (dado) => createHash('sha256').update(dado).digest('hex');

/**
 * Os arquivos do contexto, em caminhos relativos com "/", na ordem das unidades de código do caminho inteiro. A visita
 * desce pasta por pasta e, sozinha, não dá essa ordem: "a-b" vem antes de "a/x" pelo caminho, mas a visita entrega
 * "a/x" primeiro, porque a pasta "a" vem antes do arquivo "a-b". A ordenação no fim fixa a ordem pelo caminho inteiro e
 * não depende de como as pastas são lidas (`readdirSync` já devolve cada pasta ordenada; `opendir`, não). `lerPasta`
 * existe para os testes provarem isso.
 */
export function arquivosDoContexto(pasta, lerPasta = readdirSync) {
  const raiz = resolve(pasta);
  const achados = [];
  const visitar = (relativo) => {
    for (const nome of lerPasta(join(raiz, relativo))) {
      if (relativo === '' && (FORA_NA_RAIZ.has(nome) || COMPOSE.test(nome))) continue;
      if (/[\r\n]/.test(nome)) throw new Error(`nome com quebra de linha em ${JSON.stringify(relativo || '.')}`);
      const caminho = relativo ? `${relativo}/${nome}` : nome;
      const info = lstatSync(join(raiz, caminho));
      if (info.isDirectory()) visitar(caminho);
      else if (info.isFile()) achados.push(caminho);
      else throw new Error(`${info.isSymbolicLink() ? 'link simbólico' : 'arquivo especial'}: ${caminho}`);
    }
  };
  visitar('');
  return achados.sort();
}

/** Uma linha por arquivo, como o `sha256sum`: o conteúdo e o caminho. */
export function manifestoDoContexto(pasta) {
  const raiz = resolve(pasta);
  return arquivosDoContexto(raiz).map((caminho) => `${sha256(readFileSync(join(raiz, caminho)))}  ${caminho}\n`);
}

/**
 * O resumo do contexto e, para achar a diferença quando não confere, um resumo curto de cada pasta da raiz (os arquivos
 * soltos na raiz formam uma parte só).
 */
export function impressaoDoCodigo(pasta) {
  const linhas = manifestoDoContexto(pasta);
  const porParte = new Map();
  for (const linha of linhas) {
    const caminho = linha.slice(66, -1);
    const barra = caminho.indexOf('/');
    const parte = barra === -1 ? PARTE_DA_RAIZ : caminho.slice(0, barra);
    porParte.set(parte, (porParte.get(parte) ?? '') + linha);
  }
  const partes = Object.fromEntries([...porParte.keys()].sort().map((parte) => [parte, sha256(porParte.get(parte)).slice(0, 12)]));
  return { impressao: `${VERSAO_DA_IMPRESSAO}:${sha256(linhas.join(''))}`, arquivos: linhas.length, partes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [modo, pasta = '.'] = process.argv.slice(2);
  if (modo === '--json') process.stdout.write(`${JSON.stringify(impressaoDoCodigo(pasta))}\n`);
  else if (modo === '--lista') process.stdout.write(manifestoDoContexto(pasta).join(''));
  else {
    process.stderr.write('Uso: node scripts/impressao-do-codigo.mjs --json|--lista [pasta]\n');
    process.exitCode = 2;
  }
}
