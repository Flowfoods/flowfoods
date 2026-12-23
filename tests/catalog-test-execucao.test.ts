import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { executarEtapaCatalogTeste } from '@/lib/integracoes/ifood/catalog-test-execucao';
import { planoCatalogTeste, type LinhaCatalog } from '@/lib/integracoes/ifood/catalog-test-plano';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import { FalhaDeRede, type PedidoHttp, type RespostaHttp, type Transporte } from '@/lib/integracoes/ifood/transporte';
import { PNG_LIMPO } from './erp-fotos-teste';

const app: AppDeIntegracao = {
  id: 'app-sintetico', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'Teste local', clientId: 'cliente-teste', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const env = {
  SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
  IFOOD_TEST_CLIENT_SECRET: 'segredo-sintetico', INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64),
};
const id = (n: number) => 'abcd0000-0000-4000-8000-' + String(n).padStart(12, '0');
const loja = id(1), outra = id(2);
const alvo = { appId: app.id, merchantId: loja, catalogoId: 'catalogo-test', itemId: id(3) };
const lote = id(4);
const etapa: LinhaCatalog = { etapa: 1, operacao: 'CRIAR_CATEGORIA', estado: 'EM_EXECUCAO', dados: { lote }, recibo: null };
const catalogo = { catalogId: alvo.catalogoId, groupId: 'grupo', status: 'AVAILABLE', context: ['DEFAULT'], modifiedAt: 1 };
const categoria = { id: 'categoria-test', name: 'FlowFoods TEST ' + lote.slice(0, 12), index: 0, status: 'AVAILABLE', template: 'DEFAULT' };
const anterior = { ...categoria, id: 'existente', name: 'Categoria anterior', externalCode: 'origem', index: 1 };
const oauth = '/authentication/v1.0/oauth/token';
const base = '/catalog/v2.0/merchants/' + loja;
const catalogos = base + '/catalogs';
const categorias = catalogos + '/' + alvo.catalogoId + '/categories';
const listarItens = base + '/categories/' + categoria.id + '/items';
const listarAnteriores = base + '/categories/' + anterior.id + '/items';
const criarItem = base + '/items';
const relerOriginal = criarItem + '/' + alvo.itemId + '/flat';
const upload = base + '/image/upload';
const pratos = 'https://static-images.ifood.com.br/pratos/';
const privado = 'detalhe-privado-sintetico';
const criada: LinhaCatalog = { ...etapa, estado: 'CONFIRMADO', recibo: { categoriaId: categoria.id } };
const simples: LinhaCatalog = { etapa: 2, operacao: 'CRIAR_SIMPLES', estado: 'EM_EXECUCAO', recibo: null,
  dados: { nome: 'Produto', descricao: 'Teste', ids: [id(5), id(6)], centavos: 2450 } };
const dadosComposto = { nome: 'Composto', descricao: 'Teste', ids: Array.from({ length: 10 }, (_, i) => id(i + 7)), centavos: 3000 };
const criarComposto: LinhaCatalog[] = [criada, { ...simples, estado: 'CONFIRMADO', recibo: {} },
  { etapa: 3, operacao: 'CRIAR_COMPOSTO', estado: 'EM_EXECUCAO', recibo: null, dados: dadosComposto }];
const listado = { id: id(5), categoryId: categoria.id, status: 'AVAILABLE' };
const envelope = { categoryId: categoria.id, items: [listado] };
const itemOriginal = { id: alvo.itemId, categoryId: anterior.id, productId: id(20), status: 'AVAILABLE',
  type: 'DEFAULT', price: { value: 25 }, stock: 7, contextModifiers: [{ catalogContext: 'DEFAULT' }] };
const original = { item: itemOriginal, products: [{ id: itemOriginal.productId, name: 'Produto', description: privado }],
  optionGroups: [], options: [] };
const comGrupo = { ...original,
  products: [{ ...original.products[0], optionGroups: [{ id: id(23) }] }, { id: id(24), name: 'Extra' }],
  optionGroups: [{ id: id(23), optionIds: [id(25)] }],
  options: [{ id: id(25), productId: id(24), price: { value: 3.5 } }] };
const listaAnterior = { categoryId: anterior.id, items: [{ id: alvo.itemId, categoryId: anterior.id }] };
const vazia = { categoryId: categoria.id, items: [], products: [], options: [], optionGroups: [] };
const completa = { ...vazia, categoryId: anterior.id, items: [itemOriginal], products: original.products };

function json(dados: unknown, status = 200): RespostaHttp {
  return { status, cabecalhos: { 'x-request-id': privado }, corpo: JSON.stringify(dados) };
}

const comItem = (campos: Partial<typeof itemOriginal>) => json({ ...original, item: { ...itemOriginal, ...campos } });

type Inventario = { catalogos?: unknown; lista?: RespostaHttp; detalhe?: RespostaHttp };
type Cenario = {
  lojas?: unknown;
  catalogos?: unknown;
  antes?: unknown;
  post?: RespostaHttp | FalhaDeRede;
  depois?: unknown;
  antesDoPost?: Inventario;
  aposPost?: Inventario;
  adicionais?: number;
  itens?: RespostaHttp;
  conferirSimples?: (passagem:number) => RespostaHttp;
  imagemUpload?: string;
  imagemAposPut?: string;
  revogarApos?: string;
  armazem?: ReturnType<typeof armazemEmMemoria>;
};

async function executar(c: Cenario = {}, linhas: LinhaCatalog[] = [etapa]) {
  const pedidos: PedidoHttp[] = [];
  const escritas: string[] = [];
  const inesperadas: string[] = [];
  const flats = new Map<string, unknown>();
  const itensAnteriores = [...listaAnterior.items];
  for (let i = 0; i < (c.adicionais ?? 0); i++) {
    const item = { ...itemOriginal, id: id(100 + i), productId: id(200 + i) };
    itensAnteriores.push({ id: item.id, categoryId: anterior.id });
    flats.set(criarItem + '/' + item.id + '/flat', { ...original, item, products: [{ id: item.productId, name: 'Outro' }] });
  }
  if (linhas[1]?.estado === 'CONFIRMADO') flats.set(criarItem + '/' + id(5) + '/flat', {
    item: { ...listado, productId: id(6), type: 'DEFAULT', externalCode: id(5), price: { value: 24.5 },
      contextModifiers: [{ catalogContext: 'DEFAULT' }] },
    products: [{ id: id(6), externalCode: id(6), name: 'Produto', description: 'Teste' }],
    optionGroups: [], options: [],
  });
  let autorizado = true, leiturasCatalogo = 0, passagens = 0;
  const transporte: Transporte = async p => {
    pedidos.push(p);
    const caminho = new URL(p.url).pathname;
    if (caminho === c.revogarApos) autorizado = false;
    if (caminho === oauth) return json({ accessToken: 'token-sintetico', expiresIn: 3600 });
    if (p.metodo !== 'GET') escritas.push(p.metodo + ' ' + caminho);
    if (p.metodo === 'GET' && caminho === CAMINHO_DAS_LOJAS) return json(c.lojas ?? [{ id: outra }, { id: loja }]);
    const inventario = escritas.length ? c.aposPost : c.antesDoPost;
    if (p.metodo === 'GET' && caminho === catalogos) {
      const resposta = leiturasCatalogo++ === 0 ? c.catalogos : inventario?.catalogos;
      return json(resposta ?? [catalogo]);
    }
    if (p.metodo === 'GET' && caminho === categorias) {
      return json(escritas.length ? c.depois ?? [anterior, categoria] : c.antes ?? [anterior]);
    }
    if (p.metodo === 'GET' && caminho === listarAnteriores) {
      return inventario?.lista ?? json({ ...listaAnterior, items: itensAnteriores });
    }
    if (p.metodo === 'GET' && caminho === relerOriginal) return inventario?.detalhe ?? json(original);
    if (p.metodo === 'POST' && caminho === categorias) {
      if (c.post instanceof FalhaDeRede) throw c.post;
      return c.post ?? json({ id: categoria.id }, 201);
    }
    if (p.metodo === 'GET' && caminho === listarItens) return c.itens ?? json([]);
    if (p.metodo === 'POST' && caminho === upload) return json({ imagePath: c.imagemUpload ?? loja + '/teste.png' });
    if (p.metodo === 'PUT' && caminho === criarItem) {
      const corpo = JSON.parse(p.corpo!);
      if (c.imagemAposPut !== undefined) corpo.products[0].imagePath = c.imagemAposPut;
      flats.set(criarItem + '/' + corpo.item.id + '/flat', corpo);
      return json({}, 202);
    }
    if (p.metodo === 'GET' && caminho === criarItem + '/' + id(5) + '/flat' && c.conferirSimples) {
      return c.conferirSimples(++passagens);
    }
    if (p.metodo === 'GET' && flats.has(caminho)) return json(flats.get(caminho));
    inesperadas.push(p.metodo + ' ' + caminho);
    throw new Error('Rota fora da simulação.');
  };
  const resultado = await executarEtapaCatalogTeste({ ...alvo, grupoId:catalogo.groupId, categoriaId:anterior.id,
    produtoPrincipalIfoodId:itemOriginal.productId }, linhas, {
    env, transporte, buscarApp: async () => app, armazem: c.armazem ?? armazemEmMemoria(),
  }, async () => autorizado);
  expect(inesperadas).toEqual([]);
  expect(JSON.stringify(resultado)).not.toContain(privado);
  return { ...resultado, pedidos, escritas };
}

describe('conferência do item simples com foto já recebida', () => {
  const imagem = loja + '/teste.jpg';
  const produto = { id:id(6), name:'Test Produto', description:'Teste', externalCode:id(6), imagePath:imagem };
  const item = { ...listado, productId:id(6), type:'DEFAULT', externalCode:id(5), name:'TEST Produto',
    price:{value:24.5}, contextModifiers:[{catalogContext:'DEFAULT',status:'AVAILABLE',price:{value:24.5}}] };
  const flat = { item, products:[produto], optionGroups:[], options:[] };
  const primeira = { ...criada, operacao:'CONFERIR_CATEGORIA' };
  const dados = { nome:'TEST Produto', descricao:'Teste', centavos:2450, ids:[id(5),id(6)],
    foto:'data:image/png;base64,' + Buffer.from(PNG_LIMPO).toString('base64') };
  const segunda = { ...simples, operacao:'CONFERIR_SIMPLES', dados, recibo:{ imagem } };
  const linhas = [primeira, segunda];
  const itens = json({ ...envelope, items:[item], products:[produto], optionGroups:[], options:[] });
  const ok = { antes:[anterior,categoria], itens, conferirSimples:()=>json(flat) };
  const comUrl = { ...produto, imagePath: pratos + imagem };
  const leituraComUrl = {
    ...ok, itens: json({ ...envelope, items:[item], products:[comUrl], optionGroups:[], options:[] }),
    conferirSimples: () => json({ ...flat, products:[comUrl] }),
  };

  it.each<[string, Cenario]>([['caminho relativo', ok], ['URL exata', leituraComUrl]])(
    'aceita a capitalização do nome e exige duas leituras estáveis com %s sem nova escrita', async (_,cenario) => {
      const r = await executar(cenario,linhas);
      expect(r.escritas).toEqual([]);
      expect(r.estado).toBe('CONFIRMADO');
      expect(r.recibo).toEqual({ imagem, mensagem:'Item simples confirmado por leitura, sem novo envio.',
        chamadas:expect.any(Array) });
      expect(r.recibo.chamadas.map(c=>[c.metodo,c.etapa,c.http])).toEqual(['lojas','catálogos','categorias',
        'itens da categoria','conferir item','itens da categoria','conferir item','revalidar catálogo'].map(x=>['GET',x,200]));
    });

  it('interrompe a segunda leitura se a foto mudar, mesmo quando a lista reduzida contém apenas o item', async () => {
    const r = await executar({ ...ok, itens:json(envelope), conferirSimples:passo=>json({ ...flat,
      products:[passo === 1 ? comUrl : { ...comUrl, imagePath: pratos + outra + '/teste.jpg' }],
    }) },linhas);
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
    expect(r.recibo.chamadas).toHaveLength(7);
    expect(r.recibo.imagem).toBeUndefined();
  });

  it.each<[string, Cenario]>([
    ['outra categoria', {antes:[anterior,{...categoria,name:'Outro'}]}],
    ['item duplicado', {itens:json({...envelope,items:[listado,listado]})}],
    ['outro item', {itens:json({...envelope,items:[{...listado,id:id(99)}]})}],
    ['sem item', {itens:json(vazia)}],
    ['outro preço na lista', {itens:json({...envelope,items:[{...item,price:{value:7}}],products:[produto],options:[],optionGroups:[]})}],
    ['nome diferente', { conferirSimples:()=>json({...flat,products:[{...produto,name:'Test Produto!'}]}) }],
    ['SKU diferente', { conferirSimples:()=>json({...flat,products:[{...produto,externalCode:id(9)}]}) }],
    ['sem foto', { conferirSimples:()=>json({...flat,products:[{...produto,imagePath:undefined}]}) }],
    ['foto trocada', { conferirSimples:()=>json({...flat,products:[{...produto,imagePath:loja+'/outra.png'}]}) }],
    ['URL divergente entre lista e detalhe', { conferirSimples:leituraComUrl.conferirSimples }],
    ['um centavo', { conferirSimples:()=>json({...flat,item:{...item,price:{value:24.51}}}) }],
    ['erro de negócio', { conferirSimples:()=>json({...flat,error:privado}) }],
    ['instabilidade', {itens:json(envelope),conferirSimples:passo=>json({...flat,versao:passo})}],
    ['alteração concorrente', {antesDoPost:{catalogos:[{...catalogo,modifiedAt:2}]}}],
    ['perda da autorização', {revogarApos:listarItens}],
  ])('não envia produto ou foto e interrompe se houver %s', async (_,cenario) => {
    const r=await executar({...ok,...cenario},linhas);
    expect(r.escritas).toEqual([]);
    expect(r.estado).toBe('FALHA');
    expect(r.recibo.imagem).toBeUndefined();
  });

  it.each([
    ['preço', { ...envelope, items:[{...listado,price:{value:7}}] }],
    ['status', { ...envelope, items:[{...listado,status:'UNAVAILABLE'}] }],
    ['produto', [{...listado,productId:id(99)}]],
    ['produto aninhado', [{item:{...listado,productId:id(99)}}]],
    ['preço externo ao item aninhado', [{item:listado,price:{value:7}}]],
    ['contexto', [{item:{...listado,contextModifiers:[{catalogContext:'DEFAULT',status:'UNAVAILABLE'}]}}]],
  ] as const)('recusa divergência de %s na lista reduzida antes de confirmar ou enviar o composto',async(_,lista)=>{
    for(const l of [linhas,[primeira,{...segunda,estado:'CONFIRMADO'},criarComposto[2]]]) {
      const r = await executar({...ok,itens:json(lista)},l);
      expect(r.estado).toBe('FALHA');
      expect(r.escritas).toEqual([]);
      expect(r.recibo.chamadas.at(-1)?.etapa).toBe('conferir item');
    }
  });

  it('bloqueia sem o comprovante da foto e com operação de consulta na posição errada',async()=>{
    for(const invalidas of [[primeira,{...segunda,recibo:{}}],[{...segunda,etapa:1}],
      [primeira,{...segunda,recibo:{imagem:pratos+imagem}}],
      [primeira,{...segunda,recibo:{imagem:outra+'/foto.png'}}],[criada,segunda]]) {
      const r = await executar(ok,invalidas);
      expect(r.estado).toBe('FALHA');
      expect(r.escritas).toEqual([]);
    }
  });

  it('usa a leitura confirmada na etapa do segundo item sem repetir a primeira foto',async()=>{
    const r = await executar(ok,[primeira,{...segunda,estado:'CONFIRMADO'},criarComposto[2]]);
    expect(r.escritas).toEqual(['PUT '+criarItem]);
    expect(r.estado).toBe('CONFIRMADO');
  });

  it('relê os dois produtos com URL completa e preserva o caminho relativo no PUT e no recibo do composto', async () => {
    const composto = { ...criarComposto[2], dados: { ...dadosComposto, foto:dados.foto } };
    const caminho = loja + '/teste.png';
    const r = await executar({ ...leituraComUrl, imagemAposPut:pratos + caminho },
      [primeira,{...segunda,estado:'CONFIRMADO'},composto]);
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.escritas).toEqual(['POST ' + upload, 'PUT ' + criarItem]);
    expect(r.recibo.imagem).toBe(caminho);
    expect(JSON.parse(r.pedidos.at(-2)!.corpo!).products[0].imagePath).toBe(caminho);
    expect(new URL(r.pedidos.at(-1)!.url).pathname).toBe(criarItem + '/' + id(7) + '/flat');
  });

  it('recusa URL absoluta no retorno do upload antes de enviar o item simples', async () => {
    const r = await executar({ antes:[categoria], imagemUpload:pratos + imagem },[criada,{...simples,dados}]);
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + upload]);
    expect(r.recibo.imagem).toBeUndefined();
  });

  it('mantém o recibo relativo sem repetir o PUT se o composto voltar com outra foto', async () => {
    const composto = { ...criarComposto[2], dados: { ...dadosComposto, foto:dados.foto } };
    const r = await executar({ ...leituraComUrl, imagemAposPut:pratos + imagem },
      [primeira,{...segunda,estado:'CONFIRMADO'},composto]);
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + upload, 'PUT ' + criarItem]);
    expect(r.recibo.imagem).toBe(loja + '/teste.png');
  });
});

describe('conferência do composto após um PATCH sem confirmação', () => {
  const foto = 'data:image/png;base64,' + Buffer.from(PNG_LIMPO).toString('base64');
  const imagem = loja + '/simples.png', outraImagem = loja + '/composto.png';
  const linhas: LinhaCatalog[] = [
    { ...criada, operacao:'CONFERIR_CATEGORIA', tentativa:3 },
    { ...simples, operacao:'CONFERIR_SIMPLES', tentativa:3, estado:'CONFIRMADO', recibo:{ imagem },
      dados:{ nome:'Produto', descricao:'Teste', centavos:2450, ids:[id(5),id(6)], foto } },
    { ...criarComposto[2], tentativa:1, estado:'CONFIRMADO', recibo:{ imagem:outraImagem },
      dados:{ ...dadosComposto, foto, centavos:2390 } },
    { etapa:4, tentativa:2, operacao:'CONFERIR_PRECO_ITEM', estado:'EM_EXECUCAO', recibo:null, dados:{ centavos:2490 } },
  ];
  const produto = (i:number, name:string) => ({ id:id(i), externalCode:id(i), name });
  const venda = (i:number, value:number) =>
    ({ id:id(i), externalCode:id(i), productId:id(i+1), status:'AVAILABLE', price:{value} });
  const item = { ...venda(7,24.9), type:'DEFAULT', categoryId:categoria.id,
    contextModifiers:[{ catalogContext:'DEFAULT', price:{ value:24.9 } }] };
  const bolo = {
    item:{ ...venda(5,24.5), type:'DEFAULT', categoryId:categoria.id },
    products:[{ ...produto(6,'Produto'), description:'Teste', imagePath:pratos + imagem }],
    optionGroups:[], options:[],
  };
  const grupos = [
    { id:id(9), name:'Adicionais', min:0, max:2, optionIds:[id(10),id(12)] },
    { id:id(14), name:'Molhos', min:0, max:1, optionIds:[id(15)] },
  ];
  const composto = {
    item,
    products:[{ ...produto(8,'Composto'), description:'Teste', imagePath:pratos + outraImagem,
      optionGroups:grupos.map(({ id }) => ({ id })) }, produto(11,'Queijo'), produto(13,'Tomate'), produto(16,'Molho da casa')],
    optionGroups:grupos.map(g => ({ ...g, status:'AVAILABLE', optionGroupType:'OFFER_UNIT' })),
    options:[venda(10,3.5),venda(12,2.5),venda(15,1.5)],
  };
  const lista = { ...envelope, items:[bolo.item,item], products:[...bolo.products,...composto.products],
    optionGroups:composto.optionGroups, options:composto.options };
  const passagem: [string,string,unknown][] = [
    ['itens da categoria',listarItens,lista], ['conferir item',criarItem + '/' + id(5) + '/flat',bolo],
    ['conferir item',criarItem + '/' + id(7) + '/flat',composto],
  ];
  const leituras: [string,string,unknown][] = [
    ['lojas',CAMINHO_DAS_LOJAS,[{id:loja}]], ['catálogos',catalogos,[catalogo]], ['categorias',categorias,[anterior,categoria]],
    ...passagem, ...passagem, ['revalidar catálogo',catalogos,[catalogo]],
  ];
  async function conferir(trocar:Record<number,RespostaHttp> = {}, etapas = linhas, revogarDepois = Infinity,
    sequencia = leituras) {
    const rotas: string[] = [];
    const corpos: string[] = [];
    const transporte: Transporte = async p => {
      const caminho = new URL(p.url).pathname;
      if (caminho === oauth) return json({ accessToken:'token-sintetico', expiresIn:3600 });
      const numero = rotas.push(p.metodo + ' ' + caminho);
      if (p.corpo !== undefined) corpos.push(caminho);
      return trocar[numero] ?? json(sequencia[numero-1][2]);
    };
    const r = await executarEtapaCatalogTeste({ ...alvo, grupoId:catalogo.groupId, categoriaId:anterior.id,
      produtoPrincipalIfoodId:itemOriginal.productId, itemContextoId:id(32) },etapas,{
      env, transporte, buscarApp:async()=>app, armazem:armazemEmMemoria(),
    },async()=>rotas.length < revogarDepois);
    expect(rotas).toEqual(sequencia.slice(0,rotas.length).map(([,caminho])=>'GET '+caminho));
    expect(corpos).toEqual([]);
    expect(r.recibo).not.toHaveProperty('duracaoMs');
    expect(JSON.stringify(r)).not.toContain(privado);
    return r;
  }

  const terceira = linhas.map(l => l.etapa === 4 ? {...l,tentativa:3} : l);
  const comBase = { ...item, price:{value:23.9} };
  const listagem = json({ ...lista, items:[bolo.item,comBase] });
  const detalhe = json({ ...composto, item:comBase });
  const provas = { 4:listagem, 6:detalhe, 7:listagem, 9:detalhe };

  describe('reconferência das pausas por leitura', () => {
    const etapas: LinhaCatalog[] = [
      ...terceira.slice(0,3), {...terceira[3],estado:'CONFIRMADO',recibo:{}},
      { etapa:5, tentativa:1, operacao:'PRECO_OPCAO', estado:'CONFIRMADO', dados:{centavos:400}, recibo:{} },
      { etapa:6, tentativa:2, operacao:'CONFERIR_PAUSA_OPCAO', estado:'EM_EXECUCAO', dados:{}, recibo:null },
    ];
    const queijo = {...venda(10,4),status:'UNAVAILABLE',
      contextModifiers:[{catalogContext:'DEFAULT',price:{value:4},status:'UNAVAILABLE'}]};
    const opcoes = [queijo, ...composto.options.slice(1)];
    const pausado = {...composto,item:comBase,options:opcoes};
    const propria = {...lista,items:[bolo.item,comBase],options:opcoes};
    const externo = {...original,item:{...itemOriginal,
      contextModifiers:[{catalogContext:'DEFAULT',itemContextId:id(32),status:'AVAILABLE'}]}};
    const ciclo: typeof leituras = [
      ['itens da categoria',listarItens,propria], passagem[1], ['conferir item',passagem[2][1],pausado],
      ['itens da categoria',listarAnteriores,listaAnterior], ['conferir exclusividade',relerOriginal,externo],
    ];
    const roteiro: typeof leituras = [
      ...leituras.slice(0,3), ...ciclo, ...ciclo, leituras[2], ['revalidar catálogo',catalogos,[catalogo]],
    ];
    const verificar = (trocar:Record<number,RespostaHttp> = {}, linhas = etapas, revogarDepois = Infinity) =>
      conferir(trocar,linhas,revogarDepois,roteiro);

    describe('pausa do item simples após conferir a pausa do Queijo', () => {
      const etapasBolo: LinhaCatalog[] = [
        ...etapas.slice(0,5), {...etapas[5],estado:'CONFIRMADO',recibo:{}},
        { etapa:7, tentativa:2, operacao:'CONFERIR_PAUSA_SIMPLES', estado:'EM_EXECUCAO', dados:{}, recibo:null },
      ];
      const contexto = {catalogContext:'DEFAULT',status:'UNAVAILABLE',price:{value:24.5}};
      const indisponivel = {...bolo.item,status:'UNAVAILABLE',contextModifiers:[contexto]};
      const detalheBolo = {...bolo,item:indisponivel};
      const listaBolo = {...propria,items:[indisponivel,comBase]};
      const confirmar = (trocar:Record<number,RespostaHttp> = {}, linhas = etapasBolo, revogarDepois = Infinity) =>
        verificar({4:json(listaBolo),5:json(detalheBolo),9:json(listaBolo),10:json(detalheBolo),...trocar},
          linhas,revogarDepois);
      const soEntrega = {...indisponivel,status:'AVAILABLE'};
      const listaEntrega = json({...listaBolo,items:[soEntrega,comBase]});
      const detalheEntrega = json({...bolo,item:soEntrega});
      const leituraEntrega = {4:listaEntrega,5:detalheEntrega,9:listaEntrega,10:detalheEntrega};

      describe('etapa 8 após as conferências do Queijo e do item simples', () => {
        const finais: LinhaCatalog[] = [
          ...etapasBolo.slice(0,6), {...etapasBolo[6],estado:'CONFIRMADO',recibo:{}},
          {etapa:8,tentativa:1,operacao:'PAUSAR_COMPOSTO',estado:'EM_EXECUCAO',dados:{},recibo:null},
        ];
        const ativo = {...comBase.contextModifiers[0],status:'AVAILABLE'};
        const antes = {...pausado,item:{...comBase,contextModifiers:[ativo]}};
        const entrega = {...ativo,status:'UNAVAILABLE'};
        const depois = {...antes,item:{...antes.item,contextModifiers:[entrega]}};
        const listaAntes = {...listaBolo,items:[soEntrega,antes.item]};
        const listaDepois = {...listaAntes,items:[soEntrega,depois.item]};
        const alvoPatch = criarItem + '/' + composto.item.id;
        const flat = alvoPatch + '/flat';
        const passos: [string,unknown][] = [
          [CAMINHO_DAS_LOJAS,[{id:loja}]], [catalogos,[catalogo]], [categorias,[anterior,categoria]],
          [listarItens,listaAntes], [passagem[1][1],{...bolo,item:soEntrega}], [flat,antes],
          [alvoPatch,{}], [flat,depois], [listarItens,listaDepois], [flat,depois], [listarItens,listaDepois],
          [categorias,[anterior,categoria]], [catalogos,[catalogo]],
        ];

        async function pausar(trocar:Record<number,RespostaHttp|FalhaDeRede> = {}, revogarDepois = Infinity) {
          const pedidos: PedidoHttp[] = [];
          const transporte: Transporte = async p => {
            if (new URL(p.url).pathname === oauth) return json({accessToken:'token-sintetico',expiresIn:3600});
            const numero = pedidos.push(p);
            const resposta = trocar[numero] ?? json(passos[numero-1][1]);
            if (resposta instanceof FalhaDeRede) throw resposta;
            return resposta;
          };
          const r = await executarEtapaCatalogTeste({...alvo,grupoId:catalogo.groupId,categoriaId:anterior.id,
            produtoPrincipalIfoodId:itemOriginal.productId,itemContextoId:id(32)},finais,{
            env,transporte,buscarApp:async()=>app,armazem:armazemEmMemoria(),
          },async()=>pedidos.length < revogarDepois);
          // Mesmo na falha só o sétimo passo pode escrever, uma vez e no composto.
          expect(pedidos.map(p=>[p.metodo,new URL(p.url).pathname,p.corpo])).toEqual(
            passos.slice(0,pedidos.length).map(([rota],i)=>i === 6
              ? ['PATCH',rota,JSON.stringify({status:'UNAVAILABLE'})] : ['GET',rota,undefined]));
          expect(r.recibo.chamadas.map(c=>c.metodo)).toEqual(pedidos.map(p=>p.metodo));
          expect(JSON.stringify(r)).not.toContain(privado);
          return r;
        }

        it('confirma a pausa só na entrega após duas listas completas, dois detalhes e a revalidação final',async()=>{
          const r = await pausar();
          expect(r.estado).toBe('CONFIRMADO');
          expect(r.recibo.chamadas).toHaveLength(13);
          expect(r.recibo.chamadas.at(-1)?.etapa).toBe('revalidar catálogo');
        });

        it('mantém oito chamadas quando a raiz e a entrega estão pausadas',async()=>{
          const r = await pausar({8:json({...depois,item:{...depois.item,status:'UNAVAILABLE'}})});
          expect(r.estado).toBe('CONFIRMADO');
          expect(r.recibo.chamadas).toHaveLength(8);
        });

        it('preserva a herança da raiz quando DEFAULT só definia preço, sem perder o preço do canal',async()=>{
          const r = await pausar({4:listaEntrega,6:json(pausado),
            8:json({...pausado,item:{...comBase,status:'UNAVAILABLE'}})});
          expect(r.estado).toBe('CONFIRMADO');
          expect(r.recibo.chamadas).toHaveLength(8);
        });

        it('não envia se a entrega já estava pausada antes do PATCH',async()=>{
          const r = await pausar({4:json(listaDepois),6:json(depois)});
          expect(r.estado).toBe('FALHA');
          expect(r.recibo.chamadas.length).toBeLessThan(7);
        });

        it.each<[string,number,unknown]>([
          ['grupo',2,[{...catalogo,groupId:'outro'}]],
          ['categoria de origem',3,[{...anterior,id:id(99)},categoria]],
          ['quantidade de categorias',3,[categoria]],
          ['estado da categoria original',3,[{...anterior,status:'UNAVAILABLE'},categoria]],
        ])('não envia com divergência de %s na prévia',async(_,n,dados)=>{
          const ambos = {...depois,item:{...depois.item,status:'UNAVAILABLE'}};
          const r = await pausar({[n]:json(dados),8:json(ambos)});
          expect(r.estado).toBe('FALHA');
          expect(r.recibo.chamadas).toHaveLength(n);
        });

        it.each<[string,number,unknown]>([
          ['raiz e entrega ainda ativas',8,antes],
          ['pausa apenas na raiz',8,{...antes,item:{...antes.item,status:'UNAVAILABLE'}}],
          ['raiz pausada e remoção do status explícito da entrega',8,{...pausado,item:{...comBase,status:'UNAVAILABLE'}}],
          ['raiz pausada com estoque alterado',8,{...depois,item:{...depois.item,status:'UNAVAILABLE',stock:7}}],
          ['raiz pausada com outra identidade de entrega',8,{...depois,item:{...depois.item,
            status:'UNAVAILABLE',contextModifiers:[{...entrega,itemContextId:id(91)}]}}],
          ['outro contexto',8,{...depois,item:{...depois.item,contextModifiers:[{...entrega,catalogContext:'OUTRO'}]}}],
          ['preço de entrega alterado',8,{...depois,item:{...depois.item,contextModifiers:[{...entrega,price:{value:23.9}}]}}],
          ['identidade alterada',8,{...depois,item:{...depois.item,productId:id(90)}}],
          ['Queijo reativado',8,{...depois,options:[venda(10,4),...opcoes.slice(1)]}],
          ['lista sem os produtos e complementos',9,listaDepois.items],
          ['detalhe divergente na segunda leitura',10,{...depois,versao:2}],
          ['lista final sem o item simples',11,{...listaDepois,items:[depois.item]}],
          ['categoria final alterada',12,[anterior,{...categoria,status:'UNAVAILABLE'}]],
          ['grupo do catálogo alterado',13,[{...catalogo,groupId:'outro'}]],
        ])('mantém o resultado incerto sem repetir o PATCH com %s',async(_,n,dados)=>{
          const r = await pausar({[n]:json(dados)});
          expect(r.estado).toBe('INCERTO');
          expect(r.recibo.chamadas.length).toBeGreaterThanOrEqual(n);
        });

        it('não confirma dados novos mesmo se as duas listas e os dois detalhes concordarem',async()=>{
          const alterado = {...depois,item:{...depois.item,stock:7}};
          const listagem = json({...listaDepois,items:[soEntrega,alterado.item]});
          const r = await pausar({8:json(alterado),9:listagem,10:json(alterado),11:listagem});
          expect(r.estado).toBe('INCERTO');
        });

        it('respeita a revogação antes do envio e antes de confirmar, sem reenviar após timeout',async()=>{
          const previa = await pausar({},6);
          expect(previa.estado).toBe('FALHA');
          expect(previa.recibo.chamadas).toHaveLength(6);
          const final = await pausar({},13);
          expect(final.estado).toBe('INCERTO');
          expect(final.recibo.chamadas).toHaveLength(13);
          const timeout = await pausar({7:new FalhaDeRede('tempo-esgotado')});
          expect(timeout.estado).toBe('INCERTO');
          expect(timeout.recibo.chamadas).toHaveLength(7);
        });
      });

      it('aceita a pausa explícita em DEFAULT com a raiz ativa nas duas passagens',async()=>{
        const r = await confirmar(leituraEntrega);
        expect(r.estado).toBe('CONFIRMADO');
        expect(r.recibo.chamadas).toHaveLength(15);
        const proximas: LinhaCatalog[] = [...etapasBolo.slice(0,6),{...etapasBolo[6],estado:'CONFIRMADO',recibo:r.recibo},
          {etapa:8,tentativa:1,operacao:'PAUSAR_COMPOSTO',estado:'EM_EXECUCAO',dados:{},recibo:null}];
        // O item simples continua válido na prévia seguinte. Revogar antes de qualquer alteração.
        const previa = await confirmar(leituraEntrega,proximas,6);
        expect(previa.estado).toBe('FALHA');
        expect(previa.recibo.chamadas).toHaveLength(6);
        expect((await confirmar({...leituraEntrega,4:json(listaBolo.items)},proximas,6)).recibo.chamadas).toHaveLength(4);
      });

      it.each([
        ['status da raiz divergente entre lista e detalhe',{4:listaEntrega,9:listaEntrega}],
        ['status da raiz alterado entre passagens',{9:listaEntrega,10:detalheEntrega}],
        ['preço da entrega diferente',{...leituraEntrega,5:json({...bolo,item:{...soEntrega,
          contextModifiers:[{...contexto,price:{value:1}}]}})}],
        ['raiz do Queijo ativa',{...leituraEntrega,4:json({...listaBolo,items:[soEntrega,comBase],
          options:[{...queijo,status:'AVAILABLE'},...opcoes.slice(1)]})}],
      ] as const)('não confirma com %s',async(_,trocar)=>{
        expect((await confirmar(trocar)).estado).toBe('FALHA');
      });

      it('registra apenas os 15 GETs e libera o alvo correto só em uma nova etapa',async()=>{
        const plano = planoCatalogTeste(etapasBolo);
        expect(plano.alteracao).toBeUndefined();
        expect(plano.foto).toBeUndefined();
        const r = await confirmar();
        expect(r.estado).toBe('CONFIRMADO');
        expect(r.recibo).toEqual({
          mensagem:'Pausa do item simples confirmada por leitura, sem novo envio.',
          chamadas:roteiro.map(([etapa])=>expect.objectContaining({metodo:'GET',etapa,http:200,tentativa:1})),
        });
        const oitava: LinhaCatalog = {etapa:8,tentativa:1,operacao:'PAUSAR_COMPOSTO',estado:'EM_EXECUCAO',dados:{},recibo:null};
        expect(()=>planoCatalogTeste([...etapasBolo,oitava])).toThrow();
        const proximas: LinhaCatalog[] = [...etapasBolo.slice(0,6),{...etapasBolo[6],estado:'CONFIRMADO',recibo:r.recibo},oitava];
        expect(planoCatalogTeste(proximas).alteracao).toEqual({
          campo:'status',status:'UNAVAILABLE',alvo:'item',id:composto.item.id,
        });
      });

      it.each<[number,Partial<LinhaCatalog>]>([
        [4,{tentativa:2}], [5,{dados:{centavos:350}}], [6,{operacao:'PAUSAR_OPCAO',tentativa:1}],
        [6,{estado:'INCERTO'}], [6,{tentativa:1}], [7,{tentativa:1}], [7,{tentativa:3}],
        [7,{operacao:'PAUSAR_SIMPLES'}], [7,{dados:{id:bolo.item.id}}], [7,{dados:{status:'AVAILABLE'}}],
        [7,{recibo:{}}], [7,{estado:'CONFIRMADO'}], [7,{etapa:8}],
      ])('recusa sequência incompatível na etapa %i (%o) antes de chamar o iFood',async(n,alteracao)=>{
        const r = await confirmar({},etapasBolo.map(l=>l.etapa === n ? {...l,...alteracao} : l));
        expect(r.estado).toBe('FALHA');
        expect(r.recibo.chamadas).toEqual([]);
      });

      it.each<[string,number,unknown,number?]>([
        ['outro catálogo',2,[{...catalogo,groupId:'outro'}]],
        ['categoria renomeada',3,[anterior,{...categoria,name:'diferente'}]],
        ['lista reduzida do item pausado',4,listaBolo.items],
        ['lista parcial',4,{...listaBolo,items:[indisponivel]}],
        ['bolo ativo no detalhe',5,bolo],
        ['foto diferente',5,{...detalheBolo,products:[{...bolo.products[0],imagePath:pratos+outraImagem}]}],
        ['erro de negócio',5,{...detalheBolo,error:privado}],
        ['sanduíche pausado',6,{...pausado,item:{...comBase,status:'UNAVAILABLE'}}],
        ['outro preço do sanduíche',6,{...pausado,item}],
        ['Queijo reativado',6,{...pausado,options:[venda(10,4),...opcoes.slice(1)]}],
        ['referência ao bolo na lista anterior',7,{...listaAnterior,items:[{...listaAnterior.items[0],vinculo:bolo.item.id}]}],
        ['outro produto no inventário',8,{...externo,item:{...externo.item,productId:bolo.item.productId}}],
        ['Queijo ausente na segunda lista',9,{...listaBolo,options:opcoes.slice(1)}],
        ['alteração na entrega da segunda leitura',10,{...bolo,item:{...indisponivel,contextModifiers:[{...contexto,status:'AVAILABLE'}]}}],
        ['estado omitido apenas no detalhe',10,{...bolo,item:{...indisponivel,contextModifiers:[]}}],
        ['outra loja no detalhe',10,{...detalheBolo,merchantId:outra}],
        ['mudança da versão',10,{...detalheBolo,versao:2},13],
        ['mudança do Molho da casa',11,{...pausado,options:[...opcoes.slice(0,2),{...opcoes[2],price:{value:1}}]}],
        ['vínculo ao produto do bolo no inventário',13,{...externo,vinculo:bolo.item.productId}],
        ['categoria pausada no final',14,[anterior,{...categoria,status:'UNAVAILABLE'}]],
        ['catálogo alterado',15,[{...catalogo,modifiedAt:2}]],
      ])('interrompe sem reenviar quando há %s',async(_,n,dados,total)=>{
        const r = await confirmar({[n]:json(dados)});
        expect(r.estado).toBe('FALHA');
        expect(r.recibo.mensagem).toBe('A pausa do item simples não foi confirmada por leitura. Confira o histórico e a oferta no Portal. Nenhuma alteração foi reenviada.');
        expect(r.recibo.chamadas).toHaveLength(total ?? n);
      });

      it.each([
        ['raiz ausente',{status:undefined}],
        ['raiz desconhecida',{status:'OUTRO'}],
        ['raiz e DEFAULT disponíveis',{status:'AVAILABLE',contextModifiers:[{...contexto,status:'AVAILABLE'}]}],
        ['sem contexto',{contextModifiers:[]}],
        ['contexto repetido',{contextModifiers:[contexto,contexto]}],
        ['DEFAULT sem status',{contextModifiers:[{catalogContext:'DEFAULT'}]}],
        ['contexto diferente',{contextModifiers:[{...contexto,catalogContext:'OUTRO'}]}],
        ['DEFAULT disponível',{contextModifiers:[{...contexto,status:'AVAILABLE'}]}],
      ] as const)('recusa %s mesmo se lista e detalhe coincidirem',async(_,campos)=>{
        const item = {...indisponivel,...campos};
        const r = await confirmar({4:json({...listaBolo,items:[item,comBase]}),5:json({...bolo,item})});
        expect(r.estado).toBe('FALHA');
        expect(r.recibo.chamadas).toHaveLength(4);
      });

      it('respeita a recusa do provedor e revogação da autorização nas duas leituras',async()=>{
        const r = await confirmar({5:json({},403)});
        expect(r.estado).toBe('FALHA');
        expect(r.recibo.chamadas).toHaveLength(5);
        for (const n of [0,8,15]) {
          const revogado = await confirmar({},etapasBolo,n);
          expect(revogado.estado).toBe('FALHA');
          expect(revogado.recibo.chamadas).toHaveLength(n);
        }
      });
    });

    it('faz duas passagens completas, preserva os preços e só permite prosseguir com o recibo confirmado',async()=>{
      const plano = planoCatalogTeste(etapas);
      expect(plano.alteracao).toBeUndefined();
      expect(plano.foto).toBeUndefined();
      expect(plano.composto?.grupos[0].opcoes[0].precoCentavos).toBe(400);
      expect(plano.composto?.precoCentavos).toBe(2490);
      expect(plano.precoBaseComposto).toBe(2390);
      const r = await verificar();
      expect(r.estado).toBe('CONFIRMADO');
      expect(r.recibo).toEqual({
        mensagem:'Pausa do complemento Queijo confirmada por leitura, sem novo envio.',
        chamadas:roteiro.map(([etapa])=>expect.objectContaining({ metodo:'GET', etapa, http:200, tentativa:1 })),
      });
      const proximas: LinhaCatalog[] = [...etapas.slice(0,5),{...etapas[5],estado:'CONFIRMADO',recibo:r.recibo}];
      for (const operacao of ['PAUSAR_SIMPLES','PAUSAR_COMPOSTO']) {
        const proxima: LinhaCatalog = {etapa:proximas.length+1,tentativa:1,operacao,estado:'EM_EXECUCAO',dados:{},recibo:null};
        const p = planoCatalogTeste([...proximas,proxima]);
        expect(p.alteracao).toEqual({campo:'status',status:'UNAVAILABLE',alvo:'item',
          id:proxima.etapa === 7 ? bolo.item.id : composto.item.id});
        proximas.push({...proxima,estado:'CONFIRMADO'});
      }
    });

    it.each<[number,Partial<LinhaCatalog>]>([
      [3,{dados:{...dadosComposto,foto,centavos:2300}}], [4,{dados:{centavos:2500}}], [4,{tentativa:2}],
      [5,{tentativa:2}], [5,{dados:{centavos:350}}],
      [6,{operacao:'PAUSAR_OPCAO'}], [6,{tentativa:1}], [6,{tentativa:3}],
      [6,{dados:{id:queijo.id}}], [6,{recibo:{}}], [6,{estado:'CONFIRMADO'}],
    ])('recusa tentativa incompatível na etapa %i (%o) antes do transporte',async(n,alteracao)=>{
      const r = await verificar({},etapas.map(l=>l.etapa === n ? {...l,...alteracao} : l));
      expect(r.estado).toBe('FALHA');
      expect(r.recibo.chamadas).toEqual([]);
    });

    it.each<[string,number,unknown,number?]>([
      ['grupo de catálogo divergente',2,[{...catalogo,groupId:'outro'}]],
      ['outra categoria',3,[anterior,{...categoria,id:'outra'}]],
      ['categoria original pausada',3,[{...anterior,status:'UNAVAILABLE'},categoria]],
      ['lista reduzida',4,propria.items],
      ['ausência do contexto na lista',4,{...propria,options:[{...queijo,contextModifiers:[]},...opcoes.slice(1)]}],
      ['Queijo ativo no detalhe',6,{...pausado,options:[venda(10,4),...opcoes.slice(1)]}],
      ['contexto omitido no detalhe',6,{...pausado,options:[{...queijo,contextModifiers:[]},...opcoes.slice(1)]}],
      ['preço alterado',6,{...pausado,options:[{...queijo,price:{value:3.5}},...opcoes.slice(1)]}],
      ['outra loja',6,{...pausado,merchantId:outra}],
      ['referência externa alterada',7,{...listaAnterior,items:[{...listaAnterior.items[0],id:id(75)}]}],
      ['contexto de origem trocado',8,{...externo,item:{...externo.item,
        contextModifiers:[{catalogContext:'DEFAULT',itemContextId:id(33),status:'AVAILABLE'}]}}],
      ['outra opção com mesmo ID',9,{...propria,options:[...opcoes,queijo]}],
      ['status ativo no DEFAULT da segunda lista',9,{...propria,options:[{...queijo,
        contextModifiers:[{catalogContext:'DEFAULT',status:'AVAILABLE'}]},...opcoes.slice(1)]}],
      ['outra opção pausada',11,{...pausado,options:[queijo,{...opcoes[1],status:'UNAVAILABLE'},opcoes[2]]}],
      ['produto instável entre passagens',11,{...pausado,versao:2},13],
      ['opção compartilhada no inventário',13,{...externo,vinculo:queijo.id}],
      ['estoque externo alterado',13,{...externo,item:{...externo.item,stock:2}}],
      ['categorias alteradas',14,[categoria]],
      ['catálogo alterado',15,[{...catalogo,modifiedAt:2}]],
    ])('interrompe sem reenviar ao detectar %s',async(_,n,dados,total)=>{
      const r = await verificar({[n]:json(dados)});
      expect(r.estado).toBe('FALHA');
      expect(r.recibo.mensagem).toContain('Nenhuma alteração foi reenviada.');
      expect(r.recibo.chamadas).toHaveLength(total ?? n);
    });

    it('não confirma uma lista e um detalhe igualmente incompletos, mesmo com a raiz pausada',async()=>{
      const options = [{...queijo,contextModifiers:[]},...opcoes.slice(1)];
      const r = await verificar({4:json({...propria,options}),6:json({...pausado,options})});
      expect(r.estado).toBe('FALHA');
      expect(r.recibo.chamadas).toHaveLength(4);
    });

    it('interrompe sem repetição no limite do provedor e revoga a confirmação quando perde a autorização',async()=>{
      const r = await verificar({6:json({},429)});
      expect(r.estado).toBe('FALHA');
      expect(r.recibo.chamadas).toHaveLength(6);
      for (const n of [0,8,15]) {
        const revogado = await verificar({},etapas,n);
        expect(revogado.estado).toBe('FALHA');
        expect(revogado.recibo.chamadas).toHaveLength(n);
      }
    });
  });

  it.each(['price','contextModifiers'] as const)('aceita %s aninhado na mesma linha sem perder a prova dos dois preços',async(campo)=>{
    const { [campo]:valor, ...direto } = comBase;
    const lista = json([bolo.item,{ ...direto, item:{id:item.id,[campo]:valor} }]);
    expect((await conferir({...provas,4:lista,7:lista},terceira)).estado).toBe('CONFIRMADO');
  });

  it.each([2,3])('exige dez GETs na tentativa %i e preserva o preço nas etapas seguintes sem cronometrar o PATCH',async(t)=>{
    const etapas = t === 3 ? terceira : linhas;
    const plano = planoCatalogTeste(etapas);
    expect(plano.alteracao).toBeUndefined();
    expect(plano.foto).toBeUndefined();
    expect(plano.composto?.precoCentavos).toBe(2490);
    const r = await conferir(t === 3 ? provas : {},etapas);
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.recibo).toEqual({
      mensagem:'Preço do item confirmado por leitura, sem novo envio.',
      chamadas:leituras.map(([etapa])=>expect.objectContaining({ metodo:'GET', etapa, http:200, tentativa:1 })),
    });
    const seguintes = [...etapas.slice(0,3),{ ...etapas[3], estado:'CONFIRMADO', recibo:r.recibo }];
    for (const operacao of ['PRECO_OPCAO','PAUSAR_OPCAO','PAUSAR_SIMPLES','PAUSAR_COMPOSTO']) {
      const proxima: LinhaCatalog = { etapa:seguintes.length+1, operacao, estado:'EM_EXECUCAO', tentativa:1,
        dados:operacao === 'PRECO_OPCAO' ? {centavos:400} : {}, recibo:null };
      const p = planoCatalogTeste([...seguintes,proxima]);
      expect(p.composto?.precoCentavos).toBe(2490);
      expect(p.precoBaseComposto).toBe(t === 3 ? 2390 : undefined);
      expect(p.alteracao?.campo).toBe(operacao === 'PRECO_OPCAO' ? 'preco' : 'status');
      seguintes.push({...proxima,estado:'CONFIRMADO'});
    }
  });

  it.each([4,6,7,9])('exige prova dos dois preços na leitura %i da terceira tentativa',async(n)=>{
    const incompleto = { id:item.id, price:comBase.price };
    const resposta = n === 4 || n === 7 ? [bolo.item,incompleto] : {...composto,item};
    const r = await conferir({...provas,[n]:json(resposta)},terceira);
    expect(r.estado).toBe('FALHA');
    expect(r.recibo.chamadas).toHaveLength(n);
    expect(r.recibo.mensagem).toContain('Nenhuma alteração foi reenviada.');
  });

  it.each<[string,number,unknown]>([
    ['grupo diferente',2,[{...catalogo,groupId:'outro'}]],
    ['outra categoria',3,[anterior,categoria,{...anterior,id:id(50)}]],
    ['item ausente',4,envelope],
    ['preço antigo na lista',4,{...lista,items:[bolo.item,{...item,price:{value:23.9}}]}],
    ['preço antigo no detalhe',6,{...composto,item:{...item,price:{value:23.9}}}],
    ['preço divergente no contexto',6,{...composto,item:{...item,contextModifiers:[{catalogContext:'DEFAULT',price:{value:23.9}}]}}],
    ['erro de negócio em HTTP 200',6,{...composto,error:privado}],
    ['outra loja',6,{...composto,merchantId:outra}],
    ['opção adicional na lista',7,{...lista,options:[...lista.options,venda(19,0)]}],
    ['mudança no bolo',8,{...bolo,item:{...bolo.item,status:'UNAVAILABLE'}}],
    ['foto trocada no composto',9,{...composto,products:[{...composto.products[0],imagePath:pratos + imagem},...composto.products.slice(1)]}],
    ['complemento alterado',9,{...composto,options:[venda(10,4),...composto.options.slice(1)]}],
    ['mudança entre leituras',9,{...composto,revisao:2}],
    ['catálogo alterado',10,[{...catalogo,modifiedAt:2}]],
  ])('interrompe sem reenviar quando há %s',async(_,n,dados)=>{
    const r = await conferir({[n]:json(dados)});
    expect(r.estado).toBe('FALHA');
    expect(r.recibo.mensagem).toContain('Nenhuma alteração foi reenviada.');
  });

  it('distingue preço antigo, divergência do contexto e outro dado sem expor a resposta',async()=>{
    for (const [modificado, motivo] of [
      [{...item,price:{value:23.9},contextModifiers:[]}, 'não mostra o preço solicitado'],
      [{...item,price:{value:23.9}}, 'contexto DEFAULT'],
      [{...item,status:'UNAVAILABLE'}, 'demais dados'],
      [{...item,id:id(41)}, 'identidade esperada'],
    ] as const) {
      const r = await conferir({6:json({...composto,item:modificado,interno:privado})});
      expect(r.estado).toBe('FALHA');
      expect(r.recibo.mensagem).toContain(motivo);
      expect(r.recibo.mensagem).toContain('Nenhuma alteração foi reenviada.');
      expect(r.recibo.mensagem.length).toBeLessThanOrEqual(180);
    }
  });

  it('não repete nem modifica o item após HTTP 429 ou perda da autorização',async()=>{
    const r = await conferir({6:json({},429)});
    expect(r.estado).toBe('FALHA');
    expect(r.recibo.chamadas).toHaveLength(6);
    for (const n of [0,6,10]) {
      const revogado = await conferir({},linhas,n);
      expect(revogado.estado).toBe('FALHA');
      expect(revogado.recibo.chamadas).toHaveLength(n);
    }
  });

  it.each<[number,Partial<LinhaCatalog>]>([
    [1,{ tentativa:2 }], [2,{ tentativa:2 }], [3,{ tentativa:2 }], [4,{ tentativa:1 }], [4,{ tentativa:4 }],
    [1,{ operacao:'CRIAR_CATEGORIA' }], [2,{ operacao:'CRIAR_SIMPLES' }], [3,{ recibo:{} }],
    [4,{ operacao:'PRECO_ITEM' }], [4,{ dados:{ centavos:2390 } }], [4,{ recibo:{duracaoMs:1} }],
  ])('rejeita a leitura com etapa %i adulterada %o antes do transporte',async(n,alteracao)=>{
    const r = await conferir({},linhas.map(l=>l.etapa === n ? {...l,...alteracao} : l));
    expect(r.estado).toBe('FALHA');
    expect(r.recibo.chamadas).toEqual([]);
  });
});

describe('leitura específica de uma categoria após HTTP 201', () => {
  const etapaLeitura: LinhaCatalog = { ...etapa, operacao: 'CONFERIR_CATEGORIA' };
  const nova = { ...categoria, id: id(31), name: 'Flowfoods Test ' + lote.slice(0, 12) };
  const contexto = { catalogContext: 'DEFAULT', itemContextId: id(32), status: 'AVAILABLE', externalCode: 'sku-teste' };
  const item = { ...itemOriginal, contextModifiers: [contexto] };
  const lista = { ...completa, items: [item] };
  const detalhe = { ...original, item };
  const venda = { itemId: contexto.itemContextId, categoryId: anterior.id, itemExternalCode: contexto.externalCode,
    itemPrice: { value: 25 } };
  const semProdutos = { ...vazia, categoryId: nova.id };
  const projecao = [catalogo.groupId, anterior.id, contexto.externalCode, null, 'AVAILABLE', 'AVAILABLE',
    'AVAILABLE', 'AVAILABLE', 'presente', 25, item.productId, original.products[0].name];
  const referencia = { ...alvo, grupoId: catalogo.groupId, categoriaId: anterior.id, itemContextoId: contexto.itemContextId,
    produtoPrincipalIfoodId: item.productId, codigoExterno: contexto.externalCode,
    conteudoSha256: createHash('sha256').update(JSON.stringify(projecao)).digest('hex') };
  const passagem: [string, string, unknown][] = [
    ['itens da categoria', listarAnteriores, lista], ['conferir inventário', relerOriginal, detalhe],
    ['vendáveis', catalogos + '/' + catalogo.groupId + '/sellableItems', [venda]],
    ['itens da categoria', base + '/categories/' + nova.id + '/items', semProdutos],
  ];
  const leituras: [string, string, unknown][] = [
    ['lojas', CAMINHO_DAS_LOJAS, [{ id: loja }]], ['catálogos', catalogos, [catalogo]],
    ['categorias', categorias, [anterior, nova]], ...passagem,
    ['categorias', categorias, [nova, anterior]], ...passagem, ['revalidar catálogo', catalogos, [catalogo]],
  ];
  async function conferir(opcoes: { trocar?: Record<number, RespostaHttp>;
    origem?: Parameters<typeof executarEtapaCatalogTeste>[0]; revogarDepois?: number } = {}) {
    const rotas: string[] = [];
    const transporte: Transporte = async p => {
      const caminho = new URL(p.url).pathname;
      if (caminho === oauth) return json({ accessToken: 'token-sintetico', expiresIn: 3600 });
      const numero = rotas.push(p.metodo + ' ' + caminho);
      return opcoes.trocar?.[numero] ?? json(leituras[numero - 1][2]);
    };
    const r = await executarEtapaCatalogTeste(opcoes.origem ?? referencia,[etapaLeitura],{
      env, transporte, buscarApp: async () => app, armazem: armazemEmMemoria(),
    },async () => rotas.length < (opcoes.revogarDepois ?? Infinity));
    expect(rotas).toEqual(leituras.slice(0,rotas.length).map(([,caminho]) => 'GET ' + caminho));
    expect(JSON.stringify(r)).not.toContain(privado);
    if (r.estado !== 'CONFIRMADO') expect(r.recibo).not.toHaveProperty('categoriaId');
    return r;
  }

  it('confirma a categoria vazia pela identidade do lote e a mesma oferta por duas passagens, sem novo envio', async () => {
    const r = await conferir();
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.recibo).toEqual({
      mensagem: 'Categoria de teste confirmada por leitura, sem novo envio.', categoriaId: nova.id,
      chamadas: leituras.map(([etapa]) => expect.objectContaining({ metodo: 'GET', etapa, http: 200, tentativa: 1 })),
    });
  });

  it.each<[string, number, unknown]>([
    ['catálogo de outro grupo', 2, [{ ...catalogo, groupId: 'outro' }]],
    ['categoria ausente', 3, [anterior]],
    ['categoria adicional', 3, [anterior, nova, { ...anterior, id: id(33) }]],
    ['nome repetido com outra caixa', 3, [{ ...anterior, name: categoria.name }, nova]],
    ['lote diferente', 3, [anterior, { ...nova, name: nova.name + '0' }]],
    ['nova sem UUID', 3, [anterior, categoria]],
    ['nova de outro contexto', 3, [anterior, { ...nova, template: 'PIZZA' }]],
    ['nova pausada', 3, [anterior, { ...nova, status: 'UNAVAILABLE' }]],
    ['referência pausada', 3, [{ ...anterior, status: 'UNAVAILABLE' }, nova]],
    ['item desconhecido', 4, { ...lista, items: [{ ...item, id: id(33) }] }],
    ['referência com outro item', 4, { ...lista, items: [item, { ...item, id: id(33) }] }],
    ['referência com lista parcial', 4, { ...lista, hasNext: true }],
    ['outra loja no detalhe', 5, { ...detalhe, merchantId: outra }],
    ['vendável ausente', 6, []],
    ['outro vendável também presente', 6, [venda, { ...venda, itemId: id(33) }]],
    ['mudança de preço', 6, [{ ...venda, itemPrice: { value: 26 } }]],
    ['nova ocupada', 7, { ...semProdutos, items: [{ ...item, categoryId: nova.id }] }],
    ['nova com produtos avulsos', 7, { ...semProdutos, products: original.products }],
    ['ID da nova trocado', 8, [anterior, { ...nova, id: id(33) }]],
    ['nome da anterior mudou', 8, [nova, { ...anterior, name: 'Outro nome' }]],
    ['detalhe e listagem divergentes', 10, { ...detalhe, products: [] }],
    ['preço mudou na releitura', 11, [{ ...venda, itemPrice: { value: 27 } }]],
    ['nova com opções avulsas na releitura', 12, { ...semProdutos, options: comGrupo.options }],
    ['catálogo modificado durante a conferência', 13, [{ ...catalogo, modifiedAt: 2 }]],
  ])('recusa %s sem chamar qualquer rota de escrita', async (_, numero, corpo) => {
    expect((await conferir({ trocar: { [numero]: json(corpo) } })).estado).toBe('FALHA');
  });

  it.each(['grupoId','categoriaId','itemContextoId','produtoPrincipalIfoodId','codigoExterno','conteudoSha256'])(
    'recusa divergência em %s da oferta persistida', async campo => {
      const origem = { ...referencia, [campo]: campo === 'conteudoSha256' ? '0'.repeat(64) : id(68) };
      expect((await conferir({ origem })).estado).toBe('FALHA');
    });

  it('recusa uma segunda captura internamente coerente mas com estoque alterado', async () => {
    const mudanca = { ...item, stock: 9 };
    const trocar = { 9: json({ ...lista, items: [mudanca] }), 10: json({ ...detalhe, item: mudanca }) };
    expect((await conferir({ trocar })).estado).toBe('FALHA');
  });

  it.each([0,7,13])('não confirma se perder a autorização após %i leituras', async revogarDepois => {
    const r = await conferir({ revogarDepois });
    expect(r.estado).toBe('FALHA');
    expect(r.recibo.chamadas).toHaveLength(revogarDepois);
  });
});

describe('autorização e confirmação da gestão de catálogo TEST', () => {
  it('confere os itens e as três coleções do GET da categoria contra cada detalhe antes e depois do envio', async () => {
    const antes = { lista: json(completa) };
    const r = await executar({ antesDoPost: antes, aposPost: antes, itens: json(vazia) });
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
    expect(r.recibo.chamadas).toHaveLength(12);
  });

  it('relaciona os produtos pela identidade mesmo quando a ordem muda', async () => {
    const lista = json({ ...completa, products: [...comGrupo.products].reverse(),
      optionGroups: comGrupo.optionGroups, options: comGrupo.options });
    const leitura = { lista, detalhe: json(comGrupo) };
    const r = await executar({ antesDoPost: leitura, aposPost: leitura });
    expect(r.estado).toBe('CONFIRMADO');
  });

  it.each([
    ['coleção ausente', { options: undefined }],
    ['opções inválidas', { options: null }],
    ['produto divergente', { products: [{ ...original.products[0], name: 'Divergente' }] }],
    ['produto ausente', { products: [] }],
    ['produto duplicado', { products: [...original.products, ...original.products] }],
    ['produto órfão', { products: [...original.products, { id: id(85) }] }],
    ['grupo órfão', { optionGroups: comGrupo.optionGroups }],
    ['opção órfã', { options: comGrupo.options }],
    ['estoque alterado', { items: [{ ...itemOriginal, stock: 4 }] }],
    ['envelope parcial', { hasNext: true }],
    ['outra coleção', { results: [] }],
  ] as const)('rejeita a categoria sem enviar alterações quando há %s', async (_, alteracao) => {
    const r = await executar({ antesDoPost: { lista: json({ ...completa, ...alteracao }) } });
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
  });

  it('não confirma nem repete a criação se a categoria sem itens contém recursos avulsos', async () => {
    const r = await executar({ itens: json({ ...vazia, products: original.products }) });
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
  });

  it('rejeita a inclusão na categoria própria com coleção divergente antes de enviar a foto ou o item', async () => {
    const r = await executar({ antes: [categoria], itens: json({ ...vazia, options: comGrupo.options }) }, [criada, simples]);
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
  });

  it('confirma a criação se apenas a ordem da resposta e a data de modificação mudaram', async () => {
    const r = await executar({ antes: [anterior], depois: [categoria, anterior],
      antesDoPost: { detalhe: json(comGrupo) },
      aposPost: { catalogos: [{ ...catalogo, modifiedAt: 2 }], detalhe: json({ ...comGrupo, products: [...comGrupo.products].reverse() }) },
    });
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
  });

  it.each([
    ['remoção', [categoria]],
    ['outro ID', [categoria, { ...anterior, id: 'substituta' }]],
    ['nome', [categoria, { ...anterior, name: 'Alterada' }]],
    ['disponibilidade', [categoria, { ...anterior, status: 'UNAVAILABLE' }]],
    ['modelo', [categoria, { ...anterior, template: 'PIZZA' }]],
    ['código externo', [categoria, { ...anterior, externalCode: null }]],
    ['posição', [categoria, { ...anterior, index: 2 }]],
    ['inclusão concorrente', [anterior, categoria, { ...anterior, id: 'extra' }]],
  ] as const)('não confirma nem repete a criação com divergência nas categorias anteriores — %s', async (_, depois) => {
    const r = await executar({ antes: [anterior], depois });
    expect(r.estado).toBe('INCERTO');
    expect(r.recibo.categoriaId).toBe(categoria.id);
    expect(r.escritas).toEqual(['POST ' + categorias]);
    expect(JSON.stringify(r.recibo)).not.toContain(anterior.name);
  });

  it('confere o inventário antes e depois do POST e exige a nova categoria vazia', async () => {
    const { estado, recibo, pedidos, escritas } = await executar();
    expect(estado).toBe('CONFIRMADO');
    expect(escritas).toEqual(['POST ' + categorias]);
    expect(pedidos.map(p => new URL(p.url).pathname)).toEqual([
      oauth, CAMINHO_DAS_LOJAS, catalogos, categorias, listarAnteriores, relerOriginal, catalogos,
      categorias, categorias, listarAnteriores, relerOriginal, listarItens, catalogos,
    ]);
    const chamadas = pedidos.filter(p => new URL(p.url).pathname === categorias);
    expect(chamadas.map(p => [p.metodo, new URL(p.url).search]))
      .toEqual([['GET', '?includeItems=false'], ['POST', ''], ['GET', '?includeItems=false']]);
    expect(pedidos.slice(1).every(p => p.cabecalhos['x-request-homologation'] === 'true')).toBe(true);
    expect(JSON.parse(chamadas[1].corpo!)).toStrictEqual({ name: categoria.name, status: 'AVAILABLE', template: 'DEFAULT' });
    expect(recibo.categoriaId).toBe(categoria.id);
    expect(recibo.chamadas.map(c => c.http)).toEqual([200, 200, 200, 200, 200, 200, 201, 200, 200, 200, 200, 200]);
    for (const valor of [anterior.name, alvo.itemId, itemOriginal.productId, loja, privado]) {
      expect(JSON.stringify(recibo)).not.toContain(valor);
    }
    expect(JSON.stringify(recibo)).not.toMatch(/token-sintetico|segredo-sintetico|Bearer/);
  });

  it.each<[string, Cenario]>([
    ['nenhuma categoria para a oferta de referência', { antes: [] }],
    ['nenhum item na categoria anterior', { antesDoPost: { lista: json([]) } }],
    ['lista anterior paginada', { antesDoPost: { lista: json({ ...listaAnterior, hasNextPage: true }) } }],
    ['detalhe parcial da referência', { antesDoPost: { detalhe: json(original, 206) } }],
    ['paginação no detalhe', { antesDoPost: { detalhe: json({ ...original, hasNextPage: true }) } }],
    ['produto principal ausente', { antesDoPost: { detalhe: json({ ...original, products: [] }) } }],
    ['grupo sem definição', { antesDoPost: { detalhe: json({ ...comGrupo, optionGroups: [] }) } }],
    ['opção sem definição', { antesDoPost: { detalhe: json({ ...comGrupo, options: [] }) } }],
    ['contexto divergente no item', { antesDoPost: { detalhe: comItem({ contextModifiers: [{ catalogContext: 'INDOOR' }] }) } }],
    ['item diferente no detalhe', { antesDoPost: { detalhe: comItem({ id: id(22) }) } }],
    ['apenas outro item na loja', { adicionais: 1, antesDoPost: { lista: json([{ id: id(100) }]) } }],
    ['modificação concorrente antes do POST', { antesDoPost: { catalogos: [{ ...catalogo, modifiedAt: 2 }] } }],
    ['novo contexto antes do POST', { antesDoPost: { catalogos: [{ ...catalogo, context: ['DEFAULT', 'INDOOR'] }] } }],
    ['loja ausente', { lojas: [{ id: outra }] }],
    ['loja duplicada', { lojas: [{ id: loja }, { id: loja }] }],
    ['loja com identidades divergentes', { lojas: [{ id: loja, merchantId: outra }] }],
    ['loja com erro em HTTP 200', { lojas: [{ id: loja, success: false, error: privado }] }],
    ['catálogo com erro em HTTP 200', { catalogos: [{ ...catalogo, error: privado }] }],
    ['catálogo com outro canal', { catalogos: [{ ...catalogo, context: ['DEFAULT', 'INDOOR'] }] }],
    ['segundo catálogo', { catalogos: [catalogo, { ...catalogo, catalogId: 'outro', context: ['INDOOR'] }] }],
    ['outra loja em objeto aninhado', { catalogos: [{ ...catalogo, detalhe: { merchantId: outra } }] }],
    ['categoria preexistente com o mesmo nome', { antes: [{ ...categoria, id: 'antiga' }] }],
  ])('bloqueia antes da escrita quando há %s', async (_, cenario) => {
    const r = await executar(cenario);
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
  });

  it('reserva chamadas para conferir o inventário inteiro depois da criação', async () => {
    const noLimite = await executar({ adicionais: 13 });
    expect(noLimite.estado).toBe('CONFIRMADO');
    expect(noLimite.pedidos.length).toBeLessThanOrEqual(40);
    expect(noLimite.pedidos.filter(p => p.url.endsWith('/flat'))).toHaveLength(28);
    const excedente = await executar({ adicionais: 14 });
    expect(excedente.estado).toBe('FALHA');
    expect(excedente.escritas).toEqual([]);
    expect(excedente.pedidos.length).toBeLessThanOrEqual(40);
  });

  it('interrompe o envio se a autorização for revogada durante o inventário', async () => {
    const r = await executar({ revogarApos: relerOriginal });
    expect(r.estado).toBe('FALHA');
    expect(r.pedidos.some(p => new URL(p.url).pathname === relerOriginal)).toBe(true);
    expect(r.escritas).toEqual([]);
  });

  it.each<[string, Cenario]>([
    ['mudança de preço', { aposPost: { detalhe: comItem({ price: { value: 26 } }) } }],
    ['estoque zerado', { aposPost: { detalhe: comItem({ stock: 0 }) } }],
    ['estoque alterado apenas na listagem', {
      antesDoPost: { lista: json([{ ...listaAnterior.items[0], stock: 7 }]) },
      aposPost: { lista: json([{ ...listaAnterior.items[0], stock: 0 }]) },
    }],
    ['mudança no preço de uma opção do produto anterior', {
      antesDoPost: { detalhe: json(comGrupo) },
      aposPost: { detalhe: json({ ...comGrupo, options: [{ ...comGrupo.options[0], price: { value: 4 } }] }) },
    }],
    ['item pausado', { aposPost: { detalhe: comItem({ status: 'UNAVAILABLE' }) } }],
    ['produto substituído', { aposPost: { detalhe: json({ ...original, item: { ...itemOriginal, productId: id(21) },
      products: [{ ...original.products[0], id: id(21) }] }) } }],
    ['item transferido', { aposPost: { lista: json([]) }, itens: json([{ id: alvo.itemId, categoryId: categoria.id }]) }],
    ['remoção de outro item da loja', { adicionais: 1, aposPost: { lista: json(listaAnterior) } }],
    ['lista anterior incompleta', { aposPost: { lista: json(listaAnterior, 206) } }],
    ['detalhe incompleto', { aposPost: { detalhe: json({ ...original, hasNextPage: true }) } }],
    ['categoria criada com um item alheio', { itens: json(envelope) }],
    ['novo canal no catálogo', { aposPost: { catalogos: [{ ...catalogo, context: ['DEFAULT', 'INDOOR'] }] } }],
  ])('preserva o ID recebido e não reenvia se houver %s após criar a categoria', async (_, cenario) => {
    const r = await executar(cenario);
    expect(r.estado).toBe('INCERTO');
    expect(r.recibo.categoriaId).toBe(categoria.id);
    expect(r.escritas).toEqual(['POST ' + categorias]);
  });

  it('bloqueia a criação de item se a categoria confirmada mudou de template', async () => {
    const r = await executar({ antes: [{ ...categoria, template: 'PIZZA' }] }, [criada, simples]);
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
  });

  it('cria o item simples sem foto quando a categoria confirmada está vazia no Catalog v2', async () => {
    const r = await executar({ antes: [categoria], itens: json({ categoryId: categoria.id, items: [] }) }, [criada, simples]);
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.escritas).toEqual(['PUT ' + criarItem]);
    expect(r.pedidos.slice(-3).map(p => new URL(p.url).pathname)).toEqual([listarItens, criarItem, criarItem + '/' + id(5) + '/flat']);
    expect(r.pedidos.at(-2)!.corpo).not.toContain('imagePath');
  });

  it.each<[string, unknown]>([
    ['envelope do Catalog v2', envelope],
    ['origem declarada', { ...envelope, merchantId: loja, catalogId: alvo.catalogoId }],
    ['lista direta', [{ id: id(5) }]],
    ['lista com item aninhado', [{ item: listado }]],
  ])('confere o item anterior e relê o composto sem foto após o PUT com %s', async (_, dados) => {
    const r = await executar({ antes: [categoria], itens: json(dados) }, criarComposto);
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.escritas).toEqual(['PUT ' + criarItem]);
    expect(r.pedidos.slice(-4).map(p => new URL(p.url).pathname))
      .toEqual([listarItens, criarItem + '/' + id(5) + '/flat', criarItem, criarItem + '/' + id(7) + '/flat']);
  });

  it.each<[string, RespostaHttp]>([
    ['categoria ausente', json({ items: [listado] })],
    ['categoria divergente', json({ ...envelope, categoryId: 'outra' })],
    ['catálogo divergente', json({ ...envelope, catalogId: 'outro' })],
    ['loja divergente', json({ ...envelope, merchantId: outra })],
    ['coleção ausente', json({ categoryId: categoria.id })],
    ['coleção nula', json({ ...envelope, items: null })],
    ['coleções concorrentes', json({ ...envelope, data: [] })],
    ['continuação pendente', json({ ...envelope, hasNextPage: true })],
    ['conteúdo parcial', json(envelope, 206)],
    ['categoria ausente no item', json({ ...envelope, items: [{ id: id(5) }] })],
    ['outra categoria no item', json({ ...envelope, items: [{ ...listado, categoryId: 'outra' }] })],
    ['outra loja no item', json({ ...envelope, items: [{ ...listado, merchantId: outra }] })],
    ['erro aninhado', json({ ...envelope, items: [{ ...listado, error: privado }] })],
    ['ID ausente', json({ ...envelope, items: [{ categoryId: categoria.id }] })],
    ['ID repetido', json({ ...envelope, items: [listado, listado] })],
    ['IDs divergentes no item', json({ ...envelope, items: [{ ...listado, item: { id: id(9) } }] })],
    ['outra categoria no item aninhado', json([{ item: { ...listado, categoryId: 'outra' } }])],
  ])('interrompe a leitura antes de qualquer efeito quando há %s', async (_, itens) => {
    const r = await executar({ antes: [categoria], itens }, criarComposto);
    expect(r.estado).toBe('FALHA');
    expect(new URL(r.pedidos.at(-1)!.url).pathname).toBe(listarItens);
    expect(r.escritas).toEqual([]);
  });

  it('revalida a autorização entre o envio da foto e o PUT do item', async () => {
    const foto = 'data:image/png;base64,' + Buffer.from(PNG_LIMPO).toString('base64');
    const r = await executar({ antes: [categoria], revogarApos: upload }, [
      { ...etapa, estado: 'CONFIRMADO', recibo: { categoriaId: categoria.id } },
      { etapa: 2, operacao: 'CRIAR_SIMPLES', estado: 'EM_EXECUCAO', recibo: null,
        dados: { nome: 'Produto', descricao: 'Teste', ids: [id(5), id(6)], centavos: 2450, foto } },
    ]);
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + upload]);
    expect(JSON.stringify(r.recibo)).not.toContain(foto);
  });

  it.each<[string, Cenario]>([
    ['202 sem categoria na releitura', { post: json({ id: categoria.id }, 202), depois: [anterior] }],
    ['status de erro em HTTP 200', { post: json({ id: categoria.id, status: 'ERROR' }) }],
    ['status de erro em lista no HTTP 201', { post: json({ id: categoria.id, resultado: { status: ['ERROR'] } }, 201) }],
    ['status de erro em objeto', { post: json({ id: categoria.id, resultado: { status: { valor: 'FAILED' } } }, 201) }],
    ['erro aninhado em HTTP 200', { post: json({ id: categoria.id, resultado: [{ errors: [privado] }] }) }],
    ['catálogo divergente no POST', { post: json({ id: categoria.id, catalogId: 'outro' }) }],
    ['nome divergente no POST', { post: json({ id: categoria.id, name: 'Outro' }) }],
    ['erro na categoria relida', { depois: [anterior, { ...categoria, success: false, errors: [privado] }] }],
    ['template divergente na releitura', { depois: [anterior, { ...categoria, template: 'PIZZA' }] }],
    ['ID divergente na releitura', { depois: [anterior, { ...categoria, id: 'outra' }] }],
    ['perda da resposta por timeout', { post: new FalhaDeRede('tempo-esgotado') }],
  ])('mantém resultado incerto sem reenvio em caso de %s', async (_, cenario) => {
    const r = await executar(cenario);
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
  });

  it('não repete o POST após 401 mesmo que o armazém volte a apresentar o mesmo token', async () => {
    const armazem = armazemEmMemoria();
    const trava = armazem.comTrava.bind(armazem);
    armazem.comTrava = async (appId, operacao) => {
      const anterior = armazem.dados.get(appId);
      const valor = await trava(appId, operacao);
      // Simula uma renovação concorrente entre invalidar o token e consultar o armazém de novo.
      if (anterior && !armazem.dados.has(appId)) armazem.dados.set(appId, { ...anterior, emitidoEm: new Date() });
      return valor;
    };
    const r = await executar({ armazem, post: json(null, 401) });
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
    expect(r.recibo.chamadas.filter(c => c.http === 401)).toHaveLength(1);
  });
});
