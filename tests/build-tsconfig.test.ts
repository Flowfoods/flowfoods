import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

// Decisão 542: o `next build` confere os tipos do código que vai para a imagem
// (o .dockerignore deixa `tests/` e `e2e/` fora); os tipos dos testes ficam no
// `npm run typecheck`, que lê o tsconfig.json inteiro.
const raiz = process.cwd();
const ler = (arquivo: string) => readFileSync(join(raiz, arquivo), 'utf8');

function arquivosDo(tsconfig: string) {
  const lido = ts.readConfigFile(join(raiz, tsconfig), ts.sys.readFile);
  expect(lido.error).toBeUndefined();
  const config = ts.parseJsonConfigFileContent(lido.config, ts.sys, raiz);
  return config.fileNames.map((f) => f.slice(raiz.length + 1));
}

describe('tipos no build e no portão', () => {
  it('o next build usa o tsconfig.build.json', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require(join(raiz, 'next.config.js'));
    expect(config.typescript).toEqual({ tsconfigPath: 'tsconfig.build.json' });
  });

  it('o tsconfig do build herda as opções do tsconfig.json e só tira tests/ e e2e/', () => {
    const build = JSON.parse(ler('tsconfig.build.json'));
    const base = JSON.parse(ler('tsconfig.json'));
    expect(build.extends).toBe('./tsconfig.json');
    expect(build.compilerOptions).toBeUndefined();
    expect(build.include).toEqual(base.include);
    expect(build.exclude).toEqual([...base.exclude, 'tests', 'e2e']);

    const doBuild = arquivosDo('tsconfig.build.json');
    const inteiro = arquivosDo('tsconfig.json');
    const fora = inteiro.filter((f) => !doBuild.includes(f));
    expect(fora.length).toBeGreaterThan(0);
    expect(fora.every((f) => f.startsWith('tests/') || f.startsWith('e2e/'))).toBe(true);
    expect(doBuild.some((f) => f.startsWith('tests/') || f.startsWith('e2e/'))).toBe(false);
    expect(doBuild.some((f) => f.startsWith('src/'))).toBe(true);
    expect(doBuild.some((f) => f.startsWith('worker/'))).toBe(true);
  });

  it('o que o build deixa de fora também fica fora da imagem', () => {
    const ignorados = ler('.dockerignore').split('\n').map((l) => l.trim());
    expect(ignorados).toContain('tests');
    expect(ignorados).toContain('e2e');
  });

  it('o portão confere os tipos dos testes com o tsconfig.json inteiro', () => {
    const pacote = JSON.parse(ler('package.json'));
    expect(pacote.scripts.typecheck).toMatch(/tsc --noEmit$/);
    expect(pacote.scripts.typecheck).not.toMatch(/\s-p\s|--project/);
    // O programa inteiro usa cerca de 6,7 GB; o runner público do GitHub tem 16 GB.
    // O build (e a imagem de produção) continua com 6 GB: ver build-memoria.test.ts.
    expect(pacote.scripts.typecheck).toMatch(/^node --max-old-space-size=8192 /);
    const fluxo = ler('.github/workflows/deploy.yml');
    const tipos = fluxo.indexOf('run: npm run typecheck');
    const build = fluxo.indexOf('run: npm run build');
    expect(tipos).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(tipos);
  });
});
