import NextAuth from 'next-auth';
import { authOptions } from '@/lib/rodolfo/auth';

const handler = NextAuth(authOptions);

type Contexto = { params: Promise<{ nextauth: string[] }> };

/**
 * `/api/auth/session` fica fechado (404), no GET e no POST. O next-auth, ali, regrava o cookie da administração com
 * validade de 7 dias e renova o JWT a cada visita: a sessão deixaria de fechar com o navegador (decisão de 10/12/2026) e
 * o teto de 7 dias deixaria de valer. Nada no app usa esse endereço: a sessão é lida no servidor (`getServerSession`,
 * middleware). As demais rotas do next-auth seguem como estavam.
 */
async function rota(req: Request, contexto: Contexto) {
  const { nextauth } = await contexto.params;
  if (nextauth?.[0] === 'session') return new Response(null, { status: 404 });
  return handler(req, contexto);
}

export { rota as GET, rota as POST };
