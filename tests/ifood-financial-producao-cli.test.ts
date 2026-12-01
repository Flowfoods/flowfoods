import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const tsx = createRequire(import.meta.url).resolve('tsx/cli');

function executar(...argumentos: string[]) {
  const resultado = spawnSync(process.execPath, [tsx, 'scripts/integracao-conferir-financial-producao.ts', ...argumentos], {
    encoding: 'utf8', timeout: 15_000,
    env: {
      NODE_ENV: 'test', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR,
      DATABASE_URL: 'postgresql://fixture:fixture@127.0.0.1:1/fixture',
      SERVICO_DA_INTEGRACAO: '0', INTEGRACAO_IFOOD_ATIVA: 'false',
      IFOOD_FIN_CLIENT_SECRET: 'segredo-ficticio-financial',
    },
  });
  if (resultado.error) throw resultado.error;
  return resultado;
}

it.each([
  ['--parceiro', 'parceiro-ficticio', '--conexao', 'conexao-ficticia', '--competencia', '2026-13'],
  ['--parceiro', 'parceiro-ficticio', '--conexao', 'conexao-ficticia', '--conexao', 'outra-ficticia'],
])('recusa argumentos inválidos sem exibir seus valores', (...argumentos) => {
  const r = executar(...argumentos);
  expect(r.status).toBe(2);
  expect(r.stdout).toBe('');
  expect(r.stderr.trim()).toBe('Use --parceiro <id interno> --conexao <id interno> --competencia YYYY-MM.');
});

it('encaminha os parâmetros válidos e devolve a recusa do worker em JSON', () => {
  const r = executar('--competencia', '2026-10', '--conexao', 'conexao-ficticia', '--parceiro', 'parceiro-ficticio');
  expect(r.status).toBe(2);
  expect(r.stderr).toBe('');
  expect(JSON.parse(r.stdout)).toMatchObject({ motivo: 'fora-do-worker', impactoCentavos: null });
  expect(r.stdout).not.toContain('segredo-ficticio-financial');
});
