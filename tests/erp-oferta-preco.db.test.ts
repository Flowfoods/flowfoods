import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cmvDaLista, obterTaxaDoIfood, precosDaLista, salvarEmbalagens, salvarPrecos, salvarTaxaDoIfood } from '@/lib/erp/canais';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { cadastrarFicha, editarFicha, editarFichaUnificada, lerEdicaoDaFicha, listarFichas, obterFichaComCanais } from '@/lib/erp/fichas';
import { lerImpressaoFinanceira, obterFichaParaImpressao } from '@/lib/erp/ficha-impressao';
import { resumirSaude } from '@/lib/erp/saude-do-cardapio';
import { decidirRascunho, precificarOferta } from '@/lib/erp/oferta-preco';
import { ALCANCE_FLOWFOODS, resolverAlcance } from '@/lib/erp/permissoes';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';
import { catalogo3c, receita3c, retrato3c } from './erp-ficha-3c-apoio';

// A grade é a única fronteira substituída. Ficha, custos e histórico usam PostgreSQL.
vi.mock('@/lib/integracoes/core/grade-cardapio', () => ({ lerGradeCardapio: vi.fn() }));
const url = process.env.ERP_DB_TESTE;
describe.skipIf(!url)('C5 · decisões sintéticas de preço por oferta no ERP', { timeout: 60_000 }, () => {
  const parceiros: string[] = [];
  let db: PrismaClient, perfil: PerfilDoBanco;
  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost'].includes(new URL(url!).hostname)) throw new Error('Somente PostgreSQL local de teste.');
    vi.stubEnv('DATABASE_URL', url);
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    if (db && parceiros.length) await limparParceiros(db, perfil, parceiros);
    await db?.$disconnect();
  });

  it('persiste, recarrega, aprova e desfaz sem tocar em preço, receita nem estoque', async () => {
    const c = await catalogo3c(db, parceiros);
    const parceiro = await db.parceiroFlow.update({ where: { id: c.parceiro.id }, data: { slug: 'teste-' + crypto.randomUUID() } });
    const ctx: ContextoDoParceiro = {
      parceiro, cliente: c.a, alcance: ALCANCE_FLOWFOODS, bloqueio: null, podeEscrever: true,
      sessao: { userId: 'teste', autorNome: 'Laboratório' },
    };
    const ficha = await cadastrarFicha(c.a, receita3c(c));
    if (!ficha.ok) throw new Error('Erro de fixture.');
    expect(await salvarTaxaDoIfood(c.a, { versao: (await obterTaxaDoIfood(c.a)).versao, comissao: '12', pagamento: '2' })).toMatchObject({ ok: true });
    await c.a.produtoVenda.create({ data: { parceiroId: parceiro.id, fichaId: ficha.id, nome: 'Produto geral' } });
    const vitrine = 'a'.repeat(64), oferta = 'b'.repeat(64);
    vi.mocked(lerGradeCardapio).mockResolvedValue({
      vitrines: [{ nome: 'Fictícia', chave: vitrine }], selecionada: vitrine, observadoEm: '2026-01-01T12:00:00.000Z',
      cobertura: 'itens', linhas: [{ chave: oferta, categoriaId: 'c', categoria: 'Teste', nome: 'Prato sintético',
        grupo: null, principal: null, contexto: 'Padrão', descricao: null, pausas: [], pendente: false,
        ficha: { id: ficha.id, nome: ficha.nome, foto: null },
        financeiro: { preco: null, interno: null, cmv: null, faixa: 'semDados' } }],
    });
    const reabrir = async () => (await precificarOferta(ctx, undefined, { vitrine, oferta }))!.simulacao!;
    const antes = await retrato3c(c.a);
    const sim = await reabrir();
    expect(sim.laboratorio).toBe(true);
    const pedido = { vitrine, oferta, preco: '27,90', acao: 'SALVAR', revisao: sim.revisao, anterior: null };
    const gerente = resolverAlcance({ perfilBase: 'GERENTE', perfilProprio: null, redeInteira: true,
      permissoesExtras: ['integracao.ver'], permissoesRemovidas: [], lojaIds: [] });
    expect((await decidirRascunho({ ...ctx, alcance: gerente }, undefined, pedido)).ok).toBe(false);
    expect((await decidirRascunho({ ...ctx, parceiro: { ...parceiro, id: 'outro-parceiro' } }, undefined, pedido)).ok).toBe(false);
    expect((await decidirRascunho({ ...ctx, sessao: { ...ctx.sessao, userId: 'outra-pessoa' } }, undefined, pedido)).ok).toBe(false);
    expect((await decidirRascunho(ctx, undefined, { ...pedido, vitrine: 'c'.repeat(64) })).ok).toBe(false);
    expect((await decidirRascunho(ctx, undefined, { ...pedido, oferta: 'd'.repeat(64) })).ok).toBe(false);
    expect((await decidirRascunho({ ...ctx, parceiro: { ...parceiro, slug: 'fora-do-laboratorio' } }, undefined, pedido)).ok).toBe(false);
    expect((await decidirRascunho(ctx, undefined, { ...pedido, revisao: '0'.repeat(64) })).ok).toBe(false);
    expect((await decidirRascunho(ctx, undefined, { ...pedido, preco: '-20' })).ok).toBe(false);
    expect((await decidirRascunho(ctx, undefined, { ...pedido, acao: 'PUBLICAR' })).ok).toBe(false);
    const respostas = await Promise.all([decidirRascunho(ctx, undefined, pedido), decidirRascunho(ctx, undefined, pedido)]);
    expect(respostas.filter(r => r.ok)).toHaveLength(1);
    const salvo = (await reabrir()).historico[0];
    expect(salvo).toMatchObject({ acao: 'SALVAR', preco: 2790 });
    const aprovar = { ...pedido, anterior: salvo.id, acao: 'APROVAR' };
    expect((await decidirRascunho(ctx, undefined, aprovar)).ok).toBe(true);
    const aprovado = (await reabrir()).historico[0];
    expect(aprovado.acao).toBe('APROVAR');
    expect((await decidirRascunho(ctx, undefined, { ...pedido, anterior: aprovado.id, acao: 'REVERTER' })).ok).toBe(true);
    expect((await reabrir()).historico.map(h => h.acao)).toEqual(['REVERTER', 'APROVAR', 'SALVAR']);
    const depois = await retrato3c(c.a);
    expect({ ...depois, historico: depois.historico.filter(h => h.entidade !== 'RascunhoPrecoOferta') }).toEqual(antes);
    await c.a.produtoVenda.create({ data: { parceiroId: parceiro.id, fichaId: ficha.id, nome: 'Produto geral adicional' } });
    expect((await precificarOferta(ctx, undefined, { vitrine, oferta }))?.simulacao).toBeNull();
    expect((await decidirRascunho(ctx, undefined, pedido)).ok).toBe(false);
  });

  it('aceita vínculo C4 na leitura N2 sem edição e suspende a simulação com produtos gerais ambíguos em N1 e N2', async () => {
    const c = await catalogo3c(db, parceiros);
    const { parceiro } = c;
    const ctx: ContextoDoParceiro = {
      parceiro, cliente: c.a, alcance: ALCANCE_FLOWFOODS, bloqueio: null, podeEscrever: true,
      sessao: { userId: 'teste', autorNome: 'Laboratório' },
    };
    const leitor: ContextoDoParceiro = { ...ctx, podeEscrever: false, alcance: {
      ...ALCANCE_FLOWFOODS, nivel: 'REDE', permissoes: new Set(['integracao.ver', 'fichas.ver', 'precos.ver']),
    } };
    const ficha = await cadastrarFicha(c.a, receita3c(c));
    if (!ficha.ok) throw new Error('Erro de fixture.');
    const vitrine = 'e'.repeat(64), oferta = 'f'.repeat(64);
    vi.mocked(lerGradeCardapio).mockResolvedValue({
      vitrines: [{ nome: 'Vitrine sintética', chave: vitrine }], selecionada: vitrine, observadoEm: '2026-01-01T12:00:00.000Z',
      cobertura: 'itensEComplementos', linhas: [{ chave: oferta, categoriaId: 'c', categoria: 'Teste', nome: 'Prato sintético',
        grupo: null, principal: null, contexto: 'Padrão', descricao: null, pausas: [], pendente: false, vinculoDaOferta: true,
        ficha: { id: ficha.id, nome: ficha.nome, foto: null }, financeiro: { preco: 28.9, cmv: null, faixa: 'semDados' } }],
    });
    const consultar = (acesso: ContextoDoParceiro) => precificarOferta(acesso, undefined, { vitrine, oferta });
    expect((await consultar(leitor))?.simulacao).toMatchObject({ laboratorio: false, base: { atual: 2890, interno: null } });
    const produto = await c.a.produtoVenda.create({ data: { parceiroId: parceiro.id, fichaId: ficha.id, nome: 'Produto geral' } });
    await c.a.produtoCanal.create({ data: { parceiroId: parceiro.id, produtoId: produto.id, canal: 'IFOOD', precoManualCentavos: 2190 } });
    expect((await consultar(leitor))?.simulacao?.base).toMatchObject({ atual: 2890, interno: 2190 });
    expect((await consultar(ctx))?.simulacao?.base).toMatchObject({ atual: 2890, interno: 2190 });
    await c.a.produtoVenda.create({ data: { parceiroId: parceiro.id, fichaId: ficha.id, nome: 'Geral inativo', ativo: false } });
    for (const acesso of [ctx, leitor]) expect(await consultar(acesso)).toMatchObject({
      pendencia: expect.stringContaining('inequívoco'), simulacao: null,
    });
  });

  it('a lista preserva cada prato e omite as contas ambíguas sem perder o único preço inequívoco', async () => {
    const c = await catalogo3c(db, parceiros);
    const ids: string[] = [];
    for (const [i, quantidade] of [0, 1, 3].entries()) {
      const ficha = await cadastrarFicha(c.a, receita3c(c, { nome: 'Prato ' + i }));
      if (!ficha.ok) throw new Error('Erro de fixture.');
      ids.push(ficha.id);
      for (let n = 0; n < quantidade; n++) {
        const p = await c.a.produtoVenda.create({ data: {
          parceiroId: c.parceiro.id, fichaId: ficha.id, nome: 'Produto ' + i + '-' + n, ativo: n !== 1,
        } });
        await c.a.produtoCanal.create({ data: { parceiroId: c.parceiro.id, produtoId: p.id, canal: 'IFOOD', precoManualCentavos: 1890 + n * 500 } });
      }
    }
    const [semProduto, unico, ambiguo] = ids;
    const pagina = await listarFichas(c.a, {}, { verPrecos: true });
    expect(pagina.linhas.map(f => f.id)).toEqual(ids);
    const cmv = await cmvDaLista(c.a, pagina.linhas);
    const precos = await precosDaLista(c.a, pagina.linhas);
    for (const contas of [cmv, precos]) {
      expect(contas.has(semProduto)).toBe(true);
      expect(contas.has(unico)).toBe(true);
      expect(contas.has(ambiguo)).toBe(false);
    }
    expect(cmv.get(unico)?.find(x => x.canal === 'IFOOD')?.precoCentavos).toBe(1890);
    expect(cmv.get(semProduto)?.find(x => x.canal === 'IFOOD')?.precoCentavos).toBeNull();
    const saude = resumirSaude([{ id: ambiguo, custoCompleto: true }], cmv);
    expect(saude.prontos).toBe(0);
    expect(saude.canais.every(x => x.ofertados === 0)).toBe(true);
  });

  it('protege detalhe, edição e impressão da ficha quando surge outro produto geral', async () => {
    const c = await catalogo3c(db, parceiros), a = c.a;
    const ficha = await cadastrarFicha(a, receita3c(c));
    if (!ficha.ok) throw new Error('Erro de fixture.');
    const id = ficha.id;
    const ler = () => obterFichaComCanais(a, id, { verPrecos: true });
    const antes = (await ler())!.canais!;
    expect(await salvarPrecos(a, id, { impressao: antes.impressaoDosPrecos, custos: antes.impressaoDosCustos,
      precos: { IFOOD: '18,90' } })).toMatchObject({ ok: true });
    expect(await salvarEmbalagens(a, id, { impressao: antes.impressao,
      linhas: [{ canal: 'IFOOD', insumoId: c.ids.caixa, quantidade: '1', unidade: 'un' }] })).toMatchObject({ ok: true });
    const leitura = (await ler())!;
    const unico = leitura.canais!;
    expect(unico.cmv.find(x => x.canal === 'IFOOD')?.precoCentavos).toBe(1890);
    expect(unico.embalagens).toHaveLength(1);
    const papel = (await obterFichaParaImpressao(a, id))!;
    expect(papel.materiais).toHaveLength(1);
    expect((await lerImpressaoFinanceira(a, id, papel.versaoOperacional)).ok).toBe(true);
    await a.produtoVenda.create({ data: { parceiroId: a.parceiroId, fichaId: id, nome: 'Segundo produto geral' } });
    const inicial = await retrato3c(a);
    expect((await ler())?.canais).toBeNull();
    expect((await lerEdicaoDaFicha(a, id, { verPrecos: true }))?.materiais).toBeNull();
    const revisao = (await obterFichaParaImpressao(a, id))!;
    expect(revisao).toMatchObject({ materiaisAmbiguos: true, materiais: [] });
    expect(revisao.versaoOperacional).not.toBe(papel.versaoOperacional);
    expect((await lerImpressaoFinanceira(a, id, revisao.versaoOperacional)).ok).toBe(false);
    const recusa = { ok: false, conflito: true, erros: { geral: expect.stringContaining('mais de um produto') } };
    expect(await salvarPrecos(a, id, { impressao: unico.impressaoDosPrecos, custos: unico.impressaoDosCustos,
      precos: { IFOOD: '20' } })).toMatchObject(recusa);
    expect(await salvarEmbalagens(a, id, { impressao: unico.impressao, linhas: [] })).toMatchObject(recusa);
    const dados = { ...receita3c(c, { nome: 'Nome alterado' }), versao: leitura.ficha.versao };
    expect(await editarFicha(a, id, dados)).toMatchObject(recusa);
    expect(await editarFichaUnificada(a, id, { ...dados, materiais: { versao: unico.impressao, linhas: [] } })).toMatchObject(recusa);
    expect(await retrato3c(a)).toEqual(inicial);
  });
});
