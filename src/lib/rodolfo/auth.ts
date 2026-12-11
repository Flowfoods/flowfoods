/**
 * Autenticação do `/rodolfo`.
 *
 * Um usuário, role ADMIN. A senha nunca é escrita em lugar nenhum: o Rodolfo
 * define em `/rodolfo/setup?token=...`, e o token só existe no env do Dokploy e
 * é invalidado no uso.
 *
 * Login unificado: a ÚNICA entrada é a porta única do `/entrar`
 * (`entrarPelaPortaUnica`, com `conferirAdministracao` daqui, o limite de
 * tentativas do banco por e-mail e por IP e o orçamento próprio da
 * administração). A sessão continua sendo o JWT do next-auth, aberto no
 * servidor por `src/lib/rodolfo/sessao.ts`; o next-auth aqui só LÊ a sessão
 * (middleware, `getServerSession`). O provedor de credenciais dele, com o limite
 * em memória, saiu: seria uma segunda porta, com limite próprio, para a mesma
 * senha.
 */

import type { NextAuthOptions } from 'next-auth';
import bcrypt from 'bcryptjs';
import { revogarPushDoAparelho, sessaoDoTokenPush } from '@/lib/pwa/aparelho';
import { prisma } from '@/lib/db';

/** Vida da sessão da administração (JWT do next-auth). */
export const VALIDADE_DA_SESSAO_ADMINISTRATIVA_S = 7 * 24 * 60 * 60;

/**
 * Nome que a sessão da administração mostra e grava como autor no histórico (`exigirNivel1`). É só rótulo: quem concede o
 * acesso é a conta `ADMIN` conferida abaixo.
 */
export const NOME_DA_ADMINISTRACAO = 'Rodolfo';

/** A conta do nível 1 cuja senha conferiu. Só id e e-mail: o resto se lê do banco quando preciso. */
export interface ContaAdministrativa {
  id: string;
  email: string;
}

/**
 * Hash de mentira no MESMO custo do hash real (12, `setup/actions.ts`): sem conta, o bcrypt leva o mesmo tempo, e o tempo de
 * resposta não diz se o e-mail é da administração.
 */
let hashDeMentira: Promise<string> | null = null;
function hashParaComparar(hash: string | null | undefined): Promise<string> {
  if (hash) return Promise.resolve(hash);
  hashDeMentira ??= bcrypt.hash('flowfoods-administracao-nao-e-senha', 12);
  return hashDeMentira;
}

/**
 * Confere e-mail e senha da conta da administração. Compara SEMPRE (com ou sem conta). Só conta `ADMIN` com senha definida
 * passa: o nome, o e-mail digitado ou o que vier do navegador não concedem nada. Falha registrada no `AuditLog` quando a
 * tentativa é contra uma conta da administração que existe; as demais já ficam no registro de entradas do `/entrar`, e o
 * log da administração não recebe o e-mail de cada pessoa dos parceiros que entra.
 */
export async function conferirAdministracao(email: string, senha: string): Promise<ContaAdministrativa | null> {
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(senha, await hashParaComparar(user?.senhaHash));
  if (user && user.senhaHash && ok && user.role === 'ADMIN') return { id: user.id, email: user.email };
  if (user) await prisma.auditLog.create({ data: { evento: 'login_falhou', dados: { email } } });
  return null;
}

/** A sessão da administração foi aberta: último login e auditoria, juntos. */
export async function registrarEntradaAdministrativa(conta: ContaAdministrativa): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id: conta.id }, data: { ultimoLogin: new Date() } }),
    prisma.auditLog.create({ data: { userId: conta.id, evento: 'login_ok', dados: { email: conta.email } } }),
  ]);
}

export const authOptions: NextAuthOptions = {
  session: { strategy: 'jwt', maxAge: VALIDADE_DA_SESSAO_ADMINISTRATIVA_S },
  // Login unificado: quem está sem sessão vai para a porta única.
  pages: { signIn: '/entrar' },
  // Nenhum provedor: a sessão nasce só pela porta única (`gravarSessaoAdministrativa`).
  providers: [],
  events: {
    async signOut({ token }) {
      await revogarPushDoAparelho(undefined, sessaoDoTokenPush(token));
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.uid = user.id;
      // Preserva a identidade desta sessão, inclusive na renovação de um JWT anterior ao PWA.
      token.pwaSid ??= token.jti;
      return token;
    },
    async session({ session, token }) {
      if (session.user) (session.user as { id?: string }).id = token.uid as string;
      return session;
    },
  },
};
