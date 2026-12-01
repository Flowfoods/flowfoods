import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const tsx = createRequire(import.meta.url).resolve('tsx/cli');
const parceiro = 'parceiro-sintetico';
const conexao = 'conexao-sintetica';
const app = 'app-sintetico';
const item = '00000000-0000-4000-8000-000000000001';

it.each([
  ['9876', 'argumentos-invalidos'],
  ['00000000-0000-4000-8000-000000000002', 'worker-inativo'],
])('valida o UUID externo do pedido antes de consultar o worker', (pedido, motivo) => {
  const r = spawnSync(process.execPath, [tsx, 'scripts/integracao-conferir-produto-pedido-test.ts',
    '--parceiro', parceiro, '--conexao', conexao, '--app', app, '--item', item, '--pedido', pedido,
  ], {
    encoding: 'utf8', timeout: 15_000,
    env: {
      NODE_ENV: 'test', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR,
      SERVICO_DA_INTEGRACAO: '0', INTEGRACAO_IFOOD_ATIVA: 'false',
      DATABASE_URL: 'postgresql://fixture:fixture@127.0.0.1:1/fixture',
    },
  });
  if (r.error) throw r.error;
  expect(r.status).toBe(2);
  expect(JSON.parse(r.stdout)).toEqual({ codigo: 2, motivo });
  if (motivo === 'argumentos-invalidos') expect(r.stderr).toContain('--pedido <UUID iFood completo>');
  else expect(r.stderr.trim()).toBe('');
  for (const valor of [parceiro, conexao, app, item, pedido]) expect(r.stderr).not.toContain(valor);
});
