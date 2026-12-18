import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ALCANCE_FLOWFOODS, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { mudarModulo } from '@/lib/integracoes/core/conexoes';
import { lerConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';
import { listarEvidenciasEventosFinancial, registrarEvidenciaEventosFinancial } from '@/lib/integracoes/core/evidencias-eventos-financial';
import { registrarTentativaFinancial, resumirTentativaFinancial } from '@/lib/integracoes/core/tentativas-financial';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { conferirFinancialProducao } from '@/lib/integracoes/ifood/leitura-financial-producao';
import { acessoApuracoesFinancial, buscarOrigemFinancialProducao } from '@/lib/integracoes/ifood/origem-financial-producao';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const autor = 'QA sintético da origem Financial';

describe.skipIf(!url)('origem da leitura Financial no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appFinanceiro: string, appComSegredoIncorreto: string;
  const parceiros: string[] = [], apps: string[] = [];

  async function criarApp(nomeDoSegredo: string) {
    const app = await db.integracaoApp.create({ data: {
      nome: autor, provedor: 'IFOOD', ambiente: 'PRODUCAO', categoria: 'FINANCAS', estadoHomologacao: 'HOMOLOGADO',
      clientId: randomUUID(), modulos: ['FINANCIAL', 'MERCHANT'], nomeDoSegredo, criadoPorNome: autor,
    } });
    apps.push(app.id);
    return app.id;
  }

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appFinanceiro = await criarApp('IFOOD_FIN_CLIENT_SECRET');
    appComSegredoIncorreto = await criarApp('IFOOD_BI_CLIENT_SECRET');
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

  async function criarLoja() {
    const parceiro = await db.parceiroFlow.create({ data: { nome: autor, slug: randomUUID(), status: 'ATIVO' } });
    const parceiroId = parceiro.id;
    parceiros.push(parceiroId);
    const cliente = doParceiro(parceiroId, db);
    expect(await mudarLiberacao(cliente, 'integracao', true, autor)).toMatchObject({ ok: true });
    const loja = await cliente.loja.create({ data: { parceiroId, nome: 'Loja sintética', slug: randomUUID() } });
    return { parceiroId, cliente, lojaId: loja.id };
  }

  async function criarOrigem(appId: string, estado: 'SOLICITADO' | 'AUTORIZADO', local?: Awaited<ReturnType<typeof criarLoja>>, nomeMarca?: string) {
    const { parceiroId, cliente, lojaId } = local ?? await criarLoja();
    const marca = nomeMarca ? await cliente.marca.create({ data: { parceiroId, nome: nomeMarca } }) : null;
    const merchantId = randomUUID();
    const conexao = await cliente.integracaoConexao.create({ data: {
      parceiroId, lojaId, marcaId: marca?.id, provedor: 'IFOOD', ambiente: 'PRODUCAO', idExterno: merchantId,
      nomeExterno: 'Loja externa sintética', criadoPorNome: autor,
    } });
    const alvo = { parceiroId, conexaoId: conexao.id };
    const modulo = await cliente.integracaoConexaoModulo.create({ data: {
      ...alvo, appId, modulo: 'FINANCIAL', estado, autorizadoEm: estado === 'AUTORIZADO' ? new Date() : null, criadoPorNome: autor,
    } });
    return { alvo, cliente, merchantId, lojaId, marcaId: marca?.id ?? null, moduloId: modulo.id };
  }

  it('resolve a loja e o app do vínculo autorizado, e isola a conexão de outro parceiro também autorizado', async () => {
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const b = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toMatchObject({
      merchantId: a.merchantId, lojaId: a.lojaId, moduloId: a.moduloId, app: { id: appFinanceiro, ambiente: 'PRODUCAO' },
    });
    await expect(buscarOrigemFinancialProducao({ parceiroId: a.alvo.parceiroId, conexaoId: b.alvo.conexaoId }, db)).resolves.toBeNull();
  });

  it('só reconhece a autorização depois da transição e observa o bloqueio posterior do módulo do parceiro', async () => {
    const a = await criarOrigem(appFinanceiro, 'SOLICITADO');
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toBeNull();
    expect(await mudarModulo(a.cliente, a.moduloId, 'autorizar', autor)).toMatchObject({ ok: true });
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toMatchObject({ moduloId: a.moduloId });
    expect(await mudarLiberacao(a.cliente, 'integracao', false, autor)).toMatchObject({ ok: true });
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toBeNull();
  });

  it('recusa o vínculo com segredo de BI mesmo quando há outro app financeiro válido cadastrado', async () => {
    const a = await criarOrigem(appComSegredoIncorreto, 'AUTORIZADO');
    await expect(buscarOrigemFinancialProducao(a.alvo, db)).resolves.toBeNull();
  });

  async function lerNoWorker(a: Awaited<ReturnType<typeof criarOrigem>>, moeda: string | null = 'BRL') {
    const entrada = { ...a.alvo, competencia: '2024-02' };
    const json = (dados: unknown) => ({ status: 200, cabecalhos: {}, corpo: JSON.stringify(dados) });
    const origem = await buscarOrigemFinancialProducao(entrada, db);
    if (!origem) throw new Error('Falta o vínculo sintético do teste.');
    const resultado = await conferirFinancialProducao(entrada, {
      env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
        IFOOD_FIN_CLIENT_SECRET: 'exemplo-local', INTEGRACAO_CHAVE_CIFRAGEM: 'a'.repeat(64) },
      armazem: armazemEmMemoria(), origem: ent => buscarOrigemFinancialProducao(ent, db),
      registrar: (ent, orig, recibo) => registrarEvidenciaEventosFinancial(ent, orig, recibo, db),
      transporte: async pedido => {
        const { pathname } = new URL(pedido.url);
        if (pathname === '/authentication/v1.0/oauth/token') return json({ accessToken: 'token-ficticio', expiresIn: 3600 });
        if (pathname === '/merchant/v1.0/merchants/' + a.merchantId) return json({ id: a.merchantId.toUpperCase() });
        expect(pathname).toBe('/financial/v3.0/merchants/' + a.merchantId + '/financial-events');
        return json({ page: 1, size: 100, hasNextPage: false, merchantId: a.merchantId, beginDate: '2024-02-01', endDate: '2024-02-29',
          financialEvents: [{ hasTransferImpact: true, product: 'IFOOD', competence: '2024-02',
            amount: { value: '-3.05', ...(moeda && { currency: moeda }) }, receiver: { merchantId: a.merchantId },
            settlement: { expectedDate: '2024-03-05' }, reference: { id: 'referencia-privada-sintetica' } }] });
      },
    });
    expect(resultado).toMatchObject({ codigo: 0, recibo: { estado: 'EVENTOS_OBSERVADOS', registroERP: 'CONFIRMADO' } });
    if (!('registroERP' in resultado.recibo)) throw new Error('O recibo sintético não foi gravado.');
    const { registroERP, ...recibo } = resultado.recibo;
    expect(registroERP).toBe('CONFIRMADO');
    return { entrada, origem, recibo };
  }

  it('permite a apuração com ou sem marca interna e devolve só as contagens da leitura mais recente', async () => {
    const local = await criarLoja();
    const semMarca = await criarOrigem(appFinanceiro, 'AUTORIZADO', local);
    const comMarca = await criarOrigem(appFinanceiro, 'AUTORIZADO', local, 'Marca da apuração');
    const acesso = acessoApuracoesFinancial(local.lojaId, { confirmar: async () => true }, db);
    // A falta de moeda no recibo é justamente um motivo para conferir a apuração.
    const a = await lerNoWorker(semMarca, null);
    const b = await lerNoWorker(comMarca);
    expect(a.origem.marcaId).toBeNull();
    expect(b.origem.marcaId).toBe(comMarca.marcaId);
    expect(b.origem.marcaId).not.toBeNull();
    const anterior = { ...a.recibo, observadoEm: '2024-03-01T07:00:00.000Z', paginas: 2, eventos: 101 };
    expect(await registrarEvidenciaEventosFinancial(a.entrada, a.origem, anterior, db)).toBe('gravada');
    for (const { entrada, origem } of [a, b]) {
      await expect(acesso.origem(entrada)).resolves.toEqual(origem);
      await expect(acesso.recibo(entrada, origem)).resolves.toEqual({ paginas: 1, eventos: 1 });
      await expect(acesso.recibo({ ...entrada, competencia: '2024-03' }, origem)).resolves.toBeNull();
    }
    // Nulo é a marca exata desta origem, nunca um curinga para outra vitrine da mesma loja.
    await expect(acesso.recibo(a.entrada, { ...a.origem, marcaId: b.origem.marcaId })).resolves.toBeNull();
    await expect(acesso.recibo(b.entrada, { ...b.origem, marcaId: null })).resolves.toBeNull();
    await expect(acesso.recibo(a.entrada, b.origem)).resolves.toBeNull();
    await expect(acesso.recibo(b.entrada, a.origem)).resolves.toBeNull();
  }, 30_000);

  it('recusa a loja errada, alterações da origem e perda de posse mesmo após encontrar o vínculo', async () => {
    const local = await criarLoja();
    const segunda = await local.cliente.loja.create({ data: { parceiroId: local.parceiroId, nome: 'Outra loja', slug: randomUUID() } });
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO', local, 'Marca restrita');
    const { entrada, origem } = await lerNoWorker(a);
    let emPosse = true;
    const posse = { confirmar: async () => emPosse };
    const fora = acessoApuracoesFinancial(segunda.id, posse, db);
    await expect(fora.origem(entrada)).resolves.toBeNull();
    await expect(fora.recibo(entrada, origem)).resolves.toBeNull();
    const acesso = acessoApuracoesFinancial(a.lojaId, posse, db);
    await expect(acesso.origem(entrada)).resolves.toEqual(origem);
    for (const alteracao of [
      { merchantId: randomUUID() }, { moduloId: randomUUID() }, { app: { ...origem.app, id: randomUUID() } },
      { revisaoApp: origem.revisaoApp - 1 }, { revisaoModulo: origem.revisaoModulo - 1 },
    ]) {
      await expect(acesso.recibo(entrada, { ...origem, ...alteracao })).resolves.toBeNull();
    }
    emPosse = false;
    await expect(acesso.recibo(entrada, origem)).resolves.toBeNull();
    await expect(acesso.origem(entrada)).resolves.toBeNull();
  }, 30_000);

  it('pagina as observações de uma origem sem misturar marcas, meses ou novas coletas', async () => {
    const local = await criarLoja();
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO', local, 'Primeira marca');
    const b = await criarOrigem(appFinanceiro, 'AUTORIZADO', local, 'Segunda marca');
    const fora = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const { entrada, origem, recibo } = await lerNoWorker(a);
    const contexto = { parceiroId: local.parceiroId, homologacaoDeIntegracao: false };
    const consultar = (conexaoLeitura?: string, antesLeitura?: string, competencia = entrada.competencia) =>
      lerConferenciaFinancial(local.cliente, ALCANCE_FLOWFOODS, contexto, { lojaId: local.lojaId, competencia, conexaoLeitura, antesLeitura });
    // Marcas com autorização aparecem no seletor mesmo sem observação naquela competência.
    expect(await consultar(b.alvo.conexaoId)).toMatchObject({ ok: true, evidenciasEventos: [],
      filtroEventos: { origens: [{ conexaoId: a.alvo.conexaoId }, { conexaoId: b.alvo.conexaoId }], conexaoId: b.alvo.conexaoId } });
    expect(await consultar(fora.alvo.conexaoId)).toMatchObject({ ok: false, motivo: 'filtro-invalido' });
    await lerNoWorker(b);
    for (let i = 1; i <= 11; i++) {
      // Horário idêntico exercita o desempate pelo id da observação.
      expect(await registrarEvidenciaEventosFinancial(entrada, origem, { ...recibo, observadoEm: '2024-04-01T00:00:00.000Z',
        impactoCentavos: String(i) }, db)).toBe('gravada');
    }
    const todas = await consultar();
    const primeira = await consultar(a.alvo.conexaoId);
    if (!todas.ok || !primeira.ok || !primeira.filtroEventos?.proxima) throw new Error('Falta a primeira página da fixture.');
    expect(todas.evidenciasEventos.map(e => e.conexaoId).sort()).toEqual([a.alvo.conexaoId, b.alvo.conexaoId].sort());
    expect(primeira.evidenciasEventos).toHaveLength(10);
    expect(primeira.evidenciasEventos.every(e => e.conexaoId === a.alvo.conexaoId)).toBe(true);
    expect(await registrarEvidenciaEventosFinancial(entrada, origem, { ...recibo, observadoEm: new Date().toISOString(), impactoCentavos: '99' }, db)).toBe('gravada');
    const cursor = primeira.filtroEventos.proxima;
    const segunda = await consultar(a.alvo.conexaoId, cursor);
    if (!segunda.ok) throw new Error('Falta a segunda página da fixture.');
    expect(segunda.evidenciasEventos).toHaveLength(2);
    expect(segunda.filtroEventos?.proxima).toBeNull();
    const ids = [...primeira.evidenciasEventos, ...segunda.evidenciasEventos].map(e => e.id);
    expect(new Set(ids).size).toBe(12);
    expect(await consultar(b.alvo.conexaoId, cursor)).toMatchObject({ ok: true, evidenciasEventos: [] });
    expect(await consultar(a.alvo.conexaoId, cursor, '2024-03')).toMatchObject({ ok: true, evidenciasEventos: [] });
    expect(await consultar('desconhecida')).toEqual(await consultar(fora.alvo.conexaoId));
  });

  it('grava a leitura do worker, reenvia com concorrência e mostra por marca só a última observação visível', async () => {
    const local = await criarLoja(), outro = await criarLoja();
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO', local, 'Marca A');
    const b = await criarOrigem(appFinanceiro, 'AUTORIZADO', local, 'Marca B');
    const resultado = await lerNoWorker(a);
    await lerNoWorker(b, null);
    const gravar = (recibo: unknown) => registrarEvidenciaEventosFinancial(resultado.entrada, resultado.origem, recibo, db);
    const listar = (alcance: Alcance = ALCANCE_FLOWFOODS, competencia = '2024-02', cliente = a.cliente) =>
      listarEvidenciasEventosFinancial(cliente, alcance, { lojaId: local.lojaId, ambiente: 'PRODUCAO', competencia });
    expect(await Promise.all([gravar(resultado.recibo), gravar(resultado.recibo)])).toEqual(['repetida', 'repetida']);
    const anterior = { ...resultado.recibo, observadoEm: '2024-03-01T07:00:00.000Z', impactoCentavos: '0' };
    expect((await Promise.all([gravar(anterior), gravar(anterior)])).sort()).toEqual(['gravada', 'repetida']);
    expect(await local.cliente.integracaoEvidenciaEventosFinancial.count()).toBe(3);
    const linhas = await listar();
    expect(linhas).toHaveLength(2);
    expect(linhas).toEqual(expect.arrayContaining([
      expect.objectContaining({ conexaoId: a.alvo.conexaoId, nomeMarca: 'Marca A', marcaId: a.marcaId, impactoCentavos: '-305', paginas: 1, eventos: 1, pendencias: [] }),
      expect.objectContaining({ conexaoId: b.alvo.conexaoId, nomeMarca: 'Marca B', marcaId: b.marcaId, impactoCentavos: null, pendencias: ['MOEDA_NAO_COMPROVADA'] }),
    ]));
    expect(JSON.stringify(linhas)).not.toMatch(/token-ficticio|referencia-privada|merchantId|clientId|appId|reciboSha256/);
    expect(await listar(ALCANCE_FLOWFOODS, '2024-01')).toEqual([]);
    expect(await listar(ALCANCE_FLOWFOODS, '2024-02', outro.cliente)).toEqual([]);
    expect(await listar({ ...ALCANCE_FLOWFOODS, nivel: 'LOJA', lojas: [outro.lojaId] })).toEqual([]);
    expect(await listar({ nivel: 'REDE', lojas: 'todas', permissoes: new Set(['integracao.ver']) })).toEqual([]);
    expect(await listarEvidenciasEventosFinancial(local.cliente, ALCANCE_FLOWFOODS, { lojaId: local.lojaId, ambiente: 'TEST', competencia: '2024-02' })).toEqual([]);
    expect(await local.cliente.integracaoReciboFinancial.count()).toBe(0);
    expect(await local.cliente.faturamentoLancamento.count()).toBe(0);
    if (perfil.rls) {
      const distintas = await outro.cliente.sql<{ n: bigint }>`SELECT count(*) AS n FROM "IntegracaoEvidenciaEventosFinancial" WHERE "parceiroId"=${local.parceiroId}`;
      expect(distintas[0].n).toBe(0n);
    }
  }, 30_000);

  it('preserva o hash do recibo antigo e distingue uma medição de zero IDs da ausência de medição', async () => {
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const { entrada, origem, recibo } = await lerNoWorker(a, null);
    const { eventosComId, ...legado } = recibo;
    // A referência do pedido existe, mas o lançamento não trouxe um ID próprio.
    expect(eventosComId).toBe(0);
    const hashAnterior = createHash('sha256').update(JSON.stringify([
      legado.origemSha256, legado.competencia, legado.observadoEm, legado.paginas, legado.eventos,
      legado.impactoCentavos, [...legado.pendencias].sort(),
    ])).digest('hex');
    const gravar = (r: unknown) => registrarEvidenciaEventosFinancial(entrada, origem, r, db);
    expect(await gravar(legado)).toBe('gravada');
    expect(await gravar(legado)).toBe('repetida');
    expect(await gravar(recibo)).toBe('repetida');
    const anterior = await a.cliente.integracaoEvidenciaEventosFinancial.findFirstOrThrow({
      where: { ...entrada, reciboSha256: hashAnterior },
    });
    expect(anterior.eventosComId).toBeNull();
    const linhas = await listarEvidenciasEventosFinancial(a.cliente, ALCANCE_FLOWFOODS, {
      lojaId: a.lojaId, ambiente: 'PRODUCAO', competencia: entrada.competencia, conexaoId: entrada.conexaoId,
    });
    expect(linhas).toHaveLength(2);
    expect(linhas.find(l => l.id === anterior.id)).toMatchObject({ eventos: 1, eventosComId: null });
    expect(linhas.find(l => l.id !== anterior.id)).toMatchObject({ eventos: 1, eventosComId: 0 });
    for (const linha of linhas) {
      expect(linha).toMatchObject({ impactoCentavos: null, pendencias: ['MOEDA_NAO_COMPROVADA'] });
    }
  });

  it('distingue medições parciais e completas e rejeita contagens de IDs fora da amostra', async () => {
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const { entrada, origem, recibo } = await lerNoWorker(a);
    const gravar = (eventosComId: unknown) => registrarEvidenciaEventosFinancial(
      entrada, origem, { ...recibo, eventos: 2, eventosComId }, db,
    );
    for (const contagem of [0, 1, 2]) {
      expect(await gravar(contagem)).toBe('gravada');
      expect(await gravar(contagem)).toBe('repetida');
    }
    for (const invalida of [-1, 0.5, 3, '1', null]) expect(await gravar(invalida)).toBe('recusada');
    const linhas = await a.cliente.integracaoEvidenciaEventosFinancial.findMany({
      where: { ...entrada, eventos: 2 }, orderBy: { eventosComId: 'asc' },
    });
    expect(linhas.map(l => l.eventosComId)).toEqual([0, 1, 2]);
    for (const eventosComId of [-1, 3]) {
      await expect(a.cliente.integracaoEvidenciaEventosFinancial.createMany({
        data: { ...linhas[0], id: randomUUID(), reciboSha256: 'e'.repeat(64), eventosComId },
      })).rejects.toThrow(/IFE_eventos_com_id/);
    }
    await expect(a.cliente.integracaoEvidenciaEventosFinancial.update({
      where: { id: linhas[0].id }, data: { eventosComId: 1 },
    })).rejects.toThrow();
  });

  it('grava até mil páginas de cem eventos na evidência e na tentativa e protege as duas tabelas em escrita direta', async () => {
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const { entrada, origem, recibo } = await lerNoWorker(a);
    const limite = { ...recibo, paginas: 1_000, eventos: 100_000 };
    expect(await registrarEvidenciaEventosFinancial(entrada, origem, limite, db)).toBe('gravada');
    expect(await registrarEvidenciaEventosFinancial(entrada, origem, limite, db)).toBe('repetida');
    const resumir = (eventos: number) => resumirTentativaFinancial({
      codigo: 0, recibo: { ...limite, eventos, registroERP: 'CONFIRMADO' },
    });
    const resumo = resumir(limite.eventos);
    expect(resumo).toMatchObject({ estado: 'COLETADA', eventos: 100_000 });
    expect(await registrarTentativaFinancial(entrada, resumo, db)).toBe(true);
    expect(resumir(100_001)).toMatchObject({ estado: 'INCONCLUSIVA', eventos: null });

    const linha = await a.cliente.integracaoEvidenciaEventosFinancial.findFirstOrThrow({ where: { ...entrada, paginas: 1_000 } });
    expect(linha.eventos).toBe(100_000);
    const tentativa = await a.cliente.integracaoTentativaFinancial.findFirstOrThrow({ where: entrada });
    expect(tentativa.eventos).toBe(100_000);
    // Ignora os validadores de entrada para exercitar os CHECKs da migração com o vínculo válido.
    for (const [paginas, eventos] of [[1_001, 100_000], [1_000, 100_001], [101, 10_101], [1, 0]]) {
      await expect(a.cliente.integracaoEvidenciaEventosFinancial.createMany({
        data: { ...linha, id: randomUUID(), reciboSha256: 'f'.repeat(64), paginas, eventos },
      })).rejects.toThrow(/IFE_amostra/);
    }
    await expect(a.cliente.integracaoTentativaFinancial.create({
      data: { ...tentativa, id: randomUUID(), eventos: 100_001 },
    })).rejects.toThrow(/IFT_eventos/);
  }, 30_000);

  it('recusa recibo inconclusivo, vínculo trocado e reenvio com acesso revogado, até em inserção direta pelo tenant', async () => {
    const a = await criarOrigem(appFinanceiro, 'AUTORIZADO');
    const { entrada, origem, recibo } = await lerNoWorker(a);
    const gravar = (r: unknown) => registrarEvidenciaEventosFinancial(entrada, origem, r, db);
    expect(await gravar({ ...recibo, estado: 'INCONCLUSIVA' })).toBe('recusada');
    expect(await gravar({ ...recibo, inicio: '2024-02-02' })).toBe('recusada');
    expect(await gravar({ ...recibo, paginas: 1_001 })).toBe('recusada');
    expect(await gravar({ ...recibo, paginas: 2, eventos: 201 })).toBe('recusada');
    expect(await gravar({ ...recibo, privado: 'conteudo-sintetico' })).toBe('recusada');
    expect(await gravar({ ...recibo, impactoCentavos: '0', pendencias: ['MOEDA_NAO_COMPROVADA'] })).toBe('recusada');
    expect(await gravar({ ...recibo, pendencias: ['SEM_EVENTOS'], impactoCentavos: null })).toBe('recusada');
    expect(await registrarEvidenciaEventosFinancial(entrada, { ...origem, revisaoApp: origem.revisaoApp - 1 }, recibo, db)).toBe('recusada');
    const linha = await a.cliente.integracaoEvidenciaEventosFinancial.findFirstOrThrow();
    await expect(a.cliente.integracaoEvidenciaEventosFinancial.update({ where: { id: linha.id }, data: { eventos: 10 } })).rejects.toThrow();
    await expect(a.cliente.integracaoEvidenciaEventosFinancial.delete({ where: { id: linha.id } })).rejects.toThrow();
    // A ativação já tem a linha do módulo e precisará da conexão. A gravação
    // concorrente deve ceder antes de bloquear o gerente ou criar nova evidência.
    await a.cliente.transacao(async tx => {
      await tx.sql`SELECT id FROM "IntegracaoConexaoModulo" WHERE "parceiroId"=${entrada.parceiroId} AND id=${origem.moduloId} FOR UPDATE`;
      await expect(gravar(recibo)).rejects.toThrow(/erp_financial_origem_ocupada/);
      await tx.integracaoConexaoModulo.update({ where: { id: origem.moduloId }, data: {
        estado: 'ATIVO', ativadoEm: new Date(), ativadoPorNome: autor,
      } });
    });
    expect(await gravar(recibo)).toBe('recusada'); // A revisão anterior não pode mais ser regravada.
    expect(await mudarLiberacao(a.cliente, 'integracao', false, autor)).toMatchObject({ ok: true });
    expect(await gravar(recibo)).toBe('recusada');
    await expect(a.cliente.integracaoEvidenciaEventosFinancial.createMany({ data: linha, skipDuplicates: true })).rejects.toThrow(/erp_financial_origem_alterada/);
    expect(await listarEvidenciasEventosFinancial(a.cliente, ALCANCE_FLOWFOODS,
      { lojaId: a.lojaId, ambiente: 'PRODUCAO', competencia: entrada.competencia })).toEqual([]);
  }, 30_000);
});
