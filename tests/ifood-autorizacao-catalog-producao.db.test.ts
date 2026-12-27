import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { consumirLeituraCatalog, identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { conferirCatalogProducao, type DependenciasCatalogProducao } from '@/lib/integracoes/ifood/leitura-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { Limitador } from '@/lib/integracoes/ifood/limitador';
import type { PedidoHttp } from '@/lib/integracoes/ifood/transporte';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

const url = process.env.ERP_DB_TESTE;

describe.skipIf(!url)('Autorização de leitura única de Catalog entre processos', () => {
  let db: PrismaClient, segundo: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige PostgreSQL local descartável.');
    const config = { datasources: { db: { url } } };
    db = new PrismaClient(config);
    segundo = new PrismaClient(config);
    perfil = await perfilDoBanco(db);
    app = await criarAppCatalog(db);
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await limparCenarioCatalog(db, perfil, parceiros, app?.id);
    } finally {
      await Promise.all([db.$disconnect(), segundo.$disconnect()]);
    }
  }, 60_000);

  async function cenario() {
    const loja = await criarLojaCatalog(db, parceiros);
    const { alvo, modulo } = await criarVinculoCatalog(loja, app);
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem) throw new Error('Vínculo sintético não encontrado.');
    const autorizacaoId = randomUUID();
    const pedido = { operacao: 'LISTAR_CATALOGOS', autorizacaoId, origem };
    const dados = { id: autorizacaoId, parceiroId: alvo.parceiroId, moduloId: modulo.id,
      origemSha256: identificarLeituraCatalog(pedido), autorId: 'operador-sintetico',
      expiraEm: new Date(Date.now() + 60_000) };
    const decisoes = loja.cliente.autorizacaoLeituraCatalog;
    const emitir = () => decisoes.create({ data: dados });
    return { pedido, dados, decisoes, emitir, loja, alvo };
  }

  it('a concessão do módulo sozinha não gera autorização de leitura', async () => {
    const { pedido } = await cenario();
    expect(await consumirLeituraCatalog(pedido, db)).toBeNull();
  });

  it.each([200, 401])('somente um dos dois clientes chega ao transporte e HTTP %i não permite repetir', async status => {
    const { pedido, emitir, alvo } = await cenario();
    await emitir();
    const transporte = vi.fn(async (p: PedidoHttp) => p.metodo === 'POST'
      ? { status: 200, cabecalhos: {}, corpo: JSON.stringify({ accessToken: 'teste', expiresIn: 3600 }) }
      : { status, cabecalhos: {}, corpo: status === 200 ? JSON.stringify([
        { merchantId: alvo.merchantId, catalogId: 'menu-teste', context: ['DEFAULT'], status: 'AVAILABLE', modifiedAt: 123 },
      ]) : '{}' });
    function tentar(banco: PrismaClient) {
      const deps: DependenciasCatalogProducao = {
        origem: destino => buscarOrigemCatalogProducao(destino, banco),
        consumirUmaVez: p => consumirLeituraCatalog(p, banco),
        relogio: Date.now, armazem: armazemEmMemoria(), limitador: new Limitador(), transporte,
        env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
          INTEGRACAO_CHAVE_CIFRAGEM: 'c'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'fixture-sintetica' },
      };
      return conferirCatalogProducao({ ...alvo, autorizacaoId: pedido.autorizacaoId }, deps);
    }
    const tentativas = await Promise.all([tentar(db), tentar(segundo)]);
    expect(tentativas.map(t => t.codigo).sort()).toEqual([status === 200 ? 0 : 1, 2]);
    const recibo = tentativas.find(t => t.codigo !== 2)?.recibo;
    expect(recibo).toMatchObject({ http: status, catalogos: status === 200 ? 1 : null });
    expect(JSON.stringify(recibo)).not.toContain('menu-teste');
    expect((await tentar(db)).codigo).toBe(2);
    expect(transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET']);
    expect(transporte.mock.calls[1][0].url).toBe('https://merchant-api.ifood.com.br/catalog/v2.0/merchants/' + alvo.merchantId + '/catalogs');
  });

  it('recusa operação, revisão, parceiro e vitrine divergentes sem gastar a autorização correta', async () => {
    const { pedido, emitir, loja } = await cenario();
    await emitir();
    const { alvo, ...resto } = pedido.origem;
    const vizinha = await criarVinculoCatalog(loja, app);
    const vizinhaAtual = await buscarOrigemCatalogProducao(vizinha.alvo, db);
    const outro = await criarLojaCatalog(db, parceiros);
    expect(await outro.cliente.autorizacaoLeituraCatalog.findMany()).toHaveLength(0);
    for (const troca of [
      { operacao: 'EDITAR' }, { origem: vizinhaAtual },
      { origem: { ...resto, alvo, revisaoModulo: resto.revisaoModulo + 1 } },
      { origem: { ...resto, alvo: { ...alvo, parceiroId: outro.parceiroId } } },
    ]) expect(await consumirLeituraCatalog({ ...pedido, ...troca }, db)).toBeNull();
    expect(await consumirLeituraCatalog(pedido, db)).toMatchObject(pedido);
  });

  it('não permite trocar o destino, prorrogar ou reabrir uma autorização consumida', async () => {
    const { emitir, decisoes, pedido } = await cenario();
    const { id } = await emitir();
    const where = { id };
    await expect(decisoes.update({ where, data: { origemSha256: 'b'.repeat(64) } })).rejects.toThrow();
    await expect(decisoes.update({ where, data: { expiraEm: new Date(Date.now() + 120_000) } })).rejects.toThrow();
    expect(await consumirLeituraCatalog(pedido, db)).not.toBeNull();
    await expect(decisoes.update({ where, data: { consumidaEm: null } })).rejects.toThrow();
    await expect(decisoes.delete({ where })).rejects.toThrow();
  });

  it('o banco limita a decisão a 15 minutos e não aceita agendamento futuro', async () => {
    const { dados, decisoes, pedido } = await cenario();
    const criar = (inicio: number, prazo: number) => decisoes.create({ data: {
      ...dados, criadaEm: new Date(inicio), expiraEm: new Date(inicio + prazo),
    } });
    const agora = Date.now();
    await expect(criar(agora - 1000, 900_001)).rejects.toThrow();
    await expect(criar(agora + 60_000, 900_000)).rejects.toThrow();
    await criar(agora - 1000, 900_000);
    expect(await consumirLeituraCatalog(pedido, db)).toMatchObject(pedido);
  });

  it('bloqueia revogação e vencimento antes do consumo', async () => {
    const a = await cenario();
    const { id } = await a.emitir();
    await a.decisoes.update({ where: { id }, data: { revogadaEm: new Date() } });
    expect(await consumirLeituraCatalog(a.pedido, db)).toBeNull();
    const b = await cenario();
    await b.decisoes.create({ data: { ...b.dados,
      criadaEm: new Date(Date.now() - 10000), expiraEm: new Date(Date.now() - 5000) } });
    expect(await consumirLeituraCatalog(b.pedido, db)).toBeNull();
  });
});
