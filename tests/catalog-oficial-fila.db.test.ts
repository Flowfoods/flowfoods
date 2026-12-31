import { randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { doParceiro } from '@/lib/erp/tenant';
import { ligarConexao, mudarModulo } from '@/lib/integracoes/core/conexoes';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const nome = 'QA de catálogo oficial';
const operacoes = [
  'CRIAR_CATEGORIA', 'CRIAR_SIMPLES', 'CRIAR_COMPOSTO', 'PRECO_ITEM',
  'PRECO_OPCAO', 'PAUSAR_OPCAO', 'PAUSAR_SIMPLES', 'PAUSAR_COMPOSTO',
  'OFICIAL_CATEGORIA', 'OFICIAL_ITEM', 'OFICIAL_GRUPO', 'OFICIAL_EDITAR_ITEM',
  'OFICIAL_EDITAR_OPCAO', 'OFICIAL_PRECO_ITEM', 'OFICIAL_PRECO_OPCAO',
  'OFICIAL_PAUSAR_OPCAO', 'OFICIAL_PAUSAR_ITEM',
];

function recibo(...metodos: string[]) {
  const inicio = new Date().toISOString();
  return { mensagem: 'Conferência de teste', chamadas: metodos.map(metodo => ({
    metodo, inicio, ms: 0, tentativa: 1, etapa: 'teste', requestId: metodo === 'GET' ? null : randomUUID(),
    http: metodo === 'GET' ? 200 : metodo === 'POST' ? 201 : 204,
  })) };
}

describe.skipIf(!url)('fila do catálogo oficial no PostgreSQL', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, appId: string;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Use um banco de teste local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    const app = await db.integracaoApp.create({ data: { provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST',
      nome, clientId: randomUUID(), nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT'], criadoPorNome: nome } });
    appId = app.id;
  });
  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db, perfil, parceiros);
      if (appId) await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.delete({ where: { id: appId } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await db.$disconnect(); }
  });

  async function preparar(anteriores = 8, usuarioId = randomUUID() as string) {
    const p = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    parceiros.push(p.id);
    const cliente = doParceiro(p.id, db), parceiroId = p.id;
    const loja = await cliente.loja.create({ data: { parceiroId, nome, slug: randomUUID() } });
    const merchantId = randomUUID();
    const conexao = await ligarConexao(cliente, { provedor: 'IFOOD', ambiente: 'TEST', idExterno: merchantId,
      nomeExterno: nome, lojaId: loja.id }, { nome });
    if (!conexao.ok) throw new Error('Conexão sintética inválida.');
    const conexaoId = conexao.id;
    const vinculo = await cliente.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId, appId,
      modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome } });
    expect(await mudarModulo(cliente, vinculo.id, 'ativar', nome)).toMatchObject({ ok: true });
    const oferta = await cliente.ofertaCatalogFicha.create({ data: { parceiroId, lojaId: loja.id, conexaoId,
      appId, ambiente: 'TEST', merchantId, catalogoId: randomUUID(), grupoId: randomUUID(), contexto: 'DEFAULT',
      itemId: randomUUID(), itemContextoId: randomUUID(), produtoPrincipalIfoodId: randomUUID(), categoriaId: randomUUID(),
      identidade: 'a'.repeat(64), conteudoSha256: 'b'.repeat(64), consultaSha256: 'c'.repeat(64),
      observadoEm: new Date(), vendavel: true } });
    const fila = cliente.gestaoCatalogTest;
    const lote = randomUUID(), anterior = randomUUID(), categoriaId = randomUUID();
    const ids = Array.from({ length: 7 }, () => randomUUID());
    const vinculos = [ids[0] + ':DEFAULT', ids[0] + ':item:' + randomUUID(), ids[3] + ':status',
      ids[5] + ':preco', ids[5] + ':opcao:' + randomUUID()];
    const prefixo = 'data:image/jpeg;base64,';
    const foto = prefixo.padEnd(350_000, 'A');
    function dados(etapa: number): Prisma.InputJsonObject {
      if (etapa < 9) return { lote };
      if (etapa === 9) return { ids };
      if (etapa === 11) return { foto, segundaFoto: prefixo.padEnd(350_000, 'B') };
      if (etapa < 14) return { foto };
      if (etapa < 16) return { centavos: etapa === 14 ? 2490 : 300 };
      return {};
    }
    function provaDe(etapa: number, ...metodos: string[]) {
      const imagens = [merchantId + '/item-' + etapa + '.jpg'];
      if (etapa === 11) imagens.push(merchantId + '/opcao.jpg');
      return { ...recibo(...metodos), ...(etapa === 9 ? { categoriaId } : {}),
        ...(etapa >= 10 && etapa <= 13 ? { imagens } : {}), ...(etapa >= 12 ? { vinculos } : {}) };
    }
    const solicitar = (etapa: number, extras: Partial<Prisma.GestaoCatalogTestUncheckedCreateInput> = {}) =>
      fila.create({ data: { parceiroId, conexaoId, ofertaId: oferta.id, consultaSha256: oferta.consultaSha256,
        usuarioId, dados: dados(etapa), etapa, operacao: operacoes[etapa - 1], ...extras } });
    const iniciar = async ({ id }: { id: string }) => {
      await fila.update({ where: { id }, data: { estado: 'EM_EXECUCAO', iniciadoEm: new Date() } });
      return (prova: Prisma.InputJsonObject, estado = 'CONFIRMADO') => fila.update({
        where: { id }, data: { estado, concluidoEm: new Date(), recibo: prova },
      });
    };
    for (let i = 1; i <= anteriores; i++) {
      const concluir = await iniciar(await solicitar(i));
      await concluir(i === 1 ? { categoriaId: anterior } : {});
    }
    return { cliente, fila, oferta, anterior, solicitar, iniciar, provaDe, ids, vinculoId: vinculo.id };
  }

  it('protege a reserva por loja, exige administrador e confere a volta dos quatro recursos', async () => {
    const usuarioId = (await db.user.create({ data: { email: randomUUID() + '@example.invalid', role: 'ADMIN' } })).id;
    try {
      const { cliente, oferta, solicitar, iniciar, provaDe } = await preparar(8, usuarioId);
      const { parceiroId, merchantId } = oferta;
      const gravar = () => cliente.cicloCatalogoTest.create({ data: { usuarioId, parceiroId, merchantId,
        ofertaId: oferta.id, plano: 'a'.repeat(64) } });
      await expect(gravar()).rejects.toThrow();
      const operacoes = [['POST'], ['POST','PUT'], ['POST','POST','PUT'], ['POST','PATCH'], ['POST','PATCH'],
        ['PATCH'], ['PATCH'], ['PATCH'], ['PATCH']];
      for (const [i, metodos] of operacoes.entries()) {
        const etapa = 9 + i;
        const concluir = await iniciar(await solicitar(etapa));
        const prova = provaDe(etapa, 'GET', ...metodos, 'GET');
        await concluir(etapa === 17 ? { ...prova, vinculos: [] } : prova);
      }
      await expect(gravar()).rejects.toThrow();
      await cliente.liberacaoDeModulo.create({ data: { parceiroId, modulo: 'integracao', liberado: true, mudadoPorNome: nome } });
      await db.user.delete({ where: { id: usuarioId } });
      await expect(gravar()).rejects.toThrow();
      await db.user.create({ data: { id: usuarioId, email: randomUUID() + '@example.invalid', role: 'ADMIN' } });
      const duplo = await Promise.allSettled([gravar(), gravar()]);
      expect(duplo.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      const fila = cliente.cicloCatalogoTest;
      const { id } = await fila.findFirstOrThrow({ where: { merchantId } });
      const outro = await preparar(0);
      expect(await outro.cliente.cicloCatalogoTest.count({ where: { id } })).toBe(0);
      const mudar = (estado: string, motivo: string | null = null) =>
        fila.update({ where: { id }, data: { estado, motivo } });
      await mudar('EXECUTANDO');
      const passos: Prisma.InputJsonObject[] = [];
      const passo = (valor: Prisma.InputJsonObject) =>
        fila.update({ where: { id }, data: { passos: [...passos, valor] } });
      async function anexar(valor: Prisma.InputJsonObject) {
        await passo(valor);
        passos.push(valor);
      }
      await expect(mudar('CONFIRMADO')).rejects.toThrow();
      const hash = 'b'.repeat(64);
      await anexar({ tipo: 'INICIAL', hash, inversa: false, estados: JSON.stringify(Array.from({ length: 4 }, () =>
        [randomUUID(), ['AVAILABLE', 'AVAILABLE']])) });
      await expect(fila.update({ where: {id}, data: { passos: [] } })).rejects.toThrow();
      for (const [i, indice] of [0,1,2,3,3,2,1,0].entries()) {
        await anexar({ tipo: 'INTENCAO', indice, status: i < 4 ? 'UNAVAILABLE' : 'AVAILABLE' });
        await expect(mudar('BLOQUEADO', 'falha')).rejects.toThrow();
        await anexar({ tipo: 'LEITURA', indice, http: 204, mudou: true, aceito: true });
      }
      await expect(mudar('RESTAURADO', 'incompleto')).rejects.toThrow();
      await anexar({ tipo: 'FINAL', hash });
      const validar = async (historico: Prisma.InputJsonObject[], completo = true) => {
        const [r] = await cliente.sql<{ ok:boolean }>`SELECT erp_catalogo_test_prova(${JSON.stringify(historico)}::jsonb,${completo}) AS ok`;
        return r.ok;
      };
      expect(await validar(passos)).toBe(true);
      const negativa = { tipo: 'LEITURA', indice: 0, http: 422, mudou: false, aceito: false };
      const recusa = (leitura = negativa) => [passos[0], passos[1], leitura, passos[17]];
      expect(await validar(recusa(), false)).toBe(true);
      expect(await validar(recusa())).toBe(false);
      expect(await validar(recusa({ ...negativa, http: 500 }), false)).toBe(false);
      expect(await validar(recusa({ ...negativa, mudou: true }), false)).toBe(false);
      expect(await validar([...passos.slice(0,-1), { tipo: 'FINAL', hash: 'c'.repeat(64) }])).toBe(false);
      expect(await validar([...Array(17).fill({}), passos[17]])).toBe(false);
      const inversa = passos.map((p,i) => {
        if (i===0) return { ...p, inversa:true, estados:JSON.stringify(Array.from({length:4}, () =>
          [randomUUID(), ['AVAILABLE','UNAVAILABLE']])) };
        if (i===17) return p;
        return { ...p, indice:3-Number(p.indice), ...(p.tipo==='INTENCAO' &&
          { status:p.status==='UNAVAILABLE'?'AVAILABLE':'UNAVAILABLE' }) };
      });
      expect(await validar(inversa)).toBe(true);
      expect(await validar([inversa[0], ...passos.slice(1)])).toBe(false);
      await mudar('CONFIRMADO');
      await expect(mudar('EXECUTANDO')).rejects.toThrow();
      await expect(gravar()).rejects.toThrow();
    } finally {
      await db.user.delete({ where: { id: usuarioId } });
    }
  }, 30_000);

  const leitura = { tentativa: 2, operacao: 'OFICIAL_CONFERIR' };
  const retomada = { tentativa: 2 };
  const leituraAposRetomada = { tentativa: 3, operacao: 'OFICIAL_CONFERIR' };

  async function ateEdicoes() {
    const contexto = await preparar();
    const { solicitar, iniciar, provaDe } = contexto;
    const etapas = [['POST'], ['POST', 'PUT'], ['POST', 'POST', 'PUT'], ['POST', 'PATCH'], ['POST', 'PATCH']];
    const foto = 'data:image/jpeg;base64,AAAA';
    for (const [i, escritas] of etapas.entries()) {
      const dados = i === 2 ? { foto, segundaFoto: foto } : { foto };
      const concluir = await iniciar(await solicitar(9 + i, i === 0 ? {} : { dados }));
      await concluir(provaDe(9 + i, 'GET', ...escritas, 'GET'));
    }
    return contexto;
  }

  function falhaDeLeitura(http = 502, quantidade = 3) {
    const chamadas = Array.from({ length: quantidade }, (_, i) => ({
      etapa: ['lojas', 'catálogos', 'categorias'][i] ?? 'revalidar catálogo',
      metodo: 'GET', tentativa: 1, inicio: new Date().toISOString(), ms: 0,
      http: i === quantidade - 1 ? http : 200, requestId: i ? randomUUID() : null,
    }));
    return { mensagem: 'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.', chamadas };
  }

  it('retoma uma vez os PATCH após falha GET e preserva a escrita incerta na tentativa 3', async () => {
    const { solicitar, iniciar, provaDe, fila } = await ateEdicoes();
    for (const etapa of [14, 15, 16, 17]) {
      const primeira = await solicitar(etapa);
      const falhar = await iniciar(primeira);
      const falha = falhaDeLeitura(etapa === 14 ? 502 : etapa === 15 ? 503 : 504, etapa === 14 ? 3 : 35);
      const raizes = { precoItem: 2490, ...(etapa >= 16 ? { precoOpcao: 300 } : {}),
        ...(etapa === 17 ? { statusOpcao: 'UNAVAILABLE' } : {}) };
      await falhar(etapa === 14 ? falha : { ...falha, vinculos: provaDe(etapa).vinculos!, raizes }, 'FALHA');
      await expect(solicitar(etapa, leitura)).rejects.toThrow();
      await expect(solicitar(etapa, leituraAposRetomada)).rejects.toThrow();
      await expect(solicitar(etapa, { ...retomada, usuarioId: randomUUID() })).rejects.toThrow();
      await expect(solicitar(etapa, { ...retomada, consultaSha256: 'd'.repeat(64) })).rejects.toThrow();
      await expect(solicitar(etapa, { ...retomada, dados: { centavos: 123 } })).rejects.toThrow();
      const segunda = await solicitar(etapa, retomada);
      const concluir = await iniciar(segunda);
      const prova = provaDe(etapa, 'GET', 'PATCH', 'GET');
      if (etapa === 14) {
        await concluir(prova);
        await expect(solicitar(etapa, leituraAposRetomada)).rejects.toThrow();
      } else {
        const incerto = { ...prova, raizes };
        await concluir(incerto, 'INCERTO');
        await expect(solicitar(etapa, { tentativa: 3 })).rejects.toThrow();
        const conferir = await iniciar(await solicitar(etapa, leituraAposRetomada));
        const leituraPura = provaDe(etapa, 'GET', 'GET');
        await expect(conferir(provaDe(etapa, 'GET', 'PATCH', 'GET'))).rejects.toThrow();
        await expect(conferir({ ...leituraPura, vinculos: [] })).rejects.toThrow();
        await expect(conferir({ ...leituraPura, raizes })).rejects.toThrow();
        await conferir(leituraPura);
        expect(await fila.findFirst({ where: { id: segunda.id } })).toMatchObject({ estado: 'INCERTO', recibo: incerto });
      }
      await expect(solicitar(etapa, retomada)).rejects.toThrow();
      expect(await fila.findFirst({ where: { id: primeira.id } })).toMatchObject({ estado: 'FALHA', recibo: falha });
    }
    expect(await fila.count({ where: { estado: 'CONFIRMADO' } })).toBe(17);
  });

  it.each(['POST', 'PATCH', 'PUT', 'mensagem', 'ordem', 'terceira', 'sem requestId', 'tempo', 'excesso',
    'extra', 'pendente', 'status', 'incerto', 'segunda falha'])('recusa retomada indevida após %s', async caso => {
    const { solicitar, iniciar, provaDe } = await ateEdicoes();
    const concluir = await iniciar(await solicitar(14));
    const falha = falhaDeLeitura(caso === 'status' ? 500 : 502, caso === 'excesso' ? 36 : 3);
    const [a, b, c] = falha.chamadas;
    if (['POST', 'PATCH', 'PUT'].includes(caso)) c.metodo = caso;
    if (caso === 'mensagem') falha.mensagem += '!';
    if (caso === 'ordem') [a.etapa, b.etapa] = [b.etapa, a.etapa];
    if (caso === 'terceira') c.etapa = 'conferir item';
    if (caso === 'sem requestId') Reflect.deleteProperty(b, 'requestId');
    if (caso === 'tempo') c.inicio = new Date(0).toISOString();
    if (caso === 'extra') Object.assign(b, { dado: true });
    if (caso === 'pendente') a.http = 503;
    await concluir(falha, caso === 'incerto' ? 'INCERTO' : 'FALHA');
    if (caso === 'segunda falha') {
      const segunda = await iniciar(await solicitar(14, retomada));
      await segunda(falhaDeLeitura(), 'FALHA');
    }
    await expect(solicitar(14, retomada)).rejects.toThrow();
    if (caso === 'incerto') {
      const reconferir = await iniciar(await solicitar(14, leitura));
      await reconferir(provaDe(14, 'GET', 'GET'), 'INCERTO');
    }
    await expect(solicitar(14, leituraAposRetomada)).rejects.toThrow();
  });

  it('isola a fila por parceiro e preserva a intenção original', async () => {
    const { solicitar, fila } = await preparar();
    const segundo = await preparar(0);
    const { id, ofertaId, conexaoId } = await solicitar(9);
    expect(await segundo.fila.findFirst({ where: { id } })).toBeNull();
    if (perfil.rls) {
      expect(await segundo.cliente.sql`SELECT id FROM "GestaoCatalogTest" WHERE id=${id}`).toEqual([]);
    }
    await expect(segundo.solicitar(9, { ofertaId, conexaoId })).rejects.toThrow();
    await expect(fila.update({ where: { id }, data: {
      estado: 'EM_EXECUCAO', iniciadoEm: new Date(), dados: { ids: segundo.ids },
    } })).rejects.toThrow();
    await expect(fila.deleteMany({ where: { id } })).rejects.toThrow();
    expect(await fila.findFirst({ where: { id } })).toMatchObject({ estado: 'PENDENTE' });
  });

  it('preserva os oito passos e exige a mesma origem, o mesmo autor e uma categoria nova', async () => {
    const { solicitar, iniciar, oferta, anterior, ids } = await preparar(7);
    await expect(solicitar(9)).rejects.toThrow();
    const concluirOitava = await iniciar(await solicitar(8));
    await concluirOitava({});
    await expect(solicitar(9, { usuarioId: randomUUID() })).rejects.toThrow();
    await expect(solicitar(9, { solicitadoEm: new Date(0) })).rejects.toThrow();
    await expect(solicitar(9, { consultaSha256: 'd'.repeat(64) })).rejects.toThrow();
    await expect(solicitar(9, { operacao: 'OFICIAL_ITEM' })).rejects.toThrow();
    await expect(solicitar(9, { dados: { ids: Array(7).fill(ids[0]) } })).rejects.toThrow();
    await expect(solicitar(9, leitura)).rejects.toThrow();
    await expect(solicitar(9, { tentativa: 2 })).rejects.toThrow();
    const concluir = await iniciar(await solicitar(9));
    const prova = recibo('GET', 'POST', 'GET');
    await expect(concluir(prova)).rejects.toThrow();
    for (const categoriaId of [oferta.categoriaId, anterior.toUpperCase(), 'inválida', ids[0]]) {
      await expect(concluir({ ...prova, categoriaId })).rejects.toThrow();
    }
    const foraDaJanela = prova.chamadas.map(c => ({ ...c, inicio: new Date(0).toISOString() }));
    await expect(concluir({ ...prova, chamadas: foraDaJanela, categoriaId: randomUUID() })).rejects.toThrow();
    await concluir({ ...prova, categoriaId: randomUUID() });
    await expect(solicitar(9, leitura)).rejects.toThrow();
  });

  it('valida os uploads, a única escrita por etapa e as leituras de abertura e fechamento', async () => {
    const { solicitar, iniciar, fila, provaDe } = await preparar();
    const escritas = [['POST'], ['POST', 'PUT'], ['POST', 'POST', 'PUT'], ['POST', 'PATCH'],
      ['POST', 'PATCH'], ['PATCH'], ['PATCH'], ['PATCH'], ['PATCH']];
    for (const [indice, metodos] of escritas.entries()) {
      const etapa = 9 + indice;
      await expect(solicitar(etapa, { dados: { centavos: -1 } })).rejects.toThrow();
      if (etapa === 10) {
        await expect(solicitar(etapa, { dados: { foto: 'data:image/jpeg;base64,'.padEnd(350_001, 'A') } })).rejects.toThrow();
      }
      const concluir = await iniciar(await solicitar(etapa));
      const prova = provaDe(etapa, 'GET', ...metodos, 'GET');
      if (etapa === 10) await expect(concluir({ ...prova, imagens: [randomUUID() + '/a.jpg'] })).rejects.toThrow();
      if (etapa === 11) await expect(concluir({ ...prova, imagens: prova.imagens!.slice(1) })).rejects.toThrow();
      if (etapa === 11) await expect(concluir({ ...prova, vinculos: [] })).rejects.toThrow();
      if (etapa === 12) {
        await expect(concluir({ ...prova, vinculos: [randomUUID() + ':status'] })).rejects.toThrow();
        await expect(concluir({ ...prova, vinculos: [prova.vinculos![0] + ':erro'] })).rejects.toThrow();
        await expect(concluir({ ...prova, vinculos: Array(16).fill(prova.vinculos![0]) })).rejects.toThrow();
      }
      const falhou = prova.chamadas.map((c, i) => i === 1 ? { ...c, http: 500 } : c);
      await expect(concluir({ ...prova, chamadas: falhou })).rejects.toThrow();
      await expect(concluir({ ...prova, chamadas: prova.chamadas.slice(1) })).rejects.toThrow();
      await expect(concluir({ ...prova, chamadas: prova.chamadas.slice(0, -1) })).rejects.toThrow();
      await expect(concluir(provaDe(etapa, 'GET', ...metodos.slice(1), 'GET'))).rejects.toThrow();
      await expect(concluir(provaDe(etapa, 'GET', ...metodos, 'PATCH', 'GET'))).rejects.toThrow();
      if (etapa === 14) {
        await concluir(prova, 'INCERTO');
        const conferir = await iniciar(await solicitar(etapa, leitura));
        const consulta = provaDe(etapa, 'GET', 'GET');
        await expect(conferir({ ...consulta, vinculos: [] })).rejects.toThrow();
        await conferir(consulta);
      } else {
        await concluir(etapa === 17 ? { ...prova, vinculos: [] } : prova);
      }
    }
    expect(await fila.count({ where: { estado: 'CONFIRMADO' } })).toBe(17);
    await expect(solicitar(18, { operacao: 'OFICIAL_PAUSAR_ITEM' })).rejects.toThrow();
  });

  it('após incerteza, aceita uma reconferência com os mesmos dados e somente GET', async () => {
    const { solicitar, iniciar, fila, provaDe } = await preparar();
    const original = await solicitar(9);
    const prova = provaDe(9, 'GET', 'POST');
    const encerrar = await iniciar(original);
    await encerrar(prova, 'INCERTO');
    await expect(solicitar(9)).rejects.toThrow();
    await expect(solicitar(10)).rejects.toThrow();
    await expect(solicitar(9, { ...leitura, dados: { ids: Array.from({ length: 7 }, () => randomUUID()) } })).rejects.toThrow();
    await expect(solicitar(9, { ...leitura, tentativa: 3 })).rejects.toThrow();
    const conferir = await iniciar(await solicitar(9, leitura));
    for (const estado of ['CONFIRMADO', 'INCERTO', 'FALHA']) {
      await expect(conferir(provaDe(9, 'GET', 'POST', 'GET'), estado)).rejects.toThrow();
    }
    await expect(conferir({ ...recibo('GET', 'GET'), categoriaId: randomUUID() })).rejects.toThrow();
    await expect(conferir(provaDe(9))).rejects.toThrow();
    await conferir(provaDe(9, 'GET', 'GET'));
    await expect(solicitar(9, leitura)).rejects.toThrow();
    expect(await fila.findFirst({ where: { id: original.id } })).toMatchObject({ estado: 'INCERTO', recibo: prova });
    const upload = await iniciar(await solicitar(10));
    await upload(provaDe(10, 'GET', 'POST', 'PUT'), 'INCERTO');
    const conferirUpload = await iniciar(await solicitar(10, leitura));
    await expect(conferirUpload(provaDe(12, 'GET', 'GET'))).rejects.toThrow();
    await conferirUpload(provaDe(10, 'GET', 'GET'));
    const falha = await iniciar(await solicitar(11));
    await falha(recibo(), 'FALHA');
    await expect(solicitar(11, leitura)).rejects.toThrow();
  });

  it('bloqueia confirmação após pausa do módulo, mas encerra o trabalho interrompido', async () => {
    const { solicitar, iniciar, cliente, vinculoId, provaDe } = await preparar();
    const encerrar = await iniciar(await solicitar(9));
    await encerrar(provaDe(9, 'GET', 'POST'), 'INCERTO');
    const conferir = await iniciar(await solicitar(9, leitura));
    expect(await mudarModulo(cliente, vinculoId, 'pausar', nome)).toMatchObject({ ok: true });
    await expect(conferir(provaDe(9, 'GET', 'GET'))).rejects.toThrow();
    expect(await conferir(recibo(), 'INCERTO')).toMatchObject({ estado: 'INCERTO' });
  });
});
