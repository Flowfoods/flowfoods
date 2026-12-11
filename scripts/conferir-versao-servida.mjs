/**
 * Conferência da versão servida (ENG-IA, decisão 550), nos jobs do workflow "Portão e deploy".
 *
 *   esperada <arquivo>  valida a impressão que o CI calculou do commit (contexto montado pelo Docker, mesmo
 *                       `.dockerignore`) e a entrega como saída do job.
 *   antes               lê /api/versao ANTES do deploy e registra se o código aprovado já estava no ar. É só
 *                       observação, para medir quantos deploys um filtro futuro deixaria de fazer: nunca falha.
 *   depois              DEPOIS do deploy, espera /api/versao servir a impressão esperada (até 6 min) e as páginas de
 *                       entrada responderem 200. Falha (código 1) se o site não servir o código aprovado.
 *
 * Não lê segredo, não manda credencial e não repete o deploy: só lê páginas públicas do site.
 */
import { appendFileSync, readFileSync } from 'node:fs';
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

/** Antes do deploy: só registra. */
export async function conferirAntes(config, deps = {}) {
  const resumo = deps.resumo ?? (() => {});
  const noAr = await versaoNoAr(config.site, config.marca, deps);
  const situacao = !noAr.impressao ? 'indisponivel' : noAr.impressao === config.esperada.impressao ? 'igual' : 'diferente';
  const texto = {
    igual: `Antes do deploy, o site já servia o código aprovado (${curta(noAr.impressao)}). Um filtro futuro poderia pular este deploy.`,
    diferente: `Antes do deploy, o site servia outro código (${curta(noAr.impressao)}; partes diferentes: ${partesDiferentes(config.esperada.partes, noAr.partes).join(', ') || '—'}).`,
    indisponivel: `Antes do deploy, a versão no ar não pôde ser lida (${noAr.motivo}).`,
  }[situacao];
  resumo(texto);
  return { exitCode: 0, situacao };
}

/** Depois do deploy: espera o código aprovado no ar e as páginas de entrada respondendo. */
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
      resumo(`A versão servida NÃO confere com o código aprovado (${curta(config.esperada.impressao)}) depois de ${tentativa} leituras: ${detalhe}.`);
      return { exitCode: 1, situacao: 'nao_confere', tentativas: tentativa };
    }
    await sleep(intervalo);
  }
  const falhas = [];
  for (const pagina of PAGINAS_DE_SAUDE) {
    try {
      const { status } = await obter(fetcher, new URL(pagina, config.site).href, deps.prazoMs ?? PRAZO_DA_REQUISICAO_MS);
      if (status !== 200) falhas.push(`${pagina} respondeu HTTP ${status}`);
    } catch (erro) {
      falhas.push(`${pagina} ${erro?.message === 'prazo' ? 'sem resposta no prazo' : 'sem conexão'}`);
    }
  }
  if (falhas.length) {
    resumo(`A versão servida confere (${curta(config.esperada.impressao)}), mas as páginas de entrada falharam: ${falhas.join('; ')}.`);
    return { exitCode: 1, situacao: 'paginas_falharam', tentativas: tentativa };
  }
  resumo(`A versão servida confere com o código aprovado (${curta(config.esperada.impressao)}, ${config.esperada.arquivos} arquivos) na ${tentativa}ª leitura; ${PAGINAS_DE_SAUDE.join(' e ')} responderam 200.`);
  return { exitCode: 0, situacao: 'confere', tentativas: tentativa };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [modo, arquivo] = process.argv.slice(2);
  const resumo = (texto) => {
    process.stdout.write(`${texto}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${texto}\n`);
  };
  const marca = `${process.env.GITHUB_RUN_ID ?? 'local'}-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}-${modo}`;
  try {
    if (modo === 'esperada') {
      const esperada = lerEsperada(readFileSync(arquivo, 'utf8'));
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `impressao=${JSON.stringify(esperada)}\n`);
      resumo(`Impressão do código aprovado: ${esperada.impressao} (${esperada.arquivos} arquivos).`);
    } else if (modo === 'antes' || modo === 'depois') {
      const esperada = lerEsperada(process.env.IMPRESSAO_ESPERADA ?? '');
      const config = { site: origemDoSite(process.env.SITE), esperada, marca };
      process.exitCode = (await (modo === 'antes' ? conferirAntes(config, { resumo }) : conferirDepois(config, { resumo }))).exitCode;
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
