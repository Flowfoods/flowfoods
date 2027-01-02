import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ZodError } from 'zod';
import { fonteDaGrade } from '@/lib/integracoes/core/grade-salva';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ALCANCE_FLOWFOODS, pode } from '@/lib/erp/permissoes';
import { resolverAlvoCatalogProducao, travarOrigemCatalog } from '@/lib/integracoes/core/emissao-catalog-producao';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { comInventarioParaVinculo, consultarComInventario, lerInventarioSalvo, lerPausasDaCaptura } from '@/lib/integracoes/core/inventario-salvo';
import { identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { criarCapturaAnteriorComImagemLonga } from './erp-captura-invalida-apoio';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { criarAppCatalog, criarLojaCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';

const url = process.env.ERP_DB_TESTE;
// Só a escolha do PostgreSQL descartável é substituída. Os leitores,
// validadores, permissões e consultas são os mesmos da rota.
const teste = vi.hoisted(() => ({ db: null as PrismaClient | null }));
vi.mock('@/lib/erp/base', () => ({ baseDoErp: () => teste.db }));
vi.mock('@/lib/db', async original => {
  const modulo = await original<typeof import('@/lib/db')>();
  return { ...modulo, get prisma() { return modulo.travarTenant(teste.db!); } };
});

describe.skipIf(!url)('C2/M3 · captura anterior incompatível com o contrato vigente', () => {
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

  it('preserva a V2 rejeitada e a V1 legível, sem exibir os itens antigos, preços ou a causa privada', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const { parceiroId, cliente, lojaId } = loja;
    const fixture = await criarCapturaAnteriorComImagemLonga(db, loja, app);
    const { autorizacaoV1, autorizacaoV2, moduloId, vitrine, imagem, envelope } = fixture;
    const ctx: ContextoDoParceiro = {
      sessao: { userId: 'operador', autorNome: 'Operador sintético' },
      alcance: { nivel: 'LOJA', lojas: [lojaId], permissoes: new Set(['integracao.ver', 'fichas.ver']) },
      parceiro: await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } }),
      cliente, podeEscrever: false, bloqueio: null,
    };
    const retrato = () => cliente.transacao(async tx => ({
      autorizacoes: await tx.autorizacaoLeituraCatalog.findMany({ where: { moduloId }, orderBy: { consumidaEm: 'desc' } }),
      capturas: await tx.inventarioCatalogProducao.findMany({ where: { moduloId }, include: { detalhe: true },
        orderBy: [{ autorizacao: { consumidaEm: 'desc' } }, { observadoEm: 'desc' }, { autorizacaoId: 'desc' }] }),
      execucoes: await tx.integracaoExecucao.count(),
    }), { repetivel: true });
    const antes = await retrato();
    expect(antes.autorizacoes.map(a => a.id)).toEqual([autorizacaoV2, autorizacaoV1]);
    expect(antes.autorizacoes.every(a => a.consumidaEm !== null && a.revogadaEm === null)).toBe(true);
    expect(antes.capturas.map(c => c.autorizacaoId)).toEqual([autorizacaoV2, autorizacaoV1]);
    const [atual, anterior] = antes.capturas;
    expect(anterior.detalhe).toBeNull();
    expect(lerProjecaoCardapio(envelope.origem, anterior.dados)).toMatchObject({ versao: 1 });
    expect(atual.dados).toEqual(anterior.dados);
    expect(atual.detalhe?.envelope).toEqual(envelope);
    expect(atual.detalhe?.recibos).toHaveLength(4);
    expect(imagem).toHaveLength(121);
    expect(imagem.startsWith(envelope.origem.merchantId + '/')).toBe(true);
    expect(() => lerProjecaoCardapio(envelope.origem, atual.detalhe?.envelope)).toThrow();
    const controle = structuredClone(envelope);
    controle.categorias[0].detalhes[0].products[0].imagePath = imagem.replace(/a\.png$/, '.png');
    expect(lerProjecaoCardapio(envelope.origem, controle)).toMatchObject({ versao: 2 });
    const categoria = controle.categorias[0];
    const id = categoria.detalhes[0].item.id;
    const invalida = { ...controle, categorias: [{ ...categoria,
      categoria: { ...categoria.categoria, items: [{ id, contextModifiers: [{}] }] } }] };
    expect(() => lerProjecaoCardapio(envelope.origem, invalida)).toThrow(ZodError);
    const salvo = {
      autorizacaoId: autorizacaoV2, origemSha256: antes.autorizacoes[0].origemSha256,
      dados: fixture.inventario, observadoEm: atual.observadoEm, lojaId, marcaId: envelope.origem.marcaId,
      loja: 'Unidade', vitrine: 'Vitrine', merchantId: envelope.origem.merchantId,
    };
    expect(fonteDaGrade(parceiroId, moduloId, { ...salvo, envelope: JSON.parse(JSON.stringify(controle)) })?.versao).toBe(2);
    expect(fonteDaGrade(parceiroId, moduloId, { ...salvo, envelope: JSON.parse(JSON.stringify(invalida)) })).toBeNull();
    expect(fonteDaGrade(parceiroId, moduloId, { ...salvo, envelope: undefined })?.versao).toBe(1);
    expect(fonteDaGrade(parceiroId, moduloId, { ...salvo, envelope: anterior.dados })).toBeNull();

    // A recusa precisa vir da captura. A loja tem acesso e o nível 1 pode
    // editar a ficha, inclusive sob a mesma trava usada para o vínculo.
    const admin = { ...ctx, alcance: ALCANCE_FLOWFOODS, podeEscrever: true };
    expect(ctx.alcance.nivel).toBe('LOJA');
    expect(admin.alcance.nivel).toBe('FLOWFOODS');
    expect(admin.bloqueio).toBeNull();
    expect(admin.cliente.somenteLeitura).toBe(false);
    for (const perfil of [ctx, admin]) {
      expect(pode(perfil.alcance, 'integracao.ver', { lojaId })).toBe(true);
      expect(pode(perfil.alcance, 'fichas.ver', { lojaId })).toBe(true);
    }
    expect(pode(admin.alcance, 'fichas.editar', { lojaId })).toBe(true);
    const alvo = await resolverAlvoCatalogProducao(parceiroId, moduloId);
    if (!alvo || alvo.lojaId !== lojaId) throw new Error('Vitrine sintética fora da loja.');
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem || origem.moduloId !== moduloId) throw new Error('Origem sintética inativa.');
    expect(antes.autorizacoes[0].origemSha256).toBe(identificarLeituraCatalog({
      autorizacaoId: autorizacaoV2, operacao: 'IMPORTAR_INVENTARIO', origem,
    }));
    expect(await cliente.transacao(tx => travarOrigemCatalog(tx, origem))).toBe(true);
    const consultar = vi.fn(async () => 'consulta executada');
    const vincular = vi.fn(async () => 'vínculo executado');
    expect(await lerPausasDaCaptura(ctx, moduloId, lojaId)).toBeNull();
    expect(await lerInventarioSalvo(admin, moduloId)).toBeNull();
    expect(await consultarComInventario(admin, moduloId, consultar)).toBeNull();
    expect(await comInventarioParaVinculo(admin, moduloId, vincular)).toBeNull();
    expect(consultar).not.toHaveBeenCalled();
    expect(vincular).not.toHaveBeenCalled();

    for (const alcance of [ctx.alcance, ALCANCE_FLOWFOODS]) {
      const grade = await lerGradeCardapio({ ...ctx, alcance }, vitrine, lojaId);
      expect(await lerGradeCardapio({ ...ctx, alcance }, vitrine, lojaId, true)).toStrictEqual(grade);
      expect(grade).toStrictEqual({
        vitrines: [{ chave: vitrine, nome: 'Unidade sintética · Vitrine sintética' }],
        selecionada: vitrine, capturaRejeitada: true, linhas: [], cobertura: null, observadoEm: null,
      });
      const publico = JSON.stringify(grade);
      for (const valor of [autorizacaoV1, autorizacaoV2, moduloId, parceiroId, lojaId, envelope.origem.merchantId, imagem]) {
        expect(publico).not.toContain(valor);
      }
      expect(publico).not.toMatch(/reservad|imagePath|31[.,]77|envelope|recibos|preco|financeiro/i);
    }
    for (const alcance of [{ ...ctx.alcance, lojas: [randomUUID()] },
      ...(['integracao.ver', 'fichas.ver'] as const).map(unica => ({ ...ctx.alcance, permissoes: new Set([unica]) }))]) {
      const negada = await lerGradeCardapio({ ...ctx, alcance }, vitrine, lojaId);
      expect(negada).toStrictEqual({ vitrines: [], selecionada: null, linhas: [], cobertura: null, observadoEm: null });
    }
    expect(antes.execucoes).toBe(0);
    expect(await retrato()).toStrictEqual(antes);
  });
});
