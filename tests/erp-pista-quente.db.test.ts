/**
 * Pista quente (pedido de Rodolfo, 18/12/2026) no Postgres de verdade:
 * - a ficha marca "pista quente 4 horas" (principal) e "refrigerado 2 dias"; o insumo produzido herda as duas na MESMA
 *   transação; a lista filtra "fica na pista quente";
 * - o insumo comprado com prazo após abertura na pista quente: abrir a embalagem na pista quente dá abertura + 4 horas
 *   (o gatilho do banco confere o prazo daquela conservação; outro prazo é recusado);
 * - os CHECKs refeitos valem para a pista quente: principal sem a sua validade, faixa (zero, acima de 730 dias) e
 *   consumo imediato com validade são recusados até por SQL por fora.
 *
 *   ERP_DB_TESTE=postgresql://ff:ff@localhost:5432/ff npx vitest run tests/erp-pista-quente.db.test.ts
 */
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { cadastrarLoja } from '@/lib/erp/estrutura';
import { cadastrarFicha, obterFicha } from '@/lib/erp/fichas';
import { listarInsumos, obterInsumo } from '@/lib/erp/insumos';
import { abrirEmbalagem } from '@/lib/erp/etiquetas';
import { ALCANCE_FLOWFOODS, resolverAlcance } from '@/lib/erp/permissoes';
import { cadastrarInsumoDeTeste as cadastrarInsumo, limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const URL_TESTE = process.env.ERP_DB_TESTE;
const HORA_MS = 3_600_000;
const DUDA = { nome: 'Duda Lima', userId: 'u-duda' };

describe.skipIf(!URL_TESTE)('Pista quente · ficha, insumo, abertura e regras do banco (Postgres real)', { timeout: 120_000 }, () => {
  let db: PrismaClient;
  let perfil: PerfilDoBanco;
  const sufixo = `pq${globalThis.crypto.randomUUID().slice(0, 8)}`;
  let A: { id: string };
  let a: ClienteDoParceiro;
  const ids: Record<string, string> = {};
  let envio = 0;
  const chave = () => `pq-${sufixo}-${++envio}`.padEnd(12, 'x');
  const OPERADOR = () =>
    resolverAlcance({ perfilBase: 'OPERADOR', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [], redeInteira: false, lojaIds: [ids.loja] });

  beforeAll(async () => {
    const host = new URL(URL_TESTE!).hostname;
    if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('ERP_DB_TESTE precisa ser local.');
    db = new PrismaClient({ datasources: { db: { url: URL_TESTE } } });
    perfil = await perfilDoBanco(db);
    A = await db.parceiroFlow.create({ data: { nome: 'Pista quente A', slug: `pista-quente-a-${sufixo}`, status: 'ATIVO' } });
    a = doParceiro(A.id, db);
    const loja = await cadastrarLoja(a, { nome: 'Vila da Penha' }, 'Marina');
    if (!loja.ok) throw new Error(JSON.stringify(loja));
    ids.loja = loja.id;
    // Comprado: guarda refrigerado; depois de aberto, dura 4 horas na pista quente e 3 dias no refrigerado.
    const molho = await cadastrarInsumo(a, {
      tipo: 'INGREDIENTE',
      escala: 'base',
      nome: 'Molho de tomate pronto',
      unidade: 'KG',
      conteudo: '1',
      preco: '18,00',
      conservacao: 'REFRIGERADO',
      aceita_REFRIGERADO: 'on',
      validade_REFRIGERADO: '3',
      validadeEm_REFRIGERADO: 'dias',
      aceita_PISTA_QUENTE: 'on',
      validade_PISTA_QUENTE: '4',
      validadeEm_PISTA_QUENTE: 'horas',
    });
    if (!molho.ok) throw new Error(JSON.stringify(molho));
    ids.molho = molho.id;
    const arroz = await cadastrarInsumo(a, { tipo: 'INGREDIENTE', escala: 'base', nome: 'Arroz branco', unidade: 'KG', conteudo: '5', preco: '30,00' });
    if (!arroz.ok) throw new Error(JSON.stringify(arroz));
    ids.arroz = arroz.id;
  });

  afterAll(async () => {
    if (db && A) await limparParceiros(db, perfil, [A.id]);
    await db?.$disconnect();
  });

  it('insumo comprado: o prazo após abertura na pista quente fica gravado em minutos, ao lado do refrigerado', async () => {
    const det = (await obterInsumo(a, ids.molho, ALCANCE_FLOWFOODS))!;
    expect(det.validades).toEqual({ principal: 'REFRIGERADO', minutos: { REFRIGERADO: 4320, PISTA_QUENTE: 240 } });
    expect(await a.insumo.findUnique({ where: { id: ids.molho }, select: { validadePistaQuenteMin: true, validadePistaFriaMin: true } })).toEqual({
      validadePistaQuenteMin: 240,
      validadePistaFriaMin: null,
    });
  });

  it('ficha com pista quente (principal): grava e o insumo produzido herda na mesma transação; o filtro acha', async () => {
    const f = await cadastrarFicha(
      a,
      {
        nome: 'Arroz da casa',
        tipo: 'PRE_PREPARO',
        rendimento: '3',
        rendimentoUnidade: 'kg',
        itens: [{ insumoId: ids.arroz, quantidade: '1', unidade: 'kg' }],
        validade: {
          principal: 'PISTA_QUENTE',
          linhas: { PISTA_QUENTE: { marcada: true, quantidade: '4', em: 'horas' }, REFRIGERADO: { marcada: true, quantidade: '2', em: 'dias' } },
        },
      },
      { tipo: 'manter' },
      'Marina',
    );
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    ids.ficha = f.id;
    expect((await obterFicha(a, f.id))!.validades).toEqual({ principal: 'PISTA_QUENTE', minutos: { PISTA_QUENTE: 240, REFRIGERADO: 2880 } });
    expect(await a.fichaTecnica.findUnique({ where: { id: f.id }, select: { conservacao: true, validadePistaQuenteMin: true } })).toEqual({
      conservacao: 'PISTA_QUENTE',
      validadePistaQuenteMin: 240,
    });
    const produzido = (await a.insumo.findFirst({ where: { nome: 'Arroz da casa' } }))!;
    expect(produzido).toMatchObject({ tipo: 'PRE_PREPARO', conservacao: 'PISTA_QUENTE', validadePistaQuenteMin: 240, validadeRefrigeradoMin: 2880 });
    // "Fica na pista quente": a principal OU com prazo nela.
    expect((await listarInsumos(a, { conservacao: 'PISTA_QUENTE' })).linhas.map((l) => l.nome).sort()).toEqual(['Arroz da casa', 'Molho de tomate pronto']);
  });

  it('abrir a embalagem na pista quente: validade = abertura + 4 horas (o gatilho confere o prazo da pista quente)', async () => {
    const agora = new Date();
    const r = await abrirEmbalagem(
      a,
      OPERADOR(),
      ids.loja,
      { insumo: ids.molho, lote: 'sem', codigo: '', vencimento: '', fabricacao: '', marca: '', conservacao: 'PISTA_QUENTE', quanto: '', escala: 'base', envio: chave() },
      DUDA,
      agora,
    );
    expect(r).toMatchObject({ ok: true });
    if (!r.ok || !('id' in r)) return;
    const ab = (await a.aberturaDeLote.findUnique({ where: { id: r.id as string } }))!;
    expect(ab).toMatchObject({ conservacao: 'PISTA_QUENTE', prazoAposAberturaMin: 240, regraDaValidade: 'PRAZO_APOS_ABERTURA' });
    expect(ab.validadeEm!.getTime() - ab.abertoEm.getTime()).toBe(4 * HORA_MS);
    // Por fora, com o prazo do refrigerado na pista quente: o gatilho recusa.
    await expect(
      a.aberturaDeLote.create({
        data: {
          parceiroId: A.id,
          lojaId: ids.loja,
          insumoId: ids.molho,
          insumoNomeSnapshot: 'Molho de tomate pronto',
          unidadeSnapshot: 'KG',
          conservacao: 'PISTA_QUENTE',
          abertoEm: agora,
          prazoAposAberturaMin: 4320,
          validadeEm: new Date(agora.getTime() + 72 * HORA_MS),
          regraDaValidade: 'PRAZO_APOS_ABERTURA',
          abertoPorNome: 'Por fora',
        },
      }),
    ).rejects.toThrow(/AberturaDeLote_confere/);
  });

  it('o banco recusa por fora: principal pista quente sem a sua validade, faixa, consumo imediato com pista quente', async () => {
    const ficha = (data: Record<string, unknown>) => a.fichaTecnica.updateMany({ where: { id: ids.ficha }, data });
    await expect(ficha({ validadePistaQuenteMin: null })).rejects.toThrow(/FichaTecnica_validade_principal/);
    await expect(ficha({ validadePistaQuenteMin: 0 })).rejects.toThrow(/FichaTecnica_validadePistaQuente_faixa/);
    await expect(ficha({ validadePistaQuenteMin: 1_051_201 })).rejects.toThrow(/FichaTecnica_validadePistaQuente_faixa/);
    // Sem principal, nenhuma validade — nem a da pista quente.
    await expect(ficha({ conservacao: null, validadeRefrigeradoMin: null })).rejects.toThrow(/FichaTecnica_validade_principal/);
    await expect(ficha({ consumoImediato: true })).rejects.toThrow(/FichaTecnica_consumo_imediato_sem_validade|FichaTecnica_validade_principal/);
    const insumo = (data: Record<string, unknown>) => a.insumo.updateMany({ where: { id: ids.molho }, data });
    await expect(insumo({ conservacao: 'PISTA_QUENTE', validadePistaQuenteMin: null })).rejects.toThrow(/Insumo_validade_principal/);
    await expect(insumo({ validadePistaQuenteMin: 0 })).rejects.toThrow(/Insumo_validadePistaQuente_faixa/);
    // A pista quente como principal, com a sua validade, passa; nada mudou na ficha.
    expect(await insumo({ conservacao: 'PISTA_QUENTE' })).toEqual({ count: 1 });
    expect(await insumo({ conservacao: 'REFRIGERADO' })).toEqual({ count: 1 });
    expect((await obterFicha(a, ids.ficha))!.validades).toEqual({ principal: 'PISTA_QUENTE', minutos: { PISTA_QUENTE: 240, REFRIGERADO: 2880 } });
  });
});
