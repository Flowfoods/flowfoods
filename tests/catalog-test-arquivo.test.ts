import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const caminho = '/run/flowfoods/catalog-test';
const resumo = '0123456789abcdef'.repeat(4);
const temSh = spawnSync('sh', ['-c', 'true']).status === 0;

it('monta só o diretório do catálogo, somente para leitura no web e no worker', () => {
  const compose = readFileSync('docker-compose.yml', 'utf8').replace(/#[^\n]*/g, '');
  const blocos = compose.split(/^  (?=[\w-]+:\s*$)/m).filter(b => b.includes(caminho));
  expect(blocos.map(b => b.split(':')[0])).toEqual(['web','worker']);
  for (const bloco of blocos) {
    expect(bloco).toContain('../files/flowfoods-catalog-test:' + caminho + ':ro');
    expect(bloco).toContain('IFOOD_CATALOG_TEST_ALVO: ${IFOOD_CATALOG_TEST_ALVO:-}');
    expect(bloco).toContain('. ./scripts/exportar-segredos.sh');
  }
});

function conferir(arquivo: string | undefined, direto: string, esperado: string, link = false) {
  const pasta = mkdtempSync(join(tmpdir(), 'ff-catalog-test-'));
  try {
    mkdirSync(join(pasta, 'catalogo'));
    if (arquivo !== undefined) writeFileSync(join(pasta, 'catalogo', link ? 'outro' : 'alvo.sha256'), arquivo);
    const script = readFileSync('scripts/exportar-segredos.sh', 'utf8').replaceAll(caminho, './catalogo')
      .replaceAll('/segredos/', './inexistente/').replaceAll('/run/flowfoods/financial/', './inexistente/');
    const r = spawnSync('sh', ['-c', [
      'PATH=/usr/bin:/bin',
      link ? 'ln -s outro catalogo/alvo.sha256 || exit 2' : '',
      script,
      'sh -c \'test "$IFOOD_CATALOG_TEST_ALVO" = "$ESPERADO"\'',
    ].join('\n')], {
      cwd: pasta, encoding: 'utf8', timeout: 10_000,
      env: { PATH: process.env.PATH, IFOOD_CATALOG_TEST_ALVO: direto, ESPERADO: esperado } as NodeJS.ProcessEnv,
    });
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

describe.skipIf(!temSh)('Configuração isolada do catálogo TEST', () => {
  it('aceita apenas um resumo completo, com ou sem LF', () => {
    conferir(resumo, '', 'sha256:' + resumo);
    conferir(resumo + '\n', '', 'sha256:' + resumo);
  });
  it('mantém o valor direto e não recorre ao arquivo quando ele diverge', () => {
    conferir(resumo, 'direto', 'direto');
    conferir(resumo, 'invalido', 'invalido');
  });
  it.each([undefined, '', resumo.slice(1), resumo + '0', resumo.toUpperCase(), resumo + '\r\n',
    resumo + '\n\n', resumo + '\x00', '\n' + resumo, 'g' + resumo.slice(1), 'sha256:' + resumo])
    ('recusa conteúdo ausente ou malformado, caso %#', valor => conferir(valor, '', ''));
  it.skipIf(process.platform === 'win32')('ignora link simbólico', () => conferir(resumo, '', '', true));
});
