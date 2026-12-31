import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { concluirCiclo, lerCicloMerchantTest, reservarCiclo, salvarBackupCiclo, solicitarCicloMerchantTest,
  vigenteCiclo } from '@/lib/integracoes/core/ciclo-merchant-test';
import { lerConsultaMerchantTest, solicitarConsultaMerchantTest } from '@/lib/integracoes/core/consulta-merchant-test';
import type { PassoCiclo } from '@/lib/integracoes/ifood/ciclo-merchant-tipos';
import type { PedidoHttp } from '@/lib/integracoes/ifood/transporte';
import { processarUmaConsultaMerchantTest, processarUmCicloMerchantTest } from '@/lib/integracoes/ifood/worker-consulta-merchant-test';
import { respostaCiclo, simularCiclo } from './ifood-apoio-ciclo';
import { ligarConexao } from '@/lib/integracoes/core/conexoes';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const nome = 'Conferência fictícia de Merchant';
const { alvo } = vi.hoisted(() => ({ alvo: vi.fn(() => true) }));
vi.mock('@/lib/integracoes/ifood/ciclo-merchant-tipos', async importar => ({
  ...await importar<typeof import('@/lib/integracoes/ifood/ciclo-merchant-tipos')>(), alvoCiclo: alvo,
}));

const pausa = { acao: 'PAUSA', dia: null, conflito: true };
const grade = { acao: 'GRADE', dia: 'SUNDAY', conflito: false };
const recuperar = { acao: 'RECUPERAR', dia: null, conflito: false };
const backup = { tipo: 'PAUSA', proposta: { description: 'FlowFoods TEST ' + randomUUID(),
  start: '2026-01-01T10:00:00Z', end: '2026-01-01T10:05:00Z' } };
const identificada = { ...backup, idPausa: 'pausa-sintetica' };

function passo(rota: PassoCiclo['rota'], http = 200, metodo: PassoCiclo['metodo'] = 'GET'): PassoCiclo {
  return { em: new Date().toISOString(), metodo, rota, http };
}

describe.skipIf(!url)('Merchant TEST · pausa, grade e recuperação exclusiva', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appId: string, usuarioId: string;
  const parceiros: string[] = [];

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use o PostgreSQL local descartável.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appId = (await db.integracaoApp.create({ data: { nome, provedor: 'IFOOD', categoria: 'TEST', ambiente: 'TEST',
      clientId: randomUUID(), modulos: ['MERCHANT'], nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', criadoPorNome: nome } })).id;
    usuarioId = (await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } })).id;
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await limparParceiros(db, perfil, parceiros);
      if (usuarioId) await db.user.delete({ where: { id: usuarioId } });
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
    if (!conexao.ok) throw new Error('Falha ao preparar conexão local.');
    const modulo = await cliente.integracaoConexaoModulo.create({
      data: { parceiroId, conexaoId: conexao.id, appId, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome },
    });
    await cliente.liberacaoDeModulo.create({ data: { parceiroId, modulo: 'integracao', liberado: true, mudadoPorNome: nome } });
    const dados = { parceiroId, lojaId, conexaoId: conexao.id, appId, moduloId: modulo.id, merchantId, usuarioId };
    const fila = cliente.cicloMerchantTest;
    const ctx = { cliente, parceiro, sessao: { userId: usuarioId, autorNome: nome },
      alcance: ALCANCE_FLOWFOODS, podeEscrever: true, bloqueio: null };
    const ler = async () => (await lerCicloMerchantTest(ctx, lojaId))!;
    const pedir = async (p: unknown, anterior?: string) => solicitarCicloMerchantTest(ctx, lojaId, anterior ?? (await ler()).anterior, p);
    const reservar = async () => (await reservarCiclo(cliente))!;
    return { dados, fila, cliente, ctx, ler, pedir, reservar };
  }

  it('no serviço a cópia antecede os PUT e só sai após o GET da grade restaurada', async () => {
    const q = await preparar();
    const { merchantId, appId, parceiroId } = q.dados;
    const s = simularCiclo(merchantId, appId);
    const copias: unknown[] = [];
    const deps = { ...s.deps, transporte: async (pedido: PedidoHttp) => {
      if (pedido.metodo === 'PUT') copias.push((await q.fila.findFirstOrThrow()).backup);
      return s.transporte(pedido);
    } };
    expect((await q.pedir(grade)).ok).toBe(true);
    await processarUmCicloMerchantTest(parceiroId, deps, db);
    const recibo = (await q.ler()).ultimo!;
    expect(recibo).toMatchObject({ situacao: 'CONFERIDO', acao: 'GRADE', recuperacao: false });
    expect(recibo.passos.filter(p => p.rota === 'HORARIOS').at(-1)).toMatchObject({ metodo: 'GET', http: 200 });
    expect(copias).toHaveLength(2);
    for (const copia of copias) expect(copia).toEqual({ tipo: 'GRADE', dia: grade.dia, original: s.grade });
    expect(s.estado.grade).toEqual(s.grade);
    expect((await q.fila.findFirstOrThrow()).backup).toBeNull();
    const total = s.pedidos.length;
    await processarUmCicloMerchantTest(parceiroId, deps, db);
    expect(s.pedidos).toHaveLength(total);
  }, 20_000);

  it.each([1, 2])('preserva a trava diante de dois GET antigos após o PUT %i da grade', async numero => {
    const q = await preparar();
    const { merchantId, appId, parceiroId } = q.dados;
    const s = simularCiclo(merchantId, appId);
    const copia = { tipo: 'GRADE', dia: grade.dia, original: s.grade };
    const escritas = () => s.pedidos.filter(p => p.metodo === 'PUT');
    const turnosAtuais = numero === 1 ? 8 : 7;
    const turnosAntigos = numero === 1 ? 7 : 8;
    let anterior = s.grade;
    let fase: 'interromper' | 'antiga' | 'atual' = 'interromper';
    const deps = { ...s.deps, transporte: async (pedido: PedidoHttp) => {
      if (pedido.url.endsWith('/opening-hours')) {
        if (pedido.metodo === 'PUT' && escritas().length + 1 === numero) {
          anterior = structuredClone(s.estado.grade);
        }
        if (pedido.metodo === 'GET' && escritas().length === numero) {
          if (fase === 'interromper') throw new Error('Releitura interrompida no simulador.');
          if (fase === 'antiga') return respostaCiclo(200, anterior);
        }
      }
      return s.transporte(pedido);
    } };
    const executar = async () => {
      await processarUmCicloMerchantTest(parceiroId, deps, db);
      return (await q.ler()).ultimo!.passos.filter(p => p.rota === 'HORARIOS');
    };
    expect((await q.pedir(grade)).ok).toBe(true);
    const inicio = await executar();
    expect(inicio.slice(-2)).toMatchObject([
      { metodo: 'PUT', http: 201, quantidade: turnosAtuais }, { metodo: 'GET', http: null },
    ]);
    const registro = await q.fila.findFirstOrThrow();
    expect(registro).toMatchObject({ situacao: 'RECUPERAR', backup: copia, posse: null });
    expect(s.estado.grade.shifts).toHaveLength(turnosAtuais);

    // A semana devolvida pelo cache é a anterior à última escrita aceita.
    fase = 'antiga';
    expect((await q.pedir(recuperar)).ok).toBe(true);
    const antigas = await executar();
    expect(antigas.map(p => [p.metodo, p.http, p.quantidade])).toEqual([
      ['GET', 200, turnosAntigos], ['GET', 200, turnosAntigos],
    ]);
    expect(escritas()).toHaveLength(numero);
    expect(s.estado.grade.shifts).toHaveLength(turnosAtuais);
    expect(await q.fila.findFirstOrThrow()).toMatchObject({
      id: registro.id, situacao: 'RECUPERAR', backup: copia, posse: null,
    });
    expect((await q.pedir(grade)).ok).toBe(false);
    expect(await q.reservar()).toBeNull();

    fase = 'atual';
    expect((await q.pedir(recuperar)).ok).toBe(true);
    const finais = await executar();
    expect(finais.map(p => [p.metodo, p.quantidade])).toEqual(numero === 1
      ? [['GET', 8], ['GET', 8], ['PUT', 7], ['GET', 7], ['GET', 7]]
      : [['GET', 7], ['GET', 7]]);
    expect(escritas()).toHaveLength(2);
    expect(s.estado.grade).toEqual(s.grade);
    const fim = await q.fila.findFirstOrThrow();
    expect(fim).toMatchObject({ id: registro.id, situacao: 'CONFERIDO', backup: null, posse: null });
    expect(fim.historico).toHaveLength(2);
    expect(await q.fila.count()).toBe(1);
  }, 20_000);

  it('serializa o pedido e a posse, vincula o próximo pedido ao último recibo', async () => {
    const q = await preparar();
    const { anterior } = await q.ler();
    const pedidos = await Promise.all([q.pedir(pausa, anterior), q.pedir(grade, anterior)]);
    expect(pedidos.filter(p => p.ok)).toHaveLength(1);
    const fila = await Promise.all([q.reservar(), q.reservar()]);
    const r = fila.find(Boolean)!;
    expect(fila.filter(Boolean)).toHaveLength(1);
    expect(await vigenteCiclo(q.cliente, r)).toBe(true);
    const original = await q.fila.findFirstOrThrow();
    expect(original.limiteEm.getTime() - original.solicitadoEm.getTime()).toBe(180_000);
    await concluirCiclo(q.cliente, r, { situacao: 'FALHOU', motivo: 'sem-conexao', passos: [] });
    expect(await q.reservar()).toBeNull();
    expect((await q.pedir(grade, anterior)).ok).toBe(false);
    expect((await q.pedir(grade)).ok).toBe(true);
    expect(await q.fila.count()).toBe(2);
  });

  it('recusa acesso sem liberação, troca de alvo, pedido manipulado e posse de outro operador', async () => {
    const q = await preparar(), outra = await preparar();
    const { lojaId } = q.dados;
    const { anterior } = await q.ler();
    expect((await solicitarCicloMerchantTest({ ...q.ctx, podeEscrever: false }, lojaId, anterior, grade)).ok).toBe(false);
    expect((await solicitarCicloMerchantTest(outra.ctx, lojaId, anterior, grade)).ok).toBe(false);
    for (const p of [{ ...grade, dia: 'INEXISTENTE' }, { ...pausa, idPausa: 'outra' }, recuperar, { acao: 'DELETE' }]) {
      expect((await q.pedir(p)).ok).toBe(false);
    }
    alvo.mockReturnValueOnce(false);
    expect((await q.pedir(pausa, anterior)).ok).toBe(false);
    await expect(q.fila.create({ data: { ...q.dados, ...pausa, usuarioId: 'ausente' } })).rejects.toThrow();
    expect((await q.pedir(pausa, anterior)).ok).toBe(true);
    const r = await q.reservar();
    expect(await vigenteCiclo(outra.cliente, r)).toBe(false);
    for (const troca of [{ appId: 'outro' }, { posse: randomUUID() }, { merchantId: outra.dados.merchantId }, { conflito: false }]) {
      expect(await vigenteCiclo(q.cliente, { ...r, ...troca })).toBe(false);
    }
    await expect(salvarBackupCiclo(q.cliente, { ...r, posse: randomUUID() }, backup)).rejects.toThrow();
    expect((await q.fila.findFirstOrThrow()).backup).toBeNull();
    expect(await outra.fila.count()).toBe(0);
  });

  it('só acrescenta o ID da pausa ao backup original e não expõe cópia ou posse na tela', async () => {
    const q = await preparar();
    await q.pedir(pausa);
    const r = await q.reservar();
    await expect(salvarBackupCiclo(q.cliente, r, identificada)).rejects.toThrow();
    await expect(salvarBackupCiclo(q.cliente, r, { ...backup, livre: 'descartar' })).rejects.toThrow();
    await salvarBackupCiclo(q.cliente, r, backup);
    const salvo = await q.fila.findFirstOrThrow();
    expect(salvo.backup).toEqual(backup);
    await expect(salvarBackupCiclo(q.cliente, r, backup)).rejects.toThrow();
    await expect(salvarBackupCiclo(q.cliente, r, { ...identificada, proposta: {
      ...backup.proposta, description: 'FlowFoods TEST ' + randomUUID() } })).rejects.toThrow();
    await salvarBackupCiclo(q.cliente, r, identificada);
    await expect(salvarBackupCiclo(q.cliente, r, { ...identificada, idPausa: 'outra' })).rejects.toThrow();
    await expect(q.fila.update({ where: { id: r.id }, data: { posse: randomUUID() } })).rejects.toThrow();
    expect((await q.fila.findFirstOrThrow()).backup).toEqual(identificada);
    const tela = JSON.stringify(await q.ler());
    for (const segredo of [r.posse, r.merchantId, backup.proposta.description, identificada.idPausa]) expect(tela).not.toContain(segredo);
  });

  it.each([true, false])('M1 preserva o ciclo ao diagnosticar pausa sem fuso (cópia em recuperação %s)', async comCopia => {
    const q = await preparar();
    const { lojaId, merchantId, appId, parceiroId } = q.dados;
    if (comCopia) {
      expect((await q.pedir(pausa)).ok).toBe(true);
      const r = await q.reservar();
      await salvarBackupCiclo(q.cliente, r, backup);
      await concluirCiclo(q.cliente, r, { situacao: 'RECUPERAR', motivo: 'pausa-divergente',
        passos: [passo('PAUSAS'), passo('PAUSAS', 201, 'POST')] });
    }
    const ciclo = await q.fila.findFirst();
    if (comCopia) expect(ciclo).toMatchObject({ situacao: 'RECUPERAR', backup, posse: null });
    else expect(ciclo).toBeNull();

    const s = simularCiclo(merchantId, appId);
    const { description, start, end } = backup.proposta;
    const registro = { id: 'pausa-oculta', description, start: start.slice(0, -1), end: end.slice(0, -1) };
    s.estado.pausas.push(registro);
    const ler = () => lerConsultaMerchantTest(q.ctx, lojaId);
    expect((await solicitarConsultaMerchantTest(q.ctx, lojaId, (await ler())!.anterior)).ok).toBe(true);
    await processarUmaConsultaMerchantTest(parceiroId, s.deps, db);

    const recibo = (await ler())!.recibo!;
    const etapas = ['LISTA', 'DETALHE', 'STATUS', 'PAUSAS'];
    if (comCopia) {
      etapas.push('HORARIOS');
      expect(recibo).toMatchObject({ situacao: 'CONFERIDA', motivo: null,
        resultado: { painel: { pausas: [{ inicio: start, fim: end }] } } });
    } else {
      expect(recibo).toMatchObject({ situacao: 'INCONCLUSIVA', motivo: 'pausas-local', resultado: { painel: null } });
    }
    expect(recibo.resultado?.chamadas).toEqual(etapas.map(etapa => ({ etapa, em: expect.any(String), http: 200 })));
    const tela = JSON.stringify(recibo);
    for (const valor of [merchantId, registro.id, description, JSON.stringify(registro.start), JSON.stringify(registro.end), 'token-sintetico']) {
      expect(tela).not.toContain(valor);
    }
    const chamadas = s.pedidos.filter(p => !p.url.endsWith('/oauth/token'));
    expect(chamadas.map(p => p.metodo)).toEqual(etapas.map(() => 'GET'));
    expect(s.estado.pausas).toEqual([registro]);
    expect(await q.fila.findFirst()).toEqual(ciclo);
    if (comCopia) expect((await q.pedir(grade)).ok).toBe(false);
  });

  it('após incerteza mantém o mesmo backup por duas recuperações e recusa a posse anterior', async () => {
    const q = await preparar();
    await q.pedir(pausa);
    const r = await q.reservar();
    await salvarBackupCiclo(q.cliente, r, backup);
    await concluirCiclo(q.cliente, r, { situacao: 'FALHOU', motivo: 'resposta-incerta',
      passos: [passo('PAUSAS'), passo('PAUSAS', 201, 'POST'), passo('STATUS')] });
    const incerto = await q.ler();
    expect(incerto.ultimo?.situacao).toBe('RECUPERAR');
    expect(await q.reservar()).toBeNull();
    expect((await q.pedir(grade)).ok).toBe(false);
    expect((await q.pedir(recuperar)).ok).toBe(true);
    const primeira = await q.reservar();
    expect((await q.ler()).ultimo?.recuperacao).toBe(true);
    expect(primeira).toMatchObject({ id: r.id, acao: 'PAUSA', backup });
    expect(primeira.posse).not.toBe(r.posse);
    await expect(salvarBackupCiclo(q.cliente, r, identificada)).rejects.toThrow();
    await salvarBackupCiclo(q.cliente, primeira, identificada);
    await concluirCiclo(q.cliente, primeira, { situacao: 'RECUPERAR', motivo: 'aguardar', passos: [passo('PAUSAS', 500)] });
    expect((await q.pedir(recuperar, incerto.anterior)).ok).toBe(false);
    expect((await q.pedir(recuperar)).ok).toBe(true);
    const segunda = await q.reservar();
    expect(segunda).toMatchObject({ id: r.id, acao: 'PAUSA', backup: identificada });
    await concluirCiclo(q.cliente, primeira, { situacao: 'CONFERIDO', motivo: null, passos: [passo('PAUSAS')] });
    expect(await vigenteCiclo(q.cliente, segunda)).toBe(true);
    await concluirCiclo(q.cliente, segunda, { situacao: 'CONFERIDO', motivo: null,
      passos: [passo('PAUSAS', 204, 'DELETE'), passo('PAUSAS'), passo('STATUS')] });
    expect(await q.fila.count()).toBe(1);
    const fim = await q.fila.findFirstOrThrow();
    expect(fim).toMatchObject({ situacao: 'CONFERIDO', posse: null, backup: null, motivo: null });
    expect(fim.historico).toHaveLength(2);
    expect((await q.pedir(recuperar)).ok).toBe(false);
    await expect(q.fila.delete({ where: { id: r.id } })).rejects.toThrow();
  });

  it('encerra sem recuperação quando o acesso foi revogado antes de salvar a cópia', async () => {
    const q = await preparar();
    await q.pedir(pausa);
    const r = await q.reservar();
    await q.cliente.loja.update({ where: { id: r.lojaId }, data: { ativa: false } });
    await expect(salvarBackupCiclo(q.cliente, r, backup)).rejects.toThrow();
    await concluirCiclo(q.cliente, r, { situacao: 'RECUPERAR', motivo: 'origem-indisponivel', passos: [] });
    expect(await q.fila.findFirstOrThrow()).toMatchObject({
      situacao: 'FALHOU', motivo: 'origem-indisponivel', backup: null, posse: null,
    });
    expect(await q.reservar()).toBeNull();
  });

  it('preserva o backup na revogação e aceita somente o ID retornado durante a posse', async () => {
    const q = await preparar();
    await q.pedir(pausa);
    const r = await q.reservar();
    await salvarBackupCiclo(q.cliente, r, backup);
    await q.cliente.loja.update({ where: { id: r.lojaId }, data: { ativa: false } });
    expect(await vigenteCiclo(q.cliente, r)).toBe(false);
    await salvarBackupCiclo(q.cliente, r, identificada);
    await concluirCiclo(q.cliente, r, { situacao: 'CONFERIDO', motivo: null, passos: [passo('PAUSAS')] });
    expect(await q.fila.findFirstOrThrow()).toMatchObject({ situacao: 'RECUPERAR', backup: identificada });
    expect(await q.ler()).toBeNull();
  });

  it('exige GET final de horários e mantém FALHOU com restauração comprovada', async () => {
    const q = await preparar();
    await q.pedir(grade);
    const r = await q.reservar();
    const original = { storeId: r.merchantId, shifts: [{ dayOfWeek: 'MONDAY', start: '11:00:00', duration: 360 }] };
    const copia = { tipo: grade.acao, dia: grade.dia, original };
    await expect(salvarBackupCiclo(q.cliente, r, { ...copia, dia: 'SATURDAY' })).rejects.toThrow();
    await expect(salvarBackupCiclo(q.cliente, r, { ...copia, original: { ...original, storeId: randomUUID() } })).rejects.toThrow();
    await salvarBackupCiclo(q.cliente, r, copia);
    await concluirCiclo(q.cliente, r, { situacao: 'CONFERIDO', motivo: null,
      passos: [passo('HORARIOS'), passo('HORARIOS', 201, 'PUT'), passo('PAUSAS')] });
    expect((await q.ler()).ultimo?.situacao).toBe('RECUPERAR');
    expect((await q.pedir(recuperar)).ok).toBe(true);
    const proxima = await q.reservar();
    await concluirCiclo(q.cliente, proxima, { situacao: 'FALHOU', motivo: 'ensaio-incompleto',
      passos: [passo('HORARIOS'), passo('PAUSAS')] });
    expect(await q.fila.findFirstOrThrow()).toMatchObject({ situacao: 'FALHOU', motivo: 'ensaio-incompleto', backup: null });
  });

  it.each([false, true])('expira sem reexecutar (backup salvo %s)', async salvo => {
    const q = await preparar();
    await q.pedir(pausa);
    const r = await q.reservar();
    if (salvo) await salvarBackupCiclo(q.cliente, r, backup);
    // Mover apenas os tempos da fixture no PostgreSQL local descartável.
    await db.$transaction(async tx => {
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "CicloMerchantTest" NO FORCE ROW LEVEL SECURITY`;
      await tx.$executeRaw`ALTER TABLE "CicloMerchantTest" DISABLE TRIGGER "CicloMerchantTest_confere"`;
      await tx.$executeRaw`UPDATE "CicloMerchantTest" SET "solicitadoEm"="solicitadoEm"-interval '181 seconds',
        "limiteEm"="limiteEm"-interval '181 seconds' WHERE id=${r.id} AND "parceiroId"=${r.parceiroId}`;
      await tx.$executeRaw`ALTER TABLE "CicloMerchantTest" ENABLE TRIGGER "CicloMerchantTest_confere"`;
      if (perfil.rls && !perfil.superusuario) await tx.$executeRaw`ALTER TABLE "CicloMerchantTest" FORCE ROW LEVEL SECURITY`;
    });
    expect(await vigenteCiclo(q.cliente, r)).toBe(false);
    expect(await q.reservar()).toBeNull();
    expect(await q.fila.findFirstOrThrow()).toMatchObject({
      situacao: salvo ? 'RECUPERAR' : 'FALHOU', motivo: 'prazo-vencido', posse: null, backup: salvo ? backup : null,
    });
    await concluirCiclo(q.cliente, r, { situacao: 'CONFERIDO', motivo: null, passos: [passo('PAUSAS')] });
    expect(await q.reservar()).toBeNull();
    expect((await q.pedir(grade)).ok).toBe(!salvo);
  });
});
