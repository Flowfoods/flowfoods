/**
 * Conferência da versão servida (ENG-IA, decisão 550), nos jobs do workflow "Portão e deploy".
 *
 *   esperada <arquivo>  valida a impressão que o CI calculou do commit (contexto montado pelo Docker, mesmo
 *                       `.dockerignore`) e a entrega como saída do job.
 *   antes               ANTES do disparo, lê /api/versao e a ponta pública da master, ao mesmo tempo. Registra se o
 *                       código aprovado já estava no ar (só observação, para medir quantos deploys um filtro futuro
 *                       deixaria de fazer) e entrega a ponta ao passo "depois" (saída `ponta`). Nunca falha e espera
 *                       no máximo 15 s.
 *   depois              DEPOIS do deploy, espera /api/versao servir a impressão esperada (até 6 min) e as páginas de
 *                       entrada responderem 200 (repetidas dentro do mesmo prazo). Falha (código 1) se o site não
 *                       servir o código aprovado. Se a master já estava em outro commit no disparo, o painel publicou
 *                       a ponta dela, e o resumo diz isso e que este deploy não deve ser repetido.
 *
 * Não lê segredo, não manda credencial e não repete o deploy: só lê páginas públicas do site e a ponta pública da master
 * (git ls-remote numa pasta nova, fora do checkout, sem configuração, token nem `.netrc`).
 */
import { execFile } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const IMPRESSAO = /^v1:[0-9a-f]{64}$/;
const NOME_DA_PARTE = /^[\p{L}\p{N}._@() -]{1,64}$/u;
const RESUMO_DA_PARTE = /^[0-9a-f]{12}$/;
const MAXIMO_DE_PARTES = 64;
const MAXIMO_DO_CORPO = 65_536;
export const PAGINAS_DE_SAUDE = ['/', '/entrar'];
export const PRAZO_DEPOIS_MS = 6 * 60_000;
export const INTERVALO_MS = 10_000;
export const PRAZO_DA_REQUISICAO_MS = 15_000;
const COMMIT = /^[0-9a-f]{40}$/;

/** O site público, só a origem (sem caminho, credencial ou fragmento). */
export function origemDoSite(valor) {
  let url;
  try { url = new URL(valor); } catch { throw new Error('site_invalido'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('site_invalido');
  return url.origin;
}

function partesValidas(partes) {
  if (!partes || typeof partes !== 'object' || Array.isArray(partes)) return null;
  const entradas = Object.entries(partes);
  if (entradas.length === 0 || entradas.length > MAXIMO_DE_PARTES) return null;
  if (!entradas.every(([nome, resumo]) => NOME_DA_PARTE.test(nome) && typeof resumo === 'string' && RESUMO_DA_PARTE.test(resumo))) return null;
  return Object.fromEntries(entradas);
}

/** A impressão calculada no CI: o mesmo formato que a imagem grava. Fora dele, erro (o job da impressão falha). */
export function lerEsperada(texto) {
  let dado;
  try { dado = JSON.parse(texto); } catch { throw new Error('impressao_invalida'); }
  const partes = partesValidas(dado?.partes);
  if (!dado || typeof dado.impressao !== 'string' || !IMPRESSAO.test(dado.impressao) || !partes
    || !Number.isSafeInteger(dado.arquivos) || dado.arquivos < 1) throw new Error('impressao_invalida');
  return { impressao: dado.impressao, arquivos: dado.arquivos, partes };
}

/** As partes (pastas da raiz) cujo resumo difere, entrou ou saiu. */
export function partesDiferentes(esperadas, servidas) {
  const nomes = new Set([...Object.keys(esperadas ?? {}), ...Object.keys(servidas ?? {})]);
  return [...nomes].sort().filter((nome) => esperadas?.[nome] !== servidas?.[nome]);
}

async function obter(fetcher, url, prazoMs) {
  const controle = new AbortController();
  let relogio;
  try {
    return await Promise.race([
      (async () => {
        const resposta = await fetcher(url, { method: 'GET', redirect: 'manual', cache: 'no-store', headers: { Accept: 'application/json, text/html' }, signal: controle.signal });
        const leitor = resposta.body?.getReader();
        let tamanho = 0;
        const partes = [];
        if (leitor) {
          for (;;) {
            const { done, value } = await leitor.read();
            if (done) break;
            tamanho += value.byteLength;
            if (tamanho > MAXIMO_DO_CORPO) { await leitor.cancel().catch(() => {}); break; }
            partes.push(value);
          }
        }
        return { status: resposta.status, corpo: tamanho > MAXIMO_DO_CORPO ? null : Buffer.concat(partes).toString('utf8') };
      })(),
      new Promise((_, rejeitar) => { relogio = setTimeout(() => { controle.abort(); rejeitar(new Error('prazo')); }, prazoMs); }),
    ]);
  } finally { clearTimeout(relogio); }
}

/** O que o site serve agora em /api/versao: a impressão, ou o motivo de não haver uma. Nunca lança. */
export async function versaoNoAr(site, marca, deps = {}) {
  const fetcher = deps.fetch ?? globalThis.fetch;
  const url = new URL('/api/versao', site);
  url.searchParams.set('ci', marca);
  try {
    const { status, corpo } = await obter(fetcher, url.href, deps.prazoMs ?? PRAZO_DA_REQUISICAO_MS);
    if (status !== 200) return { impressao: null, motivo: `HTTP ${status}` };
    let dado;
    try { dado = JSON.parse(corpo ?? ''); } catch { return { impressao: null, motivo: 'resposta fora do formato' }; }
    if (typeof dado?.impressao === 'string' && IMPRESSAO.test(dado.impressao)) {
      return { impressao: dado.impressao, arquivos: Number.isSafeInteger(dado.arquivos) ? dado.arquivos : null, partes: partesValidas(dado.partes) ?? {} };
    }
    return { impressao: null, motivo: typeof dado?.motivo === 'string' && /^[a-z]{1,20}$/.test(dado.motivo) ? `sem impressão (${dado.motivo})` : 'resposta fora do formato' };
  } catch (erro) {
    return { impressao: null, motivo: erro?.message === 'prazo' ? 'sem resposta no prazo' : 'sem conexão' };
  }
}

const curta = (impressao) => (impressao ? `${impressao.slice(0, 15)}…` : '—');
const leituras = (n) => `${n} ${n === 1 ? 'leitura' : 'leituras'}`;
const commitCurto = (commit) => commit.slice(0, 8);
const commitValido = (valor) => (typeof valor === 'string' && COMMIT.test(valor) ? valor : null);

/** O endereço público do repositório, a partir das variáveis do Actions; fora do formato, nenhum. */
export function repositorioPublico(env) {
  const servidor = env.GITHUB_SERVER_URL ?? 'https://github.com';
  const repositorio = env.GITHUB_REPOSITORY ?? '';
  if (!/^https:\/\/[a-z0-9.-]+$/.test(servidor) || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repositorio)) return null;
  return `${servidor}/${repositorio}.git`;
}

/** O commit da linha "sha<TAB>refs/heads/master" do `git ls-remote`; fora disso, nenhum. */
export function commitDoLsRemote(texto) {
  const linha = String(texto ?? '').split('\n').find((l) => l.endsWith('\trefs/heads/master'));
  const commit = linha?.split('\t')[0];
  return commit && COMMIT.test(commit) ? commit : null;
}

/**
 * A ponta pública da master agora. O `git` roda numa pasta nova e vazia, que também é a casa do processo: fora do
 * checkout (que guarda o token do Actions na configuração local), sem configuração global ou do sistema, sem subir de
 * pasta atrás de um repositório e sem `.netrc`. O pedido vai sem credencial. Qualquer falha devolve null; a pasta é
 * apagada no fim.
 */
export function lerPontaDaMaster(url, deps = {}) {
  const executar = deps.execFile ?? execFile;
  return new Promise((ok) => {
    let pasta;
    const fim = (commit) => {
      if (pasta) { try { rmSync(pasta, { recursive: true, force: true }); } catch { /* o sistema limpa a pasta temporária */ } }
      ok(commit);
    };
    try {
      pasta = mkdtempSync(join(tmpdir(), 'ponta-da-master-'));
      executar('git', ['ls-remote', url, 'refs/heads/master'], {
        cwd: pasta,
        timeout: deps.prazoMs ?? PRAZO_DA_REQUISICAO_MS,
        env: {
          PATH: process.env.PATH ?? '', HOME: pasta, GIT_CEILING_DIRECTORIES: tmpdir(),
          GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
        },
      }, (erro, saida) => fim(erro ? null : commitDoLsRemote(saida)));
    } catch { fim(null); }
  });
}

/** A ponta da master por `deps.pontaDaMaster` (testes) ou pelo `git`; só um commit válido conta, e nunca lança. */
async function pontaDaMaster(config, deps) {
  if (!config.commit || !config.repositorio) return null;
  try {
    return commitValido(await (deps.pontaDaMaster ?? ((url) => lerPontaDaMaster(url, deps)))(config.repositorio));
  } catch { return null; }
}

/**
 * Antes do deploy: só registra o que está no ar e a ponta da master, lidas ao mesmo tempo. A ponta volta para o passo
 * entregar ao "depois", que assim sabe o que o painel ia publicar quando o deploy foi disparado.
 */
export async function conferirAntes(config, deps = {}) {
  const resumo = deps.resumo ?? (() => {});
  const [noAr, ponta] = await Promise.all([versaoNoAr(config.site, config.marca, deps), pontaDaMaster(config, deps)]);
  const situacao = !noAr.impressao ? 'indisponivel' : noAr.impressao === config.esperada.impressao ? 'igual' : 'diferente';
  const texto = {
    igual: `Antes do deploy, o site já servia o código aprovado (${curta(noAr.impressao)}). A impressão não cobre o compose, a imagem base nem as variáveis do painel: só com eles também iguais um filtro futuro poderia pular este deploy.`,
    diferente: `Antes do deploy, o site servia outro código (${curta(noAr.impressao)}; partes diferentes: ${partesDiferentes(config.esperada.partes, noAr.partes).join(', ') || '—'}).`,
    indisponivel: `Antes do deploy, a versão no ar não pôde ser lida (${noAr.motivo}).`,
  }[situacao];
  const sobreAPonta = !config.commit ? ''
    : !ponta ? ' A ponta da master não pôde ser lida.'
    : ponta === config.commit ? ` A ponta da master é este commit (${commitCurto(ponta)}).`
    : ` A master já está em ${commitCurto(ponta)}, não neste commit (${commitCurto(config.commit)}): o painel publica a ponta da master na hora do clone, então este deploy vai publicar a ponta de então (agora ${commitCurto(ponta)}), não este commit.`;
  resumo(texto + sobreAPonta);
  return { exitCode: 0, situacao, ponta };
}

async function paginasDeEntrada(config, deps, fetcher) {
  const falhas = [];
  for (const pagina of PAGINAS_DE_SAUDE) {
    try {
      const { status } = await obter(fetcher, new URL(pagina, config.site).href, deps.prazoMs ?? PRAZO_DA_REQUISICAO_MS);
      if (status !== 200) falhas.push(`${pagina} respondeu HTTP ${status}`);
    } catch (erro) {
      falhas.push(`${pagina} ${erro?.message === 'prazo' ? 'sem resposta no prazo' : 'sem conexão'}`);
    }
  }
  return falhas;
}

/**
 * Depois do deploy: espera o código aprovado no ar e as páginas de entrada respondendo, as duas coisas dentro do mesmo
 * prazo. As páginas são lidas de novo a cada intervalo enquanto houver prazo (uma falha passageira na troca do
 * container não fica vermelha), e ao menos uma vez.
 */
export async function conferirDepois(config, deps = {}) {
  const resumo = deps.resumo ?? (() => {});
  const sleep = deps.sleep ?? ((ms) => new Promise((ok) => setTimeout(ok, ms)));
  const agora = deps.agora ?? (() => performance.now());
  const fetcher = deps.fetch ?? globalThis.fetch;
  const prazo = agora() + (config.prazoMs ?? PRAZO_DEPOIS_MS);
  const intervalo = config.intervaloMs ?? INTERVALO_MS;
  let tentativa = 0;
  let ultima;
  for (;;) {
    tentativa += 1;
    ultima = await versaoNoAr(config.site, `${config.marca}-${tentativa}`, deps);
    if (ultima.impressao === config.esperada.impressao) break;
    if (agora() + intervalo > prazo) {
      const detalhe = ultima.impressao
        ? `servia ${curta(ultima.impressao)}; partes diferentes: ${partesDiferentes(config.esperada.partes, ultima.partes).join(', ') || '—'}`
        : ultima.motivo;
      const noDisparo = config.commit ? commitValido(config.pontaNoDisparo) : null;
      if (noDisparo && noDisparo !== config.commit) {
        resumo(`A versão servida NÃO confere com este commit (${commitCurto(config.commit)}, ${curta(config.esperada.impressao)}) depois de ${leituras(tentativa)}: ${detalhe}. `
          + `A master já estava em ${commitCurto(noDisparo)} quando o deploy foi disparado, e o painel publica a ponta da master, não este commit. `
          + `Não repita este deploy: a conferência fica com a execução mais nova da master (a de ${commitCurto(noDisparo)} ou uma posterior), se o portão dela passar.`);
        return { exitCode: 1, situacao: 'master_avancou', tentativas: tentativa };
      }
      // No disparo, a ponta era este commit ou não foi lida: a ponta de agora só orienta, não decide a causa.
      const pontaAgora = await pontaDaMaster(config, deps);
      let nota = '';
      if (pontaAgora && pontaAgora !== config.commit) {
        nota = noDisparo
          ? ` No disparo, a master estava neste commit (${commitCurto(config.commit)}); depois ela avançou para ${commitCurto(pontaAgora)}. Confira no painel qual commit foi publicado antes de repetir o deploy.`
          : ` A master está agora em ${commitCurto(pontaAgora)}, e a ponta no disparo não foi lida. Se ela já estava lá no disparo, o painel publicou ${commitCurto(pontaAgora)} e este deploy não deve ser repetido: confira no painel.`;
      } else if (!pontaAgora && !noDisparo && config.commit) {
        nota = ' A ponta da master não pôde ser lida, nem no disparo nem agora. Confira no painel qual commit foi publicado antes de repetir o deploy.';
      }
      resumo(`A versão servida NÃO confere com o código aprovado (${curta(config.esperada.impressao)}) depois de ${leituras(tentativa)}: ${detalhe}.${nota}`);
      return { exitCode: 1, situacao: 'nao_confere', tentativas: tentativa };
    }
    await sleep(intervalo);
  }
  let leiturasDasPaginas = 0;
  for (;;) {
    leiturasDasPaginas += 1;
    const falhas = await paginasDeEntrada(config, deps, fetcher);
    if (!falhas.length) break;
    if (agora() + intervalo > prazo) {
      resumo(`A versão servida confere (${curta(config.esperada.impressao)}), mas as páginas de entrada falharam até o prazo (${leituras(leiturasDasPaginas)}): ${falhas.join('; ')}.`);
      return { exitCode: 1, situacao: 'paginas_falharam', tentativas: tentativa };
    }
    await sleep(intervalo);
  }
  resumo(`A versão servida confere com o código aprovado (${curta(config.esperada.impressao)}, ${config.esperada.arquivos} arquivos) na ${tentativa}ª leitura; ${PAGINAS_DE_SAUDE.join(' e ')} responderam 200.`);
  return { exitCode: 0, situacao: 'confere', tentativas: tentativa };
}

/**
 * A configuração dos passos "antes" e "depois", das variáveis do workflow: o commit da execução (`GITHUB_SHA`), o
 * repositório público e, no "depois", a ponta que o "antes" leu no disparo (`PONTA_NO_DISPARO`). Commit fora do formato
 * vira nenhum; impressão ou site fora do formato, erro.
 */
export function configDoAmbiente(modo, env) {
  const esperada = lerEsperada(env.IMPRESSAO_ESPERADA ?? '');
  return {
    site: origemDoSite(env.SITE),
    esperada,
    marca: `${env.GITHUB_RUN_ID ?? 'local'}-${env.GITHUB_RUN_ATTEMPT ?? '1'}-${modo}`,
    commit: commitValido(env.GITHUB_SHA),
    repositorio: repositorioPublico(env),
    pontaNoDisparo: commitValido(env.PONTA_NO_DISPARO),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [modo, arquivo] = process.argv.slice(2);
  const resumo = (texto) => {
    process.stdout.write(`${texto}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${texto}\n`);
  };
  try {
    if (modo === 'esperada') {
      const esperada = lerEsperada(readFileSync(arquivo, 'utf8'));
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `impressao=${JSON.stringify(esperada)}\n`);
      resumo(`Impressão do código aprovado: ${esperada.impressao} (${esperada.arquivos} arquivos).`);
    } else if (modo === 'antes') {
      const { ponta } = await conferirAntes(configDoAmbiente(modo, process.env), { resumo });
      if (ponta && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `ponta=${ponta}\n`);
    } else if (modo === 'depois') {
      process.exitCode = (await conferirDepois(configDoAmbiente(modo, process.env), { resumo })).exitCode;
    } else {
      process.stderr.write('Uso: node scripts/conferir-versao-servida.mjs esperada <arquivo> | antes | depois\n');
      process.exitCode = 2;
    }
  } catch (erro) {
    const conhecidos = { impressao_invalida: 'Impressão esperada ausente ou fora do formato.', site_invalido: 'Endereço do site inválido.' };
    process.stderr.write(`${conhecidos[erro?.message] ?? 'Falha inesperada na conferência.'}\n`);
    process.exitCode = modo === 'antes' ? 0 : 1;
  }
}
