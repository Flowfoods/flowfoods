import { JPG_LIMPO, PNG_LIMPO } from './erp-fotos-teste';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { tipoPelosBytes } from '@/lib/erp/foto';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { revisarOcorrencias, registrarOcorrencia } from '@/lib/erp/ocorrencias-catalog';
import { prepararVinculos, salvarNaGrade } from '@/lib/erp/oferta-ficha-integrada';
import { gravarDetalheCatalog } from '@/lib/integracoes/core/detalhe-catalog';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { gravarInventario } from '@/lib/integracoes/core/inventario-salvo';
import { capturarCatalogDetalhado } from '@/lib/integracoes/ifood/captura-catalog-detalhada';
import type { ReciboCatalog } from '@/lib/integracoes/ifood/leitura-catalog-producao';
import { identificarLeituraCatalog, consumirLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { criarAppCatalog, criarLojaCatalog, criarVinculoCatalog, limparCenarioCatalog } from './ifood-catalog-producao-apoio';
import { perfilDoBanco, type PerfilDoBanco } from './erp-db-apoio';

const teste = vi.hoisted(() => ({ db: null as PrismaClient | null }));
vi.mock('@/lib/erp/base', () => ({ baseDoErp: () => teste.db }));
vi.mock('@/lib/db', async original => {
  const modulo = await original<typeof import('@/lib/db')>();
  return { ...modulo, get prisma() { return modulo.travarTenant(teste.db!); } };
});
const url = process.env.ERP_DB_TESTE;
const porcao = { porcaoMg: 20000, composicao: 'Bacon em tiras, uma porção', equivalenciaConferida: true };
const criar = { ...porcao, acao: 'CRIAR' };
const status = 'AVAILABLE' as const;

describe.skipIf(!url)('Ocorrências do catálogo com duas vitrines sintéticas', () => {
  let db: PrismaClient, perfil: PerfilDoBanco, app: Awaited<ReturnType<typeof criarAppCatalog>>;
  const parceiros: string[] = [];
  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Somente banco local de teste.');
    db = new PrismaClient({ datasources: { db: { url } } });
    teste.db = db;
    perfil = await perfilDoBanco(db);
    app = await criarAppCatalog(db);
  });
  afterAll(async () => {
    if (!db) return;
    try { await limparCenarioCatalog(db, perfil, parceiros, app?.id); } finally { await db.$disconnect(); }
  }, 60_000);

  async function vitrine(loja: Awaited<ReturnType<typeof criarLojaCatalog>>, preco = 4.5) {
    const { parceiroId, cliente, lojaId } = loja;
    const { alvo, modulo: { id: moduloId } } = await criarVinculoCatalog(loja, app, { nomeMarca: randomUUID() });
    const origem = await buscarOrigemCatalogProducao(alvo, db);
    if (!origem) throw new Error('Origem inválida');
    const autorizar = async () => {
      const autorizacaoId = randomUUID();
      const pedido = { autorizacaoId, operacao: 'IMPORTAR_INVENTARIO', origem };
      await cliente.autorizacaoLeituraCatalog.create({ data: {
        id: autorizacaoId, parceiroId, moduloId, autorId: 'operador', origemSha256: identificarLeituraCatalog(pedido),
        expiraEm: new Date(Date.now() + 60_000),
      } });
      expect(await consumirLeituraCatalog(pedido, db)).not.toBeNull();
      return autorizacaoId;
    };
    const autorizacaoId = await autorizar();
    const id = randomUUID(), produtoId = randomUUID(), grupoId = randomUUID();
    const categoriaId = randomUUID(), itemContextoId = randomUUID();
    const item = { id, produtoId, itemContextoId, status, nome: 'Sanduíche', nomeProduto: 'Sanduíche', codigoExterno: null };
    const categoria = { id: categoriaId, nome: 'Lanches', status, itens: [item] };
    expect(await gravarInventario(origem, autorizacaoId, { catalogoId: 'cat', grupoId: null, categorias: [categoria] }, db)).toBe(true);
    const ctx: ContextoDoParceiro = {
      sessao: { userId: 'operador', autorNome: 'Revisão sintética' }, alcance: ALCANCE_FLOWFOODS,
      parceiro: await db.parceiroFlow.findUniqueOrThrow({ where: { id: parceiroId } }), cliente, podeEscrever: true, bloqueio: null,
    };
    const options = ['Bacon', 'Bacon duplo', 'Sem cebola', 'Bacon'].map(name => ({
      id: randomUUID(), name, status, productId: randomUUID(), price: { value: preco },
      contextModifiers: [{ catalogContext: 'DEFAULT', optionContextId: randomUUID() }],
    }));
    const detalhe = {
      item: { id, type: 'DEFAULT', productId: produtoId, categoryId: categoriaId, status,
        contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: itemContextoId }] },
      products: [{ id: produtoId, name: item.nome, imagePath: 'imagens/lanche.png', optionGroups: [{ id: grupoId }] },
        ...options.map(o => ({ id: o.productId, name: o.name }))],
      options, optionGroups: [{ id: grupoId, name: 'Extras', status, optionGroupType: 'OFFER_UNIT', optionIds: options.map(o => o.id) }],
    };
    const envelope = { versao: 2, origem: { parceiroId, lojaId, moduloId, marcaId: alvo.marcaId,
      merchantId: alvo.merchantId, catalogId: 'cat', groupId: null },
    categorias: [{ categoria: { id: categoriaId, name: 'Lanches', status }, detalhes: [detalhe] }] };
    const fonte = { autorizacaoId, envelope };
    const consultar = () => revisarOcorrencias(ctx, moduloId, fonte);
    const tela = await consultar();
    if (!tela) throw new Error('Revisão não disponível');
    const escolher = (i: number, dados: object, versao = 0) =>
      ({ revisao: tela.revisao, chave: tela.linhas[i].chave, versao, ...dados });
    const confirmar = (i: number, dados: object, versao = 0) => registrarOcorrencia(ctx, moduloId, fonte, escolher(i, dados, versao));
    return { ctx, fonte, tela, consultar, confirmar, escolher, moduloId, detalhe, origem, autorizar };
  }

  async function capturar({ fonte, detalhe, origem, autorizar }: Awaited<ReturnType<typeof vitrine>>) {
    const { categoria } = fonte.envelope.categorias[0];
    const { item, products } = detalhe;
    const respostas = [
      [{ catalogId: 'cat', context: ['DEFAULT'], status, modifiedAt: 1 }],
      [categoria], { categoryId: categoria.id, items: [item], products }, detalhe,
    ];
    const recibos: ReciboCatalog[] = [];
    const sha = (valor: string) => createHash('sha256').update(valor).digest('hex');
    const autorizacaoId = await autorizar();
    const dados = await capturarCatalogDetalhado(fonte.envelope.origem, async caminho => {
      const resposta = respostas.shift();
      if (!resposta) throw new Error('Recurso sintético inesperado');
      recibos.push({ recurso: sha(caminho), resposta: sha(JSON.stringify(resposta)), http: 200, inicio: new Date().toISOString() });
      return resposta;
    });
    expect(await gravarDetalheCatalog(origem, autorizacaoId, dados, recibos, db)).toBe(true);
    return autorizacaoId;
  }

  it('mantém a oferta desvinculada após nova captura sem perder a versão ou exigir outra remoção', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const v = await vitrine(loja);
    const { ctx } = v;
    const primeira = await capturar(v);
    const grade = await lerGradeCardapio(ctx);
    const revisao = await prepararVinculos(ctx, undefined, grade);
    const oferta = grade.linhas[0].chave;
    const decisao = revisao?.decisoes.find(d => d.oferta === oferta);
    if (!revisao || !decisao) throw new Error('Oferta sintética indisponível');
    const { chave } = decisao;
    const salvar = (pedido: object) => salvarNaGrade(ctx, undefined, revisao.vitrine, { chave, revisao: revisao.revisao, ...pedido });
    const receita = { ...criar, composicao: 'Pão e hambúrguer', porcaoMg: 200000 };
    expect((await salvar({ ...receita, versao: 0 })).ok).toBe(true);
    const remover = { acao: 'REMOVER', motivo: 'Separar receitas' };
    expect((await salvar({ ...remover, versao: 1 })).ok).toBe(true);
    const complemento = revisao.decisoes.find(d => d.oferta !== oferta);
    if (!complemento) throw new Error('Complemento sintético indisponível');
    expect((await salvar({ ...criar, chave: complemento.chave, versao: 0 })).ok).toBe(true);

    const segunda = await capturar(v);
    expect(segunda).not.toBe(primeira);
    const atual = await lerGradeCardapio(ctx);
    const nova = await prepararVinculos(ctx, undefined, atual);
    if (!nova) throw new Error('Revisão sintética indisponível');
    expect(atual.linhas.find(l => l.chave === oferta)?.ficha).toBeNull();
    expect(nova.decisoes.find(d => d.oferta === oferta)).toMatchObject({ chave, versao: 2, revisar: false });
    expect(nova.decisoes.find(d => d.oferta === complemento.oferta)).toMatchObject({ versao: 1, revisar: true });
    expect((await salvar({ ...remover, versao: 2, revisao: nova.revisao })).ok).toBe(false);
    const pedido = { ...receita, nomeInterno: 'Sanduíche novo', motivo: 'Outra receita', versao: 2 };
    expect((await salvar(pedido)).ok).toBe(false);
    expect((await salvar({ ...pedido, revisao: nova.revisao })).ok).toBe(true);
    expect((await lerGradeCardapio(ctx)).linhas.find(l => l.chave === oferta)?.ficha?.nome).toBe('Sanduíche novo');
    expect(await ctx.cliente.ocorrenciaCatalogFicha.findMany({
      where: { chave }, orderBy: { versao: 'asc' }, select: { versao: true, acao: true, autorizacaoId: true },
    })).toEqual([
      { versao: 1, acao: 'CRIAR', autorizacaoId: primeira },
      { versao: 2, acao: 'REMOVER', autorizacaoId: primeira },
      { versao: 3, acao: 'CRIAR', autorizacaoId: segunda },
    ]);
  }, 30_000);

  it('avisa na grade sobre foto comercial pendente ao criar, vincular e reenviar sem bytes da imagem', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const v = await vitrine(loja);
    const { ctx } = v;
    await capturar(v);
    const aviso = ' Foto comercial pendente. A imagem do iFood não foi copiada.';
    for (const acao of ['CRIAR', 'VINCULAR'] as const) {
      const grade = await lerGradeCardapio(ctx);
      const revisao = await prepararVinculos(ctx, undefined, grade);
      if (!revisao) throw new Error('Grade sintética indisponível');
      const decisao = revisao.decisoes.find(d => d.oferta === grade.linhas[0].chave);
      if (!decisao) throw new Error('Oferta sintética indisponível');
      const pedido = {
        acao, chave: decisao.chave, versao: decisao.versao, revisao: revisao.revisao,
        porcaoMg: 200000, composicao: 'Pão e hambúrguer', equivalenciaConferida: true,
        ...(acao === 'VINCULAR' && { fichaId: revisao.candidatas[0].id, fichaRevisao: revisao.candidatas[0].fichaRevisao }),
      };
      const salvar = () => salvarNaGrade(ctx, undefined, revisao.vitrine, pedido);
      expect(await salvar()).toEqual({ ok: true, mensagem: 'Decisão registrada no ERP.' + aviso });
      expect(await salvar()).toEqual({ ok: true, mensagem: 'Decisão já registrada.' + aviso });
      const linha = (await lerGradeCardapio(ctx)).linhas[0];
      expect(linha).toMatchObject({ fotoComercialPendente: true, ficha: { nome: 'Sanduíche' } });
      expect(linha.miniaturaComercial).toBeUndefined();
      expect(JSON.stringify(linha)).not.toContain('lanche.png');
    }
    expect(await loja.cliente.fichaTecnica.count()).toBe(1);
    expect(await loja.cliente.ocorrenciaCatalogFicha.findMany({
      orderBy: { versao: 'asc' }, select: { acao: true, fotoHash: true, miniatura: true },
    })).toEqual([{ acao: 'CRIAR', fotoHash: null, miniatura: null }, { acao: 'VINCULAR', fotoHash: null, miniatura: null }]);
  });

  it('cria uma única ficha incompleta, exige equivalência e preserva os preços de cada ocorrência', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const a = await vitrine(loja), b = await vitrine(loja, 0);
    const { cliente } = loja;
    const repetido = await Promise.all([a.confirmar(1, criar), a.confirmar(1, criar)]);
    expect(repetido.every(r => r.ok)).toBe(true);
    // O complemento não tem referência de imagem. Não prometer uma foto pendente.
    expect(repetido.map(r => r.mensagem)).toEqual(expect.arrayContaining(['Decisão registrada no ERP.', 'Decisão já registrada.']));
    expect(await cliente.fichaTecnica.count()).toBe(1);
    const ficha = await cliente.fichaTecnica.findFirstOrThrow({ include: { itens: true } });
    expect(ficha.itens).toEqual([]);
    const vincular = { ...porcao, acao: 'VINCULAR', fichaId: ficha.id, fichaRevisao: (await b.consultar())!.candidatas[0].fichaRevisao };
    expect((await b.confirmar(1, vincular)).ok).toBe(true);
    expect((await a.confirmar(2, { ...vincular, porcaoMg: 40000, motivo: 'Porção distinta' })).ok).toBe(false);
    expect((await a.confirmar(4, { ...vincular, composicao: 'Outro ingrediente' })).ok).toBe(false);
    expect((await a.confirmar(2, { ...criar, porcaoMg: 40000 })).ok).toBe(true);
    expect((await a.confirmar(3, { acao: 'MONTAGEM', motivo: 'Retirada sem consumo próprio' })).ok).toBe(true);
    expect(await cliente.fichaTecnica.count()).toBe(2);
    const linhas = (await a.consultar())!.linhas;
    expect(linhas).toHaveLength(5);
    expect(linhas[1]).toMatchObject({ fichaId: ficha.id, incompleta: true, versao: 1, preco: 4.5 });
    expect(linhas[2].fichaId).not.toBe(ficha.id);
    expect(linhas[3]).toMatchObject({ fichaId: null, montagem: true });
    expect(linhas[4]).toMatchObject({ fichaId: null, versao: 0 });
    expect((await b.consultar())!.linhas[1]).toMatchObject({ fichaId: ficha.id, preco: 0 });
    expect((await a.confirmar(1, { acao: 'REMOVER', motivo: 'Revisão manual' }, 1)).ok).toBe(true);
    expect((await a.consultar())!.linhas[1].fichaId).toBeNull();
    expect((await b.consultar())!.linhas[1].fichaId).toBe(ficha.id);
    expect(await cliente.ocorrenciaCatalogFicha.count()).toBe(5);
    expect(await cliente.fichaTecnica.count()).toBe(2);
    expect((await a.confirmar(1, criar)).ok).toBe(false);
    expect(linhas[1]).toMatchObject({ principal: 'Sanduíche', grupo: 'Extras', opcaoId: a.detalhe.options[0].id });
    expect(linhas[1].opcaoId).not.toBe(linhas[4].opcaoId);
    expect((await b.consultar())!.candidatas.find(f => f.id === ficha.id)).toMatchObject({ porcaoMg: 20000, composicao: porcao.composicao });
    const maior = { ...criar, nomeInterno: 'Bacon 40 g', porcaoMg: 40000 };
    expect((await a.confirmar(4, maior)).ok).toBe(false);
    expect((await a.confirmar(4, { ...maior, motivo: 'Homônimo com porção diferente' })).ok).toBe(true);
    const extra = await cliente.ocorrenciaCatalogFicha.findFirstOrThrow({ where: { chave: linhas[4].chave } });
    expect(extra).toMatchObject({ nome: 'Bacon', fichaNome: 'Bacon 40 g', porcaoMg: 40000 });
    expect(extra.fichaId).not.toBe(ficha.id);
    a.detalhe.options[0].price.value = 4.575;
    expect(await a.consultar()).toBeNull();
  });

  it('bloqueia outra rede, vitrine, captura, catálogo ou contexto e uma revisão sem permissão', async () => {
    const l = await criarLojaCatalog(db, parceiros), outra = await criarLojaCatalog(db, parceiros);
    const a = await vitrine(l), b = await vitrine(outra);
    const envio = a.escolher(1, criar);
    expect((await registrarOcorrencia(b.ctx, a.moduloId, a.fonte, envio)).ok).toBe(false);
    expect((await registrarOcorrencia(a.ctx, a.moduloId, b.fonte, envio)).ok).toBe(false);
    expect((await registrarOcorrencia({ ...a.ctx, podeEscrever: false }, a.moduloId, a.fonte, envio)).ok).toBe(false);
    expect((await registrarOcorrencia(a.ctx, a.moduloId, { ...a.fonte, autorizacaoId: randomUUID() }, envio)).ok).toBe(false);
    expect((await a.confirmar(1, { ...criar, equivalenciaConferida: false })).ok).toBe(false);
    expect((await a.confirmar(0, { acao: 'MONTAGEM', motivo: 'Sem ficha' })).ok).toBe(false);
    expect((await b.confirmar(1, criar)).ok).toBe(true);
    const fichaId = (await b.consultar())!.linhas[1].fichaId;
    expect((await a.confirmar(1, { ...porcao, acao: 'VINCULAR', fichaId, fichaRevisao: (await b.consultar())!.candidatas[0].fichaRevisao })).ok).toBe(false);
    a.fonte.envelope.origem.catalogId = 'outra';
    expect((await a.confirmar(1, criar)).ok).toBe(false);
    a.fonte.envelope.origem.catalogId = 'cat';
    a.detalhe.options[0].contextModifiers[0].optionContextId = randomUUID();
    expect((await a.confirmar(1, criar)).ok).toBe(false);
    expect(await l.cliente.ocorrenciaCatalogFicha.count()).toBe(0);
    expect(await l.cliente.fichaTecnica.count()).toBe(0);
  });

  it('separa o salão sem prova, mantém item e opções padrão e rejeita gravação fora da captura', async () => {
    const loja = await criarLojaCatalog(db, parceiros), a = await vitrine(loja);
    const itemContextId = randomUUID(), optionContextId = randomUUID();
    a.detalhe.item.contextModifiers.push({ catalogContext: 'INDOOR', itemContextId });
    a.detalhe.options[0].contextModifiers.push({ catalogContext: 'INDOOR', optionContextId });
    const mista = await a.consultar();
    expect(mista?.linhas).toEqual(a.tela.linhas);
    expect(mista?.pendencias).toEqual([{
      itemId: a.detalhe.item.id, categoriaId: a.detalhe.item.categoryId,
      contexto: 'INDOOR', itemContextoId: itemContextId, nome: 'Sanduíche',
      complementos: 4, motivo: 'Contexto sem confirmação na captura.',
    }]);
    expect(a.tela.pendencias).toEqual([]);
    expect(mista?.revisao).not.toBe(a.tela.revisao);
    expect((await a.confirmar(1, criar)).ok).toBe(false);
    const decisao = { ...a.escolher(1, criar), revisao: mista!.revisao };
    const gravar = (v: object) => registrarOcorrencia(a.ctx, a.moduloId, a.fonte, v);
    expect((await gravar({ ...decisao, contexto: 'INDOOR' })).ok).toBe(false);
    expect((await gravar({ ...decisao, chave: '0'.repeat(64) })).ok).toBe(false);
    expect((await gravar(decisao)).ok).toBe(true);
    expect(await loja.cliente.ocorrenciaCatalogFicha.findMany({
      select: { contexto: true, opcaoContextoId: true },
    })).toEqual([{ contexto: 'DEFAULT', opcaoContextoId: a.detalhe.options[0].contextModifiers[0].optionContextId }]);
    a.detalhe.item.contextModifiers[0].itemContextId = randomUUID();
    expect(await a.consultar()).toBeNull();
    expect((await gravar(decisao)).ok).toBe(false);
  });

  it('guarda a foto comercial autorizada por versão, sem trocar receita ou preço', async () => {
    const loja = await criarLojaCatalog(db, parceiros), a = await vitrine(loja);
    const foto = (bytes: Uint8Array) => ({ url: 'https://fotos.example.invalid/imagens/lanche.png',
      bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
    const fonte = { ...a.fonte, hostDeFotos: 'fotos.example.invalid', foto: foto(PNG_LIMPO) };
    const salvar = async (f: typeof fonte, acao: object, versao: number) => {
      const previa = await revisarOcorrencias(a.ctx, a.moduloId, f);
      if (!previa) return false;
      return (await registrarOcorrencia(a.ctx, a.moduloId, f, { ...a.escolher(0, acao, versao), revisao: previa.revisao })).ok;
    };
    for (const falha of [{ sha256: '0'.repeat(64) }, { url: 'https://fotos.example.invalid.evil/imagens/lanche.png' },
      { url: 'https://fotos.example.invalid/outra.png' }, foto(new Uint8Array([1, 2, 3]))]) {
      expect(await salvar({ ...fonte, foto: { ...fonte.foto, ...falha } }, criar, 0)).toBe(false);
    }
    expect(await salvar(fonte, { ...criar, composicao: 'Pão e hambúrguer', porcaoMg: 200000 }, 0)).toBe(true);
    const ficha = await loja.cliente.fichaTecnica.findFirstOrThrow();
    const fichaId = ficha.id;
    const nova = { ...fonte, foto: foto(JPG_LIMPO) };
    const acao = { ...porcao, composicao: 'Pão e hambúrguer', porcaoMg: 200000, acao: 'VINCULAR', fichaId, fichaRevisao: (await a.consultar())!.candidatas[0].fichaRevisao };
    expect(await salvar(nova, acao, 1)).toBe(true);
    const versoes = await loja.cliente.ocorrenciaCatalogFicha.findMany({ orderBy: { versao: 'asc' } });
    expect(versoes.map(v => v.fotoHash)).toEqual([fonte.foto.sha256, nova.foto.sha256]);
    expect(versoes.every(v => v.miniatura?.length && v.foto?.length && v.fichaId === fichaId)).toBe(true);
    expect(await loja.cliente.fichaTecnica.findFirstOrThrow()).toEqual(ficha);
    expect(await loja.cliente.produtoCanal.count()).toBe(0);
  });

  it('vincula a cópia do iFood por URL ou caminho da própria vitrine e preserva a receita e a foto manual', async () => {
    const loja = await criarLojaCatalog(db, parceiros);
    const { cliente, parceiroId } = loja;
    const a = await vitrine(loja), b = await vitrine(loja);
    const insumo = await cliente.insumo.create({ data: {
      parceiroId, nome: 'Hambúrguer', unidade: 'KG', conteudoMilesimos: 1000, precoEmbalagemCentavos: 3500,
    } });
    const ficha = await cliente.fichaTecnica.create({ data: {
      parceiroId, nome: 'Sanduíche', tipo: 'PRATO', rendimentoMilesimos: 1000, unidadeRendimento: 'UN',
      descricao: 'Receita da cozinha', fotoArquivo: 'a'.repeat(32) + '.jpg', fotoMime: 'image/jpeg', fotoBytes: JPG_LIMPO.length,
    } });
    await cliente.fichaItem.create({ data: {
      parceiroId, fichaId: ficha.id, insumoId: insumo.id, quantidadeMilesimos: 200,
    } });
    const relerFicha = () => cliente.fichaTecnica.findFirstOrThrow({ where: { id: ficha.id }, include: { itens: true } });
    const antes = await relerFicha();
    const hostDeFotos = 'static-images.ifood.com.br';
    const sha256 = createHash('sha256').update(PNG_LIMPO).digest('hex');
    for (const [vitrineAtual, outra, absoluta] of [[a, b, true], [b, a, false]] as const) {
      const { ctx, moduloId, fonte } = vitrineAtual;
      const preparar = (pasta: string) => {
        const caminho = pasta + '/Lanche-1.png';
        const url = 'https://' + hostDeFotos + '/pratos/' + caminho;
        const copia = { ...structuredClone(fonte), hostDeFotos, foto: { url, bytes: PNG_LIMPO, sha256 } };
        Object.assign(copia.envelope.categorias[0].detalhes[0].products[0], { imagePath: absoluta ? url : caminho });
        return copia;
      };
      const { merchantId } = fonte.envelope.origem;
      const propria = preparar(merchantId);
      const cruzada = preparar(outra.fonte.envelope.origem.merchantId);
      // Mesmo que a URL e o caminho coincidam, a origem cruzada já recusa a prévia.
      expect(await revisarOcorrencias(ctx, moduloId, cruzada)).toBeNull();
      const salvar = async (copia: typeof propria) => {
        const previa = await revisarOcorrencias(ctx, moduloId, propria);
        if (!previa) throw new Error('Revisão sintética indisponível');
        return registrarOcorrencia(ctx, moduloId, copia, {
          acao: 'VINCULAR', chave: previa.linhas[0].chave, versao: 0, revisao: previa.revisao,
          fichaId: ficha.id, fichaRevisao: previa.candidatas[0].fichaRevisao,
          composicao: 'Hambúrguer', porcaoMg: 200000, equivalenciaConferida: true,
        });
      };
      // Revalidar também se a troca ocorreu depois da prévia.
      expect((await salvar(cruzada)).ok).toBe(false);
      expect((await salvar({ ...propria, foto: cruzada.foto })).ok).toBe(false);
      expect((await salvar({ ...propria, foto: { ...propria.foto, bytes: JPG_LIMPO } })).ok).toBe(false);
      expect(await cliente.ocorrenciaCatalogFicha.count({ where: { moduloId } })).toBe(0);
      expect(await salvar(propria)).toEqual({ ok: true, mensagem: 'Decisão registrada no ERP.' });
      expect(await salvar(propria)).toEqual({ ok: true, mensagem: 'Decisão já registrada.' });
      const evento = await cliente.ocorrenciaCatalogFicha.findFirstOrThrow({ where: { moduloId } });
      expect(evento).toMatchObject({ merchantId, fichaId: ficha.id, versao: 1, fotoMime: 'image/png', fotoHash: sha256 });
      expect(evento.foto).toEqual(PNG_LIMPO);
      expect(evento.miniatura && tipoPelosBytes(evento.miniatura)).toBe('webp');
      expect(await relerFicha()).toEqual(antes);
    }
    expect(await cliente.fichaTecnica.count()).toBe(1);
    expect(await cliente.ocorrenciaCatalogFicha.count()).toBe(2);
  });

  it('exige justificativa para nomes diferentes e mantém a escolha auditável e imutável', async () => {
    const loja = await criarLojaCatalog(db, parceiros), a = await vitrine(loja);
    const ficha = await loja.cliente.fichaTecnica.create({ data: {
      parceiroId: loja.parceiroId, nome: 'Porção da casa', tipo: 'PRATO', rendimentoMilesimos: 1000, unidadeRendimento: 'UN',
    } });
    const acao = { ...porcao, acao: 'VINCULAR', fichaId: ficha.id, fichaRevisao: (await a.consultar())!.candidatas[0].fichaRevisao };
    expect((await a.confirmar(1, acao)).ok).toBe(false);
    const motivo = 'Manter nome interno da cozinha';
    expect((await a.confirmar(1, { ...acao, motivo })).ok).toBe(true);
    const evento = await loja.cliente.ocorrenciaCatalogFicha.findFirstOrThrow();
    expect(evento).toMatchObject({ nome: 'Bacon', fichaNome: ficha.nome, motivo, autorId: 'operador', fichaId: ficha.id });
    await expect(loja.cliente.ocorrenciaCatalogFicha.create({ data: {
      ...evento, versao: 2, opcaoId: randomUUID(),
    } })).rejects.toThrow();
    await expect(loja.cliente.ocorrenciaCatalogFicha.deleteMany({})).rejects.toThrow();
    await expect(loja.cliente.ocorrenciaCatalogFicha.updateMany({ data: { motivo: 'reescrita' } })).rejects.toThrow();
  });
});
