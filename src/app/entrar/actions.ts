'use server';

/**
 * Porta única do `/entrar` (login unificado): parceiros (ERP) e administração (`/rodolfo`) com o mesmo formulário. A
 * regra do ERP está em `src/lib/erp/credenciais.ts`, a da administração em `src/lib/rodolfo/auth.ts` e o destino em
 * `src/lib/entrada-destino.ts`; aqui só entram cookie, IP, retorno e redirecionamento.
 *
 * As duas contas e as duas sessões continuam separadas: cada conta vale pela própria senha e só a sessão do ambiente que
 * conferiu é aberta. Sair encerra as duas neste aparelho.
 */

import { redirect } from 'next/navigation';
import {
  definirSenhaPeloLink,
  encerrarSessao,
  entrarComRosto,
  entrarPelaPortaUnica,
  escolherParceiro,
  iniciarEntradaComRosto,
  LimiteDoRosto,
  validarSessao,
} from '@/lib/erp/credenciais';
import { ERRO_DE_ROSTO, normalizarEmail } from '@/lib/erp/acesso';
import type { AuthenticationResponseJSON } from '@/lib/erp/rosto';
import { apagarCookieDeSessao, gravarCookieDeSessao, ipAtual, origemDoSite, tokenDoCookie } from '@/lib/erp/sessao';
import { destinoDaEntrada, destinoDepoisDeEscolher, lerRetorno } from '@/lib/entrada-destino';
import { conferirAdministracao, registrarEntradaAdministrativa } from '@/lib/rodolfo/auth';
import {
  apagarSessaoAdministrativa,
  desligarNotificacoesDaAdministracao,
  gravarSessaoAdministrativa,
  sessaoAdministrativaDaRequisicao,
  tirarSessaoAdministrativaDoAparelho,
} from '@/lib/rodolfo/sessao';
import { noMaximo } from '@/lib/tempo-limite';

export type EstadoEntrar = { erro: string; email: string; manter: boolean; vez: number } | null;

/** A caixa "Manter conectado" marcada (o navegador manda "on" sem `value`; a tela manda "1"). */
function querManter(valor: FormDataEntryValue | null): boolean {
  return valor === '1' || valor === 'on';
}

/**
 * Antes de gravar a sessão nova: a sessão do ERP que já estava no aparelho é encerrada no banco quando outra nasce (não
 * fica válida por 7 dias esquecida) ou quando é de OUTRA pessoa; o cookie da administração de outra pessoa sai. A mesma
 * pessoa (mesmo e-mail) mantém a sessão do outro ambiente. Troca de pessoa em aparelho compartilhado não herda nada.
 */
async function prepararAparelho(quem: string, novas: { erp: boolean; administracao: boolean }) {
  const token = await tokenDoCookie();
  if (token) {
    const anterior = novas.erp ? null : await validarSessao(token);
    if (novas.erp || anterior?.usuario.email !== quem) {
      await encerrarSessao(token);
      if (!novas.erp) await apagarCookieDeSessao();
    }
  }
  if (!novas.administracao) {
    const adm = await sessaoAdministrativaDaRequisicao();
    if (adm && adm.email !== quem) await apagarSessaoAdministrativa();
  }
}

export async function acaoEntrar(anterior: EstadoEntrar, form: FormData): Promise<EstadoEntrar> {
  const email = String(form.get('email') ?? '');
  const manter = querManter(form.get('manter'));
  const r = await entrarPelaPortaUnica({
    email,
    senha: form.get('senha'),
    ip: await ipAtual(),
    administracao: (e, s) => conferirAdministracao(e, s),
  });
  if (!r.ok) return { erro: r.erro, email, manter, vez: (anterior?.vez ?? 0) + 1 };
  const quem = r.administracao?.email ?? normalizarEmail(email) ?? '';
  await prepararAparelho(quem, { erp: !!r.erp, administracao: !!r.administracao });
  if (r.erp) await gravarCookieDeSessao(r.erp.token, r.erp.expiraEm, manter);
  if (r.administracao) {
    // "Manter conectado" vale só para o ERP: a administração fecha com o navegador (decisão de 10/12/2026).
    await gravarSessaoAdministrativa(r.administracao);
    await registrarEntradaAdministrativa(r.administracao);
  }
  const retorno = lerRetorno(form.get('retorno'), await origemDoSite());
  redirect(destinoDaEntrada({ erp: r.erp ? { escolher: r.erp.escolher } : null, administracao: !!r.administracao }, retorno));
}

/**
 * Opções para o navegador pedir o rosto ao aparelho (desafio guardado no
 * servidor, com teto de abertos por IP).
 */
export async function acaoOpcoesDoRosto() {
  try {
    return { ok: true as const, opcoes: await iniciarEntradaComRosto(await ipAtual()) };
  } catch (e) {
    if (e instanceof LimiteDoRosto) return { ok: false as const, erro: e.message };
    throw e;
  }
}

/** Rosto é só do ERP (a administração não tem aparelho cadastrado). Retorno e "manter conectado" vêm do formulário. */
export async function acaoEntrarComRosto(
  resposta: AuthenticationResponseJSON,
  opcoes: { manter?: boolean; retorno?: string | null } = {},
): Promise<{ ok: true; destino: string } | { ok: false; erro: string }> {
  if (!resposta || typeof resposta !== 'object') return { ok: false, erro: ERRO_DE_ROSTO };
  const r = await entrarComRosto(resposta, await ipAtual());
  if (!r.ok) return { ok: false, erro: r.erro };
  const quem = r.email ?? '';
  await prepararAparelho(quem, { erp: true, administracao: false });
  await gravarCookieDeSessao(r.token, r.expiraEm, opcoes.manter === true);
  const retorno = lerRetorno(opcoes.retorno, await origemDoSite());
  return { ok: true, destino: destinoDaEntrada({ erp: { escolher: r.escolher }, administracao: false }, retorno) };
}

export type EstadoSenha = { erro: string; vez: number } | null;

export async function acaoDefinirSenha(token: string, anterior: EstadoSenha, form: FormData): Promise<EstadoSenha> {
  const r = await definirSenhaPeloLink(token, String(form.get('senha') ?? ''), String(form.get('confirmacao') ?? ''));
  if (!r.ok) return { erro: r.erro, vez: (anterior?.vez ?? 0) + 1 };
  // Sessões antigas caíram junto com a troca de senha; o cookie deste aparelho também sai.
  await apagarCookieDeSessao();
  redirect('/entrar?senha=criada');
}

export async function acaoEscolherParceiro(form: FormData): Promise<void> {
  const ok = await escolherParceiro(await tokenDoCookie(), form.get('parceiroId'));
  redirect(ok ? destinoDepoisDeEscolher(form.get('retorno'), await origemDoSite()) : '/entrar');
}

/**
 * Para o log: só o tipo e o código do erro (`code` nos erros de consulta do Prisma, `errorCode` nos de conexão). A
 * mensagem fica de fora: ela pode trazer o que foi pedido ao banco (token, aparelho).
 */
function tipoDoErro(erro: unknown): string {
  if (!(erro instanceof Error)) return 'erro';
  const { code, errorCode } = erro as { code?: unknown; errorCode?: unknown };
  const codigo = typeof code === 'string' ? code : errorCode;
  return typeof codigo === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(codigo) ? `${erro.name} ${codigo}` : erro.name;
}

/** Quanto Sair espera o banco antes de seguir sem ele (decisão 549). Os cookies já saíram antes. */
const ESPERA_DO_BANCO_AO_SAIR_MS = 5000;

/**
 * Sair: apaga os cookies das DUAS sessões deste aparelho e só então vai ao banco encerrar a sessão do ERP e desligar as
 * notificações do aparelho (decisão 549). Quem entrou pela porta única com as duas contas não deixa a outra aberta para a
 * próxima pessoa do aparelho, nem com o banco fora do ar ou parado: cada ida ao banco espera no máximo
 * `ESPERA_DO_BANCO_AO_SAIR_MS`. A falha fica no log com o tipo e o código do erro, sem a mensagem; se as notificações
 * podem não ter sido desligadas, a tela de entrar avisa.
 */
export async function acaoSair(): Promise<void> {
  const token = await tokenDoCookie();
  await apagarCookieDeSessao();
  const administracao = await tirarSessaoAdministrativaDoAparelho();
  const [erp, notificacoes] = await Promise.allSettled([
    noMaximo(encerrarSessao(token), ESPERA_DO_BANCO_AO_SAIR_MS),
    noMaximo(desligarNotificacoesDaAdministracao(administracao), ESPERA_DO_BANCO_AO_SAIR_MS),
  ]);
  if (erp.status === 'rejected') console.error('[sair] sessão do ERP não encerrada no banco:', tipoDoErro(erp.reason));
  if (notificacoes.status === 'rejected') {
    console.error('[sair] notificações do aparelho não desligadas:', tipoDoErro(notificacoes.reason));
  }
  redirect(notificacoes.status === 'rejected' ? '/entrar?saiu=avisos' : '/entrar?saiu=1');
}
