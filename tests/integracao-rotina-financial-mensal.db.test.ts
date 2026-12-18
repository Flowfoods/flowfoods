/**
 * Coleta Financial mensal pelo worker no PostgreSQL descartável: só entram conexões FINANCIAL autorizadas em produção
 * de parceiros ativos, fora da homologação e com o módulo de integração liberado; a leitura grava o recibo pelo mesmo
 * caminho do comando manual, e a volta seguinte não lê de novo a competência confirmada. iFood simulado, dados sintéticos.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ALCANCE_FLOWFOODS, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { lerConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';
import { registrarEvidenciaEventosFinancial } from '@/lib/integracoes/core/evidencias-eventos-financial';
import {
  criarRotinaFinancialMensal, ESPERA_ENTRE_TENTATIVAS_MS, fontesDoBanco, type DependenciasFinancialMensal,
} from '@/lib/integracoes/core/rotina-financial-mensal';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { conferirFinancialProducao } from '@/lib/integracoes/ifood/leitura-financial-producao';
import { listarUltimasTentativasFinancial, registrarTentativaFinancial } from '@/lib/integracoes/core/tentativas-financial';
import { buscarOrigemFinancialProducao } from '@/lib/integracoes/ifood/origem-financial-producao';
import { cru, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const autor = 'QA sintético da coleta Financial mensal';

describe.skipIf(!url)('coleta Financial mensal no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appFinanceiro: string, appBi: string;
  const parceiros: string[] = [], apps: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    const criarApp = async (categoria: 'FINANCAS' | 'BI', modulos: ('FINANCIAL' | 'MERCHANT' | 'ANALYTICS')[], nomeDoSegredo: string) => {
      const app = await db.integracaoApp.create({ data: {
        nome: autor, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria, estadoHomologacao: 'HOMOLOGADO',
        clientId: randomUUID(), modulos, nomeDoSegredo, criadoPorNome: autor,
      } });
      apps.push(app.id);
      return app.id;
    };
    appFinanceiro = await criarApp('FINANCAS', ['FINANCIAL', 'MERCHANT'], 'IFOOD_FIN_CLIENT_SECRET');
    appBi = await criarApp('BI', ['ANALYTICS'], 'IFOOD_BI_CLIENT_SECRET');
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      if (apps.length) await db.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"`;
        await tx.integracaoApp.deleteMany({ where: { id: { in: apps } } });
        await tx.$executeRaw`ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"`;
      });
    } finally {
      await db.$disconnect();
    }
  }, 60_000);

  async function criarParceiro(o: { homologacao?: boolean; liberado?: boolean } = {}) {
    const parceiro = await db.parceiroFlow.create({ data: {
      nome: autor, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: o.homologacao ?? false,
    } });
    parceiros.push(parceiro.id);
    const cliente = doParceiro(parceiro.id, db);
    if (o.liberado ?? true) expect(await mudarLiberacao(cliente, 'integracao', true, autor)).toMatchObject({ ok: true });
    const loja = await cliente.loja.create({ data: { parceiroId: parceiro.id, nome: 'Loja sintética', slug: randomUUID() } });
    return { parceiroId: parceiro.id, cliente, lojaId: loja.id };
  }

  async function criarConexao(local: Awaited<ReturnType<typeof criarParceiro>>, o: {
    estado?: 'SOLICITADO' | 'AUTORIZADO'; modulo?: 'FINANCIAL' | 'ANALYTICS'; marcaId?: string;
  } = {}) {
    const merchantId = randomUUID();
    const conexao = await local.cliente.integracaoConexao.create({ data: {
      parceiroId: local.parceiroId, lojaId: local.lojaId, marcaId: o.marcaId ?? null, provedor: 'IFOOD', ambiente: 'PRODUCAO',
      idExterno: merchantId, nomeExterno: 'Loja externa sintética', criadoPorNome: autor,
    } });
    const estado = o.estado ?? 'AUTORIZADO';
    await local.cliente.integracaoConexaoModulo.create({ data: {
      parceiroId: local.parceiroId, conexaoId: conexao.id, appId: o.modulo === 'ANALYTICS' ? appBi : appFinanceiro,
      modulo: o.modulo ?? 'FINANCIAL', estado,
      autorizadoEm: estado === 'AUTORIZADO' ? new Date() : null, criadoPorNome: autor,
    } });
    return { conexaoId: conexao.id, merchantId };
  }

  it('lista só parceiros ativos fora da homologação e, deles, só conexões FINANCIAL autorizadas em produção, de loja e marca ativas', async () => {
    const fontes = fontesDoBanco(db);
    const a = await criarParceiro();
    const autorizada = await criarConexao(a);
    await criarConexao(a, { estado: 'SOLICITADO' });
    // Conexão TEST fora do parceiro de homologação o próprio banco recusa; o parceiro de homologação fica fora da lista.
    await criarConexao(a, { modulo: 'ANALYTICS' });
    const semLiberacao = await criarParceiro({ liberado: false });
    await criarConexao(semLiberacao);
    const suspenso = await criarParceiro();
    await criarConexao(suspenso);
    await db.parceiroFlow.update({ where: { id: suspenso.parceiroId }, data: { status: 'SUSPENSO' } });
    const emHomologacao = await criarParceiro({ homologacao: true });
    const lojaInativa = await criarParceiro();
    await criarConexao(lojaInativa);
    await lojaInativa.cliente.loja.update({ where: { id: lojaInativa.lojaId }, data: { ativa: false } });
    // Marca desligada fica fora, como na origem da leitura; a conexão da marca ativa entra.
    const comMarcas = await criarParceiro();
    const marcaAtiva = await comMarcas.cliente.marca.create({ data: { parceiroId: comMarcas.parceiroId, nome: randomUUID() } });
    const marcaDesligada = await comMarcas.cliente.marca.create({ data: { parceiroId: comMarcas.parceiroId, nome: randomUUID() } });
    const daMarcaAtiva = await criarConexao(comMarcas, { marcaId: marcaAtiva.id });
    await criarConexao(comMarcas, { marcaId: marcaDesligada.id });
    await comMarcas.cliente.marca.update({ where: { id: marcaDesligada.id }, data: { ativa: false } });
    const b = await criarParceiro();
    const deB = await criarConexao(b);

    const lista = await fontes.parceiros();
    expect(lista).toEqual(expect.arrayContaining([a.parceiroId, b.parceiroId, semLiberacao.parceiroId]));
    expect(lista).not.toContain(suspenso.parceiroId);
    expect(lista).not.toContain(emHomologacao.parceiroId);
    expect(await fontes.conexoes(a.parceiroId)).toEqual([autorizada.conexaoId]);
    expect(await fontes.conexoes(semLiberacao.parceiroId)).toEqual([]);
    expect(await fontes.conexoes(lojaInativa.parceiroId)).toEqual([]);
    expect(await fontes.conexoes(comMarcas.parceiroId)).toEqual([daMarcaAtiva.conexaoId]);
    // Dois parceiros liberados, cada um com a sua conexão autorizada: um não vê a do outro.
    expect(await fontes.conexoes(b.parceiroId)).toEqual([deB.conexaoId]);
  });

  it('coleta a competência anterior, grava o recibo e não lê de novo a competência confirmada', async () => {
    const local = await criarParceiro();
    const { conexaoId, merchantId } = await criarConexao(local);
    const fontes = fontesDoBanco(db);
    let agora = new Date('2024-03-10T15:00:00Z');
    const idLancamento = randomUUID();
    const referencia = { id: randomUUID() };
    const json = (dados: unknown) => ({ status: 200, cabecalhos: {}, corpo: JSON.stringify(dados) });
    const transporte = vi.fn(async (pedido: { url: string }) => {
      const { pathname } = new URL(pedido.url);
      if (pathname === '/authentication/v1.0/oauth/token') return json({ accessToken: 'token-ficticio', expiresIn: 3600 });
      if (pathname === '/merchant/v1.0/merchants/' + merchantId) return json({ id: merchantId });
      expect(pathname).toBe('/financial/v3.0/merchants/' + merchantId + '/financial-events');
      const evento = { hasTransferImpact: true, product: 'IFOOD', competence: '2024-02', receiver: { merchantId },
        settlement: { expectedDate: '2024-03-05' }, reference: referencia };
      return json({ page: 1, size: 100, hasNextPage: false, merchantId, beginDate: '2024-02-01', endDate: '2024-02-29',
        financialEvents: [
          { ...evento, id: idLancamento, amount: { value: '-3.05', currency: 'BRL' } },
          { ...evento, amount: { value: '1.05', currency: 'BRL' } },
        ] });
    });
    const conferir = vi.fn<DependenciasFinancialMensal['conferir']>(entrada => conferirFinancialProducao(entrada, {
      env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
        IFOOD_FIN_CLIENT_SECRET: 'exemplo-local', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64) },
      armazem: armazemEmMemoria(), origem: ent => buscarOrigemFinancialProducao(ent, db),
      registrar: (ent, orig, recibo) => registrarEvidenciaEventosFinancial(ent, orig, recibo, db),
      transporte,
    }));
    const logs: { estado: string; detalhe?: Record<string, string | number> }[] = [];
    const volta = criarRotinaFinancialMensal((estado, detalhe) => logs.push({ estado, detalhe }), {
      // Outros parceiros do banco compartilhado ficam fora desta volta.
      fontes: { ...fontes, parceiros: async () => (await fontes.parceiros()).filter(p => p === local.parceiroId) },
      conferir, ativa: () => true, agora: () => agora, posse: async executar => executar(async () => true),
    });

    await volta();
    expect(conferir).toHaveBeenCalledTimes(1);
    expect(conferir.mock.calls[0][0]).toEqual({ parceiroId: local.parceiroId, conexaoId, competencia: '2024-02' });
    expect(logs).toEqual([{ estado: 'coletada', detalhe: {
      parceiroId: local.parceiroId, conexaoId, competencia: '2024-02', codigo: 0, motivo: '', eventos: 2 } }]);
    const gravados = await doParceiro(local.parceiroId, db, { somenteLeitura: true }).integracaoEvidenciaEventosFinancial
      .findMany({ where: { conexaoId } });
    expect(gravados).toMatchObject([{ competencia: '2024-02', eventos: 2, eventosComId: 1, impactoCentavos: '-200' }]);
    const registro = JSON.stringify([gravados, logs]);
    expect(registro).not.toContain(idLancamento);
    expect(registro).not.toContain(referencia.id);
    expect(await fontes.confirmada(local.parceiroId, conexaoId, '2024-02')).toBe(true);
    expect(await fontes.confirmada(local.parceiroId, conexaoId, '2024-01')).toBe(false);
    // O recibo de um parceiro não vale como confirmado para outro, nem pela mesma conexão.
    const outro = await criarParceiro();
    expect(await fontes.confirmada(outro.parceiroId, conexaoId, '2024-02')).toBe(false);

    // Um dia depois: competência confirmada, nenhuma chamada nova ao iFood nem recibo novo.
    agora = new Date(agora.getTime() + ESPERA_ENTRE_TENTATIVAS_MS + 1);
    const chamadas = transporte.mock.calls.length;
    await volta();
    expect(conferir).toHaveBeenCalledTimes(1);
    expect(transporte).toHaveBeenCalledTimes(chamadas);
    expect(await doParceiro(local.parceiroId, db, { somenteLeitura: true }).integracaoEvidenciaEventosFinancial
      .count({ where: { conexaoId } })).toBe(1);
  });

  it('registra cada tentativa sem valores; a mesa mostra a última da loja, só a quem vê Integração e Faturamento dela', async () => {
    const local = await criarParceiro();
    const { conexaoId, merchantId } = await criarConexao(local);
    const fontes = fontesDoBanco(db);
    let agora = new Date('2024-03-10T15:00:00Z');
    let merchant = 503;
    const json = (dados: unknown, status = 200) => ({ status, cabecalhos: {}, corpo: JSON.stringify(dados) });
    const transporte = vi.fn(async (pedido: { url: string }) => {
      const { pathname } = new URL(pedido.url);
      if (pathname === '/authentication/v1.0/oauth/token') return json({ accessToken: 'token-ficticio', expiresIn: 3600 });
      if (pathname === '/merchant/v1.0/merchants/' + merchantId) return merchant === 200 ? json({ id: merchantId }) : json({}, merchant);
      expect(pathname).toBe('/financial/v3.0/merchants/' + merchantId + '/financial-events');
      return json({ page: 1, size: 100, hasNextPage: false, merchantId, beginDate: '2024-02-01', endDate: '2024-02-29', financialEvents: [] });
    });
    const volta = criarRotinaFinancialMensal(() => {}, {
      fontes: { ...fontes, parceiros: async () => (await fontes.parceiros()).filter(p => p === local.parceiroId) },
      conferir: entrada => conferirFinancialProducao(entrada, {
        env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
          IFOOD_FIN_CLIENT_SECRET: 'exemplo-local', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64) },
        armazem: armazemEmMemoria(), origem: ent => buscarOrigemFinancialProducao(ent, db),
        registrar: (ent, orig, recibo) => registrarEvidenciaEventosFinancial(ent, orig, recibo, db),
        transporte,
      }),
      ativa: () => true, agora: () => agora, posse: async executar => executar(async () => true),
    });

    await volta(); // o iFood não confirma a loja
    agora = new Date(agora.getTime() + ESPERA_ENTRE_TENTATIVAS_MS + 1);
    merchant = 200;
    await volta(); // a loja é confirmada, mas o mês vem sem eventos
    const leitura = doParceiro(local.parceiroId, db, { somenteLeitura: true });
    const linhas = await leitura.integracaoTentativaFinancial.findMany({ where: { conexaoId }, orderBy: { tentadaEm: 'asc' },
      select: { lojaId: true, competencia: true, estado: true, motivo: true, http: true, eventos: true, pendencias: true } });
    expect(linhas).toEqual([
      { lojaId: local.lojaId, competencia: '2024-02', estado: 'INCONCLUSIVA', motivo: 'consulta-merchant', http: 503, eventos: null, pendencias: [] },
      { lojaId: local.lojaId, competencia: '2024-02', estado: 'INCONCLUSIVA', motivo: null, http: null, eventos: 0, pendencias: ['SEM_EVENTOS'] },
    ]);
    // Nenhuma leitura confirmada: a mesa não ganha recibo, só a tentativa.
    expect(await leitura.integracaoEvidenciaEventosFinancial.count({ where: { conexaoId } })).toBe(0);

    const listar = (alcance: Alcance = ALCANCE_FLOWFOODS, filtro: { lojaId?: string; competencia?: string; conexaoId?: string } = {},
      cliente = leitura) => listarUltimasTentativasFinancial(cliente, alcance, {
      lojaId: filtro.lojaId ?? local.lojaId, ambiente: 'PRODUCAO', competencia: filtro.competencia ?? '2024-02',
      ...(filtro.conexaoId && { conexaoId: filtro.conexaoId }) });
    expect(await listar()).toEqual([expect.objectContaining({
      conexaoId, nomeConexao: 'Loja externa sintética', nomeMarca: null, estado: 'INCONCLUSIVA', motivo: null, eventos: 0,
      pendencias: ['SEM_EVENTOS'], tentadaEm: expect.any(Date) })]);
    expect(await listar(ALCANCE_FLOWFOODS, { conexaoId })).toHaveLength(1);
    expect(await listar(ALCANCE_FLOWFOODS, { conexaoId: 'outra-conexao' })).toEqual([]);
    expect(await listar(ALCANCE_FLOWFOODS, { competencia: '2024-01' })).toEqual([]);
    const lojaDaConexao = { nivel: 'LOJA' as const, lojas: [local.lojaId] };
    expect(await listar({ ...lojaDaConexao, permissoes: new Set(['integracao.ver']) })).toEqual([]);
    expect(await listar({ ...lojaDaConexao, permissoes: new Set(['faturamento.ver']) })).toEqual([]);
    expect(await listar({ ...lojaDaConexao, permissoes: new Set(['integracao.ver', 'faturamento.ver']) })).toHaveLength(1);
    const outraLoja = await local.cliente.loja.create({ data: { parceiroId: local.parceiroId, nome: 'Outra loja', slug: randomUUID() } });
    expect(await listar(ALCANCE_FLOWFOODS, { lojaId: outraLoja.id })).toEqual([]);
    // Permissão de outra loja não abre esta.
    expect(await listar({ nivel: 'LOJA', lojas: [outraLoja.id], permissoes: new Set(['integracao.ver', 'faturamento.ver']) })).toEqual([]);
    expect(await listarUltimasTentativasFinancial(leitura, ALCANCE_FLOWFOODS, { lojaId: local.lojaId, ambiente: 'TEST', competencia: '2024-02' })).toEqual([]);

    // A mesa de fechamento recebe a mesma tentativa.
    const mesa = await lerConferenciaFinancial(leitura, ALCANCE_FLOWFOODS, { parceiroId: local.parceiroId, homologacaoDeIntegracao: false },
      { lojaId: local.lojaId, competencia: '2024-02' });
    expect(mesa).toMatchObject({ ok: true, evidenciasEventos: [], tentativasColeta: [{ conexaoId, pendencias: ['SEM_EVENTOS'] }] });

    // Outro parceiro não vê nem grava na conexão deste, nem por SQL sem o filtro do parceiro.
    const outro = await criarParceiro();
    expect(await listar(ALCANCE_FLOWFOODS, {}, doParceiro(outro.parceiroId, db, { somenteLeitura: true }))).toEqual([]);
    if (perfil.rls) {
      const [vistas] = await doParceiro(outro.parceiroId, db, { somenteLeitura: true })
        .sql<{ n: number }>`SELECT count(*)::int AS n FROM "IntegracaoTentativaFinancial"`;
      expect(vistas.n).toBe(0);
    }
    const resumo = { estado: 'RECUSADA' as const, motivo: 'origem-nao-autorizada', http: null, eventos: null, pendencias: [] };
    expect(await registrarTentativaFinancial({ parceiroId: outro.parceiroId, conexaoId, competencia: '2024-02' }, resumo, db)).toBe(false);
    expect(await leitura.integracaoTentativaFinancial.count({ where: { conexaoId } })).toBe(2);
  }, 60_000);

  it('reserva o diagnóstico da configuração à FlowFoods, mesmo quando a rede ou loja pode conferir a tentativa', async () => {
    const local = await criarParceiro();
    const { conexaoId } = await criarConexao(local);
    const transporte = vi.fn();
    const registrar = vi.fn();
    const fontes = fontesDoBanco(db);
    const volta = criarRotinaFinancialMensal(() => {}, {
      fontes: { ...fontes, parceiros: async () => [local.parceiroId] },
      conferir: entrada => conferirFinancialProducao(entrada, {
        env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64) },
        armazem: armazemEmMemoria(), origem: ent => buscarOrigemFinancialProducao(ent, db), registrar, transporte,
      }),
      ativa: () => true, agora: () => new Date('2024-03-10T15:00:00Z'), posse: async executar => executar(async () => true),
    });
    await volta();
    expect(transporte).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();

    const leitura = doParceiro(local.parceiroId, db, { somenteLeitura: true });
    const conferir = (alcance: Alcance) => lerConferenciaFinancial(leitura, alcance,
      { parceiroId: local.parceiroId, homologacaoDeIntegracao: false },
      { lojaId: local.lojaId, competencia: '2024-02', conexaoLeitura: conexaoId });
    const recusa = { conexaoId, estado: 'RECUSADA', eventos: null, http: null, pendencias: [] };
    const permissoes: Alcance['permissoes'] = new Set(['integracao.ver', 'faturamento.ver']);
    for (const acesso of [{ nivel: 'REDE', lojas: 'todas' }, { nivel: 'LOJA', lojas: [local.lojaId] }] as const) {
      const mesa = await conferir({ ...acesso, permissoes });
      expect(mesa).toMatchObject({ ok: true, evidenciasEventos: [], tentativasColeta: [{ ...recusa, motivo: 'configuracao-do-coletor' }] });
      expect(JSON.stringify(mesa)).not.toMatch(/configuracao-credencial-ausente|IFOOD_FIN_CLIENT_SECRET/);
    }
    expect(await conferir(ALCANCE_FLOWFOODS)).toMatchObject({
      ok: true, evidenciasEventos: [], tentativasColeta: [{ ...recusa, motivo: 'configuracao-credencial-ausente' }],
    });
  });

  it('a mesa de produção não mostra tentativa de conexão TEST da loja', async () => {
    const homologacao = await criarParceiro({ homologacao: true });
    const teste = await homologacao.cliente.integracaoConexao.create({ data: {
      parceiroId: homologacao.parceiroId, lojaId: homologacao.lojaId, provedor: 'IFOOD', ambiente: 'TEST',
      idExterno: randomUUID(), nomeExterno: 'Loja externa de teste', criadoPorNome: autor,
    } });
    const resumo = { estado: 'RECUSADA' as const, motivo: 'origem-nao-autorizada', http: null, eventos: null, pendencias: [] };
    expect(await registrarTentativaFinancial({ parceiroId: homologacao.parceiroId, conexaoId: teste.id, competencia: '2024-02' }, resumo, db)).toBe(true);
    expect(await listarUltimasTentativasFinancial(doParceiro(homologacao.parceiroId, db, { somenteLeitura: true }), ALCANCE_FLOWFOODS,
      { lojaId: homologacao.lojaId, ambiente: 'PRODUCAO', competencia: '2024-02' })).toEqual([]);
  }, 60_000);

  it('a tentativa é só de inclusão e o banco recusa resultado incoerente', async () => {
    const local = await criarParceiro();
    const { conexaoId } = await criarConexao(local);
    const entrada = { parceiroId: local.parceiroId, conexaoId, competencia: '2024-02' };
    expect(await registrarTentativaFinancial(entrada, { estado: 'COLETADA', motivo: null, http: null, eventos: 3, pendencias: [] }, db)).toBe(true);
    await expect(cru(db, perfil, local.parceiroId, `UPDATE "IntegracaoTentativaFinancial" SET eventos = 4 WHERE "conexaoId" = $1`, conexaoId)).rejects.toThrow();
    await expect(cru(db, perfil, local.parceiroId, `DELETE FROM "IntegracaoTentativaFinancial" WHERE "conexaoId" = $1`, conexaoId)).rejects.toThrow();
    const gravar = (dados: Record<string, unknown>) => local.cliente.integracaoTentativaFinancial.create({ data: {
      parceiroId: local.parceiroId, lojaId: local.lojaId, conexaoId, competencia: '2024-02', estado: 'RECUSADA', motivo: 'origem-nao-autorizada',
      ...dados,
    } });
    for (const incoerente of [
      { estado: 'COLETADA', motivo: 'origem-nao-autorizada', eventos: 2 }, { estado: 'COLETADA', motivo: null, eventos: 0 },
      { estado: 'COLETADA', motivo: null, eventos: null }, { estado: 'COLETADA', motivo: null, eventos: 2, pendencias: ['SEM_EVENTOS'] },
      { estado: 'RECUSADA', motivo: null }, { eventos: 3 }, { estado: 'INCONCLUSIVA', motivo: null, pendencias: [] }, { estado: 'OUTRO' },
      { motivo: 'Texto livre' }, { http: 42 }, { eventos: -1 }, { pendencias: ['texto livre'] }, { competencia: '2024-13' },
      { estado: 'INCONCLUSIVA', motivo: null, pendencias: ['SEM_EVENTOS,MOEDA_NAO_COMPROVADA'] },
    ]) await expect(gravar(incoerente), JSON.stringify(incoerente)).rejects.toThrow();
    await expect(gravar({ lojaId: (await local.cliente.loja.create({ data: { parceiroId: local.parceiroId, nome: 'Outra', slug: randomUUID() } })).id }))
      .rejects.toThrow();
    expect(await local.cliente.integracaoTentativaFinancial.count({ where: { conexaoId } })).toBe(1);
  }, 60_000);
});
