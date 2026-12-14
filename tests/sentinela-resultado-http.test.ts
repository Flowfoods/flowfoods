/**
 * Sentinela dos sites (`scripts/reerguer-vps.sh provar`): como uma resposta HTTP já recebida vira o resultado
 * da linha. A função `resultado_http` roda no bash de verdade, recortada do script, com corpos sintéticos —
 * nada sai para a rede e nada é gravado fora de um arquivo temporário do próprio bash.
 */
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { lerFonte } from './fonte-apoio';

const SCRIPT = 'scripts/reerguer-vps.sh';
const fonte = lerFonte(SCRIPT);
const temBash = spawnSync('bash', ['--version']).status === 0;

/** Recorta a definição da função do script, do cabeçalho até a chave que fecha na coluna 0. */
function funcao(nome: string): string {
  const m = fonte.match(new RegExp(`^${nome}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, 'm'));
  if (!m) throw new Error(`função ${nome} não encontrada em ${SCRIPT}`);
  return m[0];
}

/** Literal de bash entre aspas simples: os valores vão no texto do programa, sem depender de ambiente. */
const aspas = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

const VPS = '192.0.2.10';
type Onde = { marcador?: string; dominio?: string; ip?: string };

/**
 * Roda `resultado_http código corpo marcador domínio ip` com o corpo gravado num temporário e o IP da VPS
 * definido como no script; devolve a saída. Por padrão, um domínio de API com DNS na VPS e sem marcador.
 */
function resultado(codigo: string, corpo: string, { marcador = '', dominio = 'api.exemplo.test', ip = VPS }: Onde = {}): string {
  const programa = [
    `VPS_IP=${aspas(VPS)}`,
    funcao('resultado_http'),
    'corpo=$(mktemp)',
    `printf '%s' ${aspas(corpo)} > "$corpo"`,
    `resultado_http ${aspas(codigo)} "$corpo" ${aspas(marcador)} ${aspas(dominio)} ${aspas(ip)}`,
    'rm -f "$corpo"',
  ].join('\n');
  const r = spawnSync('bash', [], { input: programa, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`bash saiu ${r.status}: ${r.stderr}`);
  return r.stdout.replace(/\r?\n$/, '');
}

// Página padrão de "rota não encontrada" de um servidor de aplicação (Express e afins).
const PAGINA_DA_APLICACAO = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Cannot GET /</pre>\n</body>\n</html>\n';
// O que o Traefik devolve quando nenhuma rota casa com o domínio.
const PAGINA_DO_TRAEFIK = '404 page not found\n';

// Cada caso abre um processo bash. No Windows (Git Bash ou WSL), com a máquina ocupada, alguns casos passam dos 5 s
// padrão do Vitest. O limite maior só evita esse falso alarme; no Linux cada caso leva milissegundos.
describe.skipIf(!temBash)('Sentinela · resultado_http (bash real, respostas sintéticas)', { timeout: 30_000 }, () => {
  it('2xx e 3xx sem marcador: OK', () => {
    expect(resultado('200', '<title>Loja</title>')).toBe('OK');
    expect(resultado('301', '')).toBe('OK');
    expect(resultado('302', '')).toBe('OK');
  });

  it('com marcador: OK só quando o texto está na página', () => {
    const marcador = 'Gastronomia que flui';
    expect(resultado('200', '<h1>Gastronomia que flui</h1>', { marcador, dominio: 'site.exemplo.test' })).toBe('OK');
    expect(resultado('200', '<h1>Outra coisa</h1>', { marcador, dominio: 'site.exemplo.test' })).toBe('conteúdo inesperado');
  });

  it('404 com página da própria aplicação em domínio api.* com DNS na VPS: no ar, anotado', () => {
    const r = resultado('404', PAGINA_DA_APLICACAO);
    expect(r).toBe('OK · 404 da aplicação na raiz');
    // A sentinela conta e decide pela marca "| OK" no começo da coluna de resultado.
    expect(`| ${r} |`).toContain('| OK');
  });

  it('404 do Traefik (nenhuma rota casou), com ou sem quebra final: falha', () => {
    expect(resultado('404', PAGINA_DO_TRAEFIK)).toBe('HTTP 404');
    expect(resultado('404', '404 page not found')).toBe('HTTP 404');
  });

  it('404 sem corpo: falha, porque não dá para dizer quem respondeu', () => {
    expect(resultado('404', '')).toBe('HTTP 404');
  });

  it('404 em domínio com marcador: falha, mesmo com página da aplicação', () => {
    expect(resultado('404', PAGINA_DA_APLICACAO, { marcador: 'Gastronomia que flui' })).toBe('HTTP 404');
  });

  it('404 com página de aplicação fora de api.*: falha (site com deploy quebrado, pasta vazia no nginx)', () => {
    const nginx = '<html>\n<head><title>404 Not Found</title></head>\n<body>\n<center><h1>404 Not Found</h1></center>\n<hr><center>nginx</center>\n</body>\n</html>\n';
    for (const dominio of ['exemplo.test', 'www.exemplo.test', 'admin.exemplo.test', 'apiario.exemplo.test', 'x.api.exemplo.test']) {
      expect(resultado('404', nginx, { dominio }), dominio).toBe('HTTP 404');
      expect(resultado('404', PAGINA_DA_APLICACAO, { dominio }), dominio).toBe('HTTP 404');
    }
  });

  it('404 de api.* com DNS fora da VPS, ou sem DNS: falha', () => {
    expect(resultado('404', PAGINA_DA_APLICACAO, { ip: '198.51.100.7' })).toBe('HTTP 404');
    expect(resultado('404', PAGINA_DA_APLICACAO, { ip: '' })).toBe('HTTP 404');
  });

  it('demais códigos continuam falha', () => {
    for (const codigo of ['400', '401', '403', '410', '500', '502', '503', '504']) {
      expect(resultado(codigo, PAGINA_DA_APLICACAO)).toBe(`HTTP ${codigo}`);
    }
  });
});

describe('Sentinela · ligação no script', () => {
  it('provar_um usa resultado_http só quando o curl recebeu resposta', () => {
    const provarUm = fonte.match(/^provar_um\(\) \{\n[\s\S]*?\n\}\n/m)?.[0] ?? '';
    expect(provarUm).toContain('[ "$e" = 0 ] && st=$(resultado_http "$http" "/tmp/p/$d.html" "$mk" "$d" "$ip")');
    // A classificação antiga, que tratava qualquer código fora de 2xx/3xx como falha, não ficou duplicada.
    expect(provarUm).not.toMatch(/case "\$http" in/);
  });

  it('a sentinela continua decidindo pela marca "| OK" e ignorando só endereços provisórios', () => {
    const provar = fonte.match(/^provar\(\) \{\n[\s\S]*?\n\}\n/m)?.[0] ?? '';
    expect(provar).toContain(`fora=$(grep -L '| OK' /tmp/p/*.linha`);
    expect(provar).toContain(`grep -vE 'sslip\\.io|traefik\\.me'`);
  });

  it.skipIf(!temBash)('o script inteiro passa na checagem de sintaxe do bash', () => {
    const r = spawnSync('bash', ['-n'], { input: fonte, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
  });
});
