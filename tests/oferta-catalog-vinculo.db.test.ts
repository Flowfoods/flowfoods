import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lerOfertaFicha, listarOfertasFicha, listarLojasOfertasFicha, escolherProdutoOferta } from '@/lib/erp/ofertas-catalog-fichas';
import { ALCANCE_FLOWFOODS as gestor, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { desligarConexao, ligarConexao } from '@/lib/integracoes/core/conexoes';
import { registrarObservacaoOfertaFicha } from '@/lib/integracoes/ifood/oferta-ficha';
import type { ObservacaoOfertaCatalogTest } from '@/lib/integracoes/ifood/conferencia-catalog-item-test';
import type { OrigemMerchantTest } from '@/lib/integracoes/ifood/origem-merchant-test';
import { limparParceiros, perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const url = process.env.ERP_DB_TESTE;
const nome = 'Operação sintética', t1 = '2026-11-29T12:10:00.000Z', t2 = '2026-11-29T12:15:00.000Z', t3 = '2026-11-29T12:20:00.000Z';
describe.skipIf(!url)('Escolha auditável de um produto para oferta de catálogo TEST', () => {
  let db: PrismaClient, outra: PrismaClient, perfil: PerfilDoBanco, appId: string;
  const parceiros: string[] = [], apps: string[] = [];
  async function appSintetico() {
    const app = await db.integracaoApp.create({ data: { nome, provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST',
      clientId: randomUUID(), nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET', modulos: ['MERCHANT'], criadoPorNome: nome } });
    apps.push(app.id);
    return app.id;
  }
  beforeAll(async () => {
    if (!['localhost','127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('O ensaio exige PostgreSQL local.');
    db = new PrismaClient({ datasources: { db: { url } } });
    outra = new PrismaClient({ datasources: { db: { url } } });
    perfil = await perfilDoBanco(db);
    appId = await appSintetico();
  });
  afterAll(async () => {
    if (!db) return;
    try {
      if (parceiros.length) await limparParceiros(db,perfil,parceiros);
      if (appId) await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" DISABLE TRIGGER "IntegracaoApp_nao_apaga"');
        await tx.integracaoApp.deleteMany({ where: { id: { in: apps } } });
        await tx.$executeRawUnsafe('ALTER TABLE "IntegracaoApp" ENABLE TRIGGER "IntegracaoApp_nao_apaga"');
      });
    } finally { await outra?.$disconnect(); await db.$disconnect(); }
  });
  async function parceiro() {
    const p = await db.parceiroFlow.create({ data: { nome, slug: randomUUID(), status: 'ATIVO', homologacaoDeIntegracao: true } });
    parceiros.push(p.id);
    return doParceiro(p.id,db);
  }
  async function conectar(tx: ClienteDoParceiro, marcaId: string | null, lojaId?: string, merchantId: string = randomUUID(), app: string = appId): Promise<OrigemMerchantTest> {
    const parceiroId = tx.parceiroId;
    const loja = lojaId ?? (await tx.loja.create({ data: { parceiroId, nome: randomUUID(), slug: randomUUID() } })).id;
    const ligado = await ligarConexao(tx,{ lojaId: loja, marcaId: marcaId ?? undefined, idExterno: merchantId, nomeExterno: nome, ambiente: 'TEST', provedor: 'IFOOD' },{ nome });
    if (!ligado.ok) throw new Error('Falha na conexão sintética.');
    await tx.integracaoConexaoModulo.create({ data: { parceiroId, conexaoId: ligado.id, appId: app, modulo: 'MERCHANT', estado: 'AUTORIZADO', criadoPorNome: nome } });
    return { lojaId: loja, marcaId, merchantId, appId: app, ambiente: 'TEST', conexaoId: ligado.id, marcaAtiva: true };
  }
  function observar(f: OrigemMerchantTest): ObservacaoOfertaCatalogTest {
    const itemId = randomUUID();
    return { ambiente: 'TEST', appId, merchantId: f.merchantId, itemId, itemContextoId: randomUUID(), catalogoId: 'menu', grupoId: 'grupo',
      contexto: 'DEFAULT', categoriaId: 'categoria', nome: 'Prato do canal', codigoExterno: null, preco: 20, statusCatalogo: 'AVAILABLE',
      statusCategoria: 'AVAILABLE', statusItem: 'AVAILABLE', statusContexto: 'AVAILABLE', listagem: 'presente', observadoEm: t1,
      consultaSha256: createHash('sha256').update(JSON.stringify([appId,f.merchantId,'menu',itemId,'DEFAULT'])).digest('hex') };
  }
  async function produto(tx: ClienteDoParceiro, marcaId: string | null, opcoes: { tipo?: 'PRATO'|'PRE_PREPARO'; ativo?: boolean; canal?: boolean; fichaAtiva?: boolean } = {}) {
    const parceiroId = tx.parceiroId;
    const ficha = await tx.fichaTecnica.create({ data: { parceiroId, nome: randomUUID(), tipo: opcoes.tipo ?? 'PRATO', ativa: opcoes.fichaAtiva,
      rendimentoMilesimos: 1000, unidadeRendimento: 'UN' } });
    const p = await tx.produtoVenda.create({ data: { parceiroId, fichaId: ficha.id, nome: randomUUID(), marcaId, ativo: opcoes.ativo } });
    if (opcoes.canal !== undefined) await tx.produtoCanal.create({ data: { parceiroId, produtoId: p.id, canal: 'IFOOD', ativo: opcoes.canal } });
    return p;
  }
  async function capturar(tx: ClienteDoParceiro, f: OrigemMerchantTest, o: ObservacaoOfertaCatalogTest) {
    const r = await registrarObservacaoOfertaFicha(tx,f,o);
    if (!('ofertaId' in r)) throw new Error('Falha na observação sintética: ' + r.situacao);
    return r.ofertaId;
  }
  const autor = { nome: 'Gestor sintético', usuarioId: 'gestor-sintetico' };

  it('permite escolha explícita sem SKU, substituição e remoção; reenvio e operação concorrente preservam histórico', async () => {
    const tx = await parceiro(), f = await conectar(tx,null), o = observar(f);
    const [a,b] = await Promise.all([produto(tx,null),produto(tx,null)]);
    const ofertaId = await capturar(tx,f,o);
    const e = { ofertaId, lojaId: f.lojaId, produtoId: a.id, revisaoOferta: 1, revisaoVinculo: 0 };
    const concorrente = doParceiro(tx.parceiroId,outra);
    const primeiros = await Promise.all([escolherProdutoOferta(tx,gestor,e,autor),escolherProdutoOferta(concorrente,gestor,{...e,produtoId:b.id},autor)]);
    expect(primeiros.map(r=>r.situacao).sort()).toEqual(['conflito','vinculado']);
    const escolhido = primeiros[0].situacao === 'vinculado' ? a : b, seguinte = escolhido.id === a.id ? b : a;
    expect(await escolherProdutoOferta(tx,gestor,{...e,produtoId:escolhido.id},autor)).toEqual({ situacao: 'repetido' });
    const antes = await lerOfertaFicha(tx,gestor,f.lojaId,ofertaId);
    expect(antes).toMatchObject({ revisaoVinculo: 1, produtoVinculado:{id:escolhido.id},historico:[{acao:'VINCULOU',produtoAntes:null,produtoDepois:escolhido.nome}] });
    expect(await escolherProdutoOferta(tx,gestor,{...e,produtoId:seguinte.id,revisaoVinculo:1},autor)).toEqual({ situacao: 'vinculado' });
    await registrarObservacaoOfertaFicha(tx,f,{...o,statusItem:'UNAVAILABLE',observadoEm:t2});
    expect(await escolherProdutoOferta(tx,gestor,{...e,produtoId:escolhido.id,revisaoVinculo:2,revisaoOferta:2},autor)).toEqual({ situacao: 'indisponivel' });
    const remover = {...e,produtoId:null,revisaoVinculo:2,revisaoOferta:2};
    expect(await escolherProdutoOferta(tx,gestor,remover,autor)).toEqual({situacao:'removido'});
    expect(await escolherProdutoOferta(tx,gestor,remover,autor)).toEqual({situacao:'repetido'});
    const depois = await lerOfertaFicha(tx,gestor,f.lojaId,ofertaId);
    expect(depois?.historico.map(h=>h.acao)).toEqual(['REMOVEU','SUBSTITUIU','VINCULOU']);
    expect(depois?.historico[1]).toMatchObject({produtoAntes:escolhido.nome,produtoDepois:seguinte.nome,autorNome:autor.nome});
    expect(await tx.produtoVenda.count()).toBe(2);
    expect(await tx.produtoCanal.count()).toBe(0);
  });

  it('substitui o contexto corrente sem transferir a escolha; leitura concorrente ou antiga não reativa o anterior', async () => {
    const tx = await parceiro(), f = await conectar(tx,null), o = observar(f), p = await produto(tx,null);
    const antigo = await capturar(tx,f,o);
    const e = { lojaId:f.lojaId,ofertaId:antigo,produtoId:p.id,revisaoOferta:1,revisaoVinculo:0 };
    await escolherProdutoOferta(tx,gestor,e,autor);
    const alterado = {...o,itemContextoId:randomUUID(),observadoEm:t2};
    const simultaneos = await Promise.all([registrarObservacaoOfertaFicha(tx,f,alterado),registrarObservacaoOfertaFicha(doParceiro(tx.parceiroId,outra),f,alterado)]);
    expect(simultaneos.map(r=>r.situacao).sort()).toEqual(['registrada','repetida']);
    expect(await registrarObservacaoOfertaFicha(tx,f,{...o,observadoEm:t2})).toEqual({situacao:'invalida'});
    expect(await registrarObservacaoOfertaFicha(tx,f,o)).toMatchObject({situacao:'anterior'});
    expect(await lerOfertaFicha(tx,gestor,f.lojaId,antigo)).toMatchObject({atual:false,vendavel:false,vendavelNaLeitura:true,produtoVinculado:{id:p.id},revisaoOferta:2});
    const atuais = await listarOfertasFicha(tx,gestor,f.lojaId);
    expect(atuais.filter(r=>r.vendavel)).toMatchObject([{ itemContextoId:alterado.itemContextoId,produtoVinculado:null }]);
    expect(await escolherProdutoOferta(tx,gestor,{...e,produtoId:null,revisaoVinculo:1},autor)).toEqual({situacao:'conflito'});
    expect(await tx.ofertaCatalogFicha.count()).toBe(2);
  });

  it('isola rede, loja, marca e alcance; revalida parceiro, módulo, ficha e canal ao escolher', async () => {
    const tx=await parceiro(), outro=await parceiro(), parceiroId=tx.parceiroId;
    const marca = await tx.marca.create({ data:{parceiroId,nome:'Marca da origem'} });
    const diferente = await tx.marca.create({ data:{parceiroId,nome:'Outra marca'} });
    const f=await conectar(tx,marca.id), outraLoja=await conectar(tx,null), o=observar(f), ofertaId=await capturar(tx,f,o);
    const daCasa=await produto(tx,null), daMarca=await produto(tx,marca.id);
    const invalidos=await Promise.all([produto(tx,diferente.id),produto(outro,null),produto(tx,marca.id,{ativo:false}),
      produto(tx,marca.id,{canal:false}),produto(tx,null,{fichaAtiva:false}),produto(tx,null,{tipo:'PRE_PREPARO'})]);
    const limitado:Alcance={...gestor,nivel:'LOJA',lojas:[outraLoja.lojaId]};
    const visualizador:Alcance={...gestor,nivel:'LOJA',lojas:[f.lojaId],permissoes:new Set(['fichas.ver'])};
    const e={lojaId:f.lojaId,ofertaId,produtoId:daCasa.id,revisaoOferta:1,revisaoVinculo:0};
    expect(await listarLojasOfertasFicha(tx,limitado)).toMatchObject([{id:outraLoja.lojaId}]);
    expect(await listarOfertasFicha(tx,limitado,f.lojaId)).toEqual([]);
    expect(await lerOfertaFicha(tx,gestor,outraLoja.lojaId,ofertaId)).toBeNull();
    expect(await lerOfertaFicha(outro,gestor,f.lojaId,ofertaId)).toBeNull();
    expect(await escolherProdutoOferta(tx,limitado,e,autor)).toEqual({situacao:'indisponivel'});
    expect(await escolherProdutoOferta(tx,visualizador,e,autor)).toEqual({situacao:'indisponivel'});
    expect((await lerOfertaFicha(tx,visualizador,f.lojaId,ofertaId))?.produtos.map(p=>p.id).sort()).toEqual([daCasa.id,daMarca.id].sort());
    for (const p of invalidos) expect(await escolherProdutoOferta(tx,gestor,{...e,produtoId:p.id},autor)).toEqual({situacao:'produto-inelegivel'});
    await tx.integracaoConexaoModulo.updateMany({where:{conexaoId:f.conexaoId},data:{estado:'NAO_SOLICITADO'}});
    expect(await lerOfertaFicha(tx,gestor,f.lojaId,ofertaId)).toBeNull();
    expect(await escolherProdutoOferta(tx,gestor,e,autor)).toEqual({situacao:'indisponivel'});
    expect(await registrarObservacaoOfertaFicha(tx,f,{...o,observadoEm:t2})).toEqual({situacao:'origem-indisponivel'});
    expect(await tx.historicoAlteracao.count({where:{entidade:'OfertaCatalogFicha'}})).toBe(0);
  });

  it('conserva a identidade em reconexão da mesma marca; outra marca recebe oferta sem vínculo e sem histórico herdado', async () => {
    const tx=await parceiro(), f=await conectar(tx,null), o=observar(f), p=await produto(tx,null), ofertaId=await capturar(tx,f,o);
    expect(await escolherProdutoOferta(tx,gestor,{lojaId:f.lojaId,ofertaId,produtoId:p.id,revisaoOferta:1,revisaoVinculo:0},autor)).toMatchObject({situacao:'vinculado'});
    await desligarConexao(tx,f.conexaoId,nome);
    const nova=await conectar(tx,null,f.lojaId,f.merchantId);
    expect(await lerOfertaFicha(tx,gestor,f.lojaId,ofertaId)).toBeNull();
    expect(await capturar(tx,nova,{...o,observadoEm:t2})).toBe(ofertaId);
    expect(await lerOfertaFicha(tx,gestor,f.lojaId,ofertaId)).toMatchObject({revisaoOferta:2,produtoVinculado:{id:p.id}});
    await desligarConexao(tx,nova.conexaoId,nome);
    const marca = await tx.marca.create({data:{parceiroId:tx.parceiroId,nome:'Nova marca'}});
    const outraMarca=await conectar(tx,marca.id,f.lojaId,f.merchantId);
    const novoId=await capturar(tx,outraMarca,{...o,observadoEm:t3});
    expect(novoId).not.toBe(ofertaId);
    expect(await listarOfertasFicha(tx,gestor,f.lojaId)).toMatchObject([{id:novoId,produtoVinculado:null}]);
    expect(await lerOfertaFicha(tx,gestor,f.lojaId,novoId)).toMatchObject({historico:[],revisaoVinculo:0});
  });

  it('preserva proveniência e autoria da oferta aposentada por uma nova conexão/app, mesmo após revogação do anterior', async () => {
    const tx=await parceiro(), a=await conectar(tx,null), original=observar(a), p=await produto(tx,null);
    const id=await capturar(tx,a,original);
    await escolherProdutoOferta(tx,gestor,{lojaId:a.lojaId,ofertaId:id,produtoId:p.id,revisaoOferta:1,revisaoVinculo:0},autor);
    // A aposentadoria isolada falha no commit, inclusive para quem tem acesso à escrita.
    await expect(tx.ofertaCatalogFicha.update({where:{id},data:{atual:false,revisaoOferta:{increment:1}}})).rejects.toThrow();
    await desligarConexao(tx,a.conexaoId,nome);
    const b=await conectar(tx,null,a.lojaId,a.merchantId,await appSintetico());
    const proxima={...original,appId:b.appId,itemContextoId:randomUUID(),observadoEm:t2,
      consultaSha256:createHash('sha256').update(JSON.stringify([b.appId,b.merchantId,original.catalogoId,original.itemId,original.contexto])).digest('hex')};
    const novaId=await capturar(tx,b,proxima);
    expect(novaId).not.toBe(id);
    expect(await tx.ofertaCatalogFicha.findUnique({where:{id}})).toMatchObject({appId:a.appId,conexaoId:a.conexaoId,atual:false,
      observadoEm:new Date(t1),consultaSha256:original.consultaSha256,produtoId:p.id,revisaoVinculo:1});
    expect(await tx.ofertaCatalogFicha.findUnique({where:{id:novaId}})).toMatchObject({appId:b.appId,conexaoId:b.conexaoId,atual:true,
      observadoEm:new Date(t2),consultaSha256:proxima.consultaSha256,produtoId:null,revisaoVinculo:0});
    const historico=await tx.historicoAlteracao.findMany({where:{entidade:'OfertaCatalogFicha',entidadeId:id}});
    expect(historico).toHaveLength(1);
    expect(historico[0].depois).toMatchObject({autorUsuarioId:autor.usuarioId,observadoEm:t1,consultaSha256:original.consultaSha256,
      consulta:{appId:a.appId,conexaoId:a.conexaoId,itemContextoId:original.itemContextoId}});
  });
});
