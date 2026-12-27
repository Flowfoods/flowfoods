/**
 * INT-1.2 (decisão 487) — a chave de cifragem do token só vai para o ambiente do serviço da integração (o worker, que define
 * SERVICO_DA_INTEGRACAO=1 no compose). Web e migrar carregam o mesmo `exportar-segredos.sh` e não recebem a chave.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const temSh = spawnSync('sh', ['-c', 'true']).status === 0;

it.each([
  ['1', 'valor-ficticio', [], 0, 'Catalog: presente'],
  ['1', '  ', [], 1, 'Catalog: ausente'],
  ['1', undefined, [], 1, 'Catalog: ausente'],
  ['0', 'valor-ficticio', [], 2, 'Execute sem argumentos no serviço da integração.'],
  ['1', 'valor-ficticio', ['--loja'], 2, 'Execute sem argumentos no serviço da integração.'],
] as const)('confere somente a presença da credencial de Catalog (%#)', (worker, segredo, args, codigo, esperado) => {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/integracao-credencial-catalog.ts', ...args], {
    encoding: 'utf8', timeout: 15_000,
    env: {
      NODE_ENV: 'test', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
      SERVICO_DA_INTEGRACAO: worker, IFOOD_CATALOG_CLIENT_SECRET: segredo, IFOOD_TEST_CLIENT_SECRET: 'teste-ficticio',
    },
  });
  expect(r.status).toBe(codigo);
  expect((r.stdout + r.stderr).trim()).toBe(esperado);
}, 20_000);

it('repassa apenas ao worker a referência opcional da credencial de Catalog', () => {
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const blocos = compose.split(/^  (?=[\w-]+:\s*$)/m).filter(bloco => bloco.includes('IFOOD_CATALOG_CLIENT_SECRET'));
  expect(blocos).toHaveLength(1);
  expect(blocos[0]).toMatch(/^worker:/);
  expect(blocos[0]).toContain('IFOOD_CATALOG_CLIENT_SECRET: ${IFOOD_CATALOG_CLIENT_SECRET:-}');
});

it('entrega o segredo Financial opcional exclusivamente ao serviço worker', () => {
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const blocos = compose.split(/^  (?=[\w-]+:\s*$)/m);
  const comFinancial = blocos.filter(bloco => bloco.includes('IFOOD_FIN_CLIENT_SECRET'));
  expect(comFinancial).toHaveLength(1);
  expect(comFinancial[0]).toMatch(/^worker:/);
  expect(comFinancial[0]).toContain('IFOOD_FIN_CLIENT_SECRET: ${IFOOD_FIN_CLIENT_SECRET:-}');
});

function carregar(env: Record<string, string>): string {
  const r = spawnSync('sh', ['-c', '. ./scripts/exportar-segredos.sh; echo "chave=${INTEGRACAO_CHAVE_CIFRAGEM+definida}:${INTEGRACAO_CHAVE_CIFRAGEM:-}"'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env } as unknown as NodeJS.ProcessEnv,
  });
  return r.stdout.trim().split('\n').pop() ?? '';
}

describe.skipIf(!temSh)('INT-1.2 · a chave de cifragem só no worker', () => {
  it('sem SERVICO_DA_INTEGRACAO (web, migrar): a chave não entra no ambiente', () => {
    expect(carregar({})).toBe('chave=:');
  });

  it('no worker (SERVICO_DA_INTEGRACAO=1): a chave entra; o valor do painel vence o do volume', () => {
    expect(carregar({ SERVICO_DA_INTEGRACAO: '1' })).toMatch(/^chave=definida:/);
    expect(carregar({ SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_CHAVE_CIFRAGEM: 'do-painel' })).toBe('chave=definida:do-painel');
  });

  it('o compose marca só o worker', () => {
    const compose = readFileSync('docker-compose.yml', 'utf8');
    expect(compose.match(/SERVICO_DA_INTEGRACAO: "1"/g)).toHaveLength(1);
    const worker = compose.slice(compose.indexOf('\n  worker:'));
    expect(worker.slice(0, worker.indexOf('\n  segredos:') > 0 ? worker.indexOf('\n  segredos:') : undefined)).toContain('SERVICO_DA_INTEGRACAO: "1"');
  });
});

it('monta o volume privado de Finanças uma única vez, somente para leitura no worker', () => {
  const compose = readFileSync('docker-compose.yml', 'utf8').replace(/#[^\n]*/g, '');
  const [servicos, volumes] = compose.split(/^volumes:\s*$/m);
  expect(volumes).toMatch(/^  financial-worker:\s*$/m);
  const montagens = servicos.split(/^  (?=[\w-]+:\s*$)/m).filter(bloco => bloco.includes('financial-worker'));
  expect(montagens).toHaveLength(1);
  expect(montagens[0]).toMatch(/^worker:/);
  expect(montagens[0]).toMatch(/^      - financial-worker:\/run\/flowfoods\/financial:ro\s*$/m);
  expect(servicos.match(/financial-worker/g)).toHaveLength(1);
});

const worker = { SERVICO_DA_INTEGRACAO: '1' };
const valorDoArquivo = 'teste-$literal+#=123';

function verificarFinancial(arquivo: string | null | undefined, ambiente: Record<string, string>, esperado: string) {
  const pasta = mkdtempSync(join(tmpdir(), 'ff-financial-'));
  try {
    mkdirSync(join(pasta, 'segredos'));
    mkdirSync(join(pasta, 'financial'));
    writeFileSync(join(pasta, 'segredos', 'client_secret'), 'do-volume-compartilhado');
    writeFileSync(join(pasta, 'segredos', 'ifood_fin_client_secret'), 'do-volume-compartilhado');
    writeFileSync(join(pasta, 'segredos', 'nextauth_secret'), 'controle-sintetico');
    const destino = join(pasta, 'financial', 'client_secret');
    if (arquivo === null) mkdirSync(destino);
    else if (arquivo !== undefined) writeFileSync(destino, arquivo, { mode: 0o600 });

    // O script roda sobre dois volumes fictícios. Só o exit code do processo filho confirma a exportação.
    const script = readFileSync('scripts/exportar-segredos.sh', 'utf8')
      .replaceAll('/run/flowfoods/financial', './financial')
      .replaceAll('/segredos/', './segredos/');
    const conferir = 'sh -c \'test "$IFOOD_FIN_CLIENT_SECRET" = "$ESPERADO" && test "$NEXTAUTH_SECRET" = controle-sintetico\'';
    const r = spawnSync('sh', ['-c', 'PATH=/usr/bin:/bin\n' + script + '\n' + conferir], {
      cwd: pasta,
      encoding: 'utf8',
      timeout: 10_000,
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ESPERADO: esperado, ...ambiente } as unknown as NodeJS.ProcessEnv,
    });
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

describe.skipIf(!temSh)('Financial · carregamento privado no worker', () => {
  it('aceita arquivo sem quebra final quando a variável não existe', () => {
    verificarFinancial(valorDoArquivo, worker, valorDoArquivo);
  });

  it('aceita uma quebra final quando o Compose entrega a variável vazia', () => {
    verificarFinancial(valorDoArquivo + '\n', { ...worker, IFOOD_FIN_CLIENT_SECRET: '' }, valorDoArquivo);
  });

  it('preserva o valor configurado no painel', () => {
    verificarFinancial(valorDoArquivo, { ...worker, IFOOD_FIN_CLIENT_SECRET: 'do-painel' }, 'do-painel');
  });

  it('não entrega o arquivo à web ou à migração, mesmo que o caminho exista', () => {
    verificarFinancial(valorDoArquivo, {}, '');
    verificarFinancial(valorDoArquivo, { SERVICO_DA_INTEGRACAO: '0' }, '');
  });

  it.each([
    ['ausente', undefined],
    ['diretório', null],
    ['vazio', ''],
    ['só espaços', '   '],
    ['acima de 8192 bytes', 'a'.repeat(8193)],
    ['espaço interno', 'dado ficticio'],
    ['tabulação', 'dado\tficticio'],
    ['caractere de controle', 'dado\u0001ficticio'],
    ['NUL', 'dado\0ficticio'],
    ['CR', 'fim\r\n'],
    ['duas linhas', 'primeira\nsegunda\n'],
    ['linha extra em branco', 'primeira\n\n'],
  ])('ignora arquivo inválido ou indisponível sem interromper os demais segredos (%s)', (_, arquivo) => {
    verificarFinancial(arquivo, worker, '');
  });
});
