import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { PAPEL_DE_TENANT } from '@/lib/erp/tenant';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { gravarInventario, lerInventarioSalvo, temInventarioSalvo } from '@/lib/integracoes/core/inventario-salvo';
import { lerItensPausados } from '@/lib/integracoes/core/itens-pausados';
import { consumirLeituraCatalog, identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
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

const ativo = {
  id: randomUUID(), nome: 'Oferta ativa', produtoId: randomUUID(), nomeProduto: 'Produto ativo',
  codigoExterno: 'ATIVO-01', itemContextoId: null, status: 'AVAILABLE' as const,
};
const dados: Inventario = {
  catalogoId: randomUUID(), grupoId: randomUUID(), categorias: [
    { id: randomUUID(), nome: 'Pratos', status: 'AVAILABLE', itens: [
      ativo,
      { id: randomUUID(), nome: 'Prato do dia', produtoId: randomUUID(), nomeProduto: 'Produto interno',
        codigoExterno: 'PR-01', itemContextoId: randomUUID(), status: 'UNAVAILABLE' },
    ] },
    { id: randomUUID(), nome: 'Bebidas', status: 'UNAVAILABLE', itens: [
      { id: randomUUID(), nome: null, produtoId: randomUUID(), nomeProduto: 'Suco',
        codigoExterno: 'SU-02', itemContextoId: null, status: 'AVAILABLE' },
      { id: randomUUID(), nome: 'Água', produtoId: randomUUID(), nomeProduto: 'Água mineral',
        codigoExterno: null, itemContextoId: null, status: 'UNAVAILABLE', pendencia: 'CONTEXTO_AMBIGUO' },
    ] },
  ],
};
const semCaptura = { observadoEm: null, resumo: null };
const semAcesso = { ...semCaptura, opcoes: [], selecionada: null };

describe.skipIf(!url)('Itens pausados do parceiro no PostgreSQL descartável', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Exige banco de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    teste.db = db;
    perfil = await perfilDoBanco(db);
  });
  beforeEach(async () => { app = await criarAppCatalog(db); });
  afterEach(async () => {
    if (db) await limparCenarioCatalog(db, perfil, parceiros.splice(0), app?.id);
  }, 60_000);
  afterAll(async () => { await db?.$disconnect(); });

  async function cenario() {
    const loja = await criarLojaCatalog(db, parceiros);
    const { cliente, parceiroId, lojaId } = loja;
    const { alvo, modulo } = await criarVinculoCatalog(loja, app, { nomeMarca: 'Marca sintética' });
    const parceiro = await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } });
    const ctx: ContextoDoParceiro = {
      sessao: { userId: 'operador', autorNome: 'Operador sintético' },
      alcance: { nivel: 'LOJA', lojas: [lojaId], permissoes: new Set(['integracao.ver', 'fichas.ver']) },
      parceiro, cliente, podeEscrever: true, bloqueio: null,
    };
    async function importar(inventario = dados, destino = { alvo, modulo }) {
      const origem = await buscarOrigemCatalogProducao(destino.alvo, db);
      if (!origem) throw new Error('Origem sintética inválida.');
      const autorizacaoId = randomUUID();
      const pedido = { autorizacaoId, operacao: 'IMPORTAR_INVENTARIO', origem };
      await cliente.autorizacaoLeituraCatalog.create({ data: {
        id: autorizacaoId, parceiroId, moduloId: destino.modulo.id, autorId: ctx.sessao.userId,
        origemSha256: identificarLeituraCatalog(pedido), expiraEm: new Date(Date.now() + 60_000),
      } });
      expect(await consumirLeituraCatalog(pedido, db)).not.toBeNull();
      expect(await gravarInventario(origem, autorizacaoId, inventario, db)).toBe(true);
      return cliente.inventarioCatalogProducao.findFirstOrThrow({ where: { autorizacaoId } });
    }
    return { ctx, loja, modulo, alvo, importar };
  }

  describe('Grade do cardápio · captura V1 sintética', () => {
    const negada = { vitrines: [], selecionada: null, linhas: [], cobertura: null };

    it('inclui ativos e pausados sem expor origem, preço ou CMV ao perfil operacional', async () => {
      const { ctx, alvo, modulo, importar } = await cenario();
      const captura = await importar();
      const { vitrines } = await lerGradeCardapio(ctx);
      expect(vitrines).toHaveLength(1);
      const grade = await lerGradeCardapio(ctx, vitrines[0].chave);
      expect(grade.selecionada).toBe(vitrines[0].chave);
      expect(grade.cobertura).toBe('itens');
      expect(grade.linhas.map(l => l.nome).sort()).toEqual(['Oferta ativa', 'Prato do dia', 'Suco', 'Água'].sort());
      expect(grade.linhas.find(l => l.nome === 'Suco')).toMatchObject({
        contexto: 'Contexto não confirmado', pausas: ['categoria'], pendente: true,
      });
      expect(grade.linhas.find(l => l.nome === 'Água')).toMatchObject({
        contexto: 'Contexto ambíguo', pausas: ['categoria', 'item'], pendente: true,
      });
      expect(new Set(grade.linhas.map(l => l.chave)).size).toBe(4);
      for (const linha of grade.linhas) expect(linha.financeiro).toBeNull();
      const texto = JSON.stringify(grade);
      expect(texto).not.toMatch(/"(preco|original|cmv|custo|margem|farol|captura|origem|autorizacaoId|merchantId|moduloId)"\s*:/i);
      for (const id of [...Object.values(alvo), modulo.id, captura.autorizacaoId, dados.catalogoId, dados.grupoId,
        ...dados.categorias.flatMap(c => [c.id, ...c.itens.flatMap(i => [i.id, i.produtoId, i.itemContextoId])])]) {
        if (id) expect(texto).not.toContain(id);
      }
      const comPrecos: ContextoDoParceiro = {
        ...ctx, alcance: { ...ctx.alcance, permissoes: new Set(['integracao.ver', 'fichas.ver', 'precos.ver']) },
      };
      const permitida = await lerGradeCardapio(comPrecos, vitrines[0].chave);
      expect(permitida.cobertura).toBe('itens');
      expect(permitida.linhas).toHaveLength(4);
      for (const linha of permitida.linhas) {
        expect(linha.financeiro).toMatchObject({ preco: null, cmv: null });
      }
      expect(await ctx.cliente.inventarioCatalogProducao.findMany()).toEqual([captura]);
      expect(await ctx.cliente.autorizacaoLeituraCatalog.count()).toBe(1);
      expect(await ctx.cliente.integracaoExecucao.count()).toBe(0);
    });

    it('separa duas vitrines homônimas da mesma loja, mesmo com o mesmo ID de item, e exclui outra loja', async () => {
      const { ctx, loja, importar } = await cenario();
      await importar();
      const principal = (await lerGradeCardapio(ctx)).vitrines[0].chave;
      const outra = await loja.cliente.loja.create({ data: { parceiroId: loja.parceiroId, nome: 'Outra', slug: randomUUID() } });
      await criarVinculoCatalog({ ...loja, lojaId: outra.id }, app);
      const rede: ContextoDoParceiro = { ...ctx, alcance: { ...ctx.alcance, nivel: 'REDE', lojas: 'todas' } };
      expect(await lerGradeCardapio(rede, undefined, null)).toMatchObject(negada);
      expect((await lerGradeCardapio(rede, undefined, outra.id)).vitrines).toHaveLength(1);
      expect(await lerGradeCardapio(rede, principal, outra.id)).toMatchObject({ selecionada: null, linhas: [] });
      const segunda = await criarVinculoCatalog(loja, app, { nomeMarca: 'Segunda marca' });
      await importar({ ...dados, categorias: [{ ...dados.categorias[0], itens: [{ ...ativo, nome: 'Só da segunda' }] }] }, segunda);
      const grade = await lerGradeCardapio(ctx);
      expect(grade.vitrines).toHaveLength(2);
      expect(grade).toMatchObject({ selecionada: null, linhas: [] });
      const chave = grade.vitrines.find(v => v.chave !== principal)!.chave;
      const primeira = await lerGradeCardapio(ctx, principal);
      const outraGrade = await lerGradeCardapio(ctx, chave);
      expect(primeira.linhas).toHaveLength(4);
      expect(primeira.linhas.map(l => l.nome)).not.toContain('Só da segunda');
      expect(outraGrade).toMatchObject({ selecionada: chave, linhas: [{ nome: 'Só da segunda' }] });
      expect(primeira.linhas.map(l => l.chave)).not.toContain(outraGrade.linhas[0].chave);
      const foraDaLoja = { ...ctx, alcance: { ...ctx.alcance, lojas: [outra.id] } };
      expect(await lerGradeCardapio(foraDaLoja, principal)).toMatchObject({ selecionada: null, linhas: [] });
    });

    it('recusa vitrine de outro parceiro, ID interno, filtro inválido ou cliente trocado sem escolher outra fonte', async () => {
      const a = await cenario(), b = await cenario();
      await a.importar();
      await b.importar();
      const { vitrines } = await lerGradeCardapio(a.ctx);
      const externa = (await lerGradeCardapio(b.ctx)).vitrines[0].chave;
      expect(externa).not.toBe(vitrines[0].chave);
      for (const filtro of [externa, a.modulo.id, '', 'fonte-inválida']) {
        expect(await lerGradeCardapio(a.ctx, filtro)).toMatchObject({ vitrines, selecionada: null, linhas: [] });
      }
      expect(await lerGradeCardapio({ ...a.ctx, cliente: b.ctx.cliente }, externa)).toMatchObject(negada);
    });

    it('revalida permissões, ambiente, liberação e revisão da origem antes de mostrar itens', async () => {
      const { ctx, alvo, importar } = await cenario();
      await importar();
      const chave = (await lerGradeCardapio(ctx)).vitrines[0].chave;
      for (const unica of ['integracao.ver', 'fichas.ver'] as const) {
        const alcance = { ...ctx.alcance, permissoes: new Set([unica]) };
        expect(await lerGradeCardapio({ ...ctx, alcance }, chave)).toMatchObject(negada);
      }
      const parceiro = { ...ctx.parceiro, homologacaoDeIntegracao: true };
      expect(await lerGradeCardapio({ ...ctx, parceiro }, chave)).toMatchObject(negada);
      await ctx.cliente.integracaoConexao.update({ where: { id: alvo.conexaoId }, data: { nomeExterno: 'Revisada' } });
      expect((await lerGradeCardapio(ctx, chave)).linhas).toEqual([]);
      await importar();
      const atual = (await lerGradeCardapio(ctx)).vitrines[0].chave;
      expect((await lerGradeCardapio(ctx, atual)).linhas).toHaveLength(4);
      expect(await mudarLiberacao(ctx.cliente, 'integracao', false, 'QA sintético')).toMatchObject({ ok: true });
      expect(await lerGradeCardapio(ctx, atual)).toMatchObject(negada);
    });
  });

  it('projeta pausas do item, da categoria e de ambos uma vez, sem expor a captura nem enfileirar ações', async () => {
    const { ctx, alvo, modulo, importar } = await cenario();
    const { cliente } = ctx;
    const captura = await importar();
    const resultado = await lerItensPausados(ctx, {});
    expect(resultado).toEqual({
      opcoes: [{ loja: 'Unidade sintética', vitrine: 'Vitrine sintética', fonte: expect.any(String) }],
      selecionada: resultado.opcoes[0]?.fonte, observadoEm: captura.observadoEm,
      resumo: {
        totalItens: 4, categorias: [
          { nome: 'Pratos', pausada: false, total: 2 }, { nome: 'Bebidas', pausada: true, total: 2 },
        ],
        itens: [
          { categoria: 0, nome: 'Prato do dia', codigo: 'PR-01', itemPausado: true, contexto: 'padrao', pendente: false },
          { categoria: 1, nome: 'Suco', codigo: 'SU-02', itemPausado: false, contexto: 'nao-confirmado', pendente: false },
          { categoria: 1, nome: 'Água', codigo: null, itemPausado: true, contexto: 'ambiguo', pendente: true },
        ],
      },
    });
    const texto = JSON.stringify(resultado);
    for (const id of [...Object.values(alvo), modulo.id, captura.autorizacaoId, dados.catalogoId, dados.grupoId,
      ...dados.categorias.flatMap(c => [c.id, ...c.itens.flatMap(i => [i.id, i.produtoId, i.itemContextoId])])]) {
      if (id) expect(texto).not.toContain(id);
    }
    expect(await lerInventarioSalvo(ctx, modulo.id)).toBeNull();
    expect(await temInventarioSalvo(ctx, modulo.id)).toBe(false);
    const n1 = { ...ctx, alcance: ALCANCE_FLOWFOODS };
    expect(await temInventarioSalvo(n1, modulo.id)).toBe(true);
    expect(await lerItensPausados(n1, {})).toEqual(semAcesso);
    expect(await cliente.inventarioCatalogProducao.findMany()).toEqual([captura]);
    expect(await cliente.autorizacaoLeituraCatalog.count()).toBe(1);
    expect(await cliente.integracaoExecucao.count()).toBe(0);
    expect(await cliente.releituraCatalogTest.count()).toBe(0);
    expect(await cliente.gestaoCatalogTest.count()).toBe(0);
  });

  it('distingue ausência de captura de uma vitrine observada sem pausas', async () => {
    const { ctx, importar } = await cenario();
    const antes = await lerItensPausados(ctx, {});
    expect(antes).toMatchObject({ ...semCaptura, selecionada: expect.any(String) });
    const captura = await importar({ ...dados, categorias: [{ ...dados.categorias[0], itens: [ativo] }] });
    expect(await lerItensPausados(ctx, { fonte: antes.selecionada })).toMatchObject({
      observadoEm: captura.observadoEm, resumo: { totalItens: 1, itens: [] },
    });
  });

  it('não aceita fonte de outro parceiro, valor malformado nem troca do cliente de banco', async () => {
    const a = await cenario(), b = await cenario();
    await a.importar();
    await b.importar();
    const origem = await lerItensPausados(a.ctx, {});
    const outra = await lerItensPausados(b.ctx, {});
    expect(outra.selecionada).toEqual(expect.any(String));
    expect(outra.selecionada).not.toBe(origem.selecionada);
    for (const fonte of [outra.selecionada, '', [origem.selecionada], a.modulo.id]) {
      expect(await lerItensPausados(a.ctx, { fonte })).toEqual({ ...semAcesso, opcoes: origem.opcoes });
    }
    expect(await lerItensPausados({ ...a.ctx, cliente: b.ctx.cliente }, {})).toEqual(semAcesso);
  });

  it('exige as duas permissões, a liberação da integração e parceiro fora de TEST', async () => {
    const { ctx, importar } = await cenario();
    await importar();
    const { selecionada: fonte } = await lerItensPausados(ctx, {});
    expect(fonte).toEqual(expect.any(String));
    for (const unica of ['integracao.ver', 'fichas.ver'] as const) {
      const alcance = { ...ctx.alcance, permissoes: new Set([unica]) };
      expect(await lerItensPausados({ ...ctx, alcance }, { fonte })).toEqual(semAcesso);
    }
    const parceiro = { ...ctx.parceiro, homologacaoDeIntegracao: true };
    expect(await lerItensPausados({ ...ctx, parceiro }, { fonte })).toEqual(semAcesso);
    expect(await mudarLiberacao(ctx.cliente, 'integracao', false, 'QA sintético')).toMatchObject({ ok: true });
    expect(await lerItensPausados(ctx, { fonte })).toEqual(semAcesso);
  });

  it('restringe as lojas, exige escolha entre vitrines e não reaproveita a captura de outra origem', async () => {
    const { ctx, loja, importar } = await cenario();
    await importar();
    const principal = await lerItensPausados(ctx, {});
    const outra = await loja.cliente.loja.create({ data: { parceiroId: loja.parceiroId, nome: 'Outra', slug: randomUUID() } });
    await criarVinculoCatalog({ ...loja, lojaId: outra.id }, app);
    expect(await lerItensPausados(ctx, {})).toEqual(principal);
    expect(await lerItensPausados(ctx, { loja: outra.id, fonte: principal.selecionada })).toEqual(semAcesso);
    await criarVinculoCatalog(loja, app, { nomeMarca: 'Outra marca' });
    const lista = await lerItensPausados(ctx, { loja: loja.lojaId });
    expect(lista.opcoes).toHaveLength(2);
    expect(lista).toMatchObject({ ...semCaptura, selecionada: null });
    const outraFonte = lista.opcoes.find(o => o.fonte !== principal.selecionada)?.fonte;
    expect(outraFonte).toEqual(expect.any(String));
    expect(await lerItensPausados(ctx, { fonte: outraFonte })).toMatchObject({ ...semCaptura, selecionada: outraFonte });
    expect((await lerItensPausados(ctx, { fonte: principal.selecionada })).resumo).toEqual(principal.resumo);
  });

  it('descarta a captura quando muda a revisão da conexão ou o app perde o parecer', async () => {
    const { ctx, alvo, importar } = await cenario();
    await importar();
    expect((await lerItensPausados(ctx, {})).resumo).not.toBeNull();
    await ctx.cliente.integracaoConexao.update({ where: { id: alvo.conexaoId }, data: { nomeExterno: 'Renomeada' } });
    expect(await lerItensPausados(ctx, {})).toMatchObject(semCaptura);
    await importar();
    expect((await lerItensPausados(ctx, {})).resumo).not.toBeNull();
    await db.integracaoApp.update({ where: { id: app.id }, data: { estadoHomologacao: 'PENDENTE' } });
    expect(await lerItensPausados(ctx, {})).toMatchObject(semCaptura);
  });

  it('remove a opção quando app e módulo são encerrados antes da primeira autorização', async () => {
    const { ctx, modulo } = await cenario();
    const { selecionada: fonte } = await lerItensPausados(ctx, {});
    expect(fonte).toEqual(expect.any(String));
    // A FK de vigência impede encerrar um módulo que já recebeu autorização de leitura.
    await db.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "IntegracaoApp" SET "encerradoEm"=clock_timestamp() WHERE id=${app.id}`;
      await tx.$queryRaw`SELECT set_config('app.parceiro_id', ${ctx.parceiro.id}, true)`;
      if (perfil.rls) await tx.$queryRaw`SELECT set_config('role', ${PAPEL_DE_TENANT}, true)`;
      await tx.$executeRaw`UPDATE "IntegracaoConexaoModulo" SET "encerradoEm"=clock_timestamp()
        WHERE id=${modulo.id} AND "parceiroId"=${ctx.parceiro.id}`;
    });
    expect(await lerItensPausados(ctx, { fonte })).toEqual(semAcesso);
  });
});
