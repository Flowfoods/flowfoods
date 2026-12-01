// avoid-ai-design-ignore-file: CP3 — a seta está em comentário de código (exemplo de conversão), não em botão nem link.
import { NextResponse, type NextRequest } from 'next/server';
import type { NextFetchEvent } from 'next/server';
import { withAuth } from 'next-auth/middleware';
import { COOKIE_DO_ERP, COOKIE_DO_ERP_SEGURO } from '@/lib/erp/sessao-cookie';
import { formularioFinancialPedeHtml } from '@/lib/integracoes/core/fontes-financial-navegacao';

/**
 * Duas travas, nesta ordem:
 *
 * 1. SEM BANCO → "em configuração". A master serve o site institucional num
 *    app que (ainda) não tem DATABASE_URL. Sem esta trava, /rodolfo subiria
 *    junto com o site e estouraria 500 em toda tela na primeira visita. Com
 *    ela, o site continua intacto e a área privada responde 503 honesto até o
 *    Postgres ser apontado no painel.
 *
 * 2. COM BANCO → sessão. Tudo sob /rodolfo exige login — menos /rodolfo/login
 *    (que seria um laço) e /rodolfo/setup (que se autentica pelo
 *    ADMIN_SETUP_TOKEN, e existe justamente porque ainda não há senha).
 *
 * O site institucional não passa por aqui: o matcher é o /rodolfo, o Portal
 * do cliente (/portal e /api/portal) e o ERP do parceiro (/entrar e /erp). O
 * Portal recebe só a trava 1 — o cliente não tem login; quem autentica é o
 * código do link.
 *
 * ERP do parceiro (0.3): /entrar é público (login, link de primeiro acesso).
 * /erp exige o cookie PRÓPRIO da sessão do parceiro — sem ele, volta para
 * /entrar aqui mesmo; com ele, a página valida no banco (token, validade,
 * acesso ativo). As duas sessões não se cruzam: o next-auth do /rodolfo não
 * olha o cookie do ERP, e o /erp não aceita o JWT do next-auth.
 *
 * Login unificado: quem chega sem sessão a /erp… ou /rodolfo… vai para a porta
 * única (/entrar) levando a página pedida (`retorno` ou o `callbackUrl` do
 * next-auth). O /entrar valida o retorno e só o usa no ambiente que a conta
 * conferida tem; /rodolfo/login virou só um encaminhamento para lá.
 */

const PAGINA_EM_CONFIGURACAO = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Em configuração — FlowFoods</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#0f1a14;color:#e8efe9;
       display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}
  main{max-width:26rem;text-align:center}
  h1{font-size:1.25rem;margin:0 0 .5rem}
  p{margin:.25rem 0;color:#b7c6bc;line-height:1.5}
  a{color:#7fc8a9}
</style></head>
<body><main>
  <h1>Área privada em configuração</h1>
  <p>Esta parte do portal ainda está sendo ligada à infraestrutura.</p>
  <p>O site continua no ar em <a href="/">consultoriaflowfoods.com.br</a>.</p>
</main></body></html>`;

const SEM_SESSAO = new Set(['/rodolfo/login', '/rodolfo/setup']);

/** Sem sessão no /rodolfo: o next-auth manda direto para a porta única, com o `callbackUrl` da página pedida. */
const comSessao = withAuth({ pages: { signIn: '/entrar' } });

/**
 * /erp… sem o cookie do ERP: /entrar, levando a página pedida. Também o /erp puro: com a sessão da administração aberta,
 * é o retorno que faz a porta única mostrar o formulário (para entrar no ERP) em vez de voltar ao /rodolfo.
 */
function entradaDoErp(req: NextRequest): URL {
  const url = new URL('/entrar', req.url);
  const { pathname, search } = req.nextUrl;
  url.searchParams.set('retorno', `${pathname}${search}`);
  return url;
}

export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  // Lido a cada request (não no escopo do módulo): em self-host o middleware
  // enxerga o env do processo em runtime, e é isso que faz o gate desligar
  // sozinho no instante em que o painel ganhar a DATABASE_URL.
  if (!process.env.DATABASE_URL) {
    return new NextResponse(PAGINA_EM_CONFIGURACAO, {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Retry-After': '3600',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  const { pathname } = req.nextUrl;
  if (SEM_SESSAO.has(pathname)) return NextResponse.next();
  if (pathname.startsWith('/portal/') || pathname.startsWith('/api/portal/')) {
    return NextResponse.next();
  }
  if (pathname === '/entrar' || pathname.startsWith('/entrar/')) {
    return NextResponse.next();
  }
  if (pathname === '/erp' || pathname.startsWith('/erp/')) {
    const temSessao = req.cookies.get(COOKIE_DO_ERP)?.value || req.cookies.get(COOKIE_DO_ERP_SEGURO)?.value;
    if (temSessao) return NextResponse.next();
    return NextResponse.redirect(entradaDoErp(req));
  }

  // O middleware do next-auth também funciona chamado à mão — decidimos NÓS
  // quando ele entra.
  const acesso = await (comSessao as unknown as (r: NextRequest, e: NextFetchEvent) => Promise<Response | undefined>)(req, event);
  // O redirecionamento padrão 307 reenviaria os arquivos ao login se a sessão vencesse com o formulário aberto.
  const envioDeFontes = /^\/rodolfo\/integracoes\/(?:[^/]+\/financial\/fontes|apps\/[^/]+\/financial\/conferir)\/?$/.test(pathname);
  if (req.method === 'POST' && envioDeFontes && acesso?.status === 307) {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (formularioFinancialPedeHtml(req.headers)) return NextResponse.redirect(new URL('/rodolfo/login', req.url), { status: 303, headers });
    return NextResponse.json({ mensagem: 'Entre na central FlowFoods para apresentar as fontes.' }, { status: 401, headers });
  }
  return acesso;
}

export const config = {
  matcher: [
    '/rodolfo',
    '/rodolfo/:path*',
    '/portal/:path*',
    '/api/portal/:path*',
    '/entrar',
    '/entrar/:path*',
    '/erp',
    '/erp/:path*',
  ],
};
