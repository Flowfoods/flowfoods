/**
 * INT-1.8, primeira parte (decisão 490) — a Central de Integrações do nível 1, pela porta de verdade (páginas e actions), com
 * banco:
 *  - a tela mostra apps (Client ID, nome da variável do cofre, nunca o segredo), leituras de teste e parceiros; nada de "testar
 *    conexão";
 *  - parceiro de testes: marcar pede a confirmação; com loja ligada a marca não muda; o ambiente da ligação vem da marca;
 *  - módulo: preparar, autorizar e ativar no teste; "erro de permissão" não é ação de tela; em produção, sem homologação, a tela
 *    não oferece ativar e o serviço recusa;
 *  - liberação do módulo com histórico; parceiro suspenso só lê (tela sem formulário, ações recusadas, nada gravado);
 *  - cadastro de app pela action, com a trava segredo × ambiente (decisão 489).
 *
 *   ERP_DB_TESTE=postgresql://ff:ff@localhost:5432/ff_teste npx vitest run tests/integracao-central.db.test.ts
 */
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';

const URL_TESTE = process.env.ERP_DB_TESTE;
const atual = vi.hoisted(() => ({ userId: '', semSessao: false }));

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('react-dom', async (orig) => ({ ...(await orig<typeof import('react-dom')>()), useFormStatus: () => ({ pending: false }) }));
vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useActionState: (_acao: unknown, inicial: unknown) => [inicial, undefined] }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(`REDIRECT ${url}`), { url });
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  usePathname: () => '/rodolfo/integracoes',
  useRouter: () => ({ replace: () => {} }),
}));
// Os dois clientes (portal, com a trava; e o base do ERP, para o portão do tenant) apontam para o banco de teste.
vi.mock('@/lib/db', async () => {
  const { PrismaClient: P } = await import('@prisma/client');
  const real = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { prisma: real.travarTenant(new P({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://sem-banco/x' } } })) };
});
vi.mock('@/lib/erp/base', async () => {
  const { PrismaClient: P } = await import('@prisma/client');
  const base = new P({ datasources: { db: { url: process.env.ERP_DB_TESTE ?? 'postgresql://sem-banco/x' } } });
  return { baseDoErp: () => base };
});
vi.mock('@/lib/erp/contexto', async () => {
  const { doParceiro, parceiroPorSlug } = await import('@/lib/erp/tenant');
  const { bloqueioDeEscrita } = await import('@/lib/erp/contexto-base');
  const { ALCANCE_FLOWFOODS } = await import('@/lib/erp/permissoes');
  const sessao = () => ({ userId: atual.userId, autorNome: 'Rodolfo (FlowFoods)' });
  return {
    exigirNivel1: async () => { if (atual.semSessao) throw new Error('SEM_SESSAO_N1'); return sessao(); },
    exigirParceiro: async (slug: string) => {
      if (atual.semSessao) throw new Error('SEM_SESSAO_N1');
      const parceiro = await parceiroPorSlug(slug);
      if (!parceiro) throw new Error('NOT_FOUND');
      const bloqueio = bloqueioDeEscrita(parceiro.status);
      return { sessao: sessao(), parceiro, podeEscrever: bloqueio === null, bloqueio, cliente: doParceiro(parceiro.id, undefined, { somenteLeitura: bloqueio !== null }), alcance: ALCANCE_FLOWFOODS };
    },
    leituraDoParceiro: (id: string) => doParceiro(id, undefined, { somenteLeitura: true }),
  };
});

import { prisma } from '@/lib/db';
import { exigirParceiro } from '@/lib/erp/contexto';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { decidirLeituraCatalog, prepararDecisaoCatalog, resolverAlvoCatalogProducao } from '@/lib/integracoes/core/emissao-catalog-producao';
import { consumirLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { cadastrarLoja } from '@/lib/erp/estrutura';
import { EVENTO_AVALIACOES_INCLUIDAS, EVENTO_FINANCEIRO_INCLUIDO, incluirFinanceiroNoAppDeTeste, registrarApp } from '@/lib/integracoes/core/apps';
import { registrarParecerApp, historicoDoParecer, EVENTO_PARECER } from '@/lib/integracoes/core/homologacao';
import { desligarConexao, ligarConexao, mudarModulo, prepararModulo } from '@/lib/integracoes/core/conexoes';
import { lerRegistroDaLeitura, marcarParceiroDeHomologacao, MENSAGEM_TROCA_COM_LOJA_LIGADA } from '@/lib/integracoes/core/central';
import type { EstadoForm } from '@/components/erp/ui/campos';
import * as acoes from '@/app/rodolfo/(painel)/integracoes/actions';
import ParecerAppPage from '@/app/rodolfo/(painel)/integracoes/apps/[id]/page';
import CentralPage from '@/app/rodolfo/(painel)/integracoes/page';
import ParceiroPage from '@/app/rodolfo/(painel)/integracoes/[slug]/page';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const uuid = () => globalThis.crypto.randomUUID();
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const html = async (el: Promise<ReactElement>) => renderToStaticMarkup(await el);
/** Dando certo, as ações de botão que some voltam para a página com ?feito=; recusa responde no formulário. */
async function rodar(p: Promise<unknown>): Promise<{ feito: string | null; estado: EstadoForm }> {
  try {
    return { feito: null, estado: (await p) as EstadoForm };
  } catch (e) {
    const url = (e as { url?: string }).url;
    if (!url) throw e;
    return { feito: new URL(url, 'http://x').searchParams.get('feito'), estado: null };
  }
}
const SO_LEITURA = /suspenso ou em rascunho/;

describe.skipIf(!URL_TESTE)('INT-1.8 · Central de Integrações do nível 1 (Postgres real)', { timeout: 120_000 }, () => {
  let db: PrismaClient;
  let perfil: PerfilDoBanco;
  const sufixo = uuid().slice(0, 8);
  const ids: string[] = [];
  const apps: string[] = [];
  let A: { id: string; slug: string };
  let H: { id: string; slug: string };
  let S: { id: string; slug: string };
  let R: { id: string; slug: string };
  let a: ClienteDoParceiro;
  let h: ClienteDoParceiro;
  let lojaA = '';
  let lojaH = '';
  let appTeste = '';
  let appBi = '';
  const clientTeste = `teste-${sufixo}`;
  const clientBi = `bi-${sufixo}`;
  const tokenSentinela = `v1.sentinela-${uuid()}`;

  const loja = async (c: ClienteDoParceiro, nome: string) => {
    const r = await cadastrarLoja(c, { nome }, 'teste');
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.id;
  };

  beforeAll(async () => {
    const host = new URL(URL_TESTE!).hostname;
    if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('ERP_DB_TESTE precisa ser local.');
    db = new PrismaClient({ datasources: { db: { url: URL_TESTE! } } });
    perfil = await perfilDoBanco(db);
    atual.userId = (await db.user.create({ data: { email: `central-${sufixo}@teste.local` } })).id;
    A = await db.parceiroFlow.create({ data: { nome: `Central A ${sufixo}`, slug: `central-a-${sufixo}`, status: 'ATIVO' } });
    H = await db.parceiroFlow.create({ data: { nome: `Central Testes ${sufixo}`, slug: `central-h-${sufixo}`, status: 'ATIVO' } });
    S = await db.parceiroFlow.create({ data: { nome: `Central Suspenso ${sufixo}`, slug: `central-s-${sufixo}`, status: 'ATIVO' } });
    R = await db.parceiroFlow.create({ data: { nome: `Central Rascunho ${sufixo}`, slug: `central-r-${sufixo}`, status: 'RASCUNHO' } });
    ids.push(A.id, H.id, S.id, R.id);
    a = doParceiro(A.id, db);
    h = doParceiro(H.id, db);
    lojaA = await loja(a, 'Vila da Penha');
    lojaH = await loja(h, 'Loja de teste');
    const t = await registrarApp({ provedor: 'IFOOD', ambiente: 'TEST', nome: 'Teste (C)', categoria: 'TEST', clientId: clientTeste, nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['ANALYTICS'] }, 'teste');
    const bi = await registrarApp({ provedor: 'IFOOD', ambiente: 'PRODUCAO', nome: 'FlowFoods ERP · BI', categoria: 'BI', clientId: clientBi, nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET', modulos: ['ANALYTICS'] }, 'teste');
    if (!t.ok || !bi.ok) throw new Error('apps de teste não entraram');
    appTeste = t.id;
    appBi = bi.id;
    apps.push(t.id, bi.id);
    // O suspenso já tem loja ligada e módulo preparado (para provar que a tela e as ações não mexem nisso).
    const s = doParceiro(S.id, db);
    const lojaS = await loja(s, 'Tijuca');
    const ligS = await rodar(acoes.acaoLigarConexao(S.slug, null, form({ lojaId: lojaS, idExterno: uuid(), nomeExterno: 'Loja suspensa no iFood' })));
    if (ligS.feito !== 'ligou') throw new Error(JSON.stringify(ligS));
    const cS = (await s.integracaoConexao.findFirstOrThrow()).id;
    await rodar(acoes.acaoPrepararModulo(S.slug, cS, null, form({ appModulo: `${appBi}|ANALYTICS` })));
    await db.parceiroFlow.update({ where: { id: S.id }, data: { status: 'SUSPENSO' } });
  });

  afterAll(async () => {
    if (!db) return;
    await limparParceiros(db, perfil, ids);
    const nossos = await db.integracaoApp.findMany({ where: { clientId: { contains: sufixo } }, select: { id: true } });
    const todos = [...apps, ...nossos.map((x) => x.id)];
    await db.integracaoToken.deleteMany({ where: { appId: { in: todos } } });
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"`);
      await tx.$executeRawUnsafe(`DELETE FROM "IntegracaoApp" WHERE id = ANY($1::text[])`, todos);
      await tx.$executeRawUnsafe(`ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"`);
    });
    await db.auditLog.deleteMany({ where: { userId: atual.userId } });
    await db.auditLog.deleteMany({ where: { evento: 'integracao.leitura-test', dados: { path: ['clientId'], equals: clientTeste } } });
    await db.user.delete({ where: { id: atual.userId } });
    await db.$disconnect();
    await prisma.$disconnect();
  });

  it.each([
    { caso: 'bi', categoria: 'BI', modulos: ['ANALYTICS'], contexto: 'BI · Analytics' },
    { caso: 'financial', categoria: 'FINANCAS', modulos: ['FINANCIAL'], contexto: 'Finanças · Financeiro' },
    { caso: 'financial-merchant', categoria: 'FINANCAS', modulos: ['FINANCIAL', 'MERCHANT'], contexto: 'Finanças · Financeiro e Loja' },
    { caso: 'merchant-financial', categoria: 'FINANCAS', modulos: ['MERCHANT', 'FINANCIAL'], contexto: 'Finanças · Loja e Financeiro' },
  ])('parecer de produção $caso tem registro atômico, histórico e trava de concorrência', async ({ caso, categoria, modulos, contexto }) => {
    const r = await registrarApp({ provedor: 'IFOOD', ambiente: 'PRODUCAO', nome: `${caso} parecer`, categoria, clientId: `parecer-${caso}-${sufixo}`, nomeDoSegredo: 'IFOOD_PARECER_CLIENT_SECRET', modulos }, 'teste');
    if (!r.ok) throw new Error('app não criado');
    apps.push(r.id);
    const entrada = { estado: 'EM_ANDAMENTO', validacaoEm: '2026-11-07', liberacaoEm: '', referencia: `https://developer.ifood.com.br/pt-BR/developer/applications/app-${caso}/details`, conferido: 'sim' };
    const autor = { userId: atual.userId, autorNome: 'Responsável sintético' };
    const agora = new Date('2026-11-08T12:00:00Z');
    const versao = async () => (await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } })).atualizadoEm.toISOString();
    const v1 = await versao();
    expect(await registrarParecerApp(r.id, v1, entrada, autor, agora)).toEqual({ ok: true });
    expect((await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } })).estadoHomologacao).toBe('EM_ANDAMENTO');
    expect(await historicoDoParecer(r.id)).toMatchObject([{ estado: 'EM_ANDAMENTO', validacaoEm: '2026-11-07', liberacaoEm: '', autorNome: autor.autorNome, referencia: entrada.referencia }]);
    const v2 = await versao();
    const resultados = await Promise.all([
      registrarParecerApp(r.id, v2, { ...entrada, estado: 'HOMOLOGADO', liberacaoEm: '2026-11-08' }, autor, agora),
      registrarParecerApp(r.id, v2, { ...entrada, estado: 'RECUSADO' }, autor, agora),
    ]);
    expect(resultados.filter(x => x.ok)).toHaveLength(1);
    expect(resultados.filter(x => !x.ok)).toHaveLength(1);
    expect(await historicoDoParecer(r.id)).toHaveLength(2);
    // Falhar o FK do autor na auditoria desfaz também o estado do app.
    const antes = await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } });
    await expect(registrarParecerApp(r.id, antes.atualizadoEm.toISOString(), { ...entrada, estado: 'PENDENTE' }, { ...autor, userId: 'usuario-inexistente' }, agora)).rejects.toThrow();
    const depois = await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } });
    expect(depois.estadoHomologacao).toBe(antes.estadoHomologacao);
    expect(depois.atualizadoEm).toEqual(antes.atualizadoEm);
    expect(await historicoDoParecer(r.id)).toHaveLength(2);
    expect(await registrarParecerApp(r.id, v1, entrada, autor, agora)).toMatchObject({ ok: false });
    const teste = await db.integracaoApp.findUniqueOrThrow({ where: { id: appTeste } });
    expect(await registrarParecerApp(appTeste, teste.atualizadoEm.toISOString(), entrada, autor, agora)).toMatchObject({ ok: false });
    expect(await db.auditLog.count({ where: { evento: EVENTO_PARECER, dados: { path: ['appId'], equals: appTeste } } })).toBe(0);
    await expect(ParecerAppPage({ params: Promise.resolve({ id: appTeste }), searchParams: Promise.resolve({}) })).rejects.toThrow('NOT_FOUND');
    const pagina = await html(ParecerAppPage({ params: Promise.resolve({ id: r.id }), searchParams: Promise.resolve({}) }));
    expect(pagina).toContain('Consultar página usada no registro');
    expect(pagina).toContain(entrada.referencia);
    expect(pagina).toContain('Histórico de pareceres');
    expect(pagina).toContain(`App de produção · ${contexto}`);
    expect(pagina).not.toContain('IFOOD_PARECER_CLIENT_SECRET');
    expect(await html(CentralPage())).toContain(`href="/rodolfo/integracoes/apps/${r.id}"`);
    // Dois envios após navegação usam versões novas; o formulário antigo não sobrescreve.
    const v3 = await versao();
    const salvo = await rodar(acoes.acaoRegistrarParecer(r.id, v3, null, form(entrada)));
    expect(salvo.feito).toBe('parecer');
    expect((await rodar(acoes.acaoRegistrarParecer(r.id, v3, null, form(entrada)))).estado?.ok).toBe(false);
    expect((await rodar(acoes.acaoRegistrarParecer(r.id, await versao(), null, form({ ...entrada, estado: 'PENDENTE' })))).feito).toBe('parecer');
    atual.semSessao = true;
    try {
      await expect(acoes.acaoRegistrarParecer(r.id, await versao(), null, form(entrada))).rejects.toThrow('SEM_SESSAO_N1');
      await expect(ParecerAppPage({ params: Promise.resolve({ id: r.id }), searchParams: Promise.resolve({}) })).rejects.toThrow('SEM_SESSAO_N1');
    } finally { atual.semSessao = false; }
    expect(await historicoDoParecer(r.id)).toHaveLength(4);
    expect((await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } })).modulos).toEqual(modulos);
  });

  it.each([
    { caso: 'merchant-isolado', categoria: 'FINANCAS', modulos: ['MERCHANT'] },
    { caso: 'avaliacoes', categoria: 'AVALIACOES', modulos: ['MERCHANT', 'REVIEW'] },
  ])('parecer recusa $caso na página e na action sem gravar estado ou auditoria', async ({ caso, categoria, modulos }) => {
    const r = await registrarApp({ provedor: 'IFOOD', ambiente: 'PRODUCAO', nome: caso, categoria, clientId: `fora-parecer-${caso}-${sufixo}`, nomeDoSegredo: 'IFOOD_PARECER_CLIENT_SECRET', modulos }, 'teste');
    if (!r.ok) throw new Error('app negativo não criado');
    apps.push(r.id);
    const antes = await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } });
    const entrada = { estado: 'HOMOLOGADO', validacaoEm: '2026-11-07', liberacaoEm: '2026-11-08', referencia: 'https://developer.ifood.com.br/pt-BR/developer/applications/app-fora/details', conferido: 'sim' };
    const resposta = await rodar(acoes.acaoRegistrarParecer(r.id, antes.atualizadoEm.toISOString(), null, form(entrada)));
    expect(resposta.estado?.ok).toBe(false);
    expect(resposta.feito).toBeNull();
    expect(await db.integracaoApp.findUniqueOrThrow({ where: { id: r.id } })).toEqual(antes);
    expect(await historicoDoParecer(r.id)).toHaveLength(0);
    await expect(ParecerAppPage({ params: Promise.resolve({ id: r.id }), searchParams: Promise.resolve({}) })).rejects.toThrow('NOT_FOUND');
    expect(await html(CentralPage())).not.toContain(`href="/rodolfo/integracoes/apps/${r.id}"`);
  });

  it('Catálogo registra parecer e aprovação na conexão direta sem conceder acesso a outra loja ou ativar rotina', async () => {
    const rede = await db.parceiroFlow.create({ data: { nome: 'Rede sintética', slug: `rede-catalog-${sufixo}`, status: 'ATIVO' } });
    ids.push(rede.id);
    const cliente = doParceiro(rede.id, db);
    const lojaId = await loja(cliente, 'Unidade sintética');
    const clientId = `catalogo-${sufixo}`;
    const cadastro = { nome: 'Catálogo sintético', ambiente: 'PRODUCAO', categoria: 'CATALOG', clientId,
      nomeDoSegredo: 'IFOOD_CATALOG_CLIENT_SECRET', modulos: ['CATALOG'] };
    expect((await acoes.acaoRegistrarApp(null, form(cadastro)))?.ok).toBe(true);
    const app = await db.integracaoApp.findFirstOrThrow({ where: { clientId } });
    expect(app.estadoHomologacao).toBe('PENDENTE');
    expect((await acoes.acaoRegistrarApp(null, form({ ...cadastro, clientId: clientId + '-outro' })))?.ok).toBe(false);
    await expect(db.integracaoApp.update({ where: { id: app.id }, data: { modulos: ['CATALOG', 'MERCHANT'] } }))
      .rejects.toThrow(/IntegracaoApp_catalog_exclusivo/);
    await expect(db.integracaoApp.update({ where: { id: appBi }, data: { nomeDoSegredo: cadastro.nomeDoSegredo } })).rejects.toThrow();
    const ligar = async (unidade: string) => {
      const r = await ligarConexao(cliente, { lojaId: unidade, provedor: 'IFOOD', ambiente: 'PRODUCAO',
        idExterno: uuid(), nomeExterno: 'Loja sintética' }, { nome: 'teste' });
      if (!r.ok) throw new Error(JSON.stringify(r));
      const m = await prepararModulo(cliente, r.id, app.id, 'CATALOG', 'teste');
      if (!m.ok) throw new Error(m.erro);
      return m.id;
    };
    const id = await ligar(lojaId);
    const outro = await ligar(await loja(cliente, 'Outra unidade sintética'));
    const comando = (acao: string, dados = {}) => rodar(acoes.acaoMudarModulo(rede.slug, id, null, form({ acao, ...dados })));
    const confirmado = { conferiuCatalog: 'sim' };
    expect((await comando('solicitar')).feito).toBe('solicitar');
    expect((await comando('autorizar', confirmado)).estado?.ok).toBe(false);
    const parecer = { estado: 'HOMOLOGADO', validacaoEm: '2026-11-07', liberacaoEm: '2026-11-08',
      referencia: `https://developer.ifood.com.br/pt-BR/developer/applications/${clientId}/details`, conferido: 'sim' };
    const salvo = await rodar(acoes.acaoRegistrarParecer(app.id, app.atualizadoEm.toISOString(), null, form(parecer)));
    expect(salvo.feito).toBe('parecer');
    expect(await historicoDoParecer(app.id)).toMatchObject([{ estado: 'HOMOLOGADO', referencia: parecer.referencia }]);
    expect(await html(ParecerAppPage({ params: Promise.resolve({ id: app.id }), searchParams: Promise.resolve({}) })))
      .toContain('App de produção · Catálogo · Cardápio');
    expect(await a.integracaoConexaoModulo.findUnique({ where: { id } })).toBeNull();
    expect((await mudarModulo(a, id, 'autorizar', 'teste', { conferiuCatalog: true })).ok).toBe(false);
    expect((await comando('autorizar')).estado?.ok).toBe(false);
    expect((await comando('autorizar', confirmado)).feito).toBe('autorizar');
    for (const acao of ['ativar', 'retomar']) expect((await comando(acao, confirmado)).estado?.ok).toBe(false);
    await expect(cliente.integracaoConexaoModulo.updateMany({ where: { id }, data: {
      estado: 'ATIVO', ativadoEm: new Date(), ativadoPorNome: 'teste',
    } })).rejects.toThrow(/IntegracaoConexaoModulo_catalog_manual/);
    const modulo = await cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id } });
    expect(modulo).toMatchObject({ estado: 'AUTORIZADO', solicitadoEm: expect.any(Date), autorizadoEm: expect.any(Date),
      verificadoEm: null, ativadoEm: null, ativadoPorNome: null });
    expect(await cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: outro } }))
      .toMatchObject({ estado: 'NAO_SOLICITADO', autorizadoEm: null });
    expect(await cliente.historicoAlteracao.count({ where: { entidade: 'IntegracaoConexaoModulo', entidadeId: id } })).toBe(3);
    expect(await db.auditLog.count({ where: { userId: atual.userId, evento: 'integracao.modulo-mudou', dados: { path: ['moduloId'], equals: id } } })).toBe(2);
    expect(await db.auditLog.count({ where: { userId: atual.userId, evento: 'integracao.app-cadastrado', dados: { path: ['appId'], equals: app.id } } })).toBe(1);
    expect(await db.integracaoToken.findUnique({ where: { appId: app.id } })).toBeNull();
    const pagina = await html(ParceiroPage({ params: Promise.resolve({ slug: rede.slug }) }));
    expect(pagina).toContain('A consulta é manual.');
    expect(pagina).not.toContain('>Ativar<');
    expect(pagina).not.toContain('Autorizar uma consulta');

    // A aprovação do app e a liberação de Integração não concedem uma consulta por si sós.
    const ctx = await exigirParceiro(rede.slug);
    const tela = () => html(ParceiroPage({ params: Promise.resolve({ slug: rede.slug }) }));
    const proposta = () => prepararDecisaoCatalog(ctx, id);
    const registros = () => cliente.autorizacaoLeituraCatalog.findMany({ orderBy: { criadaEm: 'asc' } });
    expect(await proposta()).toBeNull();
    expect((await mudarLiberacao(cliente, 'integracao', true, 'teste')).ok).toBe(true);
    expect(await registros()).toHaveLength(0);
    expect(await prepararDecisaoCatalog(ctx, outro)).toBeNull();
    const antes = await tela();
    expect(antes).toContain('Autorizar uma consulta');
    expect(antes).not.toContain('--autorizacao');
    const primeira = (await proposta())!.decisao;
    const decidir = (pedido = primeira, slug = rede.slug, confirmado = 'sim') =>
      acoes.acaoDecidirLeituraCatalog(slug, pedido, null, form({ confirmado }));
    atual.semSessao = true;
    try {
      await expect(decidir()).rejects.toThrow('SEM_SESSAO_N1');
    } finally {
      atual.semSessao = false;
    }
    const redeSemN1 = { ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE' as const } };
    expect(await prepararDecisaoCatalog(redeSemN1, id)).toBeNull();
    expect((await decidirLeituraCatalog(redeSemN1, primeira, 'sim')).ok).toBe(false);
    expect((await decidir(primeira, A.slug))?.ok).toBe(false);
    expect((await decidir(primeira, rede.slug, ''))?.ok).toBe(false);
    expect((await decidir({ ...primeira, moduloId: outro }))?.ok).toBe(false);
    expect((await decidir({ ...primeira, revisao: '0'.repeat(64) }))?.ok).toBe(false);
    expect(await registros()).toHaveLength(0);

    const alvo = await resolverAlvoCatalogProducao(rede.id, id);
    const origem = await buscarOrigemCatalogProducao(alvo!);
    if (!origem) throw new Error('Faltou o vínculo sintético de produção');
    const conferirEscopo = (parceiro: string, versaoApp: number) => cliente.transacao(async tx => {
      const [r] = await tx.sql<{ ok: boolean }>`SELECT erp_catalog_confere_emissao(
        ${parceiro}, ${id}, ${versaoApp}::bigint, ${origem.revisaoModulo}::bigint, ${origem.revisaoConexao}::bigint
      ) AS ok`;
      return r.ok;
    });
    expect(await conferirEscopo(rede.id, origem.revisaoApp)).toBe(true);
    expect(await conferirEscopo(A.id, origem.revisaoApp)).toBe(false);
    expect(await conferirEscopo(rede.id, origem.revisaoApp - 1)).toBe(false);
    const duploClique = await Promise.all([decidir(), decidir()]);
    expect(duploClique.filter(r => r?.ok)).toHaveLength(1);
    const [emitida] = await registros();
    expect(emitida).toMatchObject({ parceiroId: rede.id, moduloId: id, autorId: atual.userId, consumidaEm: null, revogadaEm: null });
    expect(emitida.expiraEm.getTime() - emitida.criadaEm.getTime()).toBe(15 * 60_000);
    expect(await a.autorizacaoLeituraCatalog.count({ where: { id: emitida.id } })).toBe(0);
    const autorizada = await tela();
    expect(autorizada).toContain('sh -c &#x27;. ./scripts/exportar-segredos.sh &amp;&amp; npm run integracao:conferir-catalog-producao');
    expect(autorizada).toContain('no console privado do worker em /app');
    expect(autorizada).toContain(`--parceiro ${rede.id} --autorizacao ${emitida.id}`);
    expect(autorizada).not.toContain(cadastro.nomeDoSegredo);
    expect(autorizada).not.toContain(emitida.origemSha256);
    const revogarPrimeira = (await proposta())!.decisao;
    expect(revogarPrimeira.acao).toBe('revogar');
    const consumo = (autorizacaoId: string) => consumirLeituraCatalog({ autorizacaoId, operacao: 'LISTAR_CATALOGOS', origem });
    expect(await consumo(emitida.id)).not.toBeNull();
    expect((await decidir(revogarPrimeira))?.ok).toBe(false);
    expect((await decidir())?.ok).toBe(false); // repetir o envio após uso não emite outra
    expect(await registros()).toHaveLength(1);
    expect(await tela()).not.toContain(emitida.id);

    const segunda = (await proposta())!.decisao;
    expect(segunda.revisao).not.toBe(primeira.revisao);
    expect((await decidir(segunda))?.ok).toBe(true);
    const revogarSegunda = (await proposta())!.decisao;
    const [, nova] = await registros();
    expect((await decidir(revogarPrimeira))?.ok).toBe(false);
    expect((await mudarLiberacao(cliente, 'integracao', false, 'teste')).ok).toBe(true);
    const bloqueada = await tela();
    expect(bloqueada).not.toContain(nova.id);
    expect(bloqueada).toContain('Revogar autorização de consulta');
    expect((await decidir(revogarSegunda))?.ok).toBe(true);
    expect((await mudarLiberacao(cliente, 'integracao', true, 'teste')).ok).toBe(true);
    expect(await consumo(nova.id)).toBeNull();
    expect((await decidir(segunda))?.ok).toBe(false);
    expect(await registros()).toMatchObject([{ consumidaEm: expect.any(Date) }, { revogadaEm: expect.any(Date) }]);
    expect(await cliente.historicoAlteracao.count({ where: { entidade: 'IntegracaoConexaoModulo', entidadeId: id } })).toBe(6);
    expect(await db.auditLog.count({ where: { userId: atual.userId, evento: 'integracao.decisao-consulta-catalogo' } })).toBe(3);
    expect(await db.integracaoToken.findUnique({ where: { appId: app.id } })).toBeNull();
    expect(await cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id } })).toEqual(modulo);
    const antiga = (await proposta())!.decisao;
    expect((await mudarModulo(cliente, id, 'erro-permissao', 'serviço', { erro: 'HTTP 403' })).ok).toBe(true);
    expect(await proposta()).toBeNull();
    expect((await decidir(antiga))?.ok).toBe(false);
    expect((await comando('autorizar', confirmado)).estado?.ok).toBe(false);
    expect((await comando('solicitar')).feito).toBe('solicitar');
    expect((await comando('autorizar')).estado?.ok).toBe(false);
    expect(await proposta()).toBeNull();
    expect((await comando('autorizar', confirmado)).feito).toBe('autorizar');
    expect((await decidir(antiga))?.ok).toBe(false);
    const antesDaRecusa = (await proposta())!.decisao;
    expect(antesDaRecusa.acao).toBe('emitir');

    // Mesmo uma gravação direta após a conferência da tela deve respeitar a situação atual.
    const terceiro = await ligar(await loja(cliente, 'Unidade desligada'));
    const autorizarDireto = (moduloId: string) => cliente.integracaoConexaoModulo.updateMany({
      where: { id: moduloId }, data: { estado: 'AUTORIZADO', autorizadoEm: new Date() },
    });
    for (const moduloId of [outro, terceiro]) {
      expect((await mudarModulo(cliente, moduloId, 'solicitar', 'teste')).ok).toBe(true);
    }
    const pendente = await cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: terceiro } });
    expect((await desligarConexao(cliente, pendente.conexaoId, 'teste')).ok).toBe(true);
    await expect(autorizarDireto(terceiro)).rejects.toThrow(/conexão e o parecer/);
    const recusado = await db.integracaoApp.update({ where: { id: app.id }, data: { estadoHomologacao: 'RECUSADO' } });
    expect(await conferirEscopo(rede.id, recusado.atualizadoEm.getTime())).toBe(false);
    expect((await decidir(antesDaRecusa))?.ok).toBe(false);
    expect(await registros()).toHaveLength(2);
    await expect(autorizarDireto(outro)).rejects.toThrow(/conexão e o parecer/);
    expect(await cliente.integracaoConexaoModulo.count({ where: {
      id: { in: [outro, terceiro] }, estado: 'SOLICITADO', autorizadoEm: null,
    } })).toBe(2);
  });

  it('homologar Finanças não concede acesso, ativa módulos, muda conexões ou cria token', async () => {
    const parceiro = await db.parceiroFlow.create({ data: { nome: `Parecer isolado ${sufixo}`, slug: `parecer-isolado-${sufixo}`, status: 'ATIVO' } });
    ids.push(parceiro.id);
    const cliente = doParceiro(parceiro.id, db);
    const lojaId = await loja(cliente, 'Loja do parecer sintético');
    const app = await registrarApp({ provedor: 'IFOOD', ambiente: 'PRODUCAO', nome: 'Finanças isolado', categoria: 'FINANCAS', clientId: `parecer-isolado-${sufixo}`, nomeDoSegredo: 'IFOOD_PARECER_CLIENT_SECRET', modulos: ['MERCHANT', 'FINANCIAL'] }, 'teste');
    if (!app.ok) throw new Error('app isolado não criado');
    apps.push(app.id);
    const conexao = await ligarConexao(cliente, { lojaId, provedor: 'IFOOD', ambiente: 'PRODUCAO', idExterno: uuid(), nomeExterno: 'Loja sintética no iFood' }, { nome: 'teste' });
    if (!conexao.ok) throw new Error('conexão sintética não criada');
    const financial = await prepararModulo(cliente, conexao.id, app.id, 'FINANCIAL', 'teste');
    const merchant = await prepararModulo(cliente, conexao.id, app.id, 'MERCHANT', 'teste');
    if (!financial.ok || !merchant.ok) throw new Error('módulos sintéticos não preparados');
    // Um módulo já tem autorização sintética; o outro ainda não recebeu pedido.
    expect((await mudarModulo(cliente, financial.id, 'solicitar', 'teste')).ok).toBe(true);
    expect((await mudarModulo(cliente, financial.id, 'autorizar', 'teste')).ok).toBe(true);
    const fotografia = async () => ({
      conexoes: await cliente.integracaoConexao.findMany({ orderBy: { id: 'asc' } }),
      modulos: await cliente.integracaoConexaoModulo.findMany({ orderBy: { id: 'asc' } }),
      historicos: await cliente.historicoAlteracao.findMany({ orderBy: { id: 'asc' } }),
      tokens: await db.integracaoToken.findMany({ where: { appId: app.id } }),
    });
    const antes = await fotografia();
    const cadastrado = await db.integracaoApp.findUniqueOrThrow({ where: { id: app.id } });
    const resposta = await rodar(acoes.acaoRegistrarParecer(app.id, cadastrado.atualizadoEm.toISOString(), null, form({ estado: 'HOMOLOGADO', validacaoEm: '2026-11-07', liberacaoEm: '2026-11-08', referencia: 'https://developer.ifood.com.br/pt-BR/developer/applications/app-financas/details', conferido: 'sim' })));
    expect(resposta.feito).toBe('parecer');
    expect((await db.integracaoApp.findUniqueOrThrow({ where: { id: app.id } })).estadoHomologacao).toBe('HOMOLOGADO');
    expect(await fotografia()).toEqual(antes);
    expect(await historicoDoParecer(app.id)).toHaveLength(1);
    const referenciaTicket = 'https://developer.ifood.com.br/pt-BR/developer/tickets/00000000-0000-4000-8000-000000000001';
    const aposParecer = await db.integracaoApp.findUniqueOrThrow({ where: { id: app.id } });
    const dataUnica = { estado: 'HOMOLOGADO', dataUnica: 'sim', liberacaoEm: '2026-11-08', referencia: referenciaTicket, conferido: 'sim' };
    expect((await rodar(acoes.acaoRegistrarParecer(app.id, aposParecer.atualizadoEm.toISOString(), null, form(dataUnica)))).feito).toBe('parecer');
    expect(await historicoDoParecer(app.id)).toMatchObject([
      { dataUnica: true, validacaoEm: '', liberacaoEm: '2026-11-08', referencia: referenciaTicket },
      { dataUnica: false, validacaoEm: '2026-11-07', liberacaoEm: '2026-11-08' },
    ]);
    const pagina = await html(ParecerAppPage({ params: Promise.resolve({ id: app.id }), searchParams: Promise.resolve({}) }));
    expect(pagina).toContain('O iFood registra uma única data');
    expect(await fotografia()).toEqual(antes);
    expect((await cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: financial.id } })).estado).toBe('AUTORIZADO');
    expect((await cliente.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: merchant.id } })).estado).toBe('NAO_SOLICITADO');
  });

  it('a Central mostra apps (Client ID, NOME da variável do cofre e validade do acesso), leituras de teste e parceiros; nunca o token nem o segredo', async () => {
    const segredo = `segredo-${uuid()}`;
    process.env.IFOOD_TEST_CLIENT_SECRET = segredo;
    await db.integracaoToken.create({ data: { appId: appTeste, tokenCifrado: tokenSentinela, emitidoEm: new Date(), expiraEm: new Date(Date.now() + 3_600_000) } });
    await db.auditLog.create({
      data: { evento: 'integracao.leitura-test', dados: { appId: appTeste, clientId: clientTeste, dia: '2026-10-28', loja: '0b1f6d3e-8a51-4c2e-9d7a-3f2b6c1e5a90', ok: true, passos: [{ nome: 'lojas', status: 200, requestId: `req-${sufixo}`, tentativas: 1 }] } },
    });
    try {
      const pagina = await html(CentralPage());
      expect(pagina).toContain(clientTeste);
      expect(pagina).toContain(clientBi);
      expect(pagina).toContain('IFOOD_BI_CLIENT_SECRET');
      expect(pagina).toContain(`código do pedido req-${sufixo}`);
      expect(pagina).toContain('Lista de lojas');
      expect(pagina).toContain('Dia 28/10/2026');
      expect(pagina).toContain('Deu certo');
      expect(pagina).toContain('vale até');
      expect(pagina).toContain(`/rodolfo/integracoes/${A.slug}`);
      expect(pagina).toContain('Homologação pendente');
      expect(pagina).not.toContain(tokenSentinela);
      expect(pagina).not.toContain('sentinela');
      expect(pagina).not.toContain(segredo);
      expect(pagina.toLowerCase()).not.toContain('testar conexão');
    } finally {
      delete process.env.IFOOD_TEST_CLIENT_SECRET;
    }
  });

  it('parceiro de testes: marcar pede a confirmação; ligar usa o ambiente da marca; com loja ligada a marca não muda; a marca entra no histórico', async () => {
    const sem = await acoes.acaoMarcarHomologacao(H.slug, null, form({ valor: 'sim' }));
    expect(sem?.ok).toBe(false);
    expect(sem?.erros?.soTestes).toMatch(/só para testes/);
    expect((await acoes.acaoMarcarHomologacao(H.slug, null, form({})))?.erros?.geral).toMatch(/marcar ou desmarcar/);
    expect((await db.parceiroFlow.findUniqueOrThrow({ where: { id: H.id } })).homologacaoDeIntegracao).toBe(false);

    expect((await rodar(acoes.acaoMarcarHomologacao(H.slug, null, form({ valor: 'sim', soTestes: 'sim' })))).feito).toBe('marcou');
    expect((await rodar(acoes.acaoMarcarHomologacao(H.slug, null, form({ valor: 'sim', soTestes: 'sim' })))).feito).toBe('sem-mudanca');
    const marcas = await h.historicoAlteracao.findMany({ where: { entidade: 'MarcaDeTestes' } });
    expect(marcas.map((x) => [x.acao, x.antes, x.depois])).toEqual([['ALTEROU', { parceiroDeTestes: 'Não' }, { parceiroDeTestes: 'Sim' }]]);

    // O ambiente não vem do formulário: um "ambiente" forjado é ignorado.
    const ligouH = await rodar(acoes.acaoLigarConexao(H.slug, null, form({ lojaId: lojaH, idExterno: uuid(), nomeExterno: 'Loja de teste do iFood', ambiente: 'PRODUCAO' })));
    expect(ligouH.feito, JSON.stringify(ligouH)).toBe('ligou');
    const ligouA = await rodar(acoes.acaoLigarConexao(A.slug, null, form({ lojaId: lojaA, idExterno: uuid(), nomeExterno: 'Valentin’s Burger', ambiente: 'TEST' })));
    expect(ligouA.feito, JSON.stringify(ligouA)).toBe('ligou');
    expect((await h.integracaoConexao.findMany({ select: { ambiente: true } })).map((c) => c.ambiente)).toEqual(['TEST']);
    expect((await a.integracaoConexao.findMany({ select: { ambiente: true } })).map((c) => c.ambiente)).toEqual(['PRODUCAO']);

    const troca = await acoes.acaoMarcarHomologacao(H.slug, null, form({ valor: 'nao' }));
    expect(troca?.erros?.geral).toBe(MENSAGEM_TROCA_COM_LOJA_LIGADA);
    expect((await acoes.acaoMarcarHomologacao(A.slug, null, form({ valor: 'sim', soTestes: 'sim' })))?.erros?.geral).toBe(MENSAGEM_TROCA_COM_LOJA_LIGADA);
    expect((await db.parceiroFlow.findUniqueOrThrow({ where: { id: H.id } })).homologacaoDeIntegracao).toBe(true);
    expect((await db.parceiroFlow.findUniqueOrThrow({ where: { id: A.id } })).homologacaoDeIntegracao).toBe(false);
    // A recusa desfaz tudo: nem a marca nem o histórico ficam.
    expect(await h.historicoAlteracao.count({ where: { entidade: 'MarcaDeTestes' } })).toBe(1);
    expect(await a.historicoAlteracao.count({ where: { entidade: 'MarcaDeTestes' } })).toBe(0);
  });

  it('marca × loja entrando ao mesmo tempo: a marca espera a ligação e, vendo a loja, desfaz; dois cliques iguais gravam uma vez', async () => {
    const C = await db.parceiroFlow.create({ data: { nome: `Central Corrida ${sufixo}`, slug: `central-c-${sufixo}`, status: 'ATIVO', homologacaoDeIntegracao: true } });
    ids.push(C.id);
    const c = doParceiro(C.id, db);
    const lojaC = await loja(c, 'Loja da corrida');
    // A ligação de teste entra numa transação que demora; a desmarcação chega no meio dela (logo depois do create).
    let entrou: () => void = () => {};
    const criada = new Promise<void>((r) => (entrou = r));
    const ligando = c.transacao(async (tx) => {
      await tx.integracaoConexao.create({ data: { parceiroId: tx.parceiroId, lojaId: lojaC, provedor: 'IFOOD', ambiente: 'TEST', idExterno: uuid(), nomeExterno: 'Loja de teste', criadoPorNome: 'teste' } });
      entrou();
      await new Promise((r) => setTimeout(r, 700));
    });
    await criada;
    const desmarcar = await marcarParceiroDeHomologacao(C.id, false, 'teste');
    await ligando;
    expect(desmarcar).toEqual({ ok: false, erro: MENSAGEM_TROCA_COM_LOJA_LIGADA });
    expect((await db.parceiroFlow.findUniqueOrThrow({ where: { id: C.id } })).homologacaoDeIntegracao).toBe(true);

    const D = await db.parceiroFlow.create({ data: { nome: `Central Duplo ${sufixo}`, slug: `central-d-${sufixo}`, status: 'ATIVO' } });
    ids.push(D.id);
    const dois = await Promise.all([marcarParceiroDeHomologacao(D.id, true, 'teste'), marcarParceiroDeHomologacao(D.id, true, 'teste')]);
    expect(dois.map((r) => r.ok && r.mudou).sort()).toEqual([false, true]);
    expect(await doParceiro(D.id, db).historicoAlteracao.count({ where: { entidade: 'MarcaDeTestes' } })).toBe(1);

    // Dois cliques OPOSTOS: um depois do outro (linha travada); a resposta de cada um bate com o que ficou.
    const E = await db.parceiroFlow.create({ data: { nome: `Central Opostos ${sufixo}`, slug: `central-e-${sufixo}`, status: 'ATIVO' } });
    ids.push(E.id);
    const [marcou, desmarcou] = await Promise.all([marcarParceiroDeHomologacao(E.id, true, 'teste'), marcarParceiroDeHomologacao(E.id, false, 'teste')]);
    const ficou = (await db.parceiroFlow.findUniqueOrThrow({ where: { id: E.id } })).homologacaoDeIntegracao;
    const historicos = await doParceiro(E.id, db).historicoAlteracao.count({ where: { entidade: 'MarcaDeTestes' } });
    if (ficou) expect([marcou, desmarcou, historicos]).toEqual([{ ok: true, mudou: true }, { ok: true, mudou: false }, 1]);
    else expect([marcou, desmarcou, historicos]).toEqual([{ ok: true, mudou: true }, { ok: true, mudou: true }, 2]);
  });

  it('módulo no teste: preparar, autorizar e ativar pela tela (a página volta com o aviso); "erro de permissão" não é ação de tela', async () => {
    const c = (await h.integracaoConexao.findFirstOrThrow({ where: { estado: 'ATIVA' } })).id;
    expect((await rodar(acoes.acaoPrepararModulo(H.slug, c, null, form({ appModulo: `${appTeste}|ANALYTICS` })))).feito).toBe('preparou');
    expect((await rodar(acoes.acaoPrepararModulo(H.slug, c, null, form({ appModulo: `${appTeste}|ANALYTICS` })))).feito).toBe('ja-preparado');
    const m = (await h.integracaoConexaoModulo.findFirstOrThrow({ where: { conexaoId: c } })).id;

    let pagina = await html(ParceiroPage({ params: Promise.resolve({ slug: H.slug }), searchParams: Promise.resolve({ feito: 'preparou' }) }));
    expect(pagina).toContain('Módulo preparado.');
    expect(pagina).toContain('Marcar como autorizado');
    expect(pagina).not.toContain('Registrar pedido de acesso');
    expect(pagina).toContain('Todos os módulos dos apps cadastrados já estão preparados nesta loja.');
    expect(await html(ParceiroPage({ params: Promise.resolve({ slug: H.slug }), searchParams: Promise.resolve({ feito: '<script>' }) }))).not.toContain('&lt;script&gt;');

    const forjada = await rodar(acoes.acaoMudarModulo(H.slug, m, null, form({ acao: 'erro-permissao' })));
    expect(forjada.estado?.erros?.geral).toBe('Ação desconhecida.');
    expect((await rodar(acoes.acaoMudarModulo(H.slug, m, null, form({ acao: 'autorizar' })))).feito).toBe('autorizar');
    expect((await rodar(acoes.acaoMudarModulo(H.slug, m, null, form({ acao: 'ativar' })))).feito).toBe('ativar');
    expect((await h.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: m } })).estado).toBe('ATIVO');
    // A mesma ação de novo (dois cliques): recusada com a frase, sem estourar.
    expect((await rodar(acoes.acaoMudarModulo(H.slug, m, null, form({ acao: 'ativar' })))).estado?.erros?.geral).toMatch(/não dá para ativar agora/);

    pagina = await html(ParceiroPage({ params: Promise.resolve({ slug: H.slug }) }));
    expect(pagina).toContain('Pausar');
    expect(pagina).toContain('Ambiente de teste');
    const hist = await h.historicoAlteracao.findMany({ where: { entidade: 'IntegracaoConexaoModulo', entidadeId: m }, orderBy: { ocorridoEm: 'asc' } });
    expect(hist.map((x) => x.acao)).toEqual(['PREPAROU', 'ALTEROU', 'ATIVOU']);
    expect(await db.auditLog.count({ where: { userId: atual.userId, evento: 'integracao.modulo-mudou', dados: { path: ['moduloId'], equals: m } } })).toBe(2);
  });

  it('módulo em produção sem homologação: a tela não oferece ativar e o serviço recusa; depois de "sem permissão", só novo pedido', async () => {
    const c = (await a.integracaoConexao.findFirstOrThrow({ where: { estado: 'ATIVA' } })).id;
    expect((await rodar(acoes.acaoPrepararModulo(A.slug, c, null, form({ appModulo: `${appBi}|ANALYTICS` })))).feito).toBe('preparou');
    const m = (await a.integracaoConexaoModulo.findFirstOrThrow({ where: { conexaoId: c } })).id;
    expect((await rodar(acoes.acaoMudarModulo(A.slug, m, null, form({ acao: 'autorizar' })))).estado?.erros?.geral).toMatch(/Portal do Parceiro/);
    expect((await rodar(acoes.acaoMudarModulo(A.slug, m, null, form({ acao: 'solicitar' })))).feito).toBe('solicitar');
    expect((await rodar(acoes.acaoMudarModulo(A.slug, m, null, form({ acao: 'autorizar' })))).feito).toBe('autorizar');
    let pagina = await html(ParceiroPage({ params: Promise.resolve({ slug: A.slug }) }));
    expect(pagina).toContain('só ativa depois que o iFood homologar o app');
    expect(pagina).not.toMatch(/>Ativar</);
    expect((await rodar(acoes.acaoMudarModulo(A.slug, m, null, form({ acao: 'ativar' })))).estado?.erros?.geral).toMatch(/homologado pelo iFood/);
    expect((await a.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: m } })).estado).toBe('AUTORIZADO');
    // O serviço registra o 403 (não é ação de tela); a tela oferece só o novo pedido de acesso.
    expect((await mudarModulo(a, m, 'erro-permissao', 'serviço', { erro: '403 do iFood: a loja não autorizou o app' })).ok).toBe(true);
    pagina = await html(ParceiroPage({ params: Promise.resolve({ slug: A.slug }) }));
    expect(pagina).toContain('403 do iFood: a loja não autorizou o app');
    expect(pagina).toContain('Registrar pedido de acesso');
    expect(pagina).not.toContain('Marcar como autorizado');
  });

  it('liberação do módulo com histórico; repetir não grava; campo ausente é recusado; desligar a loja pausa o módulo ativo', async () => {
    expect((await acoes.acaoMudarLiberacao(A.slug, null, form({})))?.erros?.geral).toMatch(/liberar ou bloquear/);
    expect((await rodar(acoes.acaoMudarLiberacao(A.slug, null, form({ liberado: 'sim' })))).feito).toBe('liberou');
    expect((await rodar(acoes.acaoMudarLiberacao(A.slug, null, form({ liberado: 'sim' })))).feito).toBe('sem-mudanca');
    expect((await rodar(acoes.acaoMudarLiberacao(A.slug, null, form({ liberado: 'nao' })))).feito).toBe('bloqueou');
    const hist = await a.historicoAlteracao.findMany({ where: { entidade: 'LiberacaoDeModulo' }, orderBy: { ocorridoEm: 'asc' } });
    expect(hist.map((x) => x.acao)).toEqual(['LIBEROU', 'BLOQUEOU']);

    const c = (await h.integracaoConexao.findFirstOrThrow({ where: { estado: 'ATIVA' } })).id;
    expect((await rodar(acoes.acaoDesligarConexao(H.slug, c, null))).feito).toBe('desligou');
    expect((await rodar(acoes.acaoDesligarConexao(H.slug, c, null))).feito).toBe('ja-desligada');
    expect((await h.integracaoConexaoModulo.findFirstOrThrow({ where: { conexaoId: c } })).estado).toBe('PAUSADO');
    // Sem loja ligada, a marca de testes pode sair.
    expect((await rodar(acoes.acaoMarcarHomologacao(H.slug, null, form({ valor: 'nao' })))).feito).toBe('desmarcou');
  });

  it('parceiro suspenso (ou em rascunho): a tela só lê, sem formulário de escrita, e toda ação é recusada sem gravar nada', async () => {
    const s = doParceiro(S.id, db);
    const conexao = await s.integracaoConexao.findFirstOrThrow();
    const modulo = await s.integracaoConexaoModulo.findFirstOrThrow();
    const pagina = await html(ParceiroPage({ params: Promise.resolve({ slug: S.slug }) }));
    expect(pagina).toContain('Só leitura');
    expect(pagina).toContain('reative o parceiro em Parceiros Flow');
    expect(pagina).toContain('Loja suspensa no iFood');
    for (const proibido of ['Ligar loja', 'Liberar módulo', 'Desligar loja', 'Preparar módulo', 'Registrar pedido de acesso', 'Marcar como parceiro de testes'])
      expect(pagina, proibido).not.toContain(proibido);
    const respostas = [
      await rodar(acoes.acaoMudarLiberacao(S.slug, null, form({ liberado: 'sim' }))),
      await rodar(acoes.acaoLigarConexao(S.slug, null, form({ lojaId: conexao.lojaId, idExterno: uuid(), nomeExterno: 'X' }))),
      await rodar(acoes.acaoMarcarHomologacao(S.slug, null, form({ valor: 'sim', soTestes: 'sim' }))),
      await rodar(acoes.acaoMarcarHomologacao(R.slug, null, form({ valor: 'sim', soTestes: 'sim' }))),
      await rodar(acoes.acaoDesligarConexao(S.slug, conexao.id, null)),
      await rodar(acoes.acaoPrepararModulo(S.slug, conexao.id, null, form({ appModulo: `${appBi}|ANALYTICS` }))),
      await rodar(acoes.acaoMudarModulo(S.slug, modulo.id, null, form({ acao: 'solicitar' }))),
    ];
    for (const r of respostas) {
      expect(r.feito).toBeNull();
      expect(r.estado?.ok).toBe(false);
      expect(r.estado?.erros?.geral).toMatch(SO_LEITURA);
    }
    expect(await s.liberacaoDeModulo.count()).toBe(0);
    expect(await s.integracaoConexao.count({ where: { estado: 'ATIVA' } })).toBe(1);
    expect((await s.integracaoConexaoModulo.findUniqueOrThrow({ where: { id: modulo.id } })).estado).toBe('NAO_SOLICITADO');
    expect((await db.parceiroFlow.findMany({ where: { id: { in: [S.id, R.id] } }, select: { homologacaoDeIntegracao: true } })).map((x) => x.homologacaoDeIntegracao)).toEqual([false, false]);
  });

  it('cadastro de app pela action: segredo de produção num app de teste é recusado; módulo fora da categoria diz quais servem; o certo entra e fica auditado', async () => {
    const errado = await acoes.acaoRegistrarApp(null, form({ ambiente: 'TEST', categoria: 'TEST', nome: 'Teste 2', clientId: `t2-${sufixo}`, nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET', modulos: ['ANALYTICS'] }));
    expect(errado?.erros?.nomeDoSegredo).toMatch(/IFOOD_TEST_/);
    const fora = await acoes.acaoRegistrarApp(null, form({ ambiente: 'PRODUCAO', categoria: 'BI', nome: 'BI 2', clientId: `bi2-${sufixo}`, nomeDoSegredo: 'IFOOD_BI_CLIENT_SECRET', modulos: ['ANALYTICS', 'REVIEW'] }));
    expect(fora?.erros?.modulos).toMatch(/Nesta categoria: Analytics\./);
    const certo = await acoes.acaoRegistrarApp(null, form({ ambiente: 'PRODUCAO', categoria: 'FINANCAS', nome: 'FlowFoods ERP · Finanças', clientId: `fin-${sufixo}`, nomeDoSegredo: 'IFOOD_FIN_CLIENT_SECRET', modulos: ['FINANCIAL', 'MERCHANT'] }));
    expect(certo?.ok, JSON.stringify(certo)).toBe(true);
    const app = await db.integracaoApp.findFirstOrThrow({ where: { clientId: `fin-${sufixo}` } });
    expect([app.estadoHomologacao, app.modulos.sort()]).toEqual(['PENDENTE', ['FINANCIAL', 'MERCHANT']]);
    expect(await db.auditLog.count({ where: { userId: atual.userId, evento: 'integracao.app-cadastrado', dados: { path: ['appId'], equals: app.id } } })).toBe(1);
  });

  it('a inclusão de Financeiro no cadastro exige sessão N1 e recusa um app de produção ou inexistente', async () => {
    const producao = await db.integracaoApp.findUniqueOrThrow({ where: { id: appBi } });
    const pagina = await html(CentralPage());
    expect(pagina).not.toContain(`aria-label="Incluir Financeiro no cadastro de ${producao.nome}"`);
    for (const id of [producao.id, uuid()]) {
      const resposta = await acoes.acaoIncluirFinanceiroNoAppDeTeste(id, null);
      expect(resposta).toMatchObject({ ok: false, erros: { geral: expect.stringContaining('teste') } });
    }
    atual.semSessao = true;
    try {
      await expect(acoes.acaoIncluirFinanceiroNoAppDeTeste(appTeste, null)).rejects.toThrow('SEM_SESSAO_N1');
    } finally { atual.semSessao = false; }
    expect(await db.integracaoApp.findUniqueOrThrow({ where: { id: appBi } })).toEqual(producao);
    expect(await db.auditLog.count({ where: { evento: EVENTO_FINANCEIRO_INCLUIDO, userId: atual.userId } })).toBe(0);
  });

  it('dois envios incluem Financeiro uma vez só no app escolhido, preservam seus módulos e auditam o operador na mesma transação', async () => {
    const app = await registrarApp({
      provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', nome: `Teste financeiro ${sufixo}`,
      clientId: `financeiro-teste-${sufixo}`, nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['REVIEW', 'MERCHANT', 'ANALYTICS'],
    }, 'teste');
    if (!app.ok) throw new Error(JSON.stringify(app.erros));
    const ler = (id: string) => db.integracaoApp.findUniqueOrThrow({ where: { id } });
    const antes = await ler(app.id);
    const outroTeste = await ler(appTeste);
    const formulario = (nome: string) => `aria-label="Incluir Financeiro no cadastro de ${nome}"`;
    expect(await html(CentralPage())).toContain(formulario(antes.nome));

    // Uma falha de auditoria (FK do operador) desfaz o acréscimo.
    await expect(incluirFinanceiroNoAppDeTeste(app.id, { userId: uuid(), autorNome: 'Teste' })).rejects.toMatchObject({ code: 'P2003' });
    expect(await ler(app.id)).toEqual(antes);

    const incluir = () => acoes.acaoIncluirFinanceiroNoAppDeTeste(app.id, null);
    const respostas = await Promise.all([incluir(), incluir()]);
    const jaIncluido = { ok: true, mensagem: 'Financeiro já consta no cadastro deste app.', vez: 1 };
    expect(respostas).toEqual(expect.arrayContaining([
      { ok: true, mensagem: 'Financeiro incluído no cadastro deste app.', vez: 1 }, jaIncluido,
    ]));
    const depois = await ler(app.id);
    expect(depois).toEqual({ ...antes, modulos: [...antes.modulos, 'FINANCIAL'], atualizadoEm: expect.any(Date) });
    expect(await incluir()).toEqual(jaIncluido);
    expect(await ler(app.id)).toEqual(depois);
    expect(await ler(appTeste)).toEqual(outroTeste);
    const registros = await db.auditLog.findMany({ where: { evento: EVENTO_FINANCEIRO_INCLUIDO, dados: { path: ['appId'], equals: app.id } }, select: { userId: true, dados: true } });
    expect(registros).toEqual([{ userId: atual.userId, dados: { appId: app.id, modulo: 'FINANCIAL', autorNome: 'Rodolfo (FlowFoods)' } }]);
    const pagina = await html(CentralPage());
    expect(pagina).toContain('Avaliações, Loja, Analytics, Financeiro');
    expect(pagina).not.toContain(formulario(antes.nome));
    expect(pagina).toContain(formulario(outroTeste.nome));
  });

  it('registra Avaliações somente no app TEST escolhido, com acesso de nível 1 e confirmação da conferência', async () => {
    const app = await registrarApp({
      provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', nome: `Teste avaliações ${sufixo}`,
      clientId: `avaliacoes-teste-${sufixo}`, nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['ANALYTICS', 'FINANCIAL', 'MERCHANT'],
    }, 'teste');
    if (!app.ok) throw new Error(JSON.stringify(app.erros));
    const ler = (id: string) => db.integracaoApp.findUniqueOrThrow({ where: { id } });
    const [antes, outroTeste, producao] = await Promise.all([ler(app.id), ler(appTeste), ler(appBi)]);
    const formulario = (nome: string) => `aria-label="Incluir Avaliações no cadastro de ${nome}"`;
    const pagina = await html(CentralPage());
    expect(pagina).toContain(formulario(antes.nome));
    expect(pagina).toContain('Conferi que este app TEST tem Avaliações no iFood Developer.');
    expect(pagina).not.toContain(formulario(producao.nome));
    const incluir = (id: string, confirmado = true) => acoes.acaoIncluirAvaliacoesNoAppDeTeste(id, null,
      form(confirmado ? { conferido: 'sim' } : {}));
    const auditar = () => db.auditLog.findMany({
      where: { evento: EVENTO_AVALIACOES_INCLUIDAS, userId: atual.userId }, select: { userId: true, dados: true },
    });

    await expect(incluir(app.id, false)).resolves.toMatchObject({ ok: false, erros: { conferido: expect.stringContaining('iFood Developer') } });
    for (const id of [producao.id, uuid()]) {
      await expect(incluir(id)).resolves.toMatchObject({ ok: false, erros: { geral: expect.stringContaining('teste') } });
    }
    atual.semSessao = true;
    try {
      await expect(incluir(app.id)).rejects.toThrow('SEM_SESSAO_N1');
    } finally { atual.semSessao = false; }
    expect(await ler(app.id)).toEqual(antes);
    expect(await auditar()).toEqual([]);

    const respostas = await Promise.all([incluir(app.id), incluir(app.id)]);
    expect(respostas).toEqual(expect.arrayContaining([
      { ok: true, mensagem: 'Avaliações incluídas no cadastro deste app TEST.', vez: 1 },
      { ok: true, mensagem: 'Avaliações já constam no cadastro deste app TEST.', vez: 1 },
    ]));
    expect(await ler(app.id)).toEqual({ ...antes, modulos: [...antes.modulos, 'REVIEW'], atualizadoEm: expect.any(Date) });
    expect(await ler(appTeste)).toEqual(outroTeste);
    expect(await ler(appBi)).toEqual(producao);
    expect(await auditar()).toEqual([{ userId: atual.userId, dados: { appId: app.id, modulo: 'REVIEW', autorNome: 'Rodolfo (FlowFoods)' } }]);
    expect(await html(CentralPage())).not.toContain(formulario(antes.nome));
  });

  it('o registro da leitura de teste é conferido campo a campo (JSON de outra versão não quebra a tela)', () => {
    const quando = new Date();
    expect(lerRegistroDaLeitura(quando, null)).toBeNull();
    expect(lerRegistroDaLeitura(quando, ['x'])).toBeNull();
    expect(lerRegistroDaLeitura(quando, { clientId: 'c' })).toBeNull();
    expect(lerRegistroDaLeitura(quando, { clientId: 'c', dia: '2026-10-28', ok: 'sim', passos: [null, { nome: 'lojas', status: '200' }, { nome: 'kpis', status: 403, requestId: 'r' }] })).toEqual({
      quando,
      clientId: 'c',
      dia: '2026-10-28',
      loja: null,
      ok: false,
      passos: [
        { nome: 'lojas', status: null, requestId: null },
        { nome: 'kpis', status: 403, requestId: 'r' },
      ],
    });
  });
});
