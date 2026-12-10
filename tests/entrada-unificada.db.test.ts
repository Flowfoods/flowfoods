/**
 * Login unificado no Postgres de verdade: a porta única (`entrarPelaPortaUnica` + `conferirAdministracao`) com contas do
 * ERP e da administração, inclusive de MESMO e-mail.
 *
 * - cada conta vale pela própria senha: mesmo e-mail com senhas diferentes não se fundem;
 * - uma tentativa registrada por envio, com o ambiente que conferiu, e o limite por e-mail e por IP antes do bcrypt;
 * - o log da administração recebe só tentativas contra a conta dela (não o e-mail de cada pessoa dos parceiros).
 *
 *   ERP_DB_TESTE=postgresql://ff:ff@localhost:5432/ff npx vitest run tests/entrada-unificada.db.test.ts
 */
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ERRO_DE_BLOQUEIO, ERRO_DE_ENTRADA, LIMITE_DE_TENTATIVAS } from '@/lib/erp/acesso';
import { criarAcesso, definirSenhaPeloLink, entrarPelaPortaUnica, validarSessao } from '@/lib/erp/credenciais';
import { criarParceiro } from '@/lib/erp/parceiros';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

// A conta da administração é lida pelo cliente do portal (`@/lib/db`): aqui, o mesmo banco de teste.
vi.mock('@/lib/db', async () => {
  const { PrismaClient: Cliente } = await import('@prisma/client');
  return { prisma: new Cliente({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://x:x@localhost:5432/x' } } }) };
});

const URL_TESTE = process.env.ERP_DB_TESTE;
const SENHA_ERP = 'cozinha limpa 2026';
const SENHA_ADM = 'administracao firme 2026';

describe.skipIf(!URL_TESTE)('login unificado · porta única (Postgres real)', { timeout: 120_000 }, () => {
  let db: PrismaClient;
  let perfil: PerfilDoBanco;
  let parceiroId: string;
  let auth: typeof import('@/lib/rodolfo/auth');
  const sufixo = globalThis.crypto.randomUUID().slice(0, 8);
  const email = (n: string) => `${n}.${sufixo}@teste.flow`;
  let n = 0;
  const ip = () => `10.77.${n++}.1-${sufixo}`;
  const o = () => ({ base: db });
  const admins: string[] = [];

  async function pessoaDoErp(apelido: string, senha = SENHA_ERP) {
    const r = await criarAcesso(parceiroId, { nome: `Pessoa ${apelido}`, email: email(apelido) }, 'Teste', o());
    if (!r.ok || !r.link) throw new Error('setup acesso');
    const d = await definirSenhaPeloLink(r.link.token, senha, senha, o());
    if (!d.ok) throw new Error('setup senha');
    return email(apelido);
  }
  async function contaDaAdministracao(apelido: string, senha = SENHA_ADM) {
    const u = await db.user.create({ data: { email: email(apelido), senhaHash: await bcrypt.hash(senha, 4), role: 'ADMIN' } });
    admins.push(u.id);
    return { id: u.id, email: u.email };
  }
  const conferir = vi.fn((e: string, s: string) => auth.conferirAdministracao(e, s));
  const entrar = (e: string, senha: string, de = ip()) =>
    entrarPelaPortaUnica({ email: e, senha, ip: de, administracao: conferir }, o());
  const tentativas = (e: string) =>
    db.tentativaEntradaErp.findMany({ where: { email: e }, orderBy: { criadoEm: 'asc' }, select: { ok: true, motivo: true, usuarioId: true } });
  const auditoria = (e: string) =>
    db.$queryRawUnsafe<{ evento: string }[]>(`SELECT evento FROM "AuditLog" WHERE dados->>'email' = $1 ORDER BY "criadoEm"`, e);

  beforeAll(async () => {
    const host = new URL(URL_TESTE!).hostname;
    if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('ERP_DB_TESTE precisa ser local.');
    db = new PrismaClient({ datasources: { db: { url: URL_TESTE } } });
    perfil = await perfilDoBanco(db);
    auth = await import('@/lib/rodolfo/auth');
    const p = await criarParceiro({ nome: 'Porta única', slug: `porta-unica-${sufixo}`, status: 'ATIVO' }, 'Teste', db);
    if (!p.ok) throw new Error('setup parceiro');
    parceiroId = p.id;
  });

  afterAll(async () => {
    if (!db) return;
    const usuarios = (
      await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "UsuarioErp" WHERE email LIKE $1`, `%.${sufixo}@teste.flow`)
    ).map((u) => u.id);
    await db.$executeRawUnsafe(`DELETE FROM "TentativaEntradaErp" WHERE email LIKE $1 OR ip LIKE $2`, `%${sufixo}%`, `%-${sufixo}`);
    await db.$executeRawUnsafe(`DELETE FROM "SessaoErp" WHERE "usuarioId" = ANY($1)`, usuarios);
    await db.$executeRawUnsafe(`DELETE FROM "ConviteAcesso" WHERE "usuarioId" = ANY($1)`, usuarios);
    await db.$executeRawUnsafe(`DELETE FROM "AcessoParceiro" WHERE "usuarioId" = ANY($1)`, usuarios);
    await db.$executeRawUnsafe(`DELETE FROM "UsuarioErp" WHERE id = ANY($1)`, usuarios);
    await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE "userId" = ANY($1) OR dados->>'email' LIKE $2`, admins, `%.${sufixo}@teste.flow`);
    await db.$executeRawUnsafe(`DELETE FROM "User" WHERE id = ANY($1)`, admins);
    await limparParceiros(db, perfil, [parceiroId]);
    await db.$disconnect();
    const { prisma } = await import('@/lib/db');
    await prisma.$disconnect();
  });

  it('conta só da administração: confere, não abre sessão do ERP e registra "ADMINISTRACAO" sem pessoa do ERP', async () => {
    const conta = await contaDaAdministracao('admin-so');
    const r = await entrar(conta.email.toUpperCase(), SENHA_ADM);
    expect(r).toEqual({ ok: true, erp: null, administracao: conta });
    expect(await tentativas(conta.email)).toEqual([{ ok: true, motivo: 'ADMINISTRACAO', usuarioId: null }]);
    expect(await db.sessaoErp.count({ where: { usuario: { email: conta.email } } })).toBe(0);
    // Conferir não registra entrada: quem abre a sessão registra (login_ok + último login).
    expect(await auditoria(conta.email)).toEqual([]);
    await auth.registrarEntradaAdministrativa(conta);
    expect((await auditoria(conta.email)).map((a) => a.evento)).toEqual(['login_ok']);
    expect((await db.user.findUniqueOrThrow({ where: { id: conta.id } })).ultimoLogin).not.toBeNull();
  });

  it('senha errada na conta da administração: mesma mensagem, falha registrada nos dois registros', async () => {
    const conta = await contaDaAdministracao('admin-erra');
    expect(await entrar(conta.email, 'nao e a senha')).toEqual({ ok: false, erro: ERRO_DE_ENTRADA, bloqueado: false });
    expect(await tentativas(conta.email)).toEqual([{ ok: false, motivo: 'SEM_USUARIO', usuarioId: null }]);
    expect((await auditoria(conta.email)).map((a) => a.evento)).toEqual(['login_falhou']);
  });

  it('pessoa do parceiro: só o ERP abre, e o log da administração não recebe o e-mail dela (nem de quem não existe)', async () => {
    const e = await pessoaDoErp('pessoa');
    const r = await entrar(e, SENHA_ERP);
    if (!r.ok || !r.erp) throw new Error('esperava o ERP');
    expect(r.administracao).toBeNull();
    expect((await validarSessao(r.erp.token, o()))?.usuario.email).toBe(e);
    expect(await entrar(e, 'errada demais')).toMatchObject({ ok: false, erro: ERRO_DE_ENTRADA });
    expect(await entrar(email('ninguem'), SENHA_ERP)).toMatchObject({ ok: false, erro: ERRO_DE_ENTRADA });
    expect(await auditoria(e)).toEqual([]);
    expect(await auditoria(email('ninguem'))).toEqual([]);
    expect((await tentativas(e)).map((t) => t.motivo)).toEqual(['OK', 'SENHA_ERRADA']);
  });

  it('mesmo e-mail nas duas contas: cada uma pela PRÓPRIA senha; as duas só quando as duas senhas conferem', async () => {
    // Senhas diferentes: nada se funde, cada senha abre só o seu ambiente.
    const e = await pessoaDoErp('dupla');
    const conta = await contaDaAdministracao('dupla');
    const soErp = await entrar(e, SENHA_ERP);
    expect(soErp).toMatchObject({ ok: true, administracao: null });
    expect(soErp.ok && soErp.erp).toBeTruthy();
    expect(await entrar(e, SENHA_ADM)).toEqual({ ok: true, erp: null, administracao: conta });
    // Mesma senha nas duas: as duas conferem (a escolha vem depois, na tela).
    const e2 = await pessoaDoErp('igual', SENHA_ADM);
    const conta2 = await contaDaAdministracao('igual', SENHA_ADM);
    const duas = await entrar(e2, SENHA_ADM);
    expect(duas.ok && duas.erp && duas.administracao).toEqual(conta2);
    const usuarioId = (await db.usuarioErp.findUniqueOrThrow({ where: { email: e2 } })).id;
    expect(await tentativas(e2)).toEqual([{ ok: true, motivo: 'OK_E_ADMINISTRACAO', usuarioId }]);
  });

  it('orçamento próprio da administração: acertos do ERP no mesmo e-mail não zeram os palpites contra ela', async () => {
    // Mesmo e-mail, senhas diferentes: quem tem a senha do ERP alterna palpites da senha da administração com entradas certas.
    const e = await pessoaDoErp('orcamento');
    const conta = await contaDaAdministracao('orcamento');
    for (let i = 0; i < 2; i++) {
      expect(await entrar(e, `palpite ${i}a`)).toMatchObject({ ok: false });
      expect(await entrar(e, `palpite ${i}b`)).toMatchObject({ ok: false });
      expect(await entrar(e, SENHA_ERP)).toMatchObject({ ok: true, administracao: null });
    }
    // Seis tentativas sem acerto da administração: a senha CERTA dela já não é conferida nesta janela.
    conferir.mockClear();
    expect(await entrar(e, SENHA_ADM)).toEqual({ ok: false, erro: ERRO_DE_ENTRADA, bloqueado: false });
    expect(conferir).not.toHaveBeenCalled();
    expect((await tentativas(e)).at(-1)?.motivo).toBe('SENHA_ERRADA;ADMINISTRACAO_LIMITADA');
    // O ERP do mesmo e-mail continua com o limite dele (o último acerto dele zerou a contagem).
    expect(await entrar(e, SENHA_ERP)).toMatchObject({ ok: true, administracao: null });
    // Passada a janela, a administração volta a conferir.
    const depois = new Date(Date.now() + LIMITE_DE_TENTATIVAS.janelaMs + 60_000);
    const r = await entrarPelaPortaUnica({ email: e, senha: SENHA_ADM, ip: ip(), administracao: conferir }, { base: db, agora: depois });
    expect(r).toEqual({ ok: true, erp: null, administracao: conta });
  });

  it('limite antes do bcrypt vale para a porta toda: bloqueado nem confere a administração; acerto zera o e-mail', async () => {
    const conta = await contaDaAdministracao('limite');
    for (let i = 0; i < LIMITE_DE_TENTATIVAS.porEmail - 1; i++) await entrar(conta.email, `errada ${i}`);
    // O acerto da administração conta como acerto do e-mail: a janela recomeça.
    expect(await entrar(conta.email, SENHA_ADM)).toMatchObject({ ok: true, administracao: conta });
    for (let i = 0; i < LIMITE_DE_TENTATIVAS.porEmail; i++) {
      expect(await entrar(conta.email, `errada de novo ${i}`)).toMatchObject({ ok: false, bloqueado: false });
    }
    conferir.mockClear();
    expect(await entrar(conta.email, SENHA_ADM)).toEqual({ ok: false, erro: ERRO_DE_BLOQUEIO, bloqueado: true });
    expect(conferir).not.toHaveBeenCalled();
  });
});
