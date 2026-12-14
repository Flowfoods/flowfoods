/**
 * Login unificado (porta única `/entrar`, parceiros e administração), sem banco:
 *
 * - destino e retorno: o ambiente vem da conta conferida; o retorno só escolhe a página dentro dele, só do próprio site;
 * - a sessão da administração aberta no servidor é a MESMA que o next-auth lê (middleware e `getToken`), sempre com
 *   cookie de sessão do navegador: "manter conectado" vale só para o ERP (decisão de 10/12/2026);
 * - o middleware leva a página pedida para a porta única, nas duas áreas, sem cruzar as sessões;
 * - a tela da referência v3 (marca, textos, campos, "Esqueceu a senha?", "Manter conectado", suporte) e a escolha só
 *   quando a conta tem mais de um ambiente.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { decode, getToken } from 'next-auth/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AJUDA_DE_ACESSO_ERP } from '@/lib/constants';
import {
  destinoDaEntrada,
  destinoDeQuemJaEntrou,
  destinoDepoisDeEscolher,
  lerRetorno,
  type Ambientes,
} from '@/lib/entrada-destino';
import { COOKIE_DO_ERP } from '@/lib/erp/sessao-cookie';

const m = vi.hoisted(() => ({
  erp: null as unknown,
  adm: null as unknown,
  redirect: vi.fn(),
  cookies: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: m.redirect, useSearchParams: () => new URLSearchParams() }));
vi.mock('next/headers', () => ({ cookies: m.cookies, headers: async () => new Headers() }));
vi.mock('@/lib/erp/sessao', () => ({
  sessaoDaRequisicao: async () => m.erp,
  origemDoSite: async () => 'https://erp.example.test',
}));
vi.mock('@/lib/rodolfo/sessao', async (original) => ({
  ...(await original<typeof import('@/lib/rodolfo/sessao')>()),
  sessaoAdministrativaDaRequisicao: async () => m.adm,
}));
vi.mock('@/lib/erp/rosto', () => ({ configDoRosto: () => ({}), rostoPossivel: () => false }));
vi.mock('@/app/entrar/actions', () => ({
  acaoEntrar: vi.fn(), acaoOpcoesDoRosto: vi.fn(), acaoEntrarComRosto: vi.fn(), acaoEscolherParceiro: vi.fn(), acaoSair: vi.fn(),
}));

const O = 'https://erp.example.test';
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/ /g, ' ');
const so = (a: Partial<Ambientes>): Ambientes => ({ erp: null, administracao: false, ...a });
const erp = (escolher = false) => ({ escolher });

beforeEach(() => {
  m.erp = null;
  m.adm = null;
  m.redirect.mockReset();
  m.redirect.mockImplementation((d: string) => { throw new Error(`REDIRECT:${d}`); });
});
afterEach(() => vi.unstubAllEnvs());

describe('login unificado · retorno', () => {
  it('aceita só /erp… e /rodolfo… do próprio site, com busca; relativo ou absoluto (o callbackUrl do next-auth)', () => {
    expect(lerRetorno('/erp/estoque?loja=l1', O)).toEqual({ area: 'erp', caminho: '/erp/estoque?loja=l1' });
    expect(lerRetorno('/erp', O)).toEqual({ area: 'erp', caminho: '/erp' });
    expect(lerRetorno(`${O}/rodolfo/erp/casa/fichas`, O)).toEqual({ area: 'administracao', caminho: '/rodolfo/erp/casa/fichas' });
    expect(lerRetorno('/rodolfo', O)).toEqual({ area: 'administracao', caminho: '/rodolfo' });
  });

  it('recusa outro site, esquemas perigosos, outras áreas, a própria entrada e lixo', () => {
    for (const fora of [
      'https://outro.example/erp', '//outro.example/erp', '/\\outro.example/erp', 'javascript:alert(1)', 'data:text/html,x',
      '/entrar', '/entrar/escolher', '/portal/abc', '/', '/erpx', '/rodolfox', '/rodolfo/login', '/rodolfo/login?callbackUrl=/x',
      '/rodolfo/setup?token=abc', '', `/erp/${'a'.repeat(2100)}`, 42, null, undefined, ['/erp'],
    ]) {
      expect(lerRetorno(fora, O), String(fora).slice(0, 40)).toBeNull();
    }
    // Caminho normalizado pelo URL: quem tenta sair da área cai no que o caminho realmente é.
    expect(lerRetorno('/rodolfo/../erp/fichas', O)).toEqual({ area: 'erp', caminho: '/erp/fichas' });
  });
});

describe('login unificado · destino depois de entrar', () => {
  it('um ambiente: o início dele; ERP com mais de um parceiro: a escolha', () => {
    expect(destinoDaEntrada(so({ erp: erp() }), null)).toBe('/erp');
    expect(destinoDaEntrada(so({ erp: erp(true) }), null)).toBe('/entrar/escolher');
    expect(destinoDaEntrada(so({ administracao: true }), null)).toBe('/rodolfo');
  });

  it('os dois ambientes sem retorno: a escolha; com retorno de um deles, direto para ele', () => {
    const dois = so({ erp: erp(), administracao: true });
    expect(destinoDaEntrada(dois, null)).toBe('/entrar/escolher');
    expect(destinoDaEntrada(dois, lerRetorno('/rodolfo/leads', O))).toBe('/rodolfo/leads');
    expect(destinoDaEntrada(dois, lerRetorno('/erp/dre', O))).toBe('/erp/dre');
  });

  it('o retorno nunca abre o ambiente que a conta não tem', () => {
    expect(destinoDaEntrada(so({ erp: erp() }), lerRetorno('/rodolfo/erp/casa', O))).toBe('/erp');
    expect(destinoDaEntrada(so({ administracao: true }), lerRetorno('/erp/estoque', O))).toBe('/rodolfo');
  });

  it('retorno do ERP com mais de um parceiro passa pela escolha e volta depois dela', () => {
    expect(destinoDaEntrada(so({ erp: erp(true) }), lerRetorno('/erp/fichas?busca=molho', O))).toBe(
      '/entrar/escolher?retorno=%2Ferp%2Ffichas%3Fbusca%3Dmolho',
    );
    expect(destinoDepoisDeEscolher('/erp/fichas?busca=molho', O)).toBe('/erp/fichas?busca=molho');
    expect(destinoDepoisDeEscolher('/rodolfo/leads', O)).toBe('/erp');
    expect(destinoDepoisDeEscolher('https://outro.example/erp', O)).toBe('/erp');
  });

  it('quem já tem sessão segue; retorno para o ambiente sem sessão mostra o formulário', () => {
    expect(destinoDeQuemJaEntrou(so({}), null)).toBeNull();
    expect(destinoDeQuemJaEntrou(so({ erp: erp() }), null)).toBe('/erp');
    // Só a administração aberta e nenhum retorno para ela: o formulário (aparelho compartilhado não leva ao /rodolfo).
    expect(destinoDeQuemJaEntrou(so({ administracao: true }), null)).toBeNull();
    expect(destinoDeQuemJaEntrou(so({ administracao: true }), lerRetorno('/rodolfo', O))).toBe('/rodolfo');
    expect(destinoDeQuemJaEntrou(so({ erp: erp(), administracao: true }), null)).toBe('/entrar/escolher');
    expect(destinoDeQuemJaEntrou(so({ erp: erp() }), lerRetorno('/rodolfo/leads', O))).toBeNull();
    expect(destinoDeQuemJaEntrou(so({ administracao: true }), lerRetorno('/erp', O))).toBeNull();
    expect(destinoDeQuemJaEntrou(so({ administracao: true }), lerRetorno('/rodolfo/leads', O))).toBe('/rodolfo/leads');
  });
});

describe('login unificado · sessão da administração aberta no servidor', () => {
  const conta = { id: 'admin-sintetico', email: 'admin@example.test' };
  const SEGREDO = 'segredo-de-teste-da-porta-unica';

  it('o token é o JWT que o next-auth leria: sub, uid, e-mail e validade de 7 dias', async () => {
    const { tokenDaAdministracao } = await import('@/lib/rodolfo/sessao');
    const token = await tokenDaAdministracao(conta, { NEXTAUTH_SECRET: SEGREDO });
    const conteudo = await decode({ token, secret: SEGREDO });
    expect(conteudo).toMatchObject({ sub: conta.id, uid: conta.id, email: conta.email, name: 'Rodolfo' });
    const agora = Date.now() / 1000;
    expect((conteudo!.exp as number) - agora).toBeGreaterThan(7 * 24 * 3600 - 60);
    expect((conteudo!.exp as number) - agora).toBeLessThanOrEqual(7 * 24 * 3600 + 1);
    // Outro segredo não abre.
    await expect(decode({ token, secret: 'outro-segredo' })).rejects.toThrow();
    await expect(tokenDaAdministracao(conta, {})).rejects.toThrow(/NEXTAUTH_SECRET/);
  });

  it('nome do cookie segue a regra do next-auth (https → __Secure-), e o getToken dele lê o que gravamos', async () => {
    const { nomeDoCookieAdministrativo, tokenDaAdministracao } = await import('@/lib/rodolfo/sessao');
    expect(nomeDoCookieAdministrativo({ NEXTAUTH_URL: 'http://localhost:3100' })).toBe('next-auth.session-token');
    expect(nomeDoCookieAdministrativo({ NEXTAUTH_URL: 'https://consultoriaflowfoods.com.br' })).toBe('__Secure-next-auth.session-token');
    const token = await tokenDaAdministracao(conta, { NEXTAUTH_SECRET: SEGREDO });
    const req = new NextRequest('https://consultoriaflowfoods.com.br/rodolfo', {
      headers: { cookie: `__Secure-next-auth.session-token=${token}` },
    });
    expect(await getToken({ req, secret: SEGREDO, secureCookie: true })).toMatchObject({ uid: conta.id });
  });

  it('a sessão da administração é sempre cookie de sessão do navegador: sem expires nem maxAge (decisão de 10/12)', async () => {
    vi.stubEnv('NEXTAUTH_SECRET', SEGREDO);
    vi.stubEnv('NEXTAUTH_URL', 'https://erp.example.test');
    const set = vi.fn();
    m.cookies.mockResolvedValue({ set, getAll: () => [] });
    const { gravarSessaoAdministrativa } = await import('@/lib/rodolfo/sessao');
    await gravarSessaoAdministrativa(conta);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenLastCalledWith('__Secure-next-auth.session-token', expect.any(String), {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/',
    });
  });

  it('sair apaga o cookie da administração e os pedaços dele, sem tocar no resto', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3100');
    const set = vi.fn();
    m.cookies.mockResolvedValue({
      set,
      getAll: () => [{ name: 'next-auth.session-token' }, { name: 'next-auth.session-token.1' }, { name: COOKIE_DO_ERP }, { name: 'ff_tema' }],
    });
    const { apagarSessaoAdministrativa } = await import('@/lib/rodolfo/sessao');
    await apagarSessaoAdministrativa();
    expect(set.mock.calls.map((c) => c[0])).toEqual(['next-auth.session-token', 'next-auth.session-token.1']);
    expect(set).toHaveBeenCalledWith('next-auth.session-token', '', expect.objectContaining({ maxAge: 0, path: '/' }));
  });
});

describe('login unificado · uma porta só para a administração', () => {
  it('o next-auth não tem provedor (a sessão nasce só pela porta única) e manda quem está sem sessão para /entrar', async () => {
    const { authOptions } = await import('@/lib/rodolfo/auth');
    expect(authOptions.providers).toEqual([]);
    expect(authOptions.pages?.signIn).toBe('/entrar');
  });

  it('ninguém pede a sessão ao cliente do next-auth: o cookie da administração não vira persistente', () => {
    // `/api/auth/session` (useSession, SessionProvider, getSession) regravaria o cookie com validade de 7 dias; a rota
    // também responde 404 ali (tests/entrada-sessao-nextauth.test.ts).
    const fontes = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? fontes(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : [],
      );
    const furos = fontes('src').filter((f) => /\b(useSession|SessionProvider|getSession)\b/.test(readFileSync(f, 'utf8')));
    expect(furos).toEqual([]);
  });
});

describe('login unificado · middleware leva a página pedida para a porta única', () => {
  const evento = {} as Parameters<(typeof import('@/middleware'))['default']>[1];
  const pedir = async (caminho: string, cookie?: string) => {
    vi.stubEnv('DATABASE_URL', 'postgresql://teste:teste@localhost:5432/teste');
    vi.stubEnv('NEXTAUTH_SECRET', 'segredo-de-teste-do-middleware');
    const { default: middleware } = await import('@/middleware');
    const req = new NextRequest(new URL(caminho, 'http://localhost:3100'), { headers: cookie ? { cookie } : undefined });
    return (await middleware(req, evento)) as Response | undefined;
  };
  const destino = (r: Response | undefined) => {
    if (!r) throw new Error('o middleware deixou passar');
    const u = new URL(r.headers.get('location') ?? 'http://x/', 'http://localhost:3100');
    return `${u.pathname}${u.search}`;
  };

  it('/erp… sem sessão: /entrar com o retorno, também o /erp puro (com a administração aberta, é ele que mostra o formulário)', async () => {
    expect(destino(await pedir('/erp'))).toBe('/entrar?retorno=%2Ferp');
    expect(destino(await pedir('/erp/estoque?loja=l1'))).toBe('/entrar?retorno=%2Ferp%2Festoque%3Floja%3Dl1');
    // O cookie da administração não abre o /erp.
    expect(destino(await pedir('/erp/dre', 'next-auth.session-token=qualquer'))).toBe('/entrar?retorno=%2Ferp%2Fdre');
  });

  it('/rodolfo… sem sessão: direto para /entrar com o callbackUrl; a sessão aberta pela porta única passa', async () => {
    expect(destino(await pedir('/rodolfo/leads?etapa=nova'))).toBe('/entrar?callbackUrl=%2Frodolfo%2Fleads%3Fetapa%3Dnova');
    expect(destino(await pedir('/rodolfo', `${COOKIE_DO_ERP}=qualquer`))).toBe('/entrar?callbackUrl=%2Frodolfo');
    const { tokenDaAdministracao } = await import('@/lib/rodolfo/sessao');
    const token = await tokenDaAdministracao({ id: 'admin-sintetico', email: 'a@example.test' }, { NEXTAUTH_SECRET: 'segredo-de-teste-do-middleware' });
    // Com sessão, o next-auth não responde nada: a requisição segue para a página (que confere de novo).
    const passou = await pedir('/rodolfo/leads', `next-auth.session-token=${token}`);
    expect(passou?.headers.get('location') ?? null).toBeNull();
    expect(passou?.status ?? 200).toBe(200);
  });
});

describe('login unificado · tela (referência v3)', () => {
  async function pagina(searchParams: Record<string, string> = {}) {
    const { default: EntrarPage } = await import('@/app/entrar/page');
    return html(await EntrarPage({ searchParams: Promise.resolve(searchParams) }));
  }

  it('marca FlowFoods e BARNEY OS centralizadas e "Parceiros · Administração", sem slogan nem painel promocional', async () => {
    m.cookies.mockResolvedValue({ get: () => undefined });
    const { default: EntrarLayout } = await import('@/app/entrar/layout');
    const h = html(await EntrarLayout({ children: createElement('p', null, 'conteúdo') }));
    expect(h).toContain('role="img" aria-label="FlowFoods · Barney OS"');
    // Decisão 552: a capa fica sempre sobre o vídeo, então só a imagem escura ("Flow" creme), nos dois temas.
    expect(h).toContain('src="/identidade/flowfoods-escuro-transparente.png"');
    expect(h).not.toContain('flowfoods-claro-transparente.png');
    expect(h).toMatch(/<span class="ff-entrada-os" aria-hidden="true">BARNEY <span>OS<\/span><\/span>/);
    expect(h).toContain('Parceiros · Administração');
    expect(h).toMatch(/<header class="ff-entrada-cabecalho ff-entrada-cena">/);
    expect(h).toContain('data-tema="sistema"');
    expect(h).not.toMatch(/Gastronomia que flui|consultoriaflowfoods\.com\.br|gradient/i);
  });

  it('fundo do vídeo de abertura (decisão 552): no servidor só a caixa fora da leitura de tela, atrás da coluna', async () => {
    m.cookies.mockResolvedValue({ get: () => undefined });
    const { default: EntrarLayout } = await import('@/app/entrar/layout');
    const h = html(await EntrarLayout({ children: createElement('p', null, 'conteúdo') }));
    // O quadro parado vem do CSS: a página não espera o vídeo e funciona sem JS. Sem vídeo, nem o botão de pausa; só o
    // lugar dele, vazio, no fim da coluna (o botão entra depois sem empurrar a marca e o cartão).
    expect(h).toContain('<div aria-hidden="true" class="ff-entrada-fundo"></div>');
    expect(h).not.toContain('<video');
    expect(h).not.toContain('<button');
    expect(h).toMatch(/<\/main><div class="ff-entrada-pausa-lugar"><\/div><\/div>/);
    expect(h.indexOf('ff-entrada-fundo')).toBeLessThan(h.indexOf('ff-entrada-coluna'));
    // Atrás de verdade: o fundo é fixo no plano 0 e a coluna sobe ao plano 1 (sem isso a página inteira some atrás do vídeo).
    const css = readFileSync('src/app/entrar/entrada.css', 'utf8');
    const regra = (seletor: string) => css.slice(css.indexOf(`${seletor} {`), css.indexOf('}', css.indexOf(`${seletor} {`)));
    expect(regra('.ff-entrada-fundo')).toMatch(/position: fixed;[\s\S]*z-index: 0;/);
    expect(regra('.ff-entrada-coluna')).toMatch(/position: relative;[\s\S]*z-index: 1;/);
    // O véu existe de fato (um pseudo-elemento sem `content` não aparece) e cobre o fundo inteiro.
    expect(regra('.ff-entrada-fundo::after')).toMatch(/content: '';[\s\S]*inset: 0;/);
  });

  it('qual vídeo toca: nenhum com movimento reduzido ou economia de dados; em pé o vertical, deitado o largo', async () => {
    const { FUNDO_DA_ENTRADA: F, videoDoFundo, quadroDoVideo, recusaDefinitiva } = await import('@/components/erp/ui/FundoDaEntrada');
    expect(videoDoFundo({ reduzido: false, economia: false, emPe: false })).toBe(F.paisagem);
    expect(videoDoFundo({ reduzido: false, economia: false, emPe: true })).toBe(F.retrato);
    for (const emPe of [false, true]) {
      expect(videoDoFundo({ reduzido: true, economia: false, emPe })).toBeNull();
      expect(videoDoFundo({ reduzido: false, economia: true, emPe })).toBeNull();
    }
    // O quadro de cada vídeo é o do mesmo recorte, o mesmo que o CSS mostra antes dele (não pisca na troca).
    expect(quadroDoVideo(F.paisagem)).toBe(F.quadroPaisagem);
    expect(quadroDoVideo(F.retrato)).toBe(F.quadroRetrato);
    const css = readFileSync('src/app/entrar/entrada.css', 'utf8');
    expect(css).toMatch(new RegExp(`\\.ff-entrada-fundo \\{[^}]*url\\('${F.quadroPaisagem}'\\)`));
    expect(css).toMatch(new RegExp(`@media \\(orientation: portrait\\) \\{\\s*\\.ff-entrada-fundo \\{ background-image: url\\('${F.quadroRetrato}'\\); \\}`));
    // Recusa que não passa (economia de energia do iOS, vídeo ilegível): volta ao quadro. Interrupção comum (troca de vídeo): não.
    expect(recusaDefinitiva(new DOMException('x', 'NotAllowedError'))).toBe(true);
    expect(recusaDefinitiva(new DOMException('x', 'NotSupportedError'))).toBe(true);
    expect(recusaDefinitiva(new DOMException('x', 'AbortError'))).toBe(false);
    expect(recusaDefinitiva(undefined)).toBe(false);
  });

  it('o vídeo é cenário: mudo, em laço, sem controles, fora do Tab; pausado, não começa sozinho', async () => {
    const { FUNDO_DA_ENTRADA: F, VideoDoFundo } = await import('@/components/erp/ui/FundoDaEntrada');
    const tocando = html(createElement(VideoDoFundo, { src: F.retrato, pausado: false }));
    for (const atributo of ['autoPlay=""', 'muted=""', 'loop=""', 'playsInline=""', 'disablePictureInPicture=""', 'tabindex="-1"']) {
      expect(tocando.toLowerCase(), atributo).toContain(atributo.toLowerCase());
    }
    expect(tocando).toContain(`poster="${F.quadroRetrato}"`);
    expect(tocando).not.toMatch(/controls/i);
    expect(html(createElement(VideoDoFundo, { src: F.paisagem, pausado: true })).toLowerCase()).not.toContain('autoplay');
  });

  it('pausar a animação (WCAG 2.2.2): botão de verdade, com o nome do que o toque faz, na cena e fora do papel', async () => {
    const { BotaoDaPausa } = await import('@/components/erp/ui/FundoDaEntrada');
    const tocando = html(createElement(BotaoDaPausa, { pausado: false, alternar: () => {} }));
    expect(tocando).toMatch(/^<button type="button" class="ff-entrada-cena ff-entrada-pausa">/);
    expect(tocando).toContain('Pausar a animação do fundo');
    expect(html(createElement(BotaoDaPausa, { pausado: true, alternar: () => {} }))).toContain('Retomar a animação do fundo');
    // Fica fora do `aria-hidden` do fundo: o layout o põe no fim da coluna, depois da página.
    const layout = readFileSync('src/app/entrar/layout.tsx', 'utf8');
    expect(layout).toMatch(/<main className="w-full">\{children\}<\/main>\s*<PausaDoFundo \/>\s*<\/div>\s*<\/FundoDaEntrada>/);
    const css = readFileSync('src/app/entrar/entrada.css', 'utf8');
    // Alvo de 44 px, no secundário da cena (o mesmo que o teste de contraste mede), e o lugar com a mesma altura.
    expect(css).toMatch(/\.ff-app \.ff-entrada-pausa \{[^}]*min-height: 44px;[^}]*color: rgb\(var\(--ff-suave\)\);/);
    expect(css).toMatch(/\.ff-entrada-pausa-lugar \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.ff-entrada-pausa-lugar \{ display: none; \}/);
    // No papel: nem vídeo, nem botão, e o "Flow" creme escurece (senão some no branco).
    const papel = /@media print \{([^@]*)\}\s*$/.exec(css)?.[1] ?? '';
    expect(papel).toMatch(/\.ff-entrada-fundo,\s*\.ff-entrada-pausa-lugar \{ display: none !important; \}/);
    expect(papel).toMatch(/\.ff-entrada-flow img \{ filter: brightness\(0\.17\); \}/);
  });

  it('o toque pausa de fato: o botão chama a troca, e a pausa para o vídeo; tocar de novo, ou recusar, vai ao quadro', async () => {
    const { BotaoDaPausa, alternarPausa, tocarOuPausar } = await import('@/components/erp/ui/FundoDaEntrada');
    const alternar = () => {};
    const botao = BotaoDaPausa({ pausado: false, alternar }) as { props: { onClick: unknown } };
    expect(botao.props.onClick).toBe(alternar);
    expect(alternarPausa(false)).toBe(true);
    expect(alternarPausa(true)).toBe(false);

    const midia = (play: () => Promise<void>) => ({ muted: false, pausas: 0, toques: 0, pause() { this.pausas++; }, play() { this.toques++; return play(); } });
    const pausar = midia(() => Promise.resolve());
    tocarOuPausar(pausar, true, () => {});
    expect(pausar).toMatchObject({ muted: true, pausas: 1, toques: 0 });

    const tocar = midia(() => Promise.resolve());
    tocarOuPausar(tocar, false, () => {});
    expect(tocar).toMatchObject({ muted: true, pausas: 0, toques: 1 });

    // Recusa definitiva: volta ao quadro. Interrupção comum (o vídeo trocou no meio): fica como está.
    const recusas: string[] = [];
    for (const nome of ['NotAllowedError', 'NotSupportedError', 'AbortError']) {
      tocarOuPausar(midia(() => Promise.reject(new DOMException('x', nome))), false, () => recusas.push(nome));
    }
    await new Promise((r) => setTimeout(r, 0));
    expect(recusas).toEqual(['NotAllowedError', 'NotSupportedError']);
  });

  it('texto da cena com 4,5:1 sobre QUALQUER quadro em pé (o véu sobre o branco puro); sem sombra de enfeite', () => {
    const css = readFileSync('src/app/entrar/entrada.css', 'utf8');
    const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const contraste = (a: number[], b: number[]) => {
      const [claro, escuro] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (claro + 0.05) / (escuro + 0.05);
    };
    const cena = css.slice(css.indexOf('.ff-app .ff-entrada-cena {'), css.indexOf('}', css.indexOf('.ff-app .ff-entrada-cena {')));
    const cor = (nome: string) => {
      const achado = new RegExp(`--ff-${nome}: (\\d+) (\\d+) (\\d+);`).exec(cena);
      expect(achado, nome).not.toBeNull();
      return achado!.slice(1).map(Number);
    };
    // Em pé o texto não tem corredor escuro: o véu tem de bastar sozinho, até sobre um pixel branco.
    const retrato = /@media \(orientation: portrait\) \{\s*\.ff-entrada-fundo::after \{([\s\S]*?)\}\s*\}/.exec(css)?.[1] ?? '';
    const alfas = [...retrato.matchAll(/linear-gradient\([^;]*/g)].flatMap((l) => [...l[0].matchAll(/rgb\(11 11 12 \/ (0?\.\d+)\)/g)].map((a) => Number(a[1])));
    expect(alfas.length).toBeGreaterThanOrEqual(3);
    const menor = Math.min(...alfas);
    const piorFundo = [11, 11, 12].map((c) => (1 - menor) * 255 + menor * c);
    expect(contraste(cor('texto'), piorFundo)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(cor('suave'), piorFundo)).toBeGreaterThanOrEqual(4.5);
    // O link da cena vai no creme do texto, sublinhado (o vermelho não passaria): a classe do acento não vale ali.
    expect(css).toMatch(/\.ff-app \.ff-entrada-cena a \{[^}]*color: rgb\(var\(--ff-texto\)\);[^}]*text-decoration-line: underline;/);
    // A regra de design (16/10) proíbe vidro, gradiente e glow: só o véu funcional fica, registrado como exceção.
    expect(css).not.toMatch(/text-shadow|drop-shadow|backdrop-filter/);
    expect(readFileSync('.interface-design/system.md', 'utf8')).toMatch(/\| [^|\n]*`\/entrar`[^|\n]*véu[^|\n]*\| [^|\n]*funcional, não decorativo[^|\n]*\| 2026-12-14 \|/);
  });

  it('arquivos do fundo: fora de /entrar, leves, só imagem (nenhuma trilha de som), e a escolha do ambiente num cartão', async () => {
    const { FUNDO_DA_ENTRADA } = await import('@/components/erp/ui/FundoDaEntrada');
    for (const [nome, caminho] of Object.entries(FUNDO_DA_ENTRADA)) {
      expect(caminho, nome).toMatch(/^\/entrada\//);
      const bytes = readFileSync(join('public', caminho));
      expect(bytes.byteLength, nome).toBeLessThanOrEqual(caminho.endsWith('.mp4') ? 1.5 * 1024 * 1024 : 120 * 1024);
      if (!caminho.endsWith('.mp4')) continue;
      // Caixa `hdlr` do MP4: depois do nome vêm versão (4 bytes) e um campo reservado (4), e então o tipo da trilha. Só
      // `vide`: a mesma leitura no vídeo original acha `soun` (ele tinha som).
      const tipos = new Set<string>();
      for (let i = bytes.indexOf('hdlr'); i >= 0; i = bytes.indexOf('hdlr', i + 4)) tipos.add(bytes.subarray(i + 12, i + 16).toString('latin1'));
      expect(tipos.has('vide'), nome).toBe(true);
      expect(tipos.has('soun'), nome).toBe(false);
    }
    const h = await pagina();
    expect(h).toMatch(/<p class="ff-entrada-cena [^"]*">Precisa de ajuda\?/);
    expect(readFileSync('src/app/entrar/escolher/page.tsx', 'utf8')).toContain('<section className="ff-entrada-cartao">');
  });

  it('a marca é o MESMO recorte da imagem oficial do cabeçalho do shell (mesmos números), sem carregar o shell', () => {
    const numeros = (css: string, palavra: string) => {
      const n = (seletor: string, prop: string) => {
        const i = css.indexOf(`${seletor} {`);
        const corpo = css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
        return Number(new RegExp(`${prop}: calc\\((-?\\d+)px \\* var\\(--ff-logo-escala\\)\\)`).exec(corpo)?.[1]);
      };
      return [n(palavra, 'width'), n(`${palavra} img`, 'left'), n(`${palavra} img`, 'top')];
    };
    const shell = readFileSync('src/components/erp/shell/cabecalho-identidade.css', 'utf8');
    const entrada = readFileSync('src/app/entrar/entrada.css', 'utf8');
    expect(numeros(entrada, '.ff-entrada-flow')).toEqual(numeros(shell, '.ff-logo-flow'));
    expect(numeros(entrada, '.ff-entrada-foods')).toEqual(numeros(shell, '.ff-logo-foods'));
    expect(numeros(entrada, '.ff-entrada-flow')).toEqual([628, -226, -289]);
    expect(entrada).toContain('.ff-entrada-palavra { position: relative; display: block; flex: none; height: calc(227px * var(--ff-logo-escala)); overflow: hidden; }');
    expect(entrada).toContain('.ff-entrada-palavra img { position: absolute; width: calc(1080px * var(--ff-logo-escala));');
    // "OS" na cápsula do vermelho da ação, como no shell.
    expect(entrada).toMatch(/\.ff-entrada-os span \{[^}]*background: rgb\(var\(--ff-acao\)\); color: rgb\(var\(--ff-sobre-acao\)\)/);
  });

  it('cartão: título, texto, e-mail, senha com "Esqueceu a senha?", "Manter conectado", Entrar e o suporte real', async () => {
    const h = await pagina();
    expect(h).toMatch(/<h1[^>]*>Acesse sua conta<\/h1>/);
    expect(h).toContain('Entre com seu e-mail e senha.');
    expect(h).toMatch(/<label for="email"[^>]*>E-mail<\/label>/);
    const campo = (id: string) => h.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] ?? '';
    expect(campo('email')).toContain('placeholder="seu@email.com"');
    expect(h).toMatch(/<label for="senha"[^>]*>Senha<\/label>/);
    expect(campo('senha')).toContain('placeholder="Sua senha"');
    expect(h).toMatch(/<a href="#esqueci-a-senha"[^>]*>Esqueceu a senha\?<\/a>/);
    expect(h).toContain('id="esqueci-a-senha"');
    expect(h).toMatch(/<input type="checkbox"[^>]*name="manter" value="1"\/>Manter conectado<\/label>/);
    expect(h).not.toMatch(/name="manter"[^>]*checked/);
    expect(h).toMatch(/<button type="submit"[^>]*>Entrar<\/button>/);
    expect(h).toContain('Precisa de ajuda?');
    expect(h).toContain(`href="${AJUDA_DE_ACESSO_ERP.url.replace(/&/g, '&amp;')}" target="_blank" rel="noopener noreferrer"`);
    expect(h).toContain('Fale com a FlowFoods<span class="sr-only"> pelo WhatsApp (abre em outra aba)</span>');
    // Nada guardado no navegador além do cookie: nenhuma senha em atributo, armazenamento ou script.
    expect(h).not.toMatch(/localStorage|sessionStorage/);
  });

  it('o retorno validado vai no formulário; o de fora não', async () => {
    expect(await pagina({ retorno: '/erp/estoque?loja=l1' })).toContain('<input type="hidden" name="retorno" value="/erp/estoque?loja=l1"/>');
    expect(await pagina({ callbackUrl: `${O}/rodolfo/leads` })).toContain('<input type="hidden" name="retorno" value="/rodolfo/leads"/>');
    expect(await pagina({ retorno: 'https://outro.example/erp' })).toContain('<input type="hidden" name="retorno" value=""/>');
  });

  it('quem já tem sessão segue direto; retorno do outro ambiente mostra o formulário', async () => {
    m.erp = { parceiro: { id: 'p' }, usuario: { email: 'pessoa@example.test' } };
    await expect(pagina()).rejects.toThrow('REDIRECT:/erp');
    await expect(pagina({ retorno: '/erp/dre' })).rejects.toThrow('REDIRECT:/erp/dre');
    expect(await pagina({ retorno: '/rodolfo/leads' })).toContain('Acesse sua conta');
    m.erp = null;
    m.adm = { id: 'admin', email: 'pessoa@example.test' };
    expect(await pagina()).toContain('Acesse sua conta');
    await expect(pagina({ retorno: '/rodolfo/leads' })).rejects.toThrow('REDIRECT:/rodolfo/leads');
    expect(await pagina({ retorno: '/erp' })).toContain('Acesse sua conta');
    m.erp = { parceiro: { id: 'p' }, usuario: { email: 'pessoa@example.test' } };
    await expect(pagina()).rejects.toThrow('REDIRECT:/entrar/escolher');
  });

  it('sessões de pessoas diferentes no mesmo aparelho: ninguém segue direto', async () => {
    m.erp = { parceiro: { id: 'p' }, usuario: { email: 'funcionaria@example.test' } };
    m.adm = { id: 'admin', email: 'admin@example.test' };
    expect(await pagina()).toContain('Acesse sua conta');
    expect(await pagina({ retorno: '/erp' })).toContain('Acesse sua conta');
    expect(await pagina({ retorno: '/rodolfo' })).toContain('Acesse sua conta');
  });

  it('depois de Sair: o aviso de sempre; se as notificações podem não ter sido desligadas, o aviso diz o que fazer (549)', async () => {
    const normal = await pagina({ saiu: '1' });
    expect(normal).toContain('Você saiu. Até a próxima.');
    expect(normal).toMatch(/rounded-full bg-ok/);
    const atencao = await pagina({ saiu: 'avisos' });
    expect(atencao).toContain(
      'Você saiu, mas as notificações deste aparelho podem não ter sido desligadas. Se ele for compartilhado, bloqueie as notificações deste site no navegador.',
    );
    expect(atencao).toMatch(/role="status"/);
    expect(atencao).toMatch(/rounded-full bg-atencao/);
    expect(atencao).not.toContain('Até a próxima');
    // A senha recém-criada tem a vez; sem `saiu`, nenhum aviso.
    expect(await pagina({ senha: 'criada', saiu: 'avisos' })).not.toContain('podem não ter sido desligadas');
    expect(await pagina()).not.toMatch(/role="status"/);
  });

  it('escolha: só parceiros quando é só o ERP; com a administração aberta, os dois ambientes', async () => {
    const { default: EscolherPage } = await import('@/app/entrar/escolher/page');
    const escolher = async (retorno?: string) =>
      html(await EscolherPage({ searchParams: Promise.resolve(retorno ? { retorno } : {}) }));
    m.erp = {
      usuario: { nome: 'Maria Souza', email: 'maria@example.test' },
      parceiro: null,
      parceiros: [{ id: 'a', nome: 'Casa A', status: 'ATIVO' }, { id: 'b', nome: 'Casa B', status: 'ATIVO' }],
    };
    let h = await escolher('/erp/fichas');
    expect(h).toContain('Com qual parceiro vai trabalhar?');
    expect(h).not.toContain('Administração FlowFoods');
    expect(h.match(/name="retorno" value="\/erp\/fichas"/g)).toHaveLength(2);
    // Sessão da administração de OUTRA pessoa no aparelho: não aparece na escolha.
    m.adm = { id: 'admin', email: 'outra@example.test' };
    expect(await escolher()).not.toContain('Administração FlowFoods');
    m.adm = { id: 'admin', email: 'maria@example.test' };
    h = await escolher('/rodolfo/leads');
    expect(h).toContain('Onde você vai trabalhar?');
    // O texto diz o que vale no aparelho: a administração não fica dias aberta (decisão de 10/12).
    expect(h).toContain('Sair encerra os dois. Ao fechar o navegador, a administração fecha; o ERP só continua se você marcou “Manter conectado”.');
    expect(h).not.toContain('até você sair');
    expect(h).toMatch(/<a href="\/rodolfo"[^>]*>.*Administração FlowFoods/);
    expect(h).not.toContain('name="retorno"'); // retorno da administração não vai para a escolha do parceiro
    m.erp = null;
    await expect(escolher()).rejects.toThrow(/^REDIRECT:\/entrar$/);
    m.adm = null;
    await expect(escolher()).rejects.toThrow(/^REDIRECT:\/entrar$/);
  });
});
