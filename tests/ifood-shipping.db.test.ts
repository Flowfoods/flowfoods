import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { PONTO_SHIPPING_TEST, lerCotacaoShippingTest, solicitarCotacaoShippingTest } from '@/lib/integracoes/core/cotacao-shipping-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { processarUmaCotacaoShippingTest } from '@/lib/integracoes/ifood/worker-cotacao-shipping-test';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const nome = 'Conferência fictícia de Shipping';
const ponto = PONTO_SHIPPING_TEST.id;
const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'fixture-local',
  INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) };

describe.skipIf(!url)('Cotação Shipping Outside da Central · só leitura e destino TEST', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appId: string, userId: string;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost','127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appId = (await db.integracaoApp.create({ data: { nome, provedor: 'IFOOD', categoria: 'TEST', ambiente: 'TEST',
      clientId: randomUUID(), modulos: ['MERCHANT'], nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', criadoPorNome: nome } })).id;
    userId = (await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } })).id;
  });
  afterAll(async () => {
    if (!db) return;
    try {
      await limparParceiros(db, perfil, parceiros);
      if (userId) await db.user.delete({ where: { id: userId } });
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
    if (!conexao.ok) throw new Error('Falha ao preparar conexão local');
    const modulo = await cliente.integracaoConexaoModulo.create({
      data: { parceiroId, conexaoId: conexao.id, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome },
    });
    await cliente.liberacaoDeModulo.create({ data: { parceiroId, modulo: 'integracao', liberado: true, mudadoPorNome: nome } });
    const ctx = { cliente, parceiro, sessao: { userId, autorNome: nome }, alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    const ler = () => lerCotacaoShippingTest(ctx, lojaId);
    const tela = await ler();
    expect(tela).toMatchObject({ merchantFinal: merchantId.slice(-4), recibo: null });
    const anterior = tela!.anterior;
    const pedir = () => solicitarCotacaoShippingTest(ctx, lojaId, anterior, ponto);
    const caminhos: string[] = [];
    const cotacaoId = randomUUID();
    const revogar = async () => { await cliente.loja.update({ where: { id: lojaId }, data: { ativa: false } }); };
    const consumir = async (opcao?: 'revogar-no-merchant' | 'revogar-na-cotacao' | '403') => {
      const transporte: Transporte = async pedido => {
        const path = new URL(pedido.url).pathname;
        caminhos.push(pedido.metodo + ' ' + path);
        const json = (corpo: unknown, status = 200) => ({ status, corpo: JSON.stringify(corpo), cabecalhos: {} });
        if (path.endsWith('oauth/token')) return json({ accessToken: 'token-de-teste', expiresIn: 3600 });
        if (path.endsWith('/merchants')) {
          if (opcao === 'revogar-no-merchant') await revogar();
          return json([{ id: merchantId }]);
        }
        if (opcao === 'revogar-na-cotacao') await revogar();
        if (opcao === '403') return json({ error: 'dados-descartados' }, 403);
        return json({ id: cotacaoId, createdAt: new Date(Date.now() - 10000).toISOString(),
          expirationAt: new Date(Date.now() + 300000).toISOString(), distance: 1320,
          quote: { grossValue: 9.8, discount: 0.4, raise: 0, netValue: 9.4 }, deliveryTime: { min: 960, max: 1300 } });
      };
      await processarUmaCotacaoShippingTest(parceiroId, { transporte, env, armazem: armazemEmMemoria(),
        buscarApp: id => db.integracaoApp.findUnique({ where: { id } }) }, db);
    };
    return { ctx, lojaId, merchantId, caminhos, cotacaoId, cliente, anterior, ler, pedir, consumir, revogar,
      dados: { parceiroId, lojaId, conexaoId: conexao.id, appId, moduloId: modulo.id, merchantId, usuarioId: userId, ponto } };
  }

  it('duas abas e dois workers deixam uma cotação e o comprovante sem chave de criação', async () => {
    const q = await preparar();
    expect((await Promise.all([q.pedir(), q.pedir()])).filter(r => r.ok)).toHaveLength(1);
    const pendente = (await q.ler())!.recibo!;
    expect(pendente.limiteEm.getTime() - pendente.solicitadoEm.getTime()).toBe(90000);
    await Promise.all([q.consumir(), q.consumir()]);
    const tela = await q.ler();
    expect(tela?.recibo).toMatchObject({ situacao: 'COTADA', http: 200, distanciaMetros: 1320, liquidoCentavos: 940 });
    expect(JSON.stringify(tela)).not.toContain(q.cotacaoId);
    expect(JSON.stringify(tela)).not.toContain(q.merchantId);
    expect((await q.pedir()).ok).toBe(false);
    await q.consumir();
    expect(q.caminhos).toEqual(['POST /authentication/v1.0/oauth/token', 'GET /merchant/v1.0/merchants',
      'GET /shipping/v1.0/merchants/' + q.merchantId + '/deliveryAvailabilities']);
    const recibo = await q.cliente.cotacaoShippingTest.findFirstOrThrow();
    expect(recibo.cotacaoId).toBe(q.cotacaoId);
    await expect(q.cliente.cotacaoShippingTest.update({ where: { id: recibo.id }, data: { situacao: 'PENDENTE' } })).rejects.toThrow();
  });

  it('exibe prazo vencido sem alterar o registro nem reenviar se o serviço estiver parado', async () => {
    const q = await preparar();
    expect((await q.pedir()).ok).toBe(true);
    const r = (await q.ler())!.recibo!;
    expect(r.prazoEsgotado).toBe(false);
    const tempo = vi.spyOn(Date, 'now').mockReturnValue(r.limiteEm.getTime() + 25_000);
    try {
      expect((await q.ler())?.recibo).toMatchObject({ prazoEsgotado: true, situacao: 'PENDENTE', http: null });
    } finally { tempo.mockRestore(); }
    expect((await q.pedir()).ok).toBe(false);
    expect(q.caminhos).toHaveLength(0);
  });

  it('recusa outra origem, operador ausente, leitura sem escrita, ponto adulterado e outro parceiro', async () => {
    const a = await preparar(), b = await preparar();
    expect(await lerCotacaoShippingTest({ ...a.ctx, sessao: { userId: 'ausente', autorNome: nome } }, a.lojaId)).toBeNull();
    expect(await lerCotacaoShippingTest(b.ctx, a.lojaId)).toBeNull();
    expect((await solicitarCotacaoShippingTest(a.ctx, a.lojaId, b.anterior, ponto)).ok).toBe(false);
    expect((await solicitarCotacaoShippingTest(a.ctx, a.lojaId, a.anterior, 'outro')).ok).toBe(false);
    expect((await solicitarCotacaoShippingTest({ ...a.ctx, podeEscrever: false }, a.lojaId, a.anterior, ponto)).ok).toBe(false);
    for (const troca of [{ merchantId: b.merchantId }, { usuarioId: 'ausente' }, { ponto: 'outro' }, { lojaId: b.lojaId }]) {
      await expect(a.cliente.cotacaoShippingTest.create({ data: { ...a.dados, ...troca } })).rejects.toThrow();
    }
    expect(await a.cliente.cotacaoShippingTest.count()).toBe(0);
    await a.revogar();
    expect((await a.pedir()).ok).toBe(false);
  });

  it.each(['revogar-no-merchant','revogar-na-cotacao','403'] as const)('não repete nem publica após %s', async opcao => {
    const q = await preparar();
    expect((await q.pedir()).ok).toBe(true);
    await q.consumir(opcao);
    await q.consumir();
    const r = await q.cliente.cotacaoShippingTest.findFirstOrThrow();
    expect(r.situacao).toBe('BLOQUEADA');
    expect(r.cotacaoId).toBeNull();
    expect(q.caminhos.filter(c => c.startsWith('GET /shipping/'))).toHaveLength(opcao === 'revogar-no-merchant' ? 0 : 1);
    if (opcao === '403') expect(r.http).toBe(403);
  });
});
