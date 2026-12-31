import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { custoPorCanal, salvarPrecos } from '@/lib/erp/canais';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { excluirFicha, previaExclusaoFicha } from '@/lib/erp/ficha-exclusao';
import { cadastrarFichaUnificada, listarFichas, mudarSituacaoFicha, obterFicha } from '@/lib/erp/fichas';
import { ALCANCE_FLOWFOODS, resolverAlcance } from '@/lib/erp/permissoes';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { catalogo3c, observarTransacao3c, receita3c, retrato3c } from './erp-ficha-3c-apoio';

const url = process.env.ERP_DB_TESTE;
describe.skipIf(!url)('Ficha e produto gerado pelo preço · exclusão definitiva', { timeout: 60_000 }, () => {
  let db: PrismaClient, perfil: PerfilDoBanco;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost'].includes(new URL(url!).hostname)) throw new Error('Exige PostgreSQL local de teste.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
  });
  afterAll(async () => {
    if (db && parceiros.length) await limparParceiros(db, perfil, parceiros);
    await db?.$disconnect();
  });

  async function cenario() {
    const c = await catalogo3c(db, parceiros);
    const ctx: ContextoDoParceiro = {
      parceiro: c.parceiro, cliente: c.a, alcance: ALCANCE_FLOWFOODS, bloqueio: null, podeEscrever: true,
      sessao: { userId: 'operador-qa', autorNome: 'Teste' },
    };
    const nome = 'Prato descartável';
    const entrada = { ...receita3c(c, { nome }), chaveEnvio: crypto.randomUUID() };
    const criar = () => cadastrarFichaUnificada(c.a, entrada, { tipo: 'manter' }, ctx.sessao.autorNome, ctx.sessao.userId);
    const ficha = await criar();
    if (!ficha.ok) throw new Error(JSON.stringify(ficha));
    const { id } = ficha;
    const preco = async (valor: string) => {
      const canais = (await custoPorCanal(c.a, (await obterFicha(c.a, id))!))!;
      expect(await salvarPrecos(c.a, id, { impressao: canais.impressaoDosPrecos, custos: canais.impressaoDosCustos,
        precos: { IFOOD: valor } }, 'Teste')).toMatchObject({ ok: true });
    };
    const confirmar = async () => {
      const previa = await previaExclusaoFicha(ctx, id);
      if (!previa.permitida) throw new Error(previa.motivo);
      const form = new FormData();
      for (const [k, v] of Object.entries({ fichaId: id, produtoId: previa.produtoId ?? '', nome, revisao: previa.revisao,
        confirmo: 'sim', motivo: 'Cadastro descartável' })) form.set(k, v);
      return form;
    };
    return { ...c, id, ctx, criar, confirmar, preco, nome };
  }

  it('desativa sem apagar, reativa, apaga somente o par confirmado e bloqueia reenvio do cadastro antigo', async () => {
    const { id, a, nome, criar, ctx, confirmar, preco } = await cenario();
    const controle = await a.fichaTecnica.create({ data: { parceiroId: a.parceiroId, nome: 'Preservar', tipo: 'PRATO',
      unidadeRendimento: 'UN', rendimentoMilesimos: 1000 } });
    expect((await listarFichas(a, { incompleto: true }, { verPrecos: true })).linhas.map(l => l.id)).toEqual([controle.id]);
    expect((await listarFichas(a, { incompleto: true }, { verPrecos: false })).filtros.incompleto).toBe(false);
    await preco('18,90');
    await preco('19,90');
    const produto = (await a.produtoVenda.findFirst({ where: { fichaId: id } }))!;
    const anterior = await confirmar();
    expect(anterior.get('produtoId')).toBe(produto.id);
    expect(await mudarSituacaoFicha(a, id, false, null)).toMatchObject({ ok: true });
    expect(await excluirFicha(ctx, id, anterior)).toMatchObject({ ok: false, conflito: true });
    expect(await a.produtoVenda.findFirst({ where: { id: produto.id } })).toEqual(produto);
    expect(await mudarSituacaoFicha(a, id, true, null)).toMatchObject({ ok: true });
    expect(await mudarSituacaoFicha(a, id, false, null)).toMatchObject({ ok: true });
    const recibos = await a.historicoAlteracao.findMany({ where: { entidadeId: id } });
    const confirmarPar = await confirmar();
    const resultados = await Promise.all([excluirFicha(ctx, id, confirmarPar), excluirFicha(ctx, id, confirmarPar)]);
    expect(resultados.filter(r => r.ok)).toHaveLength(1);
    expect(await a.fichaTecnica.findMany()).toEqual([controle]);
    expect(await a.produtoVenda.count()).toBe(0);
    expect(await a.produtoCanal.count()).toBe(0);
    expect(await a.fichaItem.count({ where: { fichaId: id } })).toBe(0);
    expect(await a.historicoAlteracao.findMany({ where: { entidadeId: id } })).toEqual(expect.arrayContaining([
      ...recibos, expect.objectContaining({ acao: 'EXCLUIU', antes: expect.objectContaining({ nome, produtoId: produto.id }) }),
    ]));
    expect(await a.historicoAlteracao.count({ where: { entidadeId: produto.id, acao: 'EXCLUIU' } })).toBe(1);
    expect(await criar()).toMatchObject({ ok: false, conflito: true });
    expect(await a.fichaTecnica.findMany()).toEqual([controle]);
  });

  it('recusa adulteração, confirmação parcial, outro parceiro, outra pessoa e acesso sem edição de preços', async () => {
    const { id, ctx, a, confirmar, preco } = await cenario();
    const outro = await cenario();
    const semProduto = await confirmar();
    await preco('15');
    const antes = await retrato3c(a);
    expect((await excluirFicha(ctx, id, semProduto)).ok).toBe(false);
    const gerente = resolverAlcance({ perfilBase: 'GERENTE', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [],
      redeInteira: true, lojaIds: [] });
    for (const acesso of [outro.ctx, { ...ctx, alcance: gerente }, { ...ctx, podeEscrever: false },
      { ...ctx, sessao: { ...ctx.sessao, userId: 'outra-pessoa' } }]) {
      expect((await excluirFicha(acesso, id, await confirmar())).ok).toBe(false);
    }
    for (const campo of ['fichaId', 'nome', 'produtoId', 'confirmo', 'revisao']) {
      const f = await confirmar();
      f.set(campo, 'adulterado');
      expect((await excluirFicha(ctx, id, f)).ok).toBe(false);
    }
    const duplicado = await confirmar();
    duplicado.append('confirmo', 'sim');
    expect((await excluirFicha(ctx, id, duplicado)).ok).toBe(false);
    const doisMotivos = await confirmar();
    doisMotivos.append('motivo', 'Outro motivo');
    expect((await excluirFicha(ctx, id, doisMotivos)).ok).toBe(false);
    expect(await retrato3c(a)).toEqual(antes);
  });

  it('preserva produto gerado só pela seleção do canal mesmo que um preço seja salvo mais tarde', async () => {
    const { id, a, ctx, preco } = await cenario();
    const canais = (await custoPorCanal(a, (await obterFicha(a, id))!))!;
    expect(await salvarPrecos(a, id, { impressao: canais.impressaoDosPrecos, custos: canais.impressaoDosCustos,
      precos: {}, ofertas: { LOJA: false } }, 'Teste')).toMatchObject({ ok: true });
    expect(await a.produtoVenda.count({ where: { fichaId: id } })).toBe(1);
    expect(await previaExclusaoFicha(ctx, id)).toMatchObject({ permitida: false });
    await preco('15');
    expect(await previaExclusaoFicha(ctx, id)).toMatchObject({ permitida: false });
  });

  it('rejeita revisão anterior à edição de canal e protege produto atualizado mesmo com o nome restaurado', async () => {
    const { id, a, nome, ctx, preco, confirmar } = await cenario();
    await preco('15');
    const form = await confirmar();
    await preco('16');
    expect(await excluirFicha(ctx, id, form)).toMatchObject({ ok: false, conflito: true });
    const produto = await a.produtoVenda.findFirstOrThrow({ where: { fichaId: id } });
    await a.produtoVenda.update({ where: { id: produto.id }, data: { nome: 'Outro cadastro' } });
    await a.produtoVenda.update({ where: { id: produto.id }, data: { nome } });
    expect(await previaExclusaoFicha(ctx, id)).toMatchObject({ permitida: false });
    expect(await a.produtoVenda.findUnique({ where: { id: produto.id } })).toEqual(produto);
  });

  it('revalida uso operacional e recusa produto sem origem comprovada mesmo com nome igual', async () => {
    const { a, id, nome, ctx, confirmar } = await cenario();
    const form = await confirmar();
    await a.produtoVenda.create({ data: { parceiroId: a.parceiroId, fichaId: id, nome } });
    expect(await previaExclusaoFicha(ctx, id)).toMatchObject({ permitida: false });
    expect((await excluirFicha(ctx, id, form)).ok).toBe(false);
    const outro = await cenario();
    const pedido = await outro.confirmar();
    await outro.a.historicoAlteracao.create({ data: { parceiroId: outro.a.parceiroId, entidade: 'FichaTecnica',
      entidadeId: outro.id, acao: 'PRODUZIU', autorNome: 'Teste' } });
    expect((await excluirFicha(outro.ctx, outro.id, pedido)).ok).toBe(false);
    expect(await outro.a.fichaTecnica.count()).toBe(1);
  });

  it('reverte exclusão da ficha e do produto quando a auditoria falha', async () => {
    const { a, id, ctx, confirmar, preco } = await cenario();
    await preco('10');
    const antes = await retrato3c(a);
    const cliente = observarTransacao3c(a, tx => ({ ...tx, historicoAlteracao: { ...tx.historicoAlteracao,
      create: () => { throw new Error('Auditoria indisponível'); } } }));
    await expect(excluirFicha({ ...ctx, cliente }, id, await confirmar())).rejects.toThrow('Auditoria indisponível');
    expect(await retrato3c(a)).toEqual(antes);
  });
});
