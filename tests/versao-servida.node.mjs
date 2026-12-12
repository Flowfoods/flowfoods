// Decisão 550 (ENG-IA): impressão do código servida e conferida depois do deploy. HTTP inteiramente simulado; nenhum
// teste acessa o site.
import assert from 'node:assert/strict';
import { execFile as executarArquivo, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { arquivosDoContexto, impressaoDoCodigo, manifestoDoContexto, PARTE_DA_RAIZ } from '../scripts/impressao-do-codigo.mjs';
import {
  commitDoLsRemote, conferirAntes, conferirDepois, configDoAmbiente, lerEsperada, lerPontaDaMaster, origemDoSite,
  PAGINAS_DE_SAUDE, partesDiferentes, PRAZO_DA_REQUISICAO_MS, PRAZO_DEPOIS_MS, repositorioPublico, versaoNoAr,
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

test('impressão: a lista sai na ordem do caminho inteiro, qualquer que seja a ordem em que as pastas são lidas', () => {
  const pasta = contexto({ ...BASE, 'src/m.ts': 'm', 'src/b/a.ts': 'a', 'src/b-c.ts': 'bc', 'z.json': '{}', 'a/b.txt': 'b', 'Z.txt': 'Z' });
  try {
    const normal = arquivosDoContexto(pasta);
    // A visita entrega "src/b/…" antes de "src/b-c.ts" (a pasta "b" vem antes do arquivo "b-c.ts"); pelo caminho
    // inteiro, "-" vem antes de "/". Mesmo com cada pasta lida em ordem, só a ordenação do fim acerta.
    assert.deepEqual(normal.filter((c) => c.startsWith('src/')), ['src/a.ts', 'src/b-c.ts', 'src/b/a.ts', 'src/b/c.ts', 'src/m.ts']);
    assert.deepEqual(normal, [...normal].sort(), 'ordem das unidades de código');
    const invertida = arquivosDoContexto(pasta, (caminho) => readdirSync(caminho).reverse());
    assert.deepEqual(invertida, normal, 'outra ordem de leitura das pastas, mesma lista');
    assert.equal(normal.length, 10);
  } finally { rmSync(pasta, { recursive: true }); }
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
  // JSON válido, com a impressão certa, mas maior que 64 KB: o limite é o que barra.
  const grandeValido = simulado({ '/api/versao': () => json({ ...ESPERADA, enchimento: 'x'.repeat(70_000) }) });
  assert.deepEqual(await versaoNoAr(config.site, 'gv', grandeValido.deps), { impressao: null, motivo: 'resposta fora do formato' });
  const lenta = simulado({ '/api/versao': () => new Promise(() => {}) });
  assert.deepEqual(await versaoNoAr(config.site, 'l', lenta.deps), { impressao: null, motivo: 'sem resposta no prazo' });
  // Passou do limite e o servidor não fecha: a leitura para ali (e cancela o corpo), sem esperar o prazo.
  let cancelado = false;
  const travada = simulado({
    '/api/versao': () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(70_000)); }, cancel() { cancelado = true; } }), { status: 200 }),
  });
  assert.deepEqual(await versaoNoAr(config.site, 't', { ...travada.deps, prazoMs: 5_000 }), { impressao: null, motivo: 'resposta fora do formato' });
  assert.equal(cancelado, true, 'o corpo é cancelado');
});

test('antes do deploy: só registra (igual, diferente ou indisponível) e nunca falha', async () => {
  for (const [resposta, situacao, trecho] of [
    [json(ESPERADA), 'igual', /já servia o código aprovado/],
    [json(OUTRA), 'diferente', /partes diferentes: src\)/],
    [json({}, 502), 'indisponivel', /HTTP 502/],
  ]) {
    const s = simulado({ '/api/versao': resposta });
    assert.deepEqual(await conferirAntes(config, s.deps), { exitCode: 0, situacao, ponta: null });
    assert.match(s.resumos()[0], trecho);
    assert.doesNotMatch(s.resumos()[0], /ponta|master/, 'sem commit da execução, nada sobre a master');
  }
});

const COMMIT_A = 'a'.repeat(40);
const COMMIT_B = 'b'.repeat(40);
const COMMIT_C = 'c'.repeat(40);
const REPOSITORIO = 'https://github.com/Exemplo/repo.git';

test('antes do deploy: lê a ponta da master junto com a versão no ar e a devolve para o passo da conferência', async () => {
  for (const [ponta, devolvida, trecho] of [
    [COMMIT_A, COMMIT_A, /A ponta da master é este commit \(aaaaaaaa\)\./],
    [COMMIT_B, COMMIT_B, /A master já está em bbbbbbbb, não neste commit \(aaaaaaaa\): o painel publica a ponta da master na hora do clone, então este deploy vai publicar a ponta de então \(agora bbbbbbbb\), não este commit\./],
    [null, null, /A ponta da master não pôde ser lida\./],
    ['B'.repeat(40), null, /não pôde ser lida/],
  ]) {
    const pedidas = [];
    const s = simulado({ '/api/versao': json(ESPERADA) });
    const r = await conferirAntes({ ...config, commit: COMMIT_A, repositorio: REPOSITORIO }, { ...s.deps, pontaDaMaster: async (url) => { pedidas.push(url); return ponta; } });
    assert.deepEqual(r, { exitCode: 0, situacao: 'igual', ponta: devolvida });
    assert.deepEqual(pedidas, [REPOSITORIO]);
    assert.match(s.resumos()[0], trecho);
  }
  // As duas leituras andam juntas: a versão só responde depois que a ponta foi pedida. Em sequência, ela esperaria o
  // prazo e sairia "indisponível".
  let liberar;
  const pedida = new Promise((ok) => { liberar = ok; });
  const s = simulado({ '/api/versao': () => pedida.then(() => json(ESPERADA)) });
  const r = await conferirAntes({ ...config, commit: COMMIT_A, repositorio: REPOSITORIO }, { ...s.deps, prazoMs: 2_000, pontaDaMaster: async () => { liberar(); return COMMIT_A; } });
  assert.equal(r.situacao, 'igual');
  // Ponta que lança não derruba o passo.
  const t = simulado({ '/api/versao': json(ESPERADA) });
  assert.deepEqual(await conferirAntes({ ...config, commit: COMMIT_A, repositorio: REPOSITORIO }, { ...t.deps, pontaDaMaster: async () => { throw new Error('x'); } }),
    { exitCode: 0, situacao: 'igual', ponta: null });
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

test('depois do deploy: código certo com página de entrada fora do ar até o prazo também falha', async () => {
  const s = simulado({ '/api/versao': json(ESPERADA), '/': html(), '/entrar': html(500) });
  assert.deepEqual(await conferirDepois(config, s.deps), { exitCode: 1, situacao: 'paginas_falharam', tentativas: 1 });
  assert.equal(s.chamadas.filter((c) => c.url && new URL(c.url).pathname === '/entrar').length, 7, 'lida a cada 10 s até o prazo');
  assert.match(s.resumos().at(-1), /até o prazo \(7 leituras\): \/entrar respondeu HTTP 500/);
});

test('depois do deploy: falha passageira nas páginas de entrada é lida de novo dentro do prazo', async () => {
  const s = simulado({ '/api/versao': json(ESPERADA), '/': html(), '/entrar': [html(502), new Error('rede'), html()] });
  assert.deepEqual(await conferirDepois(config, s.deps), { exitCode: 0, situacao: 'confere', tentativas: 1 });
  assert.equal(s.chamadas.filter((c) => c.url && new URL(c.url).pathname === '/entrar').length, 3);
});

test('depois do deploy: página de entrada redirecionando (3xx) não conta como no ar', async () => {
  const s = simulado({ '/api/versao': json(ESPERADA), '/': () => new Response(null, { status: 301, headers: { Location: 'https://outro.test/' } }), '/entrar': html() });
  assert.deepEqual(await conferirDepois(config, s.deps), { exitCode: 1, situacao: 'paginas_falharam', tentativas: 1 });
  assert.match(s.resumos().at(-1), /\/ respondeu HTTP 301/);
});

test('depois do deploy: se a master já estava em outro commit no disparo, o vermelho diz por quê e pede para não repetir', async () => {
  const pedidas = [];
  const s = simulado({ '/api/versao': json(OUTRA) });
  const comDisparo = { ...config, commit: COMMIT_A, repositorio: REPOSITORIO, pontaNoDisparo: COMMIT_B };
  const r = await conferirDepois(comDisparo, { ...s.deps, pontaDaMaster: async (url) => { pedidas.push(url); return COMMIT_C; } });
  assert.deepEqual(r, { exitCode: 1, situacao: 'master_avancou', tentativas: 7 });
  assert.deepEqual(pedidas, [], 'a ponta do disparo decide; a de agora nem é lida');
  assert.match(s.resumos().at(-1), /NÃO confere com este commit \(aaaaaaaa.*A master já estava em bbbbbbbb quando o deploy foi disparado.*Não repita este deploy: a conferência fica com a execução mais nova da master \(a de bbbbbbbb ou uma posterior\), se o portão dela passar\./);

  // No disparo, a ponta era este commit: a master ter andado depois não é a causa nem autoriza dizer "não repita".
  const t = simulado({ '/api/versao': json(OUTRA) });
  const depoisDoDisparo = await conferirDepois({ ...comDisparo, pontaNoDisparo: COMMIT_A }, { ...t.deps, pontaDaMaster: async () => COMMIT_C });
  assert.equal(depoisDoDisparo.situacao, 'nao_confere');
  assert.match(t.resumos().at(-1), /No disparo, a master estava neste commit \(aaaaaaaa\); depois ela avançou para cccccccc\. Confira no painel qual commit foi publicado antes de repetir o deploy\./);
  assert.doesNotMatch(t.resumos().at(-1), /Não repita/);

  // Ponta do disparo desconhecida (ou fora do formato) e master em outro commit agora: só a suspeita, com a ressalva.
  for (const pontaNoDisparo of [null, undefined, 'B'.repeat(40)]) {
    const u = simulado({ '/api/versao': json(OUTRA) });
    const incerta = await conferirDepois({ ...comDisparo, pontaNoDisparo }, { ...u.deps, pontaDaMaster: async () => COMMIT_C });
    assert.equal(incerta.situacao, 'nao_confere');
    assert.match(u.resumos().at(-1), /A master está agora em cccccccc, e a ponta no disparo não foi lida\. Se ela já estava lá no disparo, o painel publicou cccccccc/);
  }

  // Ponta de agora igual ao commit, ou ilegível com a do disparo neste commit: o vermelho de sempre, sem falar da master.
  for (const [pontaNoDisparo, pontaAgora] of [[COMMIT_A, COMMIT_A], [COMMIT_A, null], [null, COMMIT_A]]) {
    const v = simulado({ '/api/versao': json(OUTRA) });
    assert.equal((await conferirDepois({ ...comDisparo, pontaNoDisparo }, { ...v.deps, pontaDaMaster: async () => pontaAgora })).situacao, 'nao_confere');
    assert.doesNotMatch(v.resumos().at(-1), /master/);
  }

  // Nenhuma das duas leituras da ponta deu certo: o resumo diz isso e pede para conferir no painel, sem "não repita".
  for (const pontaNoDisparo of [null, 'B'.repeat(40)]) {
    const n = simulado({ '/api/versao': json(OUTRA) });
    assert.equal((await conferirDepois({ ...comDisparo, pontaNoDisparo }, { ...n.deps, pontaDaMaster: async () => null })).situacao, 'nao_confere');
    assert.match(n.resumos().at(-1), /A ponta da master não pôde ser lida, nem no disparo nem agora\. Confira no painel qual commit foi publicado antes de repetir o deploy\.$/);
    assert.doesNotMatch(n.resumos().at(-1), /Não repita/);
  }
  // Sem o commit da execução, nem essa nota: não há ponta a comparar.
  const semCommit = simulado({ '/api/versao': json(OUTRA) });
  await conferirDepois({ ...config, repositorio: REPOSITORIO }, { ...semCommit.deps, pontaDaMaster: async () => null });
  assert.doesNotMatch(semCommit.resumos().at(-1), /master/);

  // Sem o commit da execução, a ponta do disparo não vale nada.
  const w = simulado({ '/api/versao': json(OUTRA) });
  assert.equal((await conferirDepois({ ...config, pontaNoDisparo: COMMIT_B }, w.deps)).situacao, 'nao_confere');

  // Conferiu: nem pergunta a ponta, mesmo com a master em outro commit no disparo (a mesma impressão está no ar).
  let perguntou = false;
  const x = simulado({ '/api/versao': json(ESPERADA), '/': html(), '/entrar': html() });
  assert.equal((await conferirDepois(comDisparo, { ...x.deps, pontaDaMaster: async () => { perguntou = true; return null; } })).situacao, 'confere');
  assert.equal(perguntou, false);
});

test('ponta da master: git fora do checkout, sem configuração nem token; só um commit válido conta', async () => {
  assert.equal(repositorioPublico({ GITHUB_REPOSITORY: 'Flowfoods/flowfoods' }), 'https://github.com/Flowfoods/flowfoods.git');
  for (const ruim of [{}, { GITHUB_REPOSITORY: 'x' }, { GITHUB_REPOSITORY: 'x/y;z' }, { GITHUB_SERVER_URL: 'http://github.com', GITHUB_REPOSITORY: 'x/y' },
    { GITHUB_SERVER_URL: 'https://u:s@github.com', GITHUB_REPOSITORY: 'x/y' }]) assert.equal(repositorioPublico(ruim), null, JSON.stringify(ruim));
  const sha = 'c'.repeat(40);
  assert.equal(commitDoLsRemote(`${sha}\trefs/heads/master\n`), sha);
  for (const ruim of ['', 'erro', `${'C'.repeat(40)}\trefs/heads/master\n`, `${sha}\trefs/heads/mestre\n`, `${sha.slice(1)}\trefs/heads/master\n`]) {
    assert.equal(commitDoLsRemote(ruim), null, ruim);
  }

  const chamadas = [];
  const execFile = (cmd, args, opcoes, fim) => {
    chamadas.push({ cmd, args, opcoes, vazia: readdirSync(opcoes.cwd).length === 0 });
    fim(null, `${sha}\trefs/heads/master\n`);
  };
  assert.equal(await lerPontaDaMaster('https://github.com/x/y.git', { execFile }), sha);
  const [{ cmd, args, opcoes, vazia }] = chamadas;
  assert.equal(cmd, 'git');
  assert.deepEqual(args, ['ls-remote', 'https://github.com/x/y.git', 'refs/heads/master']);
  assert.equal(join(opcoes.cwd, '..'), tmpdir(), 'uma pasta nova dentro da pasta temporária');
  assert.equal(vazia, true, 'a pasta começa vazia');
  assert.equal(existsSync(opcoes.cwd), false, 'e é apagada no fim');
  assert.equal(opcoes.cwd.startsWith(raizDoRepo.replace(/\/$/, '')), false, 'fora do checkout, que guarda o token do Actions');
  assert.deepEqual(Object.keys(opcoes.env).sort(), ['GIT_CEILING_DIRECTORIES', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_TERMINAL_PROMPT', 'HOME', 'PATH'],
    'nenhuma outra variável, nenhum token');
  assert.equal(opcoes.env.HOME, opcoes.cwd, 'a casa é a pasta nova: nenhum .netrc');
  assert.equal(opcoes.env.GIT_CEILING_DIRECTORIES, tmpdir(), 'não sobe de pasta atrás de um repositório');
  assert.equal(opcoes.env.GIT_CONFIG_GLOBAL, '/dev/null');
  assert.equal(opcoes.env.GIT_CONFIG_NOSYSTEM, '1');
  assert.equal(opcoes.env.GIT_TERMINAL_PROMPT, '0');
  assert.ok(opcoes.timeout > 0 && opcoes.timeout <= PRAZO_DA_REQUISICAO_MS);
  const falhas = [];
  assert.equal(await lerPontaDaMaster('https://github.com/x/y.git', { execFile: (c, a, o, fim) => { falhas.push(o.cwd); fim(new Error('saída 128')); } }), null);
  assert.equal(existsSync(falhas[0]), false, 'apagada também na falha');
  assert.equal(await lerPontaDaMaster('https://github.com/x/y.git', { execFile: () => { throw new Error('spawn'); } }), null);
});

test('configuração do ambiente: commit, repositório e ponta do disparo vêm das variáveis do workflow', () => {
  const env = {
    SITE: 'https://exemplo.test/x', IMPRESSAO_ESPERADA: JSON.stringify(ESPERADA), GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '2',
    GITHUB_SHA: COMMIT_A, GITHUB_REPOSITORY: 'Exemplo/repo', PONTA_NO_DISPARO: COMMIT_B,
  };
  assert.deepEqual(configDoAmbiente('depois', env), {
    site: 'https://exemplo.test', esperada: ESPERADA, marca: '42-2-depois', commit: COMMIT_A, repositorio: REPOSITORIO, pontaNoDisparo: COMMIT_B,
  });
  assert.equal(configDoAmbiente('antes', { ...env, GITHUB_RUN_ID: undefined, GITHUB_RUN_ATTEMPT: undefined }).marca, 'local-1-antes');
  for (const ruim of [undefined, '', 'A'.repeat(40), COMMIT_A.slice(1), `${COMMIT_A}\n`]) {
    const c = configDoAmbiente('depois', { ...env, GITHUB_SHA: ruim, PONTA_NO_DISPARO: ruim });
    assert.equal(c.commit, null, JSON.stringify(ruim));
    assert.equal(c.pontaNoDisparo, null, JSON.stringify(ruim));
  }
  assert.equal(configDoAmbiente('depois', { ...env, GITHUB_REPOSITORY: 'x' }).repositorio, null);
  assert.throws(() => configDoAmbiente('depois', { ...env, IMPRESSAO_ESPERADA: '' }), /impressao_invalida/);
  assert.throws(() => configDoAmbiente('depois', { ...env, SITE: 'ftp://exemplo.test' }), /site_invalido/);
});

test('linha de comando: o "depois" entrega ao conferidor a configuração inteira do ambiente, com a ponta do disparo', () => {
  // O vermelho pela linha de comando só sai no prazo real (6 min); aqui fica a ligação, e o teste de configDoAmbiente
  // garante que a ponta do disparo está na configuração.
  const fonte = ler('scripts/conferir-versao-servida.mjs');
  assert.match(fonte, /\} else if \(modo === 'depois'\) \{\n\s*process\.exitCode = \(await conferirDepois\(configDoAmbiente\(modo, process\.env\), \{ resumo \}\)\)\.exitCode;\n/);
});

test('linha de comando: "antes" entrega a ponta da master ao workflow; "depois" confere; o git não recebe token', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'linha-de-comando-'));
  const servidas = [];
  const servidor = createServer((pedido, resposta) => {
    const caminho = new URL(pedido.url, 'http://x').pathname;
    servidas.push(caminho);
    if (caminho === '/api/versao') { resposta.writeHead(200, { 'Content-Type': 'application/json' }); resposta.end(JSON.stringify(ESPERADA)); return; }
    resposta.writeHead(PAGINAS_DE_SAUDE.includes(caminho) ? 200 : 404, { 'Content-Type': 'text/html' });
    resposta.end('<!doctype html><title>ok</title>');
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  try {
    // Um "git" de mentira no PATH: registra onde e com que variáveis rodou e responde a ponta B.
    const bin = join(pasta, 'bin');
    mkdirSync(bin);
    const registro = join(pasta, 'registro.txt');
    writeFileSync(join(bin, 'git'), `#!/bin/sh\n{ printf 'cwd=%s\\n' "$PWD"; printf 'args=%s\\n' "$*"; export -p; } > '${registro}'\nprintf '%s\\trefs/heads/master\\n' ${COMMIT_B}\n`, { mode: 0o755 });
    const saida = join(pasta, 'saida');
    const sumario = join(pasta, 'sumario');
    const env = {
      PATH: bin, SITE: `http://127.0.0.1:${servidor.address().port}`, IMPRESSAO_ESPERADA: JSON.stringify(ESPERADA),
      GITHUB_SHA: COMMIT_A, GITHUB_REPOSITORY: 'Exemplo/repo', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1',
      GITHUB_OUTPUT: saida, GITHUB_STEP_SUMMARY: sumario, GITHUB_TOKEN: 'token-de-mentira',
    };
    const script = join(raizDoRepo, 'scripts/conferir-versao-servida.mjs');
    const rodar = (modo, extra = {}) => new Promise((ok) => {
      executarArquivo(process.execPath, [script, modo], { env: { ...env, ...extra }, encoding: 'utf8' }, (erro, stdout) => ok({ codigo: erro ? erro.code : 0, stdout }));
    });

    const antes = await rodar('antes');
    assert.equal(antes.codigo, 0);
    assert.equal(readFileSync(saida, 'utf8'), `ponta=${COMMIT_B}\n`);
    assert.match(antes.stdout, /já servia o código aprovado.*A master já está em bbbbbbbb, não neste commit \(aaaaaaaa\)/);
    assert.equal(readFileSync(sumario, 'utf8'), antes.stdout);
    const rodou = readFileSync(registro, 'utf8');
    assert.match(rodou, /^args=ls-remote https:\/\/github\.com\/Exemplo\/repo\.git refs\/heads\/master$/m);
    const cwd = rodou.match(/^cwd=(.*)$/m)[1];
    assert.equal(join(cwd, '..'), tmpdir());
    assert.equal(existsSync(cwd), false, 'a pasta do git foi apagada');
    assert.doesNotMatch(rodou, /token-de-mentira|GITHUB_TOKEN|GITHUB_/, 'o git não recebe nenhuma variável do Actions');
    assert.match(rodou, new RegExp(`HOME='?${cwd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?$`, 'm'));

    const depois = await rodar('depois', { PONTA_NO_DISPARO: COMMIT_B, GITHUB_OUTPUT: join(pasta, 'saida-depois') });
    assert.equal(depois.codigo, 0);
    assert.match(depois.stdout, /confere com o código aprovado .* na 1ª leitura/);
    assert.deepEqual(servidas, ['/api/versao', '/api/versao', '/', '/entrar']);

    const semImpressao = await rodar('antes', { IMPRESSAO_ESPERADA: '' });
    assert.equal(semImpressao.codigo, 0, '"antes" nunca falha');
  } finally {
    servidor.close();
    rmSync(pasta, { recursive: true, force: true });
  }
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
  assert.match(passoAntes, /id: antes\n/);
  const passoDepois = deploy.slice(deploy.lastIndexOf('- name:', depois), depois);
  assert.match(passoDepois, /if: steps\.deploy\.outputs\.situacao == 'done' && env\.IMPRESSAO_ESPERADA != ''/);
  assert.match(passoDepois, /\n {8}env:\n {10}PONTA_NO_DISPARO: \$\{\{ steps\.antes\.outputs\.ponta \}\}\n/, 'a ponta lida antes do disparo chega à conferência');
  assert.match(deploy.slice(deploy.lastIndexOf('- name:', disparo), disparo), /id: deploy/);
  assert.doesNotMatch(deploy, /secrets\.[A-Z_]+ *\}\}[^\n]*\n[^\n]*conferir-versao-servida/, 'a conferência não recebe segredo');
});

test('workflow: segredo só no passo que dispara o deploy; o job da impressão só lê o repositório', () => {
  const fluxo = ler('.github/workflows/deploy.yml');
  const linhas = fluxo.split('\n');
  // Segredo do repositório ou o token do próprio GitHub: os dois só no passo do disparo.
  const usos = linhas.flatMap((linha, i) => (/\bsecrets\b|\bgithub\.token\b/.test(linha) ? [i] : []));
  assert.ok(usos.length > 0);
  for (const i of usos) {
    let j = i;
    while (j >= 0 && !/^ {6}- /.test(linhas[j]) && !/^ {2}[a-z_-]+:\s*$/.test(linhas[j])) j -= 1;
    assert.match(linhas[j] ?? '', /^ {6}- name: Disparar e acompanhar o deploy$/, `segredo fora do passo do disparo, na linha ${i + 1}`);
  }
  const impressao = fluxo.slice(fluxo.indexOf('  impressao:'), fluxo.indexOf('  deploy:'));
  assert.match(impressao, /\n {4}permissions:\n {6}contents: read\n/);
});

test('workflow: o prazo do passo e do job cobre a espera da conferência', () => {
  const fluxo = ler('.github/workflows/deploy.yml');
  const deploy = fluxo.slice(fluxo.indexOf('  deploy:'));
  const passo = deploy.slice(deploy.indexOf('- name: Conferir a versão servida'));
  const minutosDoPasso = Number(passo.match(/timeout-minutes: (\d+)/)[1]);
  // A espera (6 min) mais a última leitura da versão, uma das páginas (duas leituras) e a ponta da master.
  assert.ok(minutosDoPasso * 60_000 >= PRAZO_DEPOIS_MS + 4 * PRAZO_DA_REQUISICAO_MS, `passo de ${minutosDoPasso} min`);
  const minutosDoJob = Number(deploy.match(/^ {4}timeout-minutes: (\d+)/m)[1]);
  const minutosDoAntes = Number(deploy.slice(deploy.indexOf('- name: Versão no ar antes do deploy')).match(/timeout-minutes: (\d+)/)[1]);
  // O disparo: o pedido ao painel (prazo próprio) e o acompanhamento (MAX_WAIT_MS), lidos do próprio script.
  const disparo = ler('scripts/disparar-deploy.mjs');
  const minutosAcompanhando = Number(disparo.match(/^const MAX_WAIT_MS = (\d+) \* 60_000;$/m)[1]);
  const segundosDoPedido = Number(disparo.match(/\}, config\.requestTimeoutMs \?\? (\d+)_000, false\);/)[1]);
  const preparacao = 60; // checkout e Node, sem prazo próprio
  const segundos = preparacao + minutosDoAntes * 60 + segundosDoPedido + minutosAcompanhando * 60 + minutosDoPasso * 60;
  assert.ok(minutosDoJob * 60 >= segundos, `job de ${minutosDoJob} min para ${segundos} s de passos`);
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
