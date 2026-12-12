/**
 * Saúde do cardápio aberta ou fechada (decisão 548): a escolha é de cada pessoa,
 * no aparelho dela. Um cookie (`ff_saude`) guarda QUEM, neste aparelho, deixou a
 * Saúde aberta; o servidor já entrega a lista de fichas como a pessoa deixou (sem
 * a página pular depois de carregar) e outra pessoa no mesmo aparelho começa
 * fechada. Puro (sem Next), como `tema.ts`; quem grava é `guardarSaudeDaPessoa`
 * (`saude-preferencia-rota.ts`), pelas rotas `POST .../fichas/saude`.
 *
 * A pessoa é "erp:<id do usuário do ERP>" ou "barney:<id do administrador>":
 * só identificadores, nenhum dado da pessoa.
 */

import { createHash } from 'node:crypto';

export const COOKIE_SAUDE = 'ff_saude';

/** Quantas pessoas um aparelho lembra (a escolha mais recente fica na frente). */
export const PESSOAS_LEMBRADAS = 8;

const PESSOA = /^(?:erp|barney):[A-Za-z0-9_-]{1,64}$/;

export const pessoaValida = (pessoa: unknown): pessoa is string => typeof pessoa === 'string' && PESSOA.test(pessoa);

/** Valor do cookie → quem deixou a Saúde aberta. Qualquer coisa fora do formato é ignorada. */
export function pessoasComSaudeAberta(valor: string | null | undefined): string[] {
  if (!valor) return [];
  return [...new Set(valor.split('|').filter(pessoaValida))].slice(0, PESSOAS_LEMBRADAS);
}

export function saudeAbertaPara(valor: string | null | undefined, pessoa: string): boolean {
  return pessoaValida(pessoa) && pessoasComSaudeAberta(valor).includes(pessoa);
}

/** Novo valor do cookie depois de a pessoa abrir (entra na frente) ou fechar (sai). Vazio = ninguém deixou aberta. */
export function lembrarSaude(valor: string | null | undefined, pessoa: string, aberta: boolean): string {
  const outras = pessoasComSaudeAberta(valor).filter((p) => p !== pessoa);
  return (aberta && pessoaValida(pessoa) ? [pessoa, ...outras] : outras).slice(0, PESSOAS_LEMBRADAS).join('|');
}

/**
 * Chave da Saúde na tela, uma por pessoa (quinta revisão da 548): se outra pessoa entra por outra aba, a próxima
 * montagem desta aba troca o componente em vez de manter o aberto ou fechado de quem estava antes. A chave vai junto
 * da página para o navegador, por isso é um resumo curto, sem o identificador da pessoa.
 */
export function chaveDaPessoaNaSaude(pessoa: string): string {
  return createHash('sha256').update(`ff_saude|${pessoa}`).digest('base64url').slice(0, 16);
}
