// Decisão 550 (ENG-IA): impressão do código servida e conferida depois do deploy. HTTP inteiramente simulado; nenhum
// teste acessa o site.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { arquivosDoContexto, impressaoDoCodigo, manifestoDoContexto, PARTE_DA_RAIZ } from '../scripts/impressao-do-codigo.mjs';
import {
  conferirAntes, conferirDepois, lerEsperada, origemDoSite, PAGINAS_DE_SAUDE, partesDiferentes, versaoNoAr,
} from '../scripts/conferir-versao-servida.mjs';

const raizDoRepo = new URL('..', import.meta.url).pathname;
const ler = (arquivo) => readFileSync(join(raizDoRepo, arquivo), 'utf8');

function contexto(arquivos) {
  const pasta = mkdtempSync(join(tmpdir(), 'impressao-'));
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(pasta, caminho, '..'), { recursive: true });
    writeFileSync(join(pasta, caminho), conteudo);
  }
  return pasta;
}
const BASE = { 'package.json': '{"name":"x"}', 'src/a.ts': 'export const a = 1;\n', 'src/b/c.ts': 'export const c = 2;\n', 'public/logo.svg': '<svg/>' };

test('impressão: mesmo conteúdo, mesmo resumo; muda com conteúdo ou caminho', () => {
  const a = contexto(BASE), b = contexto(BASE);
  try {
    const ia = impressaoDoCodigo(a);
    assert.match(ia.impressao, /^v1:[0-9a-f]{64}$/);
    assert.equal(ia.arquivos, 4);
    assert.deepEqual(ia, impressaoDoCodigo(b));
    assert.deepEqual(Object.keys(ia.partes), [PARTE_DA_RAIZ, 'public', 'src']);
    for (const resumo of Object.values(ia.partes)) assert.match(resumo, /^[0-9a-f]{12}$/);

    writeFileSync(join(b, 'src/a.ts'), 'export const a = 3;\n');
    const ib = impressaoDoCodigo(b);
    assert.notEqual(ib.impressao, ia.impressao);
    assert.deepEqual(partesDiferentes(ia.partes, ib.partes), ['src']);

    const { 'src/a.ts': conteudo, ...resto } = BASE;
    const c = contexto({ ...resto, 'src/z.ts': conteudo });
    assert.equal(impressaoDoCodigo(c).arquivos, 4);
    assert.notEqual(impressaoDoCodigo(c).impressao, ia.impressao, 'renomear muda a impressão');
    rmSync(c, { recursive: true });
  } finally { rmSync(a, { recursive: true }); rmSync(b, { recursive: true }); }
});

test('impressão: o que não vem do commit fica de fora (só na raiz)', () => {
  const limpo = contexto(BASE);
  const sujo = contexto({
    ...BASE,
    'node_modules/x/index.js': 'x', '.next/BUILD_ID': 'y', '.git/HEAD': 'ref', 'impressao-do-codigo.json': '{}',
    'docker-compose.yml': 'labels: [traefik]', 'compose.yaml': 'z', 'docker-compose.override.yml': 'w',
  });
  try {
    assert.equal(impressaoDoCodigo(sujo).impressao, impressaoDoCodigo(limpo).impressao);
    // Fora da raiz, os mesmos nomes são arquivos do commit como quaisquer outros.
    writeFileSync(join(sujo, 'src/docker-compose.yml'), 'a');
    mkdirSync(join(sujo, 'src/node_modules'));
    writeFileSync(join(sujo, 'src/node_modules/m.js'), 'b');
    assert.deepEqual(arquivosDoContexto(sujo).filter((c) => c.startsWith('src/')), ['src/a.ts', 'src/b/c.ts', 'src/docker-compose.yml', 'src/node_modules/m.js']);
  } finally { rmSync(limpo, { recursive: true }); rmSync(sujo, { recursive: true }); }
});

test('impressão: link simbólico e nome com quebra de linha interrompem o cálculo', () => {
  const pasta = contexto(BASE);
  try {
    symlinkSync('a.ts', join(pasta, 'src/atalho.ts'));
    assert.throws(() => impressaoDoCodigo(pasta), /link simbólico: src\/atalho\.ts/);
    rmSync(join(pasta, 'src/atalho.ts'));
    writeFileSync(join(pasta, 'src/linha\nnova.ts'), 'x');
    assert.throws(() => impressaoDoCodigo(pasta), /quebra de linha/);
  } finally { rmSync(pasta, { recursive: true }); }
});

test('impressão: a linha de comando grava o JSON que a imagem serve e a lista para comparar', () => {
  const pasta = contexto(BASE);
  try {
    const script = join(raizDoRepo, 'scripts/impressao-do-codigo.mjs');
    const json = JSON.parse(execFileSync(process.execPath, [script, '--json', pasta], { encoding: 'utf8' }));
    assert.deepEqual(json, impressaoDoCodigo(pasta));
    assert.deepEqual(lerEsperada(JSON.stringify(json)), json);
    const lista = execFileSync(process.execPath, [script, '--lista', pasta], { encoding: 'utf8' });
    assert.equal(lista, manifestoDoContexto(pasta).join(''));
    assert.match(lista, /^[0-9a-f]{64} {2}package\.json$/m);
  } finally { rmSync(pasta, { recursive: true }); }
});

test('esperada: só aceita o formato que a imagem grava', () => {
  const boa = { impressao: `v1:${'a'.repeat(64)}`, arquivos: 3, partes: { src: 'b'.repeat(12), [PARTE_DA_RAIZ]: 'c'.repeat(12) } };
  assert.deepEqual(lerEsperada(JSON.stringify({ ...boa, extra: 'ignorado' })), boa);
  for (const ruim of [
    '', 'nada', '{}', JSON.stringify({ ...boa, impressao: 'indisponivel' }), JSON.stringify({ ...boa, impressao: `v2:${'a'.repeat(64)}` }),
    JSON.stringify({ ...boa, arquivos: 0 }), JSON.stringify({ ...boa, partes: {} }), JSON.stringify({ ...boa, partes: { '<b>': 'b'.repeat(12) } }),
    JSON.stringify({ ...boa, partes: { src: 'B'.repeat(12) } }),
  ]) assert.throws(() => lerEsperada(ruim), /impressao_invalida/, ruim);
  assert.equal(origemDoSite('https://exemplo.test/caminho?x=1#f'), 'https://exemplo.test');
  for (const ruim of ['', 'ftp://exemplo.test', 'https://u:s@exemplo.test']) assert.throws(() => origemDoSite(ruim), /site_invalido/);
});

const ESPERADA = { impressao: `v1:${'1'.repeat(64)}`, arquivos: 10, partes: { src: '1'.repeat(12), public: '2'.repeat(12) } };
const OUTRA = { impressao: `v1:${'9'.repeat(64)}`, arquivos: 10, partes: { src: '9'.repeat(12), public: '2'.repeat(12) } };
const json = (valor, status = 200) => new Response(JSON.stringify(valor), { status, headers: { 'Content-Type': 'application/json' } });
const html = (status = 200) => new Response('<!doctype html><title>ok</title>', { status });

function simulado(respostas) {
  const chamadas = [];
  let relogio = 0;
  return {
    chamadas,
    deps: {
      fetch: async (url, opcoes) => {
        chamadas.push({ url, opcoes });
        const caminho = new URL(url).pathname;
        const fila = respostas[caminho];
        const proxima = Array.isArray(fila) ? (fila.length > 1 ? fila.shift() : fila[0]) : fila;
        if (proxima instanceof Error) throw proxima;
        return typeof proxima === 'function' ? proxima() : proxima.clone();
      },
      sleep: async (ms) => { relogio += ms; },
      agora: () => relogio,
      resumo: (texto) => chamadas.push({ resumo: texto }),
      prazoMs: 50,
    },
    resumos: () => chamadas.filter((c) => c.resumo).map((c) => c.resumo),
  };
}
const config = { site: 'https://exemplo.test', esperada: ESPERADA, marca: '123-1-depois', prazoMs: 60_000, intervaloMs: 10_000 };

test('no ar: lê a impressão sem guardar cache e diz por que não há uma', async () => {
  const s = simulado({ '/api/versao': [json(ESPERADA), json({ impressao: null, motivo: 'ausente' }), json({}, 404), new Response('{x', { status: 200 }), new Error('rede')] });
  assert.equal((await versaoNoAr(config.site, 'm1', s.deps)).impressao, ESPERADA.impressao);
  assert.deepEqual(await versaoNoAr(config.site, 'm2', s.deps), { impressao: null, motivo: 'sem impressão (ausente)' });
  assert.deepEqual(await versaoNoAr(config.site, 'm3', s.deps), { impressao: null, motivo: 'HTTP 404' });
  assert.deepEqual(await versaoNoAr(config.site, 'm4', s.deps), { impressao: null, motivo: 'resposta fora do formato' });
  assert.deepEqual(await versaoNoAr(config.site, 'm5', s.deps), { impressao: null, motivo: 'sem conexão' });
  const urls = s.chamadas.filter((c) => c.url).map((c) => new URL(c.url));
  assert.deepEqual(urls.map((u) => u.searchParams.get('ci')), ['m1', 'm2', 'm3', 'm4', 'm5']);
  for (const c of s.chamadas.filter((x) => x.opcoes)) {
    assert.equal(c.opcoes.redirect, 'manual');
    assert.equal(c.opcoes.cache, 'no-store');
    assert.equal(c.opcoes.method, 'GET');
    assert.equal(JSON.stringify(c.opcoes.headers).includes('uthoriz'), false, 'nenhuma credencial');
  }
});

test('no ar: corpo grande demais ou resposta lenta não travam a conferência', async () => {
  const grande = simulado({ '/api/versao': () => new Response('x'.repeat(70_000), { status: 200 }) });
  assert.deepEqual(await versaoNoAr(config.site, 'g', grande.deps), { impressao: null, motivo: 'resposta fora do formato' });
  const lenta = simulado({ '/api/versao': () => new Promise(() => {}) });
  assert.deepEqual(await versaoNoAr(config.site, 'l', lenta.deps), { impressao: null, motivo: 'sem resposta no prazo' });
});

test('antes do deploy: só registra (igual, diferente ou indisponível) e nunca falha', async () => {
  for (const [resposta, situacao, trecho] of [
    [json(ESPERADA), 'igual', /já servia o código aprovado/],
    [json(OUTRA), 'diferente', /partes diferentes: src\)/],
    [json({}, 502), 'indisponivel', /HTTP 502/],
  ]) {
    const s = simulado({ '/api/versao': resposta });
    assert.deepEqual(await conferirAntes(config, s.deps), { exitCode: 0, situacao });
    assert.match(s.resumos()[0], trecho);
  }
});

test('depois do deploy: espera o código aprovado entrar no ar e confere as páginas de entrada', async () => {
  const s = simulado({ '/api/versao': [json({}, 404), json(OUTRA), json(ESPERADA)], '/': html(), '/entrar': html() });
  assert.deepEqual(await conferirDepois(config, s.deps), { exitCode: 0, situacao: 'confere', tentativas: 3 });
  const versoes = s.chamadas.filter((c) => c.url?.includes('/api/versao')).map((c) => new URL(c.url).searchParams.get('ci'));
  assert.deepEqual(versoes, ['123-1-depois-1', '123-1-depois-2', '123-1-depois-3'], 'cada leitura fura o cache');
  assert.deepEqual(s.chamadas.filter((c) => c.url && !c.url.includes('/api/versao')).map((c) => new URL(c.url).pathname), PAGINAS_DE_SAUDE);
  assert.match(s.resumos().at(-1), /confere com o código aprovado .* na 3ª leitura/);
});

test('depois do deploy: código errado até o prazo falha e aponta as partes diferentes', async () => {
  const s = simulado({ '/api/versao': json(OUTRA), '/': html(), '/entrar': html() });
  const r = await conferirDepois(config, s.deps);
  assert.equal(r.exitCode, 1);
  assert.equal(r.situacao, 'nao_confere');
  assert.equal(r.tentativas, 7, 'uma leitura a cada 10 s, de 0 a 60 s');
  assert.match(s.resumos().at(-1), /NÃO confere .* partes diferentes: src\./);
  assert.equal(s.chamadas.some((c) => c.url && new URL(c.url).pathname === '/entrar'), false);
});

test('depois do deploy: código certo com página de entrada fora do ar também falha', async () => {
  const s = simulado({ '/api/versao': json(ESPERADA), '/': html(), '/entrar': html(500) });
  assert.deepEqual(await conferirDepois(config, s.deps), { exitCode: 1, situacao: 'paginas_falharam', tentativas: 1 });
  assert.match(s.resumos().at(-1), /\/entrar respondeu HTTP 500/);
});

test('o deploy entrega a situação final ao workflow (sem canal configurado: not_configured)', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'saida-'));
  const saida = join(pasta, 'github-output');
  try {
    const env = { PATH: process.env.PATH, GITHUB_OUTPUT: saida, COMPOSE_ID: 'compose-fixture' };
    execFileSync(process.execPath, [join(raizDoRepo, 'scripts/disparar-deploy.mjs')], { env, stdio: 'pipe' });
    assert.equal(readFileSync(saida, 'utf8'), 'situacao=not_configured\n');
  } finally { rmSync(pasta, { recursive: true }); }
});

test('workflow: impressão calculada pelo contexto do Docker; o portão segura o deploy, a conferência não', () => {
  const fluxo = ler('.github/workflows/deploy.yml');
  const impressao = fluxo.slice(fluxo.indexOf('  impressao:'), fluxo.indexOf('  deploy:'));
  // O Docker monta o contexto (com o .dockerignore da raiz) sem baixar imagem: nada de Docker Hub no caminho do deploy.
  assert.match(impressao, /docker build --quiet --output type=local,dest="\$RUNNER_TEMP\/contexto" -f - \. <<'DOCKERFILE'\n\s+FROM scratch\n\s+COPY \. \/\n\s+DOCKERFILE\n/);
  assert.doesNotMatch(impressao, /FROM (?!scratch)/, 'nenhuma imagem base no cálculo');
  assert.match(impressao, /node scripts\/impressao-do-codigo\.mjs --json "\$RUNNER_TEMP\/contexto" > "\$RUNNER_TEMP\/impressao-do-codigo\.json"/);
  assert.match(impressao, /conferir-versao-servida\.mjs esperada "\$RUNNER_TEMP\/impressao-do-codigo\.json"/);
  assert.match(impressao, /impressao: \$\{\{ steps\.calcular\.outputs\.impressao \}\}/);

  const deploy = fluxo.slice(fluxo.indexOf('  deploy:'));
  assert.match(deploy, /needs: \[portao, impressao\]/);
  assert.match(deploy, /if: \$\{\{ !cancelled\(\) && needs\.portao\.result == 'success' && \(github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'\) && github\.ref == 'refs\/heads\/master' \}\}/);
  assert.match(deploy, /SITE: https:\/\/consultoriaflowfoods\.com\.br/);
  const antes = deploy.indexOf('conferir-versao-servida.mjs antes');
  const disparo = deploy.indexOf('node scripts/disparar-deploy.mjs');
  const depois = deploy.indexOf('conferir-versao-servida.mjs depois');
  assert.ok(antes > -1 && disparo > antes && depois > disparo, 'antes → deploy → depois');
  const passoAntes = deploy.slice(deploy.lastIndexOf('- name:', antes), antes);
  assert.match(passoAntes, /continue-on-error: true/);
  const passoDepois = deploy.slice(deploy.lastIndexOf('- name:', depois), depois);
  assert.match(passoDepois, /if: steps\.deploy\.outputs\.situacao == 'done' && env\.IMPRESSAO_ESPERADA != ''/);
  assert.match(deploy.slice(deploy.lastIndexOf('- name:', disparo), disparo), /id: deploy/);
  assert.doesNotMatch(deploy, /secrets\.[A-Z_]+ *\}\}[^\n]*\n[^\n]*conferir-versao-servida/, 'a conferência não recebe segredo');
});

test('Dockerfile: impressão logo depois do COPY do build e servida pela imagem final', () => {
  const docker = ler('Dockerfile');
  const build = docker.slice(docker.indexOf('AS build'), docker.indexOf('AS runner'));
  const copia = build.indexOf('COPY . .');
  const calculo = build.indexOf('RUN node scripts/impressao-do-codigo.mjs --json . > /tmp/impressao-do-codigo.json');
  const compila = build.indexOf('RUN npm run build');
  assert.ok(copia > -1 && calculo > copia && compila > calculo, 'COPY . . → impressão → npm run build');
  assert.match(build, /\|\| echo '\{"impressao":"indisponivel"\}' > \/tmp\/impressao-do-codigo\.json/);
  const final = docker.slice(docker.indexOf('AS runner'));
  assert.match(final, /COPY --from=build \/tmp\/impressao-do-codigo\.json \.\/impressao-do-codigo\.json/);
  assert.equal(docker.lastIndexOf('FROM '), docker.indexOf('FROM node:22-alpine AS runner'), 'a imagem servida é o último estágio');
  assert.equal(existsSync(join(raizDoRepo, 'Dockerfile.dockerignore')), false, 'o .dockerignore da raiz vale para os dois cálculos');
});
