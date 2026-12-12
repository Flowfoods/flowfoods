/**
 * Sessão da administração (`/rodolfo`) aberta pela porta única do `/entrar`.
 *
 * É a MESMA sessão de sempre: o JWT do next-auth, no cookie dele, que o middleware (`getToken`) e as páginas
 * (`getServerSession`) já leem. Aqui só muda quem a abre: a action do `/entrar`, no servidor, depois de
 * `conferirAdministracao`. Não toca no cookie do ERP (`ff_erp`): as duas sessões continuam separadas.
 *
 * "Manter conectado" não vale para a administração (decisão de Rodolfo, 10/12/2026): o cookie dela é sempre de sessão do
 * navegador e sai quando o navegador fecha, mesmo com a caixa marcada e mesmo quando o ERP abre junto e fica os 7 dias.
 * Num aparelho compartilhado da loja, quem entra com a mesma senha nos dois não deixa a administração aberta por dias. O
 * teto de 7 dias do JWT continua valendo.
 */

import { COOKIE_PUSH, revogarPushDoAparelho, sessaoDoTokenPush } from '@/lib/pwa/aparelho';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth';
import { decode, encode } from 'next-auth/jwt';
import { authOptions, NOME_DA_ADMINISTRACAO, VALIDADE_DA_SESSAO_ADMINISTRATIVA_S, type ContaAdministrativa } from './auth';

type Env = Record<string, string | undefined>;

/**
 * A sessão da administração deste aparelho, com o e-mail da conta (para a porta única não misturar a sessão de uma
 * pessoa com a de outra). Só leitura: o next-auth, no App Router, não regrava o cookie aqui.
 */
export async function sessaoAdministrativaDaRequisicao(): Promise<ContaAdministrativa | null> {
  const s = await getServerSession(authOptions);
  const u = s?.user as { id?: string; email?: string | null } | undefined;
  return u?.id ? { id: u.id, email: (u.email ?? '').trim().toLowerCase() } : null;
}

/** A mesma regra do next-auth (`getToken` e `defaultCookies`): https no NEXTAUTH_URL → cookie `__Secure-`. */
export function sessaoAdministrativaSegura(env: Env = process.env): boolean {
  return env.NEXTAUTH_URL ? env.NEXTAUTH_URL.startsWith('https://') : !!env.VERCEL;
}

export function nomeDoCookieAdministrativo(env: Env = process.env): string {
  return `${sessaoAdministrativaSegura(env) ? '__Secure-' : ''}next-auth.session-token`;
}

function segredo(env: Env = process.env): string {
  const s = env.NEXTAUTH_SECRET ?? env.AUTH_SECRET;
  // Sem segredo o next-auth também não lê a sessão: falha alta, nunca um token assinado com valor vazio.
  if (!s) throw new Error('NEXTAUTH_SECRET ausente: a sessão da administração não pode ser aberta.');
  return s;
}

/** O conteúdo que o next-auth gravaria para esta conta (o `jwt` de `authOptions` acrescenta o `uid`). */
export async function tokenDaAdministracao(conta: ContaAdministrativa, env: Env = process.env): Promise<string> {
  return encode({
    secret: segredo(env),
    maxAge: VALIDADE_DA_SESSAO_ADMINISTRATIVA_S,
    token: { name: NOME_DA_ADMINISTRACAO, email: conta.email, sub: conta.id, uid: conta.id, pwaSid: randomUUID() },
  });
}


async function encerrarPushDoLogin(lista: { name: string; value: string }[]) {
  const nome = nomeDoCookieAdministrativo();
  const pedacos = lista.filter((c) => c.name === nome || c.name.startsWith(nome + '.'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const bruto = pedacos.map((c) => c.value).join('');
  const chave = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET;
  const token = bruto && chave ? await decode({ token: bruto, secret: chave }).catch(() => null) : null;
  await revogarPushDoAparelho(lista.find((c) => c.name === COOKIE_PUSH)?.value, sessaoDoTokenPush(token));
}

/** Sem `expires` nem `maxAge`: cookie de sessão do navegador, com ou sem "manter conectado" (ver o topo). */
export async function gravarSessaoAdministrativa(conta: ContaAdministrativa): Promise<void> {
  const token = await tokenDaAdministracao(conta);
  const jar = await cookies();
  await encerrarPushDoLogin(jar.getAll());
  jar.set(nomeDoCookieAdministrativo(), token, {
    httpOnly: true,
    secure: sessaoAdministrativaSegura(),
    sameSite: 'lax',
    path: '/',
  });
}

type CookieLido = { name: string; value: string };

/**
 * Tira do aparelho o cookie da administração (e os pedaços `.0`, `.1`… que o next-auth usa quando o token é grande), sem ir
 * ao banco (decisão 549). Devolve os cookies de antes: desligar as notificações do aparelho ainda precisa do token e do
 * aparelho depois que o cookie sair (`desligarNotificacoesDaAdministracao`).
 */
export async function tirarSessaoAdministrativaDoAparelho(): Promise<CookieLido[]> {
  const jar = await cookies();
  const antes = jar.getAll().map((c) => ({ name: c.name, value: c.value }));
  const nome = nomeDoCookieAdministrativo();
  for (const c of antes) {
    if (c.name !== nome && !c.name.startsWith(`${nome}.`)) continue;
    jar.set(c.name, '', { httpOnly: true, secure: sessaoAdministrativaSegura(), sameSite: 'lax', path: '/', maxAge: 0 });
  }
  return antes;
}

/** Vai ao banco desligar as notificações do aparelho da sessão administrativa que estava nestes cookies. */
export async function desligarNotificacoesDaAdministracao(antes: CookieLido[]): Promise<void> {
  await encerrarPushDoLogin(antes);
}

/**
 * Entrada de outra pessoa no mesmo aparelho: o cookie da administração anterior sai ANTES de ir ao banco desligar as
 * notificações do aparelho (decisão 549). Se o banco falhar, o cookie já saiu e o erro sobe: a entrada para.
 */
export async function apagarSessaoAdministrativa(): Promise<void> {
  await desligarNotificacoesDaAdministracao(await tirarSessaoAdministrativaDoAparelho());
}
