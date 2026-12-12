import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticationResponseJSON } from '@/lib/erp/rosto';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';

const m = vi.hoisted(() => ({
  cookies: vi.fn(), headers: vi.fn(), redirect: vi.fn(), revalidatePath: vi.fn(),
  validarSessao: vi.fn(), entrarComSenha: vi.fn(), entrarComRosto: vi.fn(), iniciarEntradaComRosto: vi.fn(),
  definirSenhaPeloLink: vi.fn(), escolherParceiro: vi.fn(), encerrarSessao: vi.fn(),
  criarAcesso: vi.fn(), gerarNovoLink: vi.fn(), ativarPedido: vi.fn(), gravarPreferenciaDeAjuda: vi.fn(),
  concluirRegistroDeRosto: vi.fn(), exigirPessoa: vi.fn(), exigirNivel1: vi.fn(), audit: vi.fn(),
  entrarPelaPortaUnica: vi.fn(), conferirAdministracao: vi.fn(), registrarEntradaAdministrativa: vi.fn(),
  gravarSessaoAdministrativa: vi.fn(), apagarSessaoAdministrativa: vi.fn(), sessaoAdministrativaDaRequisicao: vi.fn(),
  tirarSessaoAdministrativaDoAparelho: vi.fn(), desligarNotificacoesDaAdministracao: vi.fn(),
}));
vi.mock('next/headers', () => ({ cookies: m.cookies, headers: m.headers }));
vi.mock('next/navigation', () => ({ redirect: m.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }));
vi.mock('@/lib/db', () => ({ prisma: { auditLog: { create: m.audit } } }));
vi.mock('@/lib/erp/credenciais', () => ({
  validarSessao: m.validarSessao, entrarComSenha: m.entrarComSenha, entrarComRosto: m.entrarComRosto,
  entrarPelaPortaUnica: m.entrarPelaPortaUnica,
  iniciarEntradaComRosto: m.iniciarEntradaComRosto, definirSenhaPeloLink: m.definirSenhaPeloLink,
  escolherParceiro: m.escolherParceiro, encerrarSessao: m.encerrarSessao,
  criarAcesso: m.criarAcesso, gerarNovoLink: m.gerarNovoLink, ativarPedido: m.ativarPedido,
  gravarPreferenciaDeAjuda: m.gravarPreferenciaDeAjuda, concluirRegistroDeRosto: m.concluirRegistroDeRosto,
  LimiteDoRosto: class extends Error {},
}));
vi.mock('@/lib/erp/contexto', () => ({ exigirPessoa: m.exigirPessoa, exigirNivel1: m.exigirNivel1 }));
// Login unificado: a conta e a sessão da administração ficam fora destas actions (auth.ts e sessao.ts do /rodolfo).
vi.mock('@/lib/rodolfo/auth', () => ({
  authOptions: {}, conferirAdministracao: m.conferirAdministracao, registrarEntradaAdministrativa: m.registrarEntradaAdministrativa,
}));
vi.mock('@/lib/rodolfo/sessao', () => ({
  gravarSessaoAdministrativa: m.gravarSessaoAdministrativa, apagarSessaoAdministrativa: m.apagarSessaoAdministrativa,
  sessaoAdministrativaDaRequisicao: m.sessaoAdministrativaDaRequisicao,
  tirarSessaoAdministrativaDoAparelho: m.tirarSessaoAdministrativaDoAparelho,
  desligarNotificacoesDaAdministracao: m.desligarNotificacoesDaAdministracao,
}));

import { aparelhoAtual, apagarCookieDeSessao, gravarCookieDeSessao, ipAtual, linkDePrimeiroAcesso, origemDoSite, sessaoDaRequisicao, tokenDoCookie } from '@/lib/erp/sessao';
import { acaoDefinirSenha, acaoEntrar, acaoEntrarComRosto, acaoEscolherParceiro, acaoOpcoesDoRosto, acaoSair } from '@/app/entrar/actions';
import { acaoAjudaDicas, acaoAjudaFechar, acaoAjudaPontoNunca, acaoAjudaPontoVisto, acaoAjudaPontosVistos, acaoAjudaReabrir, acaoConfirmarRosto } from '@/app/erp/actions';
import { executarCriar, executarNovoLink } from '@/components/erp/telas/equipe/executar';
import { acaoAtivarPedido } from '@/app/rodolfo/(painel)/onboarding/actions';

function adiar<T>() {
  let liberar!: (valor: T) => void;
  const promessa = new Promise<T>((resolve) => { liberar = resolve; });
  return { promessa, liberar };
}

const eventos: string[] = [];
const get = vi.fn((nome: string) => nome === 'ff_erp' ? { value: 'token-atual' } : undefined);
const set = vi.fn((_nome: string, _valor: string, _opcoes: Record<string, unknown>) => { eventos.push('cookie'); });
const jar = { get, set };
const expiraEm = new Date('2026-11-14T12:00:00.000Z');
const respostaRosto: AuthenticationResponseJSON = {
  id: 'credencial', rawId: 'credencial', type: 'public-key', clientExtensionResults: {},
  response: { authenticatorData: 'AA', clientDataJSON: 'AA', signature: 'AA' },
};
const ator = { nome: 'Admin', acessoId: null, alcance: ALCANCE_FLOWFOODS };
const cookiesDaAdministracao = [{ name: 'next-auth.session-token', value: 'token-adm-sintetico' }];
const formulario = () => {
  const f = new FormData();
  f.set('email', 'pessoa@example.test'); f.set('senha', 'senha-digitada');
  f.set('confirmacao', 'senha-digitada'); f.set('parceiroId', 'parceiro-autorizado');
  return f;
};

beforeEach(() => {
  vi.resetAllMocks();
  eventos.length = 0;
  vi.stubEnv('NEXTAUTH_URL', '');
  vi.stubEnv('ERP_WEBAUTHN_ORIGIN', '');
  get.mockImplementation((nome) => nome === 'ff_erp' ? { value: 'token-atual' } : undefined);
  set.mockImplementation(() => { eventos.push('cookie'); });
  m.cookies.mockResolvedValue(jar);
  m.headers.mockResolvedValue(new Headers({ 'x-real-ip': '192.0.2.8', host: 'erp.example.test', 'x-forwarded-proto': 'https', 'user-agent': 'iPhone' }));
  m.redirect.mockImplementation((destino: string) => { eventos.push(`redirect:${destino}`); throw new Error(`REDIRECT:${destino}`); });
  m.validarSessao.mockResolvedValue(null);
  m.entrarComSenha.mockResolvedValue({ ok: true, token: 'novo-token', expiraEm, escolher: false });
  m.entrarPelaPortaUnica.mockResolvedValue({ ok: true, erp: { token: 'novo-token', expiraEm, escolher: false }, administracao: null });
  m.gravarSessaoAdministrativa.mockImplementation(async () => { eventos.push('sessao-adm'); });
  m.apagarSessaoAdministrativa.mockImplementation(async () => { eventos.push('cookie-adm'); });
  m.tirarSessaoAdministrativaDoAparelho.mockImplementation(async () => { eventos.push('cookie-adm'); return cookiesDaAdministracao; });
  m.desligarNotificacoesDaAdministracao.mockResolvedValue(undefined);
  m.sessaoAdministrativaDaRequisicao.mockResolvedValue(null);
  m.entrarComRosto.mockResolvedValue({ ok: true, token: 'novo-token', expiraEm, escolher: true });
  m.definirSenhaPeloLink.mockResolvedValue({ ok: true });
  m.escolherParceiro.mockResolvedValue(true);
  m.exigirPessoa.mockResolvedValue({ usuario: { id: 'pessoa' } });
  m.exigirNivel1.mockResolvedValue({ userId: 'admin', autorNome: 'Admin' });
});
afterEach(() => vi.unstubAllEnvs());

describe('Sessão com Request APIs assíncronas do Next', () => {
  it('aguarda o cookie antes de validar a sessão; entrega token, nunca Promise, ao domínio', async () => {
    const espera = adiar<typeof jar>();
    m.cookies.mockReturnValue(espera.promessa);
    const lendo = sessaoDaRequisicao();
    expect(m.validarSessao).not.toHaveBeenCalled();
    espera.liberar(jar);
    expect(await lendo).toBeNull();
    expect(m.validarSessao).toHaveBeenCalledWith('token-atual');
  });

  it('usa somente o cookie seguro quando o site é HTTPS', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'https://erp.example.test');
    get.mockImplementation((nome) => ({ value: nome === '__Host-ff_erp' ? 'seguro' : 'outro' }));
    expect(await tokenDoCookie()).toBe('seguro');
    expect(get).toHaveBeenCalledExactlyOnceWith('__Host-ff_erp');
    await gravarCookieDeSessao('seguro', expiraEm);
    expect(set).toHaveBeenCalledWith('__Host-ff_erp', 'seguro', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', expires: expiraEm });
    await apagarCookieDeSessao();
    expect(set).toHaveBeenLastCalledWith('__Host-ff_erp', '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 });
  });

  it('mantém ausência de token e flags do cookie local HTTP', async () => {
    get.mockReturnValue(undefined);
    expect(await tokenDoCookie()).toBeUndefined();
    await gravarCookieDeSessao('local', expiraEm);
    expect(set).toHaveBeenCalledExactlyOnceWith('ff_erp', 'local', { httpOnly: true, secure: false, sameSite: 'lax', path: '/', expires: expiraEm });
  });

  it('aguarda headers e preserva as regras de IP e aparelho', async () => {
    const espera = adiar<Headers>();
    m.headers.mockReturnValue(espera.promessa);
    const ip = ipAtual(), aparelho = aparelhoAtual();
    espera.liberar(new Headers({ 'x-forwarded-for': '198.51.100.1, 192.0.2.9', 'user-agent': 'Android Mobile' }));
    expect(await ip).toBe('192.0.2.9');
    expect(await aparelho).toBe('Celular Android');
  });

  it('origem configurada não depende de headers e o link resolvido continua string', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'https://erp.example.test/caminho');
    expect(await linkDePrimeiroAcesso('token-do-link')).toBe('https://erp.example.test/entrar/primeiro-acesso/token-do-link');
    expect(m.headers).not.toHaveBeenCalled();
  });

  it.each<{ cabecalhos: Record<string, string>; esperado: string }>([
    { cabecalhos: { 'x-forwarded-host': 'publico.example.test', host: 'interno', 'x-forwarded-proto': 'https' }, esperado: 'https://publico.example.test' },
    { cabecalhos: { host: 'localhost:3106' }, esperado: 'http://localhost:3106' },
    { cabecalhos: {}, esperado: 'http://localhost:3000' },
  ])('preserva fallback de origem após aguardar headers: $esperado', async ({ cabecalhos, esperado }) => {
    vi.stubEnv('NEXTAUTH_URL', 'invalida');
    m.headers.mockResolvedValue(new Headers(cabecalhos));
    expect(await origemDoSite()).toBe(esperado);
  });
});

describe('Actions aguardam a sessão antes do efeito ou confirmação', () => {
  it('senha aguarda gravação do cookie antes de redirecionar', async () => {
    const espera = adiar<typeof jar>();
    m.cookies.mockReturnValue(espera.promessa);
    const resultado = acaoEntrar(null, formulario()).catch((e: unknown) => e);
    await vi.waitFor(() => expect(m.cookies).toHaveBeenCalledOnce());
    expect(m.entrarPelaPortaUnica).toHaveBeenCalledWith({
      email: 'pessoa@example.test', senha: 'senha-digitada', ip: '192.0.2.8', administracao: expect.any(Function),
    });
    expect(m.redirect).not.toHaveBeenCalled();
    espera.liberar(jar);
    expect(await resultado).toEqual(new Error('REDIRECT:/erp'));
    expect(eventos).toEqual(['cookie', 'redirect:/erp']);
  });

  it('senha recusada preserva erro/e-mail/"manter conectado" sem gravar cookie nem navegar', async () => {
    m.entrarPelaPortaUnica.mockResolvedValue({ ok: false, erro: 'Acesso recusado.' });
    expect(await acaoEntrar(null, formulario())).toEqual({ erro: 'Acesso recusado.', email: 'pessoa@example.test', manter: false, vez: 1 });
    const f = formulario(); f.set('manter', '1');
    expect(await acaoEntrar({ erro: 'x', email: '', manter: false, vez: 1 }, f)).toMatchObject({ manter: true, vez: 2 });
    expect(m.gravarSessaoAdministrativa).not.toHaveBeenCalled();
    expect(m.cookies).not.toHaveBeenCalled();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it('entrada por rosto só confirma destino após gravar o cookie', async () => {
    const espera = adiar<typeof jar>();
    m.cookies.mockReturnValue(espera.promessa);
    let terminou = false;
    const resultado = acaoEntrarComRosto(respostaRosto).then((r) => { terminou = true; return r; });
    await vi.waitFor(() => expect(m.cookies).toHaveBeenCalledOnce());
    expect(m.entrarComRosto).toHaveBeenCalledWith(respostaRosto, '192.0.2.8');
    expect(terminou).toBe(false);
    espera.liberar(jar);
    expect(await resultado).toEqual({ ok: true, destino: '/entrar/escolher' });
    expect(eventos).toEqual(['cookie']);
  });

  it('opções de rosto recebem IP resolvido', async () => {
    m.iniciarEntradaComRosto.mockResolvedValue({ challenge: 'desafio' });
    expect(await acaoOpcoesDoRosto()).toEqual({ ok: true, opcoes: { challenge: 'desafio' } });
    expect(m.iniciarEntradaComRosto).toHaveBeenCalledWith('192.0.2.8');
  });

  it('senha definida apaga o cookie antes do redirect', async () => {
    const espera = adiar<typeof jar>();
    m.cookies.mockReturnValue(espera.promessa);
    const resultado = acaoDefinirSenha('link', null, formulario()).catch((e: unknown) => e);
    await vi.waitFor(() => expect(m.cookies).toHaveBeenCalledOnce());
    expect(m.redirect).not.toHaveBeenCalled();
    espera.liberar(jar);
    expect(await resultado).toEqual(new Error('REDIRECT:/entrar?senha=criada'));
    expect(eventos).toEqual(['cookie', 'redirect:/entrar?senha=criada']);
    expect(set).toHaveBeenCalledWith('ff_erp', '', expect.objectContaining({ maxAge: 0 }));
  });

  it('troca de parceiro recebe token resolvido e mantém redirect autorizado', async () => {
    await expect(acaoEscolherParceiro(formulario())).rejects.toThrow('REDIRECT:/erp');
    expect(m.escolherParceiro).toHaveBeenCalledWith('token-atual', 'parceiro-autorizado');
  });

  it('porta única: a conferência da administração recebe o e-mail normalizado e a senha que o ERP recebeu', async () => {
    await acaoEntrar(null, formulario()).catch(() => {});
    const { administracao } = m.entrarPelaPortaUnica.mock.calls[0][0] as { administracao: (e: string, s: string) => Promise<unknown> };
    m.conferirAdministracao.mockResolvedValue(null);
    await administracao('pessoa@example.test', 'senha-digitada');
    expect(m.conferirAdministracao).toHaveBeenCalledWith('pessoa@example.test', 'senha-digitada');
  });

  it('"manter conectado": marcado, o cookie do ERP dura a sessão; sem marcar, é cookie de sessão do navegador', async () => {
    await expect(acaoEntrar(null, formulario())).rejects.toThrow('REDIRECT:/erp');
    expect(set).toHaveBeenLastCalledWith('ff_erp', 'novo-token', { httpOnly: true, secure: false, sameSite: 'lax', path: '/' });
    const f = formulario(); f.set('manter', '1');
    await expect(acaoEntrar(null, f)).rejects.toThrow('REDIRECT:/erp');
    expect(set).toHaveBeenLastCalledWith('ff_erp', 'novo-token', { httpOnly: true, secure: false, sameSite: 'lax', path: '/', expires: expiraEm });
  });

  it('só a conta da administração conferiu: abre só a sessão dela, registra a entrada e vai ao /rodolfo', async () => {
    const conta = { id: 'admin-sintetico', email: 'pessoa@example.test' };
    m.entrarPelaPortaUnica.mockResolvedValue({ ok: true, erp: null, administracao: conta });
    get.mockReturnValue(undefined); // nenhum cookie do ERP no aparelho
    const f = formulario(); f.set('manter', 'on');
    await expect(acaoEntrar(null, f)).rejects.toThrow('REDIRECT:/rodolfo');
    // "Manter conectado" marcado não alonga a administração: o cookie dela é sempre de sessão do navegador.
    expect(m.gravarSessaoAdministrativa).toHaveBeenCalledWith(conta);
    expect(m.registrarEntradaAdministrativa).toHaveBeenCalledWith(conta);
    expect(set).not.toHaveBeenCalled(); // o cookie do ERP não nasce
    expect(eventos).toEqual(['sessao-adm', 'redirect:/rodolfo']);
  });

  it('as duas contas conferiram: as duas sessões e a escolha; um retorno de uma das áreas resolve sem perguntar', async () => {
    const conta = { id: 'admin-sintetico', email: 'pessoa@example.test' };
    m.entrarPelaPortaUnica.mockResolvedValue({ ok: true, erp: { token: 'novo-token', expiraEm, escolher: false }, administracao: conta });
    await expect(acaoEntrar(null, formulario())).rejects.toThrow('REDIRECT:/entrar/escolher');
    expect(eventos).toEqual(['cookie', 'sessao-adm', 'redirect:/entrar/escolher']);
    // Com "manter conectado": o ERP fica os 7 dias da sessão; a administração continua só até fechar o navegador.
    const manter = formulario(); manter.set('manter', '1');
    await expect(acaoEntrar(null, manter)).rejects.toThrow('REDIRECT:/entrar/escolher');
    expect(set).toHaveBeenLastCalledWith('ff_erp', 'novo-token', { httpOnly: true, secure: false, sameSite: 'lax', path: '/', expires: expiraEm });
    expect(m.gravarSessaoAdministrativa).toHaveBeenLastCalledWith(conta);
    expect(m.gravarSessaoAdministrativa.mock.calls.every((c) => c.length === 1)).toBe(true);
    const f = formulario(); f.set('retorno', '/rodolfo/leads?etapa=nova');
    await expect(acaoEntrar(null, f)).rejects.toThrow('REDIRECT:/rodolfo/leads?etapa=nova');
    f.set('retorno', 'https://erp.example.test/erp/estoque?loja=l1');
    await expect(acaoEntrar(null, f)).rejects.toThrow('REDIRECT:/erp/estoque?loja=l1');
  });

  it('retorno de fora, para outro site ou para o ambiente que a conta não tem é ignorado', async () => {
    for (const retorno of ['https://outro.example/erp', '//outro.example/erp', 'javascript:alert(1)', '/rodolfo/leads', '/portal/abc']) {
      const f = formulario(); f.set('retorno', retorno);
      await expect(acaoEntrar(null, f)).rejects.toThrow(/^REDIRECT:\/erp$/);
    }
    // Conta só da administração com retorno do ERP: o /rodolfo, nunca o ERP.
    m.entrarPelaPortaUnica.mockResolvedValue({ ok: true, erp: null, administracao: { id: 'a', email: 'pessoa@example.test' } });
    const f = formulario(); f.set('retorno', '/erp/estoque');
    await expect(acaoEntrar(null, f)).rejects.toThrow(/^REDIRECT:\/rodolfo$/);
  });

  it('ERP com mais de um parceiro e retorno: escolhe primeiro e leva o retorno junto; a escolha devolve ao retorno', async () => {
    m.entrarPelaPortaUnica.mockResolvedValue({ ok: true, erp: { token: 'novo-token', expiraEm, escolher: true }, administracao: null });
    const f = formulario(); f.set('retorno', '/erp/fichas?busca=molho');
    await expect(acaoEntrar(null, f)).rejects.toThrow('REDIRECT:/entrar/escolher?retorno=%2Ferp%2Ffichas%3Fbusca%3Dmolho');
    const escolha = formulario(); escolha.set('retorno', '/erp/fichas?busca=molho');
    await expect(acaoEscolherParceiro(escolha)).rejects.toThrow('REDIRECT:/erp/fichas?busca=molho');
    escolha.set('retorno', '/rodolfo/leads');
    await expect(acaoEscolherParceiro(escolha)).rejects.toThrow(/^REDIRECT:\/erp$/);
  });

  it('rosto: a conta devolvida pela entrada decide o aparelho, sem reler a sessão', async () => {
    m.entrarComRosto.mockResolvedValue({ ok: true, token: 'novo-token', expiraEm, escolher: false, email: 'pessoa@example.test' });
    m.sessaoAdministrativaDaRequisicao.mockResolvedValue({ id: 'admin', email: 'pessoa@example.test' });
    await acaoEntrarComRosto(respostaRosto);
    expect(m.validarSessao).not.toHaveBeenCalled();
    expect(m.encerrarSessao).toHaveBeenCalledWith('token-atual');
    expect(m.apagarSessaoAdministrativa).not.toHaveBeenCalled();
    m.sessaoAdministrativaDaRequisicao.mockResolvedValue({ id: 'admin', email: 'outra@example.test' });
    await acaoEntrarComRosto(respostaRosto);
    expect(m.apagarSessaoAdministrativa).toHaveBeenCalledOnce();
  });

  it('rosto: "manter conectado" e retorno do formulário valem igual', async () => {
    m.entrarComRosto.mockResolvedValue({ ok: true, token: 'novo-token', expiraEm, escolher: false });
    expect(await acaoEntrarComRosto(respostaRosto, { manter: true, retorno: '/erp/estoque' })).toEqual({ ok: true, destino: '/erp/estoque' });
    expect(set).toHaveBeenLastCalledWith('ff_erp', 'novo-token', expect.objectContaining({ expires: expiraEm }));
    expect(await acaoEntrarComRosto(respostaRosto, { retorno: '/rodolfo' })).toEqual({ ok: true, destino: '/erp' });
    expect(set).toHaveBeenLastCalledWith('ff_erp', 'novo-token', { httpOnly: true, secure: false, sameSite: 'lax', path: '/' });
  });

  it('aparelho compartilhado: nova sessão do ERP encerra a anterior; a da administração de outra pessoa sai', async () => {
    m.sessaoAdministrativaDaRequisicao.mockResolvedValue({ id: 'admin', email: 'admin@example.test' });
    await expect(acaoEntrar(null, formulario())).rejects.toThrow('REDIRECT:/erp');
    expect(m.encerrarSessao).toHaveBeenCalledWith('token-atual'); // a sessão anterior do ERP não fica válida esquecida
    expect(m.apagarSessaoAdministrativa).toHaveBeenCalledOnce();
    expect(eventos).toEqual(['cookie-adm', 'cookie', 'redirect:/erp']);
    // A mesma pessoa (mesmo e-mail) mantém a sessão da administração.
    eventos.length = 0; m.apagarSessaoAdministrativa.mockClear();
    m.sessaoAdministrativaDaRequisicao.mockResolvedValue({ id: 'admin', email: 'pessoa@example.test' });
    await expect(acaoEntrar(null, formulario())).rejects.toThrow('REDIRECT:/erp');
    expect(m.apagarSessaoAdministrativa).not.toHaveBeenCalled();
  });

  it('entrada só na administração: a sessão do ERP de OUTRA pessoa é encerrada; a da mesma pessoa fica', async () => {
    const conta = { id: 'admin-sintetico', email: 'pessoa@example.test' };
    m.entrarPelaPortaUnica.mockResolvedValue({ ok: true, erp: null, administracao: conta });
    m.validarSessao.mockResolvedValue({ usuario: { email: 'funcionaria@example.test' } });
    await expect(acaoEntrar(null, formulario())).rejects.toThrow('REDIRECT:/rodolfo');
    expect(m.encerrarSessao).toHaveBeenCalledWith('token-atual');
    expect(set).toHaveBeenCalledWith('ff_erp', '', expect.objectContaining({ maxAge: 0 }));
    m.encerrarSessao.mockClear(); set.mockClear();
    m.validarSessao.mockResolvedValue({ usuario: { email: 'pessoa@example.test' } });
    await expect(acaoEntrar(null, formulario())).rejects.toThrow('REDIRECT:/rodolfo');
    expect(m.encerrarSessao).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('logout apaga os dois cookies antes de ir ao banco e só navega quando o banco responde (decisão 549)', async () => {
    const exclusao = adiar<typeof jar>();
    const revogacao = adiar<void>();
    const notificacoes = adiar<void>();
    // 1ª leitura: o token; 2ª: a exclusão do cookie do ERP, que fica pendente até ser liberada.
    m.cookies.mockResolvedValueOnce(jar).mockReturnValueOnce(exclusao.promessa);
    m.encerrarSessao.mockImplementation(() => { eventos.push('banco: sessão do ERP'); return revogacao.promessa; });
    m.desligarNotificacoesDaAdministracao.mockImplementation(() => { eventos.push('banco: notificações'); return notificacoes.promessa; });
    const resultado = acaoSair().catch((e: unknown) => e);
    await vi.waitFor(() => expect(m.cookies).toHaveBeenCalledTimes(2));
    // Enquanto o cookie do ERP não saiu, nada vai ao banco e o cookie da administração espera.
    expect(m.encerrarSessao).not.toHaveBeenCalled();
    expect(m.tirarSessaoAdministrativaDoAparelho).not.toHaveBeenCalled();
    exclusao.liberar(jar);
    await vi.waitFor(() => expect(m.desligarNotificacoesDaAdministracao).toHaveBeenCalledWith(cookiesDaAdministracao));
    expect(m.encerrarSessao).toHaveBeenCalledWith('token-atual');
    expect(set).toHaveBeenCalledWith('ff_erp', '', expect.objectContaining({ maxAge: 0 }));
    expect(eventos).toEqual(['cookie', 'cookie-adm', 'banco: sessão do ERP', 'banco: notificações']);
    // A navegação espera as duas idas ao banco.
    revogacao.liberar();
    await new Promise((r) => setTimeout(r, 0));
    expect(m.redirect).not.toHaveBeenCalled();
    notificacoes.liberar();
    expect(await resultado).toEqual(new Error('REDIRECT:/entrar?saiu=1'));
    expect(eventos.at(-1)).toBe('redirect:/entrar?saiu=1');
  });

  it('todas as preferências de ajuda recebem token, sem mudar a operação', async () => {
    const f = new FormData(); f.set('caixa', 'ficha'); f.set('dicas', 'ligar'); f.set('ponto', 'ficha.impressao');
    await acaoAjudaFechar(f); await acaoAjudaDicas(f); await acaoAjudaPontoVisto('ficha.impressao');
    await acaoAjudaPontosVistos(['ficha.impressao']); await acaoAjudaPontoNunca(f); await acaoAjudaReabrir();
    expect(m.gravarPreferenciaDeAjuda.mock.calls).toEqual([
      ['token-atual', { tipo: 'fechar', caixa: 'ficha' }], ['token-atual', { tipo: 'dicas', ligadas: true }],
      ['token-atual', { tipo: 'ponto-visto', ponto: 'ficha.impressao' }], ['token-atual', { tipo: 'pontos-vistos', pontos: ['ficha.impressao'] }],
      ['token-atual', { tipo: 'ponto-nunca', ponto: 'ficha.impressao' }], ['token-atual', { tipo: 'reabrir' }],
    ]);
  });

  it('registro de rosto recebe o rótulo resolvido do aparelho', async () => {
    m.concluirRegistroDeRosto.mockResolvedValue({ ok: false, erro: 'Resposta incompleta.' });
    const resposta = { id: 'credencial', rawId: 'credencial', type: 'public-key' as const, clientExtensionResults: {}, response: { clientDataJSON: 'AA', attestationObject: 'AA' } };
    await acaoConfirmarRosto(resposta);
    expect(m.concluirRegistroDeRosto).toHaveBeenCalledWith({ usuario: { id: 'pessoa' } }, resposta, 'iPhone');
  });

  it('equipe retorna links serializáveis nos dois caminhos', async () => {
    m.criarAcesso.mockResolvedValue({ ok: true, mensagem: 'Criado.', link: { token: 'primeiro', expiraEm } });
    m.gerarNovoLink.mockResolvedValue({ ok: true, nome: 'Pessoa', token: 'segundo', expiraEm });
    expect(await executarCriar('parceiro', ator, null, new FormData())).toMatchObject({ ok: true, link: 'https://erp.example.test/entrar/primeiro-acesso/primeiro' });
    expect(await executarNovoLink('parceiro', ator, 'acesso', null)).toMatchObject({ ok: true, link: 'https://erp.example.test/entrar/primeiro-acesso/segundo' });
  });

  it('ativação monta resposta e WhatsApp com o link resolvido, sem token no audit', async () => {
    m.ativarPedido.mockResolvedValue({ ok: true, mensagem: 'Ativado.', parceiro: { id: 'parceiro', slug: 'casa', nome: 'Casa' }, dono: { nome: 'Pessoa' }, whatsapp: '+5521999990000', link: { token: 'privado', expiraEm } });
    const r = await acaoAtivarPedido('pedido', null, new FormData());
    expect(r?.ativacao?.link).toBe('https://erp.example.test/entrar/primeiro-acesso/privado');
    expect(decodeURIComponent(r?.ativacao?.whatsapp ?? '')).toContain(r!.ativacao!.link);
    expect(JSON.stringify(m.audit.mock.calls)).not.toContain('privado');
    expect(JSON.stringify(r)).not.toContain('[object Promise]');
  });
});
