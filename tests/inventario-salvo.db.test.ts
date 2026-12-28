import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { gravarInventario, lerInventarioSalvo, temInventarioSalvo } from '@/lib/integracoes/core/inventario-salvo';
import { decidirLeituraCatalog, prepararDecisaoCatalog } from '@/lib/integracoes/core/emissao-catalog-producao';
import { executarComandoCatalogProducao } from '@/lib/integracoes/ifood/comando-catalog-producao';
import type { PedidoHttp } from '@/lib/integracoes/ifood/transporte';
import { identificarLeituraCatalog, consumirLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const teste = vi.hoisted(() => ({ db: null as PrismaClient | null }));
vi.mock('@/lib/erp/base', () => ({ baseDoErp: () => teste.db }));
vi.mock('@/lib/db', async original => {
  const modulo = await original<typeof import('@/lib/db')>();
  return { ...modulo, get prisma() { return modulo.travarTenant(teste.db!); } };
});

const dados: Inventario = {
  catalogoId: 'cardapio', grupoId: 'grupo', categorias: [{
    id: randomUUID(), nome: 'Categoria sintética', status: 'AVAILABLE', itens: [{
      id: randomUUID(), nome: 'Item', status: 'UNAVAILABLE', produtoId: randomUUID(), nomeProduto: 'Prato sintético reservado',
      codigoExterno: null, itemContextoId: null,
    }],
  }],
};

describe.skipIf(!url)('Inventário de produção com dados sintéticos no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige banco de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    teste.db = db;
    perfil = await perfilDoBanco(db);
    app = await criarAppCatalog(db);
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await limparCenarioCatalog(db, perfil, parceiros, app?.id);
    } finally {
      await db.$disconnect();
    }
  }, 60_000);

  async function cenario(operacao = 'IMPORTAR_INVENTARIO') {
    const loja = await criarLojaCatalog(db, parceiros);
    const { alvo, modulo } = await criarVinculoCatalog(loja, app, { nomeMarca: 'Marca sintética' });
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem) throw new Error('Origem sintética inválida.');
    const autorizacaoId = randomUUID();
    const pedido = { autorizacaoId, operacao, origem };
    const { parceiroId, cliente } = loja;
    await cliente.autorizacaoLeituraCatalog.create({ data: {
      id: autorizacaoId, parceiroId, moduloId: modulo.id, autorId: 'operador',
      origemSha256: identificarLeituraCatalog(pedido), expiraEm: new Date(Date.now() + 60_000),
    } });
    const parceiro = await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } });
    const ctx: ContextoDoParceiro = {
      sessao: { userId: 'operador', autorNome: 'Operador sintético' },
      alcance: ALCANCE_FLOWFOODS, parceiro, cliente, podeEscrever: true, bloqueio: null,
    };
    const gravar = () => gravarInventario(origem, autorizacaoId, dados, db);
    const consumir = async () => expect(await consumirLeituraCatalog(pedido, db)).not.toBeNull();
    return { ctx, alvo, moduloId: modulo.id, gravar, consumir, origem, autorizacaoId };
  }

  it('exige consumo da operação correta e recusa campos estranhos sem gravação parcial', async () => {
    const a = await cenario('LISTAR_CATALOGOS');
    await a.consumir();
    expect(await a.gravar()).toBe(false);
    const b = await cenario();
    expect(await b.gravar()).toBe(false);
    await b.consumir();
    const indevido = { ...dados, payload: 'fora da projeção' };
    expect(await gravarInventario(b.origem, b.autorizacaoId, indevido, db)).toBe(false);
    expect(await gravarInventario(b.origem, a.autorizacaoId, dados, db)).toBe(false);
    expect(await b.ctx.cliente.inventarioCatalogProducao.count()).toBe(0);
  });

  it('preserva uma única captura sob concorrência, restrita ao N1 e ao vínculo de origem', async () => {
    const { ctx, alvo, moduloId, gravar, consumir } = await cenario();
    await consumir();
    expect((await Promise.all([gravar(), gravar()])).sort()).toEqual([false, true]);
    expect(await ctx.cliente.inventarioCatalogProducao.count()).toBe(1);
    expect(await temInventarioSalvo(ctx, moduloId)).toBe(true);
    expect(await lerInventarioSalvo(ctx, moduloId)).toMatchObject({
      dados, observadoEm: expect.any(Date), lojaId: alvo.lojaId, marcaId: alvo.marcaId, merchantId: alvo.merchantId,
    });
    const outro = await cenario();
    expect(await outro.ctx.cliente.inventarioCatalogProducao.count()).toBe(0);
    for (const negado of [
      outro.ctx, { ...ctx, cliente: outro.ctx.cliente },
      { ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE' as const } },
    ]) {
      expect(await lerInventarioSalvo(negado, moduloId)).toBeNull();
      expect(await temInventarioSalvo(negado, moduloId)).toBe(false);
    }
    await expect(ctx.cliente.inventarioCatalogProducao.deleteMany({})).rejects.toThrow();
    await ctx.cliente.marca.update({ where: { id: alvo.marcaId! }, data: { ativa: false } });
    expect(await lerInventarioSalvo(ctx, moduloId)).toBeNull();
  });

  it('recusa a captura se a conexão mudou depois do consumo', async () => {
    const { ctx, alvo, gravar, consumir } = await cenario();
    await consumir();
    await ctx.cliente.integracaoConexao.update({ where: { id: alvo.conexaoId }, data: { nomeExterno: 'Renomeada' } });
    expect(await gravar()).toBe(false);
    expect(await ctx.cliente.inventarioCatalogProducao.count()).toBe(0);
  });

  it.each([
    { status: 200, grupo: true, conflito: false }, { status: 200, grupo: false, conflito: false },
    { status: 200, grupo: true, conflito: true },
    { status: 401, grupo: true, conflito: false }, { status: 429, grupo: true, conflito: false },
  ])('só importa o lote completo (HTTP $status, grupo $grupo, divergência $conflito)', async ({ status, grupo, conflito }) => {
    const { ctx, alvo, moduloId, consumir, autorizacaoId } = await cenario('LISTAR_CATALOGOS');
    const { parceiroId, merchantId } = alvo;
    const raiz = 'https://merchant-api.ifood.com.br/catalog/v2.0/merchants/' + merchantId;
    const cat = dados.categorias[0];
    const item = cat.itens[0];
    const outro = { ...item, id: randomUUID(), produtoId: randomUUID(), nome: 'Outra oferta', nomeProduto: 'Principal divergente' };
    const resposta = (corpo: unknown, http = 200) => ({ status: http, cabecalhos: {}, corpo: JSON.stringify(corpo) });
    const transporte = vi.fn(async (p: PedidoHttp) => {
      if (p.metodo === 'POST') return resposta({ accessToken: 'teste-local', expiresIn: 3600 });
      if (p.url === raiz + '/catalogs') return resposta([{
        context: ['DEFAULT'], catalogId: 'cardapio', ...(grupo ? { groupId: 'grupo' } : {}), status: 'AVAILABLE', modifiedAt: 1, merchantId,
      }]);
      if (p.url === raiz + '/catalogs/cardapio/categories?includeItems=false') {
        return resposta([{ id: cat.id, name: cat.nome, index: 1, status: cat.status }]);
      }
      if (p.url === raiz + '/categories/' + cat.id + '/items') return resposta({
        categoryId: cat.id, items: (conflito ? [item, outro] : [item]).map(i => ({
          id: i.id, name: i.nome, categoryId: cat.id, productId: i.produtoId, status: i.status,
        })),
        products: [{ id: item.produtoId, name: item.nomeProduto }, ...(conflito ? [
          { id: outro.produtoId, name: outro.nomeProduto }, { id: outro.produtoId, name: 'Contestado' },
        ] : [])],
      }, status);
      throw new Error('Rota inesperada');
    });
    const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', DATABASE_URL: url,
      INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'teste-local' };
    const executar = (id: string, importarInventario: boolean) => executarComandoCatalogProducao(
      ['--parceiro', parceiroId, '--autorizacao', id], { env, transporte, importarInventario });
    expect((await executar(autorizacaoId, true)).codigo).toBe(2);
    await consumir();
    const escolhas = await prepararDecisaoCatalog(ctx, moduloId);
    if (!escolhas?.importar) throw new Error('Sem proposta de importação');
    expect((await decidirLeituraCatalog(ctx, { ...escolhas.decisao, acao: 'importar' }, 'sim')).ok).toBe(false);
    expect((await decidirLeituraCatalog(ctx, escolhas.importar, 'sim')).ok).toBe(true);
    const autorizada = await prepararDecisaoCatalog(ctx, moduloId);
    if (!autorizada?.inventario || !autorizada.autorizacao) throw new Error('Decisão ausente');
    const { id } = autorizada.autorizacao;
    expect((await executar(id, false)).codigo).toBe(2);
    expect(transporte).not.toHaveBeenCalled();
    const resultado = await executar(id, true);
    expect(resultado.codigo).toBe(status === 200 ? 0 : 1);
    expect(resultado.recibo.http).toBe(status);
    if (status === 200) {
      expect(resultado.recibo).toMatchObject({ estado: 'IMPORTADO', categorias: 1, produtos: 1, itens: conflito ? 2 : 1,
        pendentes: conflito ? 1 : 0, produtosDivergentes: conflito ? 1 : 0, consultas: 3 });
      const captura = (await lerInventarioSalvo(ctx, moduloId))?.dados;
      const pendente = { ...outro, pendencia: 'PRODUTO_DIVERGENTE', produtoId: null, nomeProduto: null };
      expect(captura).toEqual({ ...dados, grupoId: grupo ? 'grupo' : null,
        categorias: [{ ...cat, itens: conflito ? [item, pendente] : [item] }] });
      expect(JSON.stringify(captura)).not.toContain(outro.produtoId);
      expect(JSON.stringify(captura)).not.toContain(outro.nomeProduto);
    } else expect(await temInventarioSalvo(ctx, moduloId)).toBe(false);
    expect((await executar(id, true)).codigo).toBe(2);
    expect(transporte.mock.calls.map(([p]) => p.metodo)).toEqual(['POST', 'GET', 'GET', 'GET']);
    expect(JSON.stringify(resultado)).not.toContain(item.nomeProduto);
    expect((await prepararDecisaoCatalog(ctx, moduloId))?.anterior).toBe('usada');
  }, 30_000);
});
