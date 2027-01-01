import { JPG_LIMPO } from './erp-fotos-teste';
import { registrarOcorrencia, revisarOcorrencias } from '@/lib/erp/ocorrencias-catalog';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { salvarVinculo } from '@/app/rodolfo/(painel)/integracoes/[slug]/catalogo/acoes';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { prepararVinculos, salvarNaGrade } from '@/lib/erp/oferta-ficha-integrada';
import { carregarRevisao, confirmarVinculo } from '@/lib/erp/vinculos-inventario';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { gravarInventario, lerInventarioSalvo, temInventarioSalvo } from '@/lib/integracoes/core/inventario-salvo';
import { decidirLeituraCatalog, prepararDecisaoCatalog } from '@/lib/integracoes/core/emissao-catalog-producao';
import { executarComandoCatalogProducao } from '@/lib/integracoes/ifood/comando-catalog-producao';
import type { PedidoHttp } from '@/lib/integracoes/ifood/transporte';
import { identificarLeituraCatalog, consumirLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';
import { cadastrarInsumoDeTeste, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const teste = vi.hoisted(() => ({ db: null as PrismaClient | null, sessao: vi.fn(), revalidar: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: teste.revalidar }));
vi.mock('@/lib/erp/contexto', async () => ({
  exigirParceiro: teste.sessao, exigirPermissao: (await import('@/lib/erp/permissoes')).exigirPermissao,
}));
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

  it('nega a atualização sem captura da mesma origem antes do consumo e do OAuth', async () => {
    const { ctx, alvo, autorizacaoId } = await cenario();
    const transporte = vi.fn();
    const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', DATABASE_URL: url,
      INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'teste-local' };
    const r = await executarComandoCatalogProducao(['--parceiro', alvo.parceiroId, '--autorizacao', autorizacaoId],
      { env, transporte, importarInventario: true, detalhado: true });
    expect(r).toMatchObject({ codigo: 2, recibo: { motivo: 'captura-anterior-indisponivel' } });
    expect(transporte).not.toHaveBeenCalled();
    expect(await ctx.cliente.autorizacaoLeituraCatalog.findFirstOrThrow({ where: { id: autorizacaoId } }))
      .toMatchObject({ consumidaEm: null });
  });

  it.each(['sucesso','negada','paginada','divergente','isolada'])('detalhado · %s, um consumo e nenhuma repetição', async modo => {
    const { ctx, alvo, moduloId, autorizacaoId: primeira, consumir, origem } = await cenario();
    const status = 'AVAILABLE' as const;
    const categoria = { id: 'pratos', name: 'Pratos sintéticos', status, itemsCount: 1, index: 7 };
    const item = { id: randomUUID(), productId: randomUUID(), type: 'DEFAULT', categoryId: 'pratos', status,
      price: { value: 21.9, originalValue: 26.9 },
      contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: randomUUID() }] };
    const produto = { id: item.productId, name: 'Prato exemplo', description: 'Descrição comercial', imagePath: 'pasta/prato.jpg' };
    const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', DATABASE_URL: url,
      INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'teste-local' };
    await consumir();
    const isolada = modo === 'isolada';
    const valido = modo === 'sucesso' || isolada;
    const incerto = { id: randomUUID(), productId: randomUUID(), type: 'DEFAULT', categoryId: 'doces', status,
      contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: randomUUID() }] };
    const divergentes = ['Versão A', 'Versão B'].map(name => ({ id: incerto.productId, name }));
    const antes: Inventario = { catalogoId: 'cardapio', grupoId: null, categorias: [
      { id: categoria.id, nome: categoria.name, status, itens: [{ id: item.id, nome: null, status, produtoId: produto.id,
        nomeProduto: produto.name, codigoExterno: null, itemContextoId: item.contextModifiers[0].itemContextId }] },
    ] };
    if (isolada) antes.categorias.push({ id: 'doces', nome: 'Doces', status, itens: [{ id: incerto.id, nome: null,
      status, produtoId: null, nomeProduto: null, codigoExterno: null, itemContextoId: incerto.contextModifiers[0].itemContextId,
      pendencia: 'PRODUTO_DIVERGENTE' }] });
    expect(await gravarInventario(origem, primeira, antes, db)).toBe(true);
    const autorizacaoId = randomUUID();
    await ctx.cliente.autorizacaoLeituraCatalog.create({ data: {
      id: autorizacaoId, parceiroId: alvo.parceiroId, moduloId, autorId: 'operador',
      origemSha256: identificarLeituraCatalog({ autorizacaoId, operacao: 'IMPORTAR_INVENTARIO', origem }),
      expiraEm: new Date(Date.now() + 60_000),
    } });
    const caminhos = new Set<string>();
    const transporte = vi.fn(async (p: PedidoHttp) => {
      const r = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}) =>
        ({ status, corpo: JSON.stringify(corpo), cabecalhos });
      if (p.metodo === 'POST' && p.url.endsWith('/oauth/token')) return r({ accessToken: 'teste-local', expiresIn: 3600 });
      if (p.metodo !== 'GET' || caminhos.has(p.url) || !p.url.includes('/merchants/' + alvo.merchantId + '/')) throw Error();
      caminhos.add(p.url);
      if (modo === 'negada') return r({}, 403);
      if (modo === 'paginada') return r([], 200, { 'x-next-page': '2' });
      if (p.url.endsWith('/catalogs')) return r([{ catalogId: 'cardapio', context: ['DEFAULT'], status, modifiedAt: 1 }]);
      if (p.url.endsWith('/categories?includeItems=false')) return r(isolada
        ? [categoria, { id: 'doces', name: 'Doces', status, itemsCount: 1 }] : [categoria]);
      if (isolada && p.url.endsWith('/categories/doces/items')) return r({ categoryId: 'doces', items: [incerto], products: divergentes });
      if (isolada && p.url.endsWith('/items/' + incerto.id + '/flat')) return r({ item: incerto,
        products: [{ id: incerto.productId }], optionGroups: [], options: [] });
      if (p.url.endsWith('/categories/pratos/items')) return r({ categoryId: 'pratos', items: [item], products: [produto] });
      if (p.url.endsWith('/items/' + item.id + '/flat')) return r({
        item: modo === 'divergente' ? { ...item, id: randomUUID() } : item, products: [produto],
        optionGroups: [], options: [], extensao: 'campo-fora-do-contrato',
      });
      throw Error();
    });
    const executar = () => executarComandoCatalogProducao(['--parceiro', alvo.parceiroId, '--autorizacao', autorizacaoId],
      { env, transporte, importarInventario: true, detalhado: true });
    const resultado = await executar();
    expect(resultado.codigo, JSON.stringify(resultado.recibo)).toBe(valido ? 0 : 1);
    expect(JSON.stringify(resultado.recibo)).not.toMatch(/teste-local|Prato exemplo|campo-fora-do-contrato|prato.jpg/);
    const total = isolada ? 6 : ['sucesso','divergente'].includes(modo) ? 4 : 1;
    expect(caminhos.size).toBe(total);
    expect((await executar()).codigo).toBe(2);
    expect(transporte).toHaveBeenCalledTimes(total + 1);
    expect(await ctx.cliente.inventarioCatalogProducao.count()).toBe(valido ? 2 : 1);
    expect(await ctx.cliente.detalheCatalogProducao.count()).toBe(valido ? 1 : 0);
    expect(await ctx.cliente.integracaoConexaoModulo.findFirst({ where: { id: moduloId } })).toMatchObject({ estado: 'AUTORIZADO' });
    if (!valido) return;
    const salvo = await ctx.cliente.detalheCatalogProducao.findFirstOrThrow({});
    expect(salvo.recibos).toHaveLength(total);
    expect(salvo.envelope).toMatchObject({ categorias: expect.arrayContaining([
      expect.objectContaining({ categoria: expect.objectContaining({ index: 7 }) }),
    ]) });
    if (isolada) {
      expect(salvo.envelope).toMatchObject({ categorias: [{}, { divergencia: { products: divergentes } }] });
      expect((await lerInventarioSalvo(ctx, moduloId))?.dados.categorias[1]).toEqual(antes.categorias[1]);
    }
    expect(JSON.stringify(salvo.envelope)).not.toContain('campo-fora-do-contrato');
    expect(JSON.stringify(salvo.envelope)).toContain('pasta/prato.jpg');
    expect(await (await cenario()).ctx.cliente.detalheCatalogProducao.count()).toBe(0);
    await expect(ctx.cliente.detalheCatalogProducao.deleteMany({})).rejects.toThrow();
    expect((await lerInventarioSalvo(ctx, moduloId))?.dados.categorias[0].itens[0].id).toBe(item.id);
    const grade = await lerGradeCardapio(ctx);
    expect(grade.cobertura).toBe('itensEComplementos');
    if (isolada) expect(grade.linhas[1]).toMatchObject({
      pendente: true, nome: 'Item sem nome', ficha: null, financeiro: { preco: null },
    });
    expect(grade.linhas[0]).toMatchObject({ descricao: 'Descrição comercial', financeiro: { preco: 21.9, precoOriginal: 26.9 } });
    expect(await prepararVinculos({ ...ctx, podeEscrever: false }, undefined, grade)).toBeNull();
    const r = await prepararVinculos(ctx, undefined, grade);
    expect(r?.decisoes).toHaveLength(1);
    const linhaSelecionada = r!.decisoes[0];
    expect(linhaSelecionada.oferta).toBe(grade.linhas[0].chave);
    const base = { revisao: r!.revisao, chave: linhaSelecionada.chave, versao: 0 };
    const criar = { ...base, acao: 'CRIAR', porcaoMg: 120000, composicao: 'Massa sintética', equivalenciaConferida: true };
    const confirmar = (pedido: object) => salvarNaGrade(ctx, undefined, r!.vitrine, pedido);
    expect((await salvarNaGrade(ctx, 'loja-errada', r!.vitrine, criar)).ok).toBe(false);
    expect((await confirmar({ ...criar, porcaoMg: 0 })).ok).toBe(false);
    expect((await confirmar({ ...criar, nomeInterno: 'Outro nome' })).ok).toBe(false);
    if (isolada) {
      // Cópia que veio do lado autorizado do servidor, jamais do formulário.
      const fonte = { autorizacaoId, envelope: salvo.envelope, hostDeFotos: 'foto.example.invalid',
        foto: { bytes: JPG_LIMPO, url: 'https://foto.example.invalid/pasta/prato.jpg',
          sha256: createHash('sha256').update(JPG_LIMPO).digest('hex') } };
      const previa = await revisarOcorrencias(ctx, moduloId, fonte);
      const pedido = { ...criar, revisao: previa!.revisao };
      expect((await confirmar({ ...criar, foto: fonte.foto })).ok).toBe(false);
      expect((await registrarOcorrencia(ctx, moduloId, fonte, pedido)).ok).toBe(true);
      expect((await registrarOcorrencia(ctx, moduloId, fonte, pedido)).ok).toBe(true);
    } else {
      expect((await confirmar(criar)).ok).toBe(true);
      expect((await confirmar(criar)).ok).toBe(true);
    }
    expect(await ctx.cliente.fichaTecnica.count()).toBe(1);
    const ficha = await ctx.cliente.fichaTecnica.findFirstOrThrow({ include: { itens: true } });
    expect(ficha).toMatchObject({ nome: 'Prato exemplo', descricao: 'Descrição comercial', itens: [] });
    expect(await ctx.cliente.produtoVenda.count()).toBe(0);
    const recarregada = await lerGradeCardapio(ctx);
    expect(recarregada.linhas[0].ficha?.id).toBe(ficha.id);
    expect(recarregada.linhas[0].fotoComercialPendente).toBe(!isolada);
    if (isolada) expect(recarregada.linhas[0].miniaturaComercial).toMatch(/^data:image\/webp;base64,/);
    const leitura = await lerGradeCardapio({ ...ctx, podeEscrever: false });
    expect(leitura.linhas[0].ficha?.id).toBe(ficha.id);
    expect(await prepararVinculos({ ...ctx, podeEscrever: false }, undefined, leitura)).toBeNull();
    const proxima = await prepararVinculos(ctx, undefined, recarregada);
    expect(recarregada.linhas[0].ficha?.id).toBe(ficha.id);
    expect(proxima?.decisoes[0]).toMatchObject({ versao: 1, incompleta: true });
    expect((await confirmar({ ...base, versao: 1, acao: 'REMOVER', motivo: 'Revisão de exemplo' })).ok).toBe(true);
    const desvinculada = await lerGradeCardapio(ctx);
    const revisao = await prepararVinculos(ctx, undefined, desvinculada);
    expect(desvinculada.linhas[0].ficha).toBeNull();
    expect((await confirmar({ ...criar, versao: 2 })).ok).toBe(false);
    expect((await confirmar({ ...criar, acao: 'VINCULAR', versao: 2, fichaId: ficha.id,
      fichaRevisao: revisao!.candidatas[0].fichaRevisao })).ok).toBe(true);
    expect(await ctx.cliente.ocorrenciaCatalogFicha.count()).toBe(3);
    const depois = (await lerGradeCardapio(ctx)).linhas[0];
    expect(depois.fotoComercialPendente).toBe(!isolada);
    expect(depois.miniaturaComercial).toBe(recarregada.linhas[0].miniaturaComercial);
    if (isolada) {
      const eventos = await ctx.cliente.ocorrenciaCatalogFicha.findMany({ orderBy: { versao: 'asc' }, select: { fotoHash: true } });
      const sha = createHash('sha256').update(JPG_LIMPO).digest('hex');
      expect(eventos.map(e => e.fotoHash)).toEqual([sha, null, sha]);
      expect(ficha.fotoArquivo).toBeNull();
      expect(JSON.stringify(depois)).not.toContain(Buffer.from(JPG_LIMPO).toString('base64'));
    }
    expect(await ctx.cliente.fichaTecnica.count()).toBe(1);
    await ctx.cliente.produtoVenda.create({ data: { parceiroId: alvo.parceiroId, nome: 'Produto de teste', fichaId: ficha.id } });
    const central = async () => {
      const t = await carregarRevisao(ctx, moduloId);
      const resultado = await confirmarVinculo(ctx, moduloId, { revisao: t!.revisao, versao: 0,
        chave: '0-0', confirmado: true, produto: 0 });
      return { estado: t!.estados['0-0'], ...resultado };
    };
    expect(await central()).toMatchObject({ estado: { geridoNaOferta: true }, ok: false });
    expect(await ctx.cliente.vinculoInventarioCatalog.count()).toBe(0);
    expect((await confirmar({ ...base, versao: 3, acao: 'REMOVER', motivo: 'Devolver à Central' })).ok).toBe(true);
    expect((await central()).ok).toBe(true);
    expect((await confirmar({ ...criar, versao: 4, nomeInterno: 'Outra ficha', motivo: 'Teste de duplicação' })).ok).toBe(false);
    expect(await ctx.cliente.fichaTecnica.count()).toBe(1);
    expect(await ctx.cliente.ocorrenciaCatalogFicha.count()).toBe(4);
    expect(await ctx.cliente.vinculoInventarioCatalog.count()).toBe(1);
    expect(transporte).toHaveBeenCalledTimes(total + 1);
  }, 30_000);

  it('quatro vínculos resistem à ordem da V2 e identidade alterada não substitui o snapshot', async () => {
    const { ctx, origem, moduloId, autorizacaoId, consumir } = await cenario();
    const { cliente, parceiro: { id: parceiroId } } = ctx;
    const status = 'AVAILABLE' as const;
    const c = { id: 'pratos', nome: 'Lanches', status };
    const itens = Array.from({ length: 4 }, (_, n) => ({ id: randomUUID(), produtoId: randomUUID(),
      itemContextoId: randomUUID(), nome: 'Item ' + n, nomeProduto: 'Produto ' + n, codigoExterno: null, status }));
    const anterior = { catalogoId: 'cardapio', grupoId: null, categorias: [{ ...c, itens }] };
    await consumir();
    expect(await gravarInventario(origem, autorizacaoId, anterior, db)).toBe(true);
    const ficha = await cliente.fichaTecnica.create({ data: {
      parceiroId, nome: 'Ficha em uso', tipo: 'PRATO', rendimentoMilesimos: 1000, unidadeRendimento: 'UN',
    } });
    await cliente.produtoVenda.create({ data: { parceiroId, nome: 'Produto', fichaId: ficha.id } });
    for (const i of itens.keys()) {
      const tela = await carregarRevisao(ctx, moduloId);
      expect((await confirmarVinculo(ctx, moduloId, { revisao: tela!.revisao, produto: 0,
        versao: 0, confirmado: true, chave: '0-' + i })).ok).toBe(true);
    }
    const antes = await cliente.vinculoInventarioCatalog.findMany({ orderBy: { itemId: 'asc' } });
    expect(antes).toHaveLength(4);
    for (const mudou of [false, true]) {
      const id = randomUUID();
      const pedido = { autorizacaoId: id, operacao: 'IMPORTAR_INVENTARIO', origem };
      await cliente.autorizacaoLeituraCatalog.create({ data: {
        id, parceiroId, moduloId, autorId: 'operador', origemSha256: identificarLeituraCatalog(pedido),
        expiraEm: new Date(Date.now() + 60_000),
      } });
      const ofertas = itens.slice().reverse().map((i, n) => ({
        item: { id: i.id, name: mudou && !n ? 'Nome alterado' : i.nome, categoryId: c.id, type: 'DEFAULT',
          productId: i.produtoId, status, price: { value: n + 10 },
          contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: i.itemContextoId }] },
        products: [{ id: i.produtoId, name: i.nomeProduto }], options: [], optionGroups: [],
      }));
      const transporte = vi.fn(async (p: PedidoHttp) => {
        const valor = p.metodo === 'POST' ? { accessToken: 'exemplo', expiresIn: 3600 }
          : p.url.endsWith('/catalogs') ? [{ catalogId: 'cardapio', context: ['DEFAULT'], status, modifiedAt: 1 }]
          : p.url.includes('/categories?') ? [{ id: c.id, name: c.nome, status, itemsCount: 4 }]
          : p.url.endsWith('/items') ? { categoryId: c.id, items: ofertas.map(o => o.item), products: ofertas.flatMap(o => o.products) }
          : ofertas.find(o => p.url.endsWith('/items/' + o.item.id + '/flat'));
        return { status: 200, cabecalhos: {}, corpo: JSON.stringify(valor) };
      });
      const env = { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', DATABASE_URL: url,
        INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64), IFOOD_CATALOG_CLIENT_SECRET: 'teste-local' };
      const r = await executarComandoCatalogProducao(['--parceiro', parceiroId, '--autorizacao', id],
        { env, transporte, importarInventario: true, detalhado: true });
      expect(r.codigo, JSON.stringify(r.recibo)).toBe(mudou ? 1 : 0);
      if (mudou) expect(r.recibo).toMatchObject({ motivo: 'gravacao', consultas: 7, etapa: 'gravacao',
        recibos: expect.arrayContaining([expect.objectContaining({ http: 200 })]) });
      expect(await cliente.detalheCatalogProducao.count()).toBe(1);
      expect(await cliente.inventarioCatalogProducao.count()).toBe(2);
      expect(await cliente.vinculoInventarioCatalog.findMany({ orderBy: { itemId: 'asc' } })).toEqual(antes);
      const atual = await carregarRevisao(ctx, moduloId);
      expect(Object.values(atual!.estados).filter(e => e.vinculado !== null)).toHaveLength(4);
    }
  }, 60_000);

  async function cardapio() {
    const { ctx, moduloId, alvo, origem, consumir, autorizacaoId } = await cenario();
    const { cliente, parceiro: { id: parceiroId } } = ctx;
    const categoria = dados.categorias[0];
    const base = { ...categoria.itens[0], status: 'AVAILABLE' as const, nome: null, codigoExterno: 'repetido' };
    const captura: Inventario = { ...dados, grupoId: null, categorias: [
      { ...categoria, itens: [base, { ...base, id: randomUUID(), pendencia: 'CONTEXTO_AMBIGUO' }] },
      { ...categoria, id: randomUUID(), nome: 'Outra categoria', itens: [
        { ...base, id: randomUUID(), codigoExterno: null },
        { ...base, id: randomUUID(), produtoId: null, nomeProduto: null, pendencia: 'PRODUTO_DIVERGENTE' },
        { ...base, id: randomUUID(), produtoId: null, nomeProduto: null },
      ] },
    ] };
    await consumir();
    expect(await gravarInventario(origem, autorizacaoId, captura, db)).toBe(true);
    async function prato(nome: string, marcaId: string | null, tipo: 'PRATO' | 'PRE_PREPARO' = 'PRATO') {
      const ficha = await cliente.fichaTecnica.create({ data: {
        parceiroId, nome: 'Ficha ' + nome, tipo, rendimentoMilesimos: 1000, unidadeRendimento: 'UN',
      } });
      return cliente.produtoVenda.create({ data: { parceiroId, nome, fichaId: ficha.id, marcaId } });
    }
    const a = await prato('A', null);
    const b = await prato('B', alvo.marcaId);
    const consultar = async () => {
      const tela = await carregarRevisao(ctx, moduloId);
      if (!tela) throw new Error('Revisão de teste indisponível.');
      return tela;
    };
    const { revisao } = await consultar();
    const pedido = { revisao, produto: 0, versao: 0, confirmado: true as const, chave: '0-0' };
    const confirmar = (mudancas: Record<string, unknown> = {}) => confirmarVinculo(ctx, moduloId, { ...pedido, ...mudancas });
    const importar = async (novos: Inventario) => {
      const id = randomUUID();
      const entrada = { autorizacaoId: id, operacao: 'IMPORTAR_INVENTARIO', origem };
      await cliente.autorizacaoLeituraCatalog.create({ data: {
        id, parceiroId, moduloId, autorId: 'operador', origemSha256: identificarLeituraCatalog(entrada),
        expiraEm: new Date(Date.now() + 60_000),
      } });
      expect(await consumirLeituraCatalog(entrada, db)).not.toBeNull();
      expect(await gravarInventario(origem, id, novos, db)).toBe(true);
    };
    return { ctx, cliente, parceiroId, moduloId, pedido, captura, a, b, consultar, confirmar, importar, prato };
  }

  it('confirma por oferta, sem depender de SKU ou contexto, troca e remove sem apagar o histórico', async () => {
    const { cliente, a, b, confirmar, consultar, pedido } = await cardapio();
    expect((await Promise.all([confirmar(), confirmar()])).every(r => r.ok)).toBe(true);
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(1);
    const tela = await consultar();
    expect(tela.revisao).toBe(pedido.revisao);
    expect(tela.estados['0-0']).toMatchObject({ vinculado: 0, versao: 1, desatualizado: false });
    expect(tela.estados['1-0']).toMatchObject({ vinculado: null, versao: 0, historico: [] });
    expect((await confirmar({ chave: '1-0' })).ok).toBe(true);
    expect((await confirmar({ produto: 1 })).ok).toBe(false);
    expect((await confirmar({ versao: 1, produto: 1 })).ok).toBe(true);
    expect((await confirmar({ versao: 2, produto: null })).ok).toBe(true);
    expect((await confirmar({ versao: 2, produto: null })).ok).toBe(true);
    expect((await confirmar()).ok).toBe(false);
    const final = await consultar();
    expect(final.estados['0-0']).toMatchObject({ vinculado: null, desatualizado: false, versao: 3,
      historico: [{ produto: null, ficha: null }, { produto: b.nome, ficha: 'Ficha B' }, { produto: a.nome, autor: 'Operador sintético' }] });
    expect(final.estados['1-0'].vinculado).toBe(0);
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(4);
    await expect(cliente.vinculoInventarioCatalog.deleteMany({})).rejects.toThrow();
    await expect(cliente.vinculoInventarioCatalog.updateMany({ data: { autorNome: 'Alterado' } })).rejects.toThrow();
    expect(await cliente.ofertaCatalogFicha.count()).toBe(0);
  });

  it('a grade do parceiro só mostra a ficha vigente por oferta e não atribui CMV sem preço ou custo', async () => {
    const { ctx, a, b, confirmar, captura, importar, cliente } = await cardapio();
    const rede: ContextoDoParceiro = {
      ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE', permissoes: new Set(['integracao.ver', 'fichas.ver', 'precos.ver']) },
    };
    const vitrine = (await lerGradeCardapio(rede)).vitrines[0].chave;
    async function fichasNaGrade() {
      const { linhas } = await lerGradeCardapio(rede, vitrine);
      expect(linhas).toHaveLength(5);
      for (const linha of linhas) expect(linha.financeiro).toMatchObject({ preco: null, cmv: null });
      return linhas.flatMap(linha => linha.ficha === null ? [] : [linha.ficha]);
    }
    expect(await fichasNaGrade()).toEqual([]);
    // Mesmo produto externo em várias ofertas. Uma confirmação não vincula as demais.
    expect((await confirmar()).ok).toBe(true);
    const fichaA = { id: a.fichaId, nome: 'Ficha A', foto: null };
    const fichaB = { id: b.fichaId, nome: 'Ficha B', foto: null };
    expect(await fichasNaGrade()).toEqual([fichaA]);
    expect((await confirmar({ chave: '1-0', produto: 1 })).ok).toBe(true);
    expect(await fichasNaGrade()).toHaveLength(2);
    expect((await confirmar({ versao: 1, produto: null })).ok).toBe(true);
    expect(await fichasNaGrade()).toEqual([fichaB]);
    const alterada = structuredClone(captura);
    alterada.categorias[1].itens[0].produtoId = randomUUID();
    await importar(alterada);
    expect(await fichasNaGrade()).toEqual([]);
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(3);
  });

  it('mostra o CMV da ficha iFood só para quem vê preços, sem inventar preço da captura V1', async () => {
    const { ctx, cliente, parceiroId, a, confirmar } = await cardapio();
    expect((await confirmar()).ok).toBe(true);
    const insumo = await cadastrarInsumoDeTeste(cliente, {
      nome: 'Ingrediente sintético da grade', tipo: 'INGREDIENTE', unidade: 'KG', conteudo: '1', escala: 'base', preco: '4,20',
    });
    if (!insumo.ok) throw new Error('Insumo sintético da grade recusado.');
    await cliente.fichaItem.create({ data: {
      parceiroId, fichaId: a.fichaId, insumoId: insumo.id, quantidadeMilesimos: 1000,
    } });
    await cliente.produtoCanal.create({ data: {
      parceiroId, produtoId: a.id, canal: 'IFOOD', ativo: true, precoManualCentavos: 1200,
    } });

    const rede: ContextoDoParceiro = {
      ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE', permissoes: new Set(['integracao.ver', 'fichas.ver', 'precos.ver']) },
    };
    const vitrine = (await lerGradeCardapio(rede)).vitrines[0].chave;
    const grade = await lerGradeCardapio(rede, vitrine);
    const oferta = grade.linhas.find(l => l.ficha?.id === a.fichaId);
    // Uma porção custa R$ 4,20 para o preço manual de R$ 12,00 no canal iFood.
    expect(oferta?.financeiro).toMatchObject({ cmv: '35,0%', preco: null });
    const operador: ContextoDoParceiro = {
      ...rede, alcance: { ...rede.alcance, permissoes: new Set(['integracao.ver', 'fichas.ver']) },
    };
    const restrita = await lerGradeCardapio(operador, vitrine);
    expect(restrita.linhas.find(l => l.ficha?.id === a.fichaId)?.financeiro).toBeNull();
    expect(JSON.stringify(restrita)).not.toContain('35,0%');

    // A mesma ficha passou a ter dois produtos gerais com preços diferentes.
    const segundo = await cliente.produtoVenda.create({ data: {
      parceiroId, fichaId: a.fichaId, marcaId: null, nome: 'Segundo produto sintético da ficha A',
    } });
    await cliente.produtoCanal.create({ data: {
      parceiroId, produtoId: segundo.id, canal: 'IFOOD', ativo: true, precoManualCentavos: 2100,
    } });
    const ambigua = await lerGradeCardapio(rede, vitrine);
    expect(ambigua.linhas.find(l => l.ficha?.id === a.fichaId)?.financeiro).toMatchObject({ cmv: null, preco: null });
  });

  it('recusa escolha adulterada, oferta bloqueada, outro operador, parceiro, nível ou acesso sem escrita', async () => {
    const { ctx, cliente, moduloId, confirmar, pedido, captura } = await cardapio();
    for (const alteracao of [{ confirmado: false }, { confirmado: undefined }, { produto: -1 }, { produto: 2 }, { produto: null },
      { produto: '0' }, { produtoId: randomUUID() }, { versao: 1 }, { revisao: '0'.repeat(64) },
      ...['00-0', '0-1', '1-1', '1-2', '0-9', '2-0'].map(chave => ({ chave }))]) {
      expect((await confirmar(alteracao)).ok).toBe(false);
    }
    const outro = await cenario();
    for (const negado of [outro.ctx, { ...ctx, cliente: outro.ctx.cliente }, { ...ctx, podeEscrever: false },
      { ...ctx, sessao: { ...ctx.sessao, userId: 'outro' } }, { ...ctx, bloqueio: 'Pausado' },
      { ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE' as const } }]) {
      expect((await confirmarVinculo(negado, moduloId, pedido)).ok).toBe(false);
    }
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(0);
    expect((await confirmar()).ok).toBe(true);
    expect(await outro.ctx.cliente.vinculoInventarioCatalog.count()).toBe(0);
    const evento = await cliente.vinculoInventarioCatalog.findFirstOrThrow({});
    for (const itemId of [captura.categorias[0].itens[1].id, captura.categorias[1].itens[1].id, randomUUID()]) {
      await expect(cliente.vinculoInventarioCatalog.create({ data: { ...evento, itemId } })).rejects.toThrow();
    }
    await expect(cliente.vinculoInventarioCatalog.create({ data: { ...evento, versao: 3 } })).rejects.toThrow();
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(1);
  });

  it('revalida os pratos elegíveis, isola a marca e rejeita uma tela antiga mesmo com índice válido', async () => {
    const { cliente, parceiroId, a, b, consultar, confirmar, prato } = await cardapio();
    const marca = await cliente.marca.create({ data: { parceiroId, nome: 'Outra marca' } });
    const terceiro = await prato('C', marca.id);
    await prato('D', null, 'PRE_PREPARO');
    expect((await consultar()).produtos.map(p => p.nome)).toEqual(['A', 'B']);
    expect((await confirmar()).ok).toBe(true);
    const evento = await cliente.vinculoInventarioCatalog.findFirstOrThrow({});
    await expect(cliente.vinculoInventarioCatalog.create({ data: { ...evento, versao: 2, produtoId: terceiro.id,
      produtoNome: terceiro.nome, fichaId: terceiro.fichaId, fichaNome: 'Ficha C' } })).rejects.toThrow();
    await cliente.produtoCanal.create({ data: { parceiroId, produtoId: a.id, canal: 'IFOOD', ativo: false } });
    expect((await confirmar({ chave: '1-0' })).ok).toBe(false);
    const atual = await consultar();
    expect(atual.produtos.map(p => p.nome)).toEqual(['B']);
    expect(atual.estados['0-0']).toMatchObject({ vinculado: null, desatualizado: true });
    expect((await confirmar({ versao: 1, revisao: atual.revisao })).ok).toBe(true);
    await cliente.fichaTecnica.update({ where: { id: b.fichaId }, data: { ativa: false } });
    expect((await consultar()).produtos).toEqual([]);
    expect((await consultar()).estados['0-0'].desatualizado).toBe(true);
  });

  it('a ação usa a sessão, revalida só após sucesso e recusa remoção atribuída a uma captura sem a oferta', async () => {
    const { cliente, ctx, pedido, moduloId, consultar, importar, captura } = await cardapio();
    const { slug } = ctx.parceiro;
    teste.sessao.mockResolvedValueOnce({ ...ctx, podeEscrever: false }).mockResolvedValueOnce(ctx);
    expect((await salvarVinculo(slug, moduloId, pedido)).ok).toBe(false);
    expect(teste.revalidar).not.toHaveBeenCalled();
    expect((await salvarVinculo(slug, moduloId, pedido)).ok).toBe(true);
    expect(teste.sessao).toHaveBeenCalledWith(slug);
    expect(teste.revalidar).toHaveBeenCalledWith(`/rodolfo/integracoes/${slug}/catalogo`);
    const evento = await cliente.vinculoInventarioCatalog.findFirstOrThrow({});
    await importar({ ...captura, categorias: captura.categorias.slice(1) });
    const { salvo, estados } = await consultar();
    expect(estados['0-0'].vinculado).toBeNull();
    await expect(cliente.vinculoInventarioCatalog.create({ data: { ...evento, versao: 2,
      autorizacaoId: salvo.autorizacaoId, produtoId: null, produtoNome: null, fichaId: null, fichaNome: null,
    } })).rejects.toThrow();
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(1);
  });

  it('reverte o evento se outra sessão mudar a ficha após a seleção e antes da trava', async () => {
    const { ctx, cliente, a, moduloId, pedido } = await cardapio();
    // A segunda conexão grava exatamente entre a conferência e o INSERT,
    // sem temporizadores. Toda a persistência é feita pelos delegates reais.
    const concorrente: ContextoDoParceiro = { ...ctx, cliente: { ...cliente,
      transacao: (fn, opcoes) => cliente.transacao(tx => fn({
        ...tx, vinculoInventarioCatalog: new Proxy({ ...tx.vinculoInventarioCatalog }, {
          get(alvo, propriedade) {
            if (propriedade !== 'create') return Reflect.get(alvo, propriedade);
            return async (args: Parameters<typeof alvo.create>[0]) => {
              await cliente.fichaTecnica.update({ where: { id: a.fichaId }, data: { modoPreparo: 'Preparo alterado' } });
              return tx.vinculoInventarioCatalog.create(args);
            };
          },
        }),
      }), opcoes),
    } };
    expect((await confirmarVinculo(concorrente, moduloId, pedido)).ok).toBe(false);
    expect(await cliente.fichaTecnica.findFirst({ where: { id: a.fichaId } })).toMatchObject({ modoPreparo: 'Preparo alterado' });
    expect(await cliente.vinculoInventarioCatalog.count()).toBe(0);
  });

  it('serializa escolhas concorrentes e acompanha a identidade da oferta em nova leitura, nunca sua posição', async () => {
    const { cliente, confirmar, consultar, importar, captura } = await cardapio();
    const resultados = await Promise.all([confirmar(), confirmar({ produto: 1 })]);
    expect(resultados.filter(r => r.ok)).toHaveLength(1);
    const evento = await cliente.vinculoInventarioCatalog.findFirstOrThrow({});
    const indice = (await consultar()).estados['0-0'].vinculado;
    const novos = structuredClone(captura);
    novos.categorias.reverse();
    await importar(novos);
    const depois = await consultar();
    expect(depois.estados['0-0'].vinculado).toBeNull();
    expect(depois.estados['1-0'].vinculado).toBe(indice);
    expect((await confirmar()).ok).toBe(false);
    await expect(cliente.vinculoInventarioCatalog.create({ data: { ...evento, versao: 2 } })).rejects.toThrow();
    const item = novos.categorias[1].itens[0];
    item.produtoId = randomUUID();
    await importar(novos);
    const mudanca = await consultar();
    expect(mudanca.estados['1-0']).toMatchObject({ vinculado: null, desatualizado: true, versao: 1 });
    expect((await confirmar({ chave: '1-0', versao: 1, revisao: mudanca.revisao })).ok).toBe(true);
    item.pendencia = 'CONTEXTO_AMBIGUO';
    await importar(novos);
    const conflito = await consultar();
    expect(conflito.estados['1-0']).toMatchObject({ vinculado: null, desatualizado: true, versao: 2 });
    const atual = { chave: '1-0', versao: 2, revisao: conflito.revisao };
    expect((await confirmar(atual)).ok).toBe(false);
    expect((await confirmar({ ...atual, produto: null })).ok).toBe(true);
  });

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
