import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { lerConsultaMerchantTest, resultadoMerchantTest, solicitarConsultaMerchantTest } from '@/lib/integracoes/core/consulta-merchant-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { processarUmaConsultaMerchantTest } from '@/lib/integracoes/ifood/worker-consulta-merchant-test';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const nome = 'Conferência fictícia de Merchant';
const conferida = { situacao: 'CONFERIDA', posse: null, resultado: { estado: 'CONFERIDA' } };
const bloqueada = { situacao: 'BLOQUEADA', posse: null, motivo: 'prazo-vencido' };
const inconclusiva = { situacao: 'INCONCLUSIVA', posse: null, motivo: 'status', resultado: { etapa: 'STATUS' } };

describe.skipIf(!url)('Merchant TEST · isolamento e posse da fila de consultas', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appId: string, usuarioId: string;
  const parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appId = (await db.integracaoApp.create({ data: { nome, provedor: 'IFOOD', categoria: 'TEST', ambiente: 'TEST',
      clientId: randomUUID(), modulos: ['MERCHANT'], nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', criadoPorNome: nome } })).id;
    usuarioId = (await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } })).id;
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await limparParceiros(db, perfil, parceiros);
      if (usuarioId) await db.user.delete({ where: { id: usuarioId } });
      if (appId) await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.delete({ where: { id: appId } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); }
  });

  async function preparar() {
    const parceiro = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    const parceiroId = parceiro.id;
    parceiros.push(parceiroId);
    const cliente = doParceiro(parceiroId, db);
    const lojaId = (await cliente.loja.create({ data: { parceiroId, nome, slug: randomUUID() } })).id;
    const merchantId = randomUUID();
    const conexao = await ligarConexao(cliente, { provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchantId, nomeExterno: nome, lojaId }, { nome });
    if (!conexao.ok) throw new Error('Falha ao preparar conexão local.');
    const modulo = await cliente.integracaoConexaoModulo.create({
      data: { parceiroId, conexaoId: conexao.id, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome },
    });
    await cliente.liberacaoDeModulo.create({ data: { parceiroId, modulo: 'integracao', liberado: true, mudadoPorNome: nome } });
    const dados = { parceiroId, lojaId, conexaoId: conexao.id, appId, moduloId: modulo.id, merchantId, usuarioId };
    const fila = cliente.consultaMerchantTest;
    const pedir = () => fila.create({ data: dados });
    const adquirir = (id: string) => fila.update({ where: { id }, data: { posse: randomUUID() } });
    const ctx = { cliente, parceiro, sessao: { userId: usuarioId, autorNome: nome },
      alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    return { dados, fila, cliente, pedir, adquirir, ctx };
  }

  async function fluxo() {
    const q = await preparar();
    const { lojaId, merchantId, parceiroId } = q.dados;
    const ler = () => lerConsultaMerchantTest(q.ctx, lojaId);
    const t = await ler();
    expect(t).toMatchObject({ recibo: null, merchantFinal: merchantId.slice(-4) });
    const solicitar = (anterior = t!.anterior) => solicitarConsultaMerchantTest(q.ctx, lojaId, anterior);
    const consultas: string[] = [];
    const executar = (falha?: 'revoga' | 'revoga-final' | '403') => {
      const transporte: Transporte = async p => {
        const path = new URL(p.url).pathname;
        const json = (r: unknown, status = 200) => ({ corpo: JSON.stringify(r), status, cabecalhos: {} });
        if (path.endsWith('oauth/token')) return json({ accessToken: 'sintetico', expiresIn: 3600 });
        consultas.push(p.metodo + ' ' + path);
        const loja = { id: merchantId, name: 'omitido', corporateName: 'omitido' };
        if (path.endsWith('/merchants')) return json([loja]);
        if ((falha === 'revoga' && path.endsWith(merchantId)) || (falha === 'revoga-final' && path.endsWith('/opening-hours'))) {
          await q.cliente.loja.update({ where: { id: lojaId }, data: { ativa: false } });
        }
        if (path.endsWith(merchantId)) return json({ ...loja, test: 'TEST', operations: [{ name: 'DELIVERY' }],
          address: { street: 'omitido', number: '1', city: 'Cidade', state: 'AC', district: 'Bairro', country: 'BR',
            postalCode: '00000-000', latitude: -10, longitude: -60 } });
        if (path.endsWith('/status')) return falha === '403' ? json({ error: 'omitido' }, 403) :
          json([{ operation: 'delivery', salesChannel: 'ifood-app', available: false, state: 'ERROR',
            validations: [{ code: 'is.not.connected.config', state: 'ERROR' }] }]);
        if (path.endsWith('/interruptions')) return json([]);
        if (path.endsWith('/opening-hours')) return json({ storeId: merchantId,
          shifts: [{ dayOfWeek: 'TUESDAY', start: '09:00:00', duration: 180 }] });
        throw new Error('Rota não esperada.');
      };
      return processarUmaConsultaMerchantTest(parceiroId, {
        env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'fixture-local',
          INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) }, transporte, armazem: armazemEmMemoria(),
        buscarApp: id => db.integracaoApp.findUnique({ where: { id } }),
      }, db);
    };
    return { ...q, ler, solicitar, executar, consultas, anterior: t!.anterior };
  }

  it('duas abas e dois consumidores publicam apenas um resumo e recusam o reenvio', async () => {
    const f = await fluxo();
    const pedidos = await Promise.all([f.solicitar(), f.solicitar()]);
    expect(pedidos.filter(r => r.ok)).toHaveLength(1);
    await Promise.all([f.executar(), f.executar()]);
    const tela = await f.ler();
    expect(tela?.recibo).toMatchObject({ situacao: 'CONFERIDA', resultado: {
      painel: { canais: [{ disponivel: false, estado: 'ERROR' }], pausas: [], grade: { restauravel: true } },
    } });
    expect(JSON.stringify(tela)).not.toContain('omitido');
    expect(JSON.stringify(tela)).not.toContain(f.dados.merchantId);
    const resumo = tela!.recibo!.resultado!;
    const retroativo = structuredClone(resumo);
    retroativo.chamadas[2].em = resumo.chamadas[0].em;
    expect(resultadoMerchantTest('CONFERIDA', retroativo)).toBeNull();
    const incoerente = structuredClone(resumo);
    incoerente.painel!.canais[0].disponivel = true;
    expect(resultadoMerchantTest('CONFERIDA', incoerente)).toBeNull();
    expect(resultadoMerchantTest('CONFERIDA', { ...resumo, cabecalhos: 'omitido' })).toBeNull();
    expect(f.consultas).toHaveLength(5);
    expect(f.consultas.every(c => c.startsWith('GET /merchant/'))).toBe(true);
    expect((await f.solicitar()).ok).toBe(false);
    expect((await f.solicitar(tela!.anterior)).ok).toBe(true);
    await f.executar('403');
    expect((await f.ler())?.recibo).toMatchObject({ situacao: 'INCONCLUSIVA', motivo: 'acesso-negado', resultado: { painel: null } });
    expect(f.consultas).toHaveLength(8);
    expect(await f.fila.count()).toBe(2);
  });

  it.each(['revoga', 'revoga-final'] as const)('descarta a leitura com autorização retirada durante o lote (%s)', async caso => {
    const f = await fluxo();
    expect((await f.solicitar()).ok).toBe(true);
    await f.executar(caso);
    expect(f.consultas).toHaveLength(caso === 'revoga' ? 2 : 5);
    expect(await f.fila.findFirstOrThrow()).toMatchObject({ situacao: 'BLOQUEADA', resultado: null });
    expect(await f.ler()).toBeNull();
  });

  it('recusa a tela de outro parceiro, operador inválido, versão divergente e sem direito de escrita', async () => {
    const a = await fluxo(), b = await fluxo();
    const loja = a.dados.lojaId;
    expect(await lerConsultaMerchantTest(b.ctx, loja)).toBeNull();
    expect(await lerConsultaMerchantTest({ ...a.ctx, sessao: { ...a.ctx.sessao, userId: 'ausente' } }, loja)).toBeNull();
    expect((await a.solicitar(b.anterior)).ok).toBe(false);
    expect((await solicitarConsultaMerchantTest({ ...a.ctx, podeEscrever: false }, loja, a.anterior)).ok).toBe(false);
    expect(await a.fila.count()).toBe(0);
  });

  it('serializa duas solicitações, fixa o prazo na inclusão e preserva o histórico', async () => {
    const q = await preparar();
    const tentativas = await Promise.allSettled([q.pedir(), q.pedir()]);
    expect(tentativas.filter(t => t.status === 'fulfilled')).toHaveLength(1);
    const r = await q.fila.findFirstOrThrow();
    expect(r.limiteEm.getTime() - r.solicitadoEm.getTime()).toBe(180_000);
    expect(r).toMatchObject({ situacao: 'PENDENTE', posse: null, resultado: null, concluidoEm: null });
    const where = { id: r.id };
    await expect(q.fila.update({ where, data: conferida })).rejects.toThrow();
    await expect(q.fila.update({ where, data: bloqueada })).rejects.toThrow();
    await q.adquirir(r.id);
    await expect(q.adquirir(r.id)).rejects.toThrow();
    await expect(q.fila.update({ where, data: { posse: null } })).rejects.toThrow();
    const pronta = await q.fila.update({ where, data: conferida });
    expect(pronta).toMatchObject({ ...conferida, concluidoEm: expect.any(Date) });
    await expect(q.fila.update({ where, data: bloqueada })).rejects.toThrow();
    await expect(q.fila.delete({ where })).rejects.toThrow();
    const nova = await q.pedir();
    expect(nova.id).not.toBe(r.id);
    expect(await q.fila.count()).toBe(2);
  });

  it('rejeita origem divergente, substituição do vínculo, resultado inicial e parceiro alheio', async () => {
    const a = await preparar(), b = await preparar();
    for (const troca of [{ appId: 'ausente' }, { usuarioId: 'ausente' }, { merchantId: b.dados.merchantId },
      { moduloId: b.dados.moduloId }, { lojaId: b.dados.lojaId }, { conexaoId: b.dados.conexaoId },
      { marcaId: 'outra' }, { posse: randomUUID() }, { resultado: { indevido: true } }, conferida]) {
      await expect(a.fila.create({ data: { ...a.dados, ...troca } })).rejects.toThrow();
    }
    const inicial = await a.pedir();
    expect(await b.fila.findFirst({ where: { id: inicial.id } })).toBeNull();
    await expect(a.fila.update({ where: { id: inicial.id }, data: { posse: randomUUID(), usuarioId: 'ausente' } })).rejects.toThrow();
    expect(await a.fila.count()).toBe(1);
  });

  it('bloqueia a publicação após revogação sem perder o recibo da tentativa', async () => {
    const q = await preparar();
    const where = { id: (await q.pedir()).id };
    await q.adquirir(where.id);
    await q.cliente.loja.update({ where: { id: q.dados.lojaId }, data: { ativa: false } });
    for (const data of [conferida, inconclusiva]) await expect(q.fila.update({ where, data })).rejects.toThrow();
    const r = await q.fila.update({ where, data: { ...bloqueada, motivo: 'origem-revogada' } });
    expect(r).toMatchObject({ situacao: 'BLOQUEADA', resultado: null, posse: null });
    await expect(q.pedir()).rejects.toThrow();
  });

  it('não trata resposta incompleta como conferida nem permite salvar resposta bruta em uma falha', async () => {
    const q = await preparar();
    const where = { id: (await q.pedir()).id };
    await q.adquirir(where.id);
    for (const data of [{ ...conferida, resultado: 'bruta' }, { ...bloqueada, resultado: {} },
      { ...inconclusiva, motivo: null }, { ...inconclusiva, motivo: 'motivo livre' }, { ...conferida, motivo: 'erro' }]) {
      await expect(q.fila.update({ where, data })).rejects.toThrow();
    }
    const r = await q.fila.update({ where, data: inconclusiva });
    expect(r).toMatchObject({ ...inconclusiva, concluidoEm: expect.any(Date) });
  });

  it.each([false, true])('expira sem publicar nem reatribuir a consulta (posse anterior %s)', async assumida => {
    const q = await preparar();
    const where = { id: (await q.pedir()).id };
    if (assumida) await q.adquirir(where.id);
    // Somente o relógio da fixture local é adiantado nesta transação exclusiva do teste.
    await db.$transaction(async tx => {
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "ConsultaMerchantTest" NO FORCE ROW LEVEL SECURITY`;
      await tx.$executeRaw`ALTER TABLE "ConsultaMerchantTest" DISABLE TRIGGER "ConsultaMerchantTest_confere"`;
      await tx.$executeRaw`UPDATE "ConsultaMerchantTest" SET "solicitadoEm"="solicitadoEm"-interval '181 seconds',
        "limiteEm"="limiteEm"-interval '181 seconds' WHERE id=${where.id} AND "parceiroId"=${q.dados.parceiroId}`;
      await tx.$executeRaw`ALTER TABLE "ConsultaMerchantTest" ENABLE TRIGGER "ConsultaMerchantTest_confere"`;
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "ConsultaMerchantTest" FORCE ROW LEVEL SECURITY`;
    });
    await expect(q.adquirir(where.id)).rejects.toThrow();
    await expect(q.fila.update({ where, data: conferida })).rejects.toThrow();
    expect(await q.fila.update({ where, data: bloqueada })).toMatchObject(bloqueada);
    await expect(q.adquirir(where.id)).rejects.toThrow();
    expect(await q.fila.count()).toBe(1);
  });
});
