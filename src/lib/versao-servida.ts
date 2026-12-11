/**
 * Versão servida (ENG-IA, decisão 550): a impressão do código que o build gravou na imagem
 * (`scripts/impressao-do-codigo.mjs`), lida do disco e devolvida só com campos conhecidos e no formato esperado.
 * Sem o arquivo (desenvolvimento, imagem antiga) ou com conteúdo fora do formato, a resposta diz por quê e não repete o
 * que leu.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const ARQUIVO_DA_IMPRESSAO = 'impressao-do-codigo.json';

export type VersaoServida =
  | { impressao: string; arquivos: number; partes: Record<string, string> }
  | { impressao: null; motivo: 'ausente' | 'invalida' | 'indisponivel' };

const IMPRESSAO = /^v1:[0-9a-f]{64}$/;
const NOME_DA_PARTE = /^[\p{L}\p{N}._@() -]{1,64}$/u;
const RESUMO_DA_PARTE = /^[0-9a-f]{12}$/;
const MAXIMO_DE_PARTES = 64;

/** Valida o JSON gravado no build. Qualquer campo fora do formato invalida tudo. */
export function versaoDoConteudo(texto: string): VersaoServida {
  let dado: unknown;
  try {
    dado = JSON.parse(texto);
  } catch {
    return { impressao: null, motivo: 'invalida' };
  }
  if (!dado || typeof dado !== 'object' || Array.isArray(dado)) return { impressao: null, motivo: 'invalida' };
  const { impressao, arquivos, partes } = dado as Record<string, unknown>;
  if (impressao === 'indisponivel') return { impressao: null, motivo: 'indisponivel' };
  if (typeof impressao !== 'string' || !IMPRESSAO.test(impressao)) return { impressao: null, motivo: 'invalida' };
  if (typeof arquivos !== 'number' || !Number.isSafeInteger(arquivos) || arquivos < 1) return { impressao: null, motivo: 'invalida' };
  if (!partes || typeof partes !== 'object' || Array.isArray(partes)) return { impressao: null, motivo: 'invalida' };
  const entradas = Object.entries(partes as Record<string, unknown>);
  if (entradas.length === 0 || entradas.length > MAXIMO_DE_PARTES) return { impressao: null, motivo: 'invalida' };
  for (const [nome, resumo] of entradas) {
    if (!NOME_DA_PARTE.test(nome) || typeof resumo !== 'string' || !RESUMO_DA_PARTE.test(resumo)) return { impressao: null, motivo: 'invalida' };
  }
  return { impressao, arquivos, partes: Object.fromEntries(entradas) as Record<string, string> };
}

/** Lê a impressão gravada em `pasta` (no container, a pasta do app). */
export async function lerVersaoServida(pasta: string): Promise<VersaoServida> {
  let texto: string;
  try {
    texto = await readFile(join(pasta, ARQUIVO_DA_IMPRESSAO), 'utf8');
  } catch {
    return { impressao: null, motivo: 'ausente' };
  }
  return versaoDoConteudo(texto);
}
