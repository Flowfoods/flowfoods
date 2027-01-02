import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { gravarDetalheCatalog } from '@/lib/integracoes/core/detalhe-catalog';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { gravarInventario } from '@/lib/integracoes/core/inventario-salvo';
import { observarCapturas } from '@/lib/integracoes/core/observacoes-capturas';
import { consumirLeituraCatalog, identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { capturarCatalogDetalhado } from '@/lib/integracoes/ifood/captura-catalog-detalhada';
import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
import type { ReciboCatalog } from '@/lib/integracoes/ifood/leitura-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

const url = process.env.ERP_DB_TESTE;
const teste = vi.hoisted(() => ({ db: null as PrismaClient | null }));
vi.mock('@/lib/erp/base', () => ({ baseDoErp: () => teste.db }));
vi.mock('@/lib/db', async original => {
  const modulo = await original<typeof import('@/lib/db')>();
  return { ...modulo, get prisma() { return modulo.travarTenant(teste.db!); } };
});

function amostra(): Inventario {
  const item = (status: 'AVAILABLE' | 'UNAVAILABLE', pendente = false) => ({
    id: randomUUID(), nome: 'Produto interno', status, produtoId: randomUUID(), nomeProduto: 'Nome reservado',
    codigoExterno: 'reservado', itemContextoId: pendente ? null : randomUUID(),
  });
  return { catalogoId: 'cat', grupoId: null, categorias: [
    { id: randomUUID(), nome: 'Pratos', status: 'AVAILABLE',
      itens: [item('AVAILABLE'), item('UNAVAILABLE'), item('AVAILABLE', true)] },
    { id: randomUUID(), nome: 'Bebidas', status: 'UNAVAILABLE',
      itens: [item('AVAILABLE', true), item('UNAVAILABLE', true)] },
  ] };
}

describe.skipIf(!url)('M4 · observações de uma vitrine no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige banco local de teste.');
    db = new PrismaClient({ datasources: { db: { url } } });
    teste.db = db;
    perfil = await perfilDoBanco(db);
    app = await criarAppCatalog(db);
  });
  afterAll(async () => {
    if (!db) return;
    try { await limparCenarioCatalog(db, perfil, parceiros, app?.id); } finally { await db.$disconnect(); }
  }, 60_000);

  async function vitrine(loja: Awaited<ReturnType<typeof criarLojaCatalog>>) {
    const { parceiroId, lojaId, cliente } = loja;
    const { alvo, modulo: { id: moduloId } } = await criarVinculoCatalog(loja, app, { nomeMarca: randomUUID() });
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem) throw new Error('Origem de teste inválida.');
    const ctx: ContextoDoParceiro = {
      sessao: { userId: 'operador', autorNome: 'Operador sintético' },
      alcance: { nivel: 'LOJA', lojas: [lojaId], permissoes: new Set(['integracao.ver', 'fichas.ver']) },
      parceiro: await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } }),
      cliente, podeEscrever: false, bloqueio: null,
    };
    const autorizar = async () => {
      const autorizacaoId = randomUUID();
      const pedido = { autorizacaoId, operacao: 'IMPORTAR_INVENTARIO', origem };
      await cliente.autorizacaoLeituraCatalog.create({ data: {
        id: autorizacaoId, parceiroId, moduloId, autorId: ctx.sessao.userId,
        origemSha256: identificarLeituraCatalog(pedido), expiraEm: new Date(Date.now() + 60_000),
      } });
      expect(await consumirLeituraCatalog(pedido, db)).not.toBeNull();
      return autorizacaoId;
    };
    async function gravar(dados = amostra(), id?: string) {
      const autorizacaoId = id ?? await autorizar();
      expect(await gravarInventario(origem!, autorizacaoId, dados, db)).toBe(true);
      const r = await cliente.inventarioCatalogProducao.findFirstOrThrow({ where: { autorizacaoId } });
      return r.observadoEm.toISOString();
    }
    return { ctx, origem, autorizar, gravar, moduloId };
  }

  it('inclui a captura servida uma só vez, só a pedido, sem expor a grade no histórico', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const v = await vitrine(loja);
    expect((await lerGradeCardapio(v.ctx, undefined, loja.lojaId, true)).historico).toBeUndefined();
    const observadoEm = await v.gravar();
    const normal = await lerGradeCardapio(v.ctx);
    expect(normal).not.toHaveProperty('historico');
    const { historico, ...grade } = await lerGradeCardapio(v.ctx, normal.selecionada, loja.lojaId, true);
    expect(grade).toEqual(normal);
    expect(historico).toStrictEqual({ limitado: false, capturas: [
      { observadoEm, cobertura: 'itens', total: 5, proprias: 2, herdadas: 1, pendentes: 1 },
    ] });
    expect(await loja.cliente.autorizacaoLeituraCatalog.count()).toBe(1);
    expect(await loja.cliente.integracaoExecucao.count()).toBe(0);
  });

  it('ordena pelo consumo mesmo que o primeiro termine depois e limita a cinco somente quando excede', async () => {
    const v = await vitrine(await criarLojaCatalog(db, parceiros));
    const primeira = await v.autorizar();
    const segunda = await v.gravar();
    const atrasada = await v.gravar(amostra(), primeira);
    const ler = async () => (await lerGradeCardapio(v.ctx, undefined, undefined, true)).historico!;
    const duas = await ler();
    expect(duas.capturas.map(c => c.observadoEm)).toEqual([segunda, atrasada]);
    const datas = [segunda, atrasada];
    for (let i = 0; i < 3; i++) datas.unshift(await v.gravar());
    const cinco = await ler();
    expect(cinco.limitado).toBe(false);
    expect(cinco.capturas.map(c => c.observadoEm)).toEqual(datas);
    datas.unshift(await v.gravar());
    const seis = await ler();
    expect(seis.limitado).toBe(true);
    expect(seis.capturas.map(c => c.observadoEm)).toEqual(datas.slice(0, 5));
  });

  it('não mistura vitrines, escopos, cadastros ou revisões de uma conexão', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const v = await vitrine(loja);
    const antigo = await v.gravar({ ...amostra(), catalogoId: 'outro' });
    await v.gravar();
    const chave = (await lerGradeCardapio(v.ctx)).selecionada;
    const outra = await vitrine(loja);
    await outra.gravar();
    expect((await lerGradeCardapio(v.ctx, undefined, loja.lojaId, true)).historico).toBeUndefined();
    const ler = (ctx: ContextoDoParceiro) => lerGradeCardapio(ctx, chave, loja.lojaId, true);
    const h = (await ler(v.ctx)).historico!;
    expect(h.capturas).toHaveLength(2);
    expect(h.capturas[1]).toStrictEqual({ observadoEm: antigo, indisponivel: true });
    expect((await ler({ ...v.ctx, alcance: ALCANCE_FLOWFOODS })).historico).toEqual(h);
    expect((await ler({ ...v.ctx, alcance: { ...v.ctx.alcance, lojas: [randomUUID()] } })).historico).toBeUndefined();
    for (const unica of ['fichas.ver', 'integracao.ver'] as const) {
      const alcance = { ...v.ctx.alcance, permissoes: new Set([unica]) };
      expect((await ler({ ...v.ctx, alcance })).historico).toBeUndefined();
    }
    await loja.cliente.integracaoConexao.update({ where: { id: v.origem.alvo.conexaoId }, data: { nomeExterno: 'Revisada' } });
    expect((await ler(v.ctx)).historico).toBeUndefined();
  });

  it('relê V2 com opções sem projetar preço, imagem ou nome e recusa um detalhe incoerente sem inventar V1', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const v = await vitrine(loja);
    const inicial = await v.gravar();
    const status = 'AVAILABLE', grupo = randomUUID();
    const categoria = { id: randomUUID(), name: 'Pratos reservados', status };
    const item = { id: randomUUID(), productId: randomUUID(), categoryId: categoria.id, type: 'DEFAULT', status: 'UNAVAILABLE',
      price: { value: 35.55 }, contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: randomUUID() }] };
    const options = ['AVAILABLE', 'UNAVAILABLE'].map(estado => ({
      id: randomUUID(), productId: randomUUID(), status: estado, price: { value: 2.5 },
      contextModifiers: [{ catalogContext: 'DEFAULT', optionContextId: randomUUID() }],
    }));
    const products = [{ id: item.productId, name: 'Item reservado', imagePath: 'pasta/privado.png', optionGroups: [{ id: grupo }] },
      ...options.map(o => ({ id: o.productId, name: 'Opção reservada' }))];
    const detalhe = { item, products, options, optionGroups: [
      { id: grupo, name: 'Extras', status, optionGroupType: 'OFFER_UNIT', optionIds: options.map(o => o.id) },
    ] };
    const respostas = [[{ catalogId: 'cat', context: ['DEFAULT'], status, modifiedAt: 1 }],
      [categoria], { categoryId: categoria.id, items: [item], products }, detalhe];
    const sha = (s: string) => createHash('sha256').update(s).digest('hex');
    const recibos: ReciboCatalog[] = [];
    const autorizacaoId = await v.autorizar();
    const captura = await capturarCatalogDetalhado({ ...v.origem.alvo, moduloId: v.moduloId }, async caminho => {
      const resposta = respostas.shift();
      if (!resposta) throw new Error('Recurso sintético inesperado.');
      recibos.push({ recurso: sha(caminho), resposta: sha(JSON.stringify(resposta)), http: 200, inicio: new Date().toISOString() });
      return resposta;
    });
    expect(await gravarDetalheCatalog(v.origem, autorizacaoId, captura, recibos, db)).toBe(true);
    const v2 = await lerGradeCardapio(v.ctx, undefined, undefined, true);
    const observadoEm = v2.observadoEm!;
    const esperado = { observadoEm, cobertura: 'itensEComplementos', total: 3, proprias: 2, herdadas: 1, pendentes: 0 };
    expect(v2.historico?.capturas[0]).toStrictEqual(esperado);
    const nova = amostra();
    const recente = await v.gravar(nova);
    const grade = await lerGradeCardapio(v.ctx, undefined, undefined, true);
    const v1 = { cobertura: 'itens', total: 5, proprias: 2, herdadas: 1, pendentes: 1 };
    expect(grade.historico).toStrictEqual({ limitado: false, capturas: [
      { ...v1, observadoEm: recente }, esperado, { ...v1, observadoEm: inicial },
    ] });
    // Alterar só as cópias em memória. Os registros reais da bancada são imutáveis.
    const externa = structuredClone(captura.envelope);
    externa.origem.merchantId = randomUUID();
    const divergente = structuredClone(captura.envelope);
    divergente.categorias[0].categoria.status = 'UNAVAILABLE';
    const leitura = { observadoEm: new Date(observadoEm), dados: captura.inventario };
    const invalidas = observarCapturas({ observadoEm: recente, linhas: grade.linhas, comDetalhes: false },
      v.origem, nova, grade.selecionada!, [
        { ...leitura, detalhe: { envelope: externa } },
        { ...leitura, detalhe: { envelope: divergente } },
        { ...leitura, detalhe: { envelope: null } },
        { ...leitura, dados: {}, detalhe: null },
      ], null);
    expect(invalidas.capturas.slice(1)).toStrictEqual(Array(4).fill({ observadoEm, indisponivel: true }));
  });
});
