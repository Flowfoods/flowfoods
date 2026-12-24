import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import { executarEtapaCatalogTeste } from '@/lib/integracoes/ifood/catalog-test-execucao';
import { dadosCatalogTeste, etapasCatalog } from '@/lib/integracoes/ifood/catalog-test-plano';
import { dadosOficiais, operacoesOficiais, sequenciaOficial, type RegistroOficial } from '@/lib/integracoes/ifood/catalog-oficial-plano';
import type { Transporte } from '@/lib/integracoes/ifood/transporte';

const app:AppDeIntegracao = {
  id:'app-sintetico',provedor:'IFOOD',ambiente:'TEST',categoria:'TEST',modulos:['MERCHANT'],
  nome:'Teste',clientId:'cliente-sintetico',nomeDoSegredo:'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao:'NAO_SE_APLICA',criadoEm:new Date(0),atualizadoEm:new Date(0),
};
const env = { SERVICO_DA_INTEGRACAO:'1',INTEGRACAO_IFOOD_ATIVA:'true',
  IFOOD_TEST_CLIENT_SECRET:'segredo-sintetico',INTEGRACAO_CHAVE_CIFRAGEM:'d'.repeat(64) };
const id = (n:number) => 'abcd0000-0000-4000-8000-'+String(n).padStart(12,'0');
const loja=id(1), categoria=id(2), anterior=id(3), interna=id(4);
const alvo = {appId:app.id,merchantId:loja,catalogoId:id(5),grupoId:id(6),categoriaId:anterior,itemId:id(7)};
const catalogo = {catalogId:alvo.catalogoId,groupId:alvo.grupoId,status:'AVAILABLE',context:['DEFAULT'],modifiedAt:1};
const base = '/catalog/v2.0/merchants/'+loja;
const produto = {nome:'Ensaio',descricao:'Exemplo',centavos:2390};
const dados = [{},produto,produto,{centavos:2490},{centavos:400},{},{},{}];
const anteriores:RegistroOficial[] = etapasCatalog.map(([operacao],n)=>({
  etapa:n+1,tentativa:1,operacao,estado:'CONFIRMADO',dados:dadosCatalogTeste(n+1,dados[n]),
  recibo:n===0?{categoriaId:interna}:{},
}));
const foto = (nome:string) => 'data:image/jpeg;base64,'+readFileSync('public/catalogo-test/'+nome+'.jpg').toString('base64');
const entradas = [{},{foto:foto('sanduiche')},{foto:foto('queijo'),segundaFoto:foto('tomate')},
  {foto:foto('especial')},{foto:foto('assado')},{centavos:2490},{centavos:300},{},{}];
const cat = (id:string,name:string,index:number)=>({id,name,index,status:'AVAILABLE',template:'DEFAULT'});
const nova = cat(categoria,'Teste Homologação',2);
const json = (dados:unknown,status=200)=>({status,cabecalhos:{},corpo:JSON.stringify(dados)});
type Venda = {id:string;productId:string;contextModifiers:Record<string,unknown>[]};
type Flat = {item:Venda; products:{id:string;name:string}[]; options:Venda[]; optionGroups:unknown[]};

function simular(falha?:number,semId=false) {
  const categorias = [cat(anterior,'Origem',0),cat(interna,'Ensaio',1)];
  const externo = {item:{id:alvo.itemId,categoryId:anterior,type:'DEFAULT',status:'AVAILABLE',productId:id(8),
    contextModifiers:[{catalogContext:'DEFAULT'}]},products:[{id:id(8)}],options:[],optionGroups:[]};
  const pausado = (n:number) => ({item:{...externo.item,id:id(n),productId:id(n+1),categoryId:interna,
    contextModifiers:[{catalogContext:'DEFAULT',status:'UNAVAILABLE'}]},
    products:[{id:id(n+1)}],options:[],optionGroups:[]});
  const simples = pausado(11);
  const composto = {...pausado(21),products:[{id:id(22),optionGroups:[{id:id(23)}]},{id:id(24)}],
    optionGroups:[{id:id(23),optionIds:[id(25)]}],options:[{id:id(25),productId:id(24),status:'UNAVAILABLE'}]};
  const historico:RegistroOficial[]=[];
  const efeitos:string[]=[];
  let autorizada=true, etapa=9, fotos=0;
  let flat:Flat|undefined;
  const transporte:Transporte = async p=>{
    const url = new URL(p.url).pathname;
    if (url.startsWith('/authentication/')) return json({accessToken:'token-sintetico',expiresIn:3600});
    if (url===CAMINHO_DAS_LOJAS) return json([{id:loja}]);
    const rota=url.slice(base.length);
    if (!url.startsWith(base+'/')) return json({},403);
    if (p.metodo==='GET') {
      if (rota==='/catalogs') return json([catalogo]);
      if (rota.endsWith('/categories')) return json(categorias);
      if (rota==='/items/'+alvo.itemId+'/flat') return json(externo);
      if (rota==='/items/'+simples.item.id+'/flat') return json(simples);
      if (rota==='/items/'+composto.item.id+'/flat') return json(composto);
      if (rota==='/categories/'+interna+'/items') return json({categoryId:interna,items:[simples.item,composto.item],
        products:[...simples.products,...composto.products],options:composto.options,optionGroups:composto.optionGroups});
      if (rota==='/items/'+flat?.item.id+'/flat') return json(flat);
      for (const c of categorias) if (rota==='/categories/'+c.id+'/items') {
        const atual = c.id===categoria?flat:c.id===anterior?externo:undefined;
        return json({categoryId:c.id,items:atual?[atual.item]:[],products:atual?.products??[],
          options:atual?.options??[],optionGroups:atual?.optionGroups??[]});
      }
      return json({},404);
    }
    efeitos.push(p.metodo+' '+rota);
    if (rota==='/image/upload') return json({imagePath:loja+'/foto'+(++fotos)+'.jpg'});
    const corpo=JSON.parse(p.corpo!);
    if (p.metodo==='POST') categorias.push({...nova,...corpo});
    else if (p.metodo==='PUT') flat=corpo;
    else if (flat && rota.startsWith('/products/')) {
      const produto=flat.products.find(prod=>rota==='/products/'+prod.id);
      if (!produto) return json({},404);
      Object.assign(produto,corpo);
    } else if (flat) {
      const venda=corpo.itemId===flat.item.id ? flat.item : flat.options.find(o=>o.id===corpo.optionId);
      if (!venda) return json({},404);
      venda.contextModifiers=[{catalogContext:'DEFAULT',...venda.contextModifiers?.[0],
        ...(corpo.status?{status:corpo.status}:{price:corpo.price})}];
    }
    if (falha===etapa) return json({},503);
    return json(p.metodo==='POST' && !semId ? nova : {},p.metodo==='POST'?201:200);
  };
  const executar = async (conferir=false)=>{
    const n=etapa-9;
    const linha:RegistroOficial = {etapa,tentativa:conferir?2:1,operacao:conferir?'OFICIAL_CONFERIR':operacoesOficiais[n],
      dados:conferir?historico.at(-1)!.dados:dadosOficiais(etapa,entradas[n],loja),estado:'EM_EXECUCAO',recibo:null};
    historico.push(linha);
    const retorno=await executarEtapaCatalogTeste(alvo,anteriores,{
      env,transporte,buscarApp:async()=>app,armazem:armazemEmMemoria(),
    },async()=>autorizada,historico);
    Object.assign(linha,retorno);
    if (retorno.estado==='CONFIRMADO') etapa++;
    return retorno;
  };
  return {historico,efeitos,categorias,executar,externo,revogar:()=>{autorizada=false;}};
}

describe('execução isolada do roteiro oficial',()=>{
  it.each([0,10,11,12,13,14,15,16,17])('conclui os três cenários com incerteza simulada em %i',async falha=>{
    const s=simular(falha);
    for (let etapa=9;etapa<=17;etapa++) {
      const r=await s.executar();
      expect(r.estado,JSON.stringify({etapa,recibo:r.recibo})).toBe(etapa===falha?'INCERTO':'CONFIRMADO');
      if (falha===etapa) {
        const quantidade=s.efeitos.length;
        const conferir=await s.executar(true);
        expect(conferir.estado).toBe('CONFIRMADO');
        expect(conferir.recibo.chamadas.every(c=>c.metodo==='GET')).toBe(true);
        expect(conferir.recibo.duracaoMs).toBeUndefined();
        expect(s.efeitos).toHaveLength(quantidade);
      }
    }
    expect(s.efeitos).toHaveLength(14);
    expect(s.efeitos.slice(-4)).toEqual(['PATCH /items/price','PATCH /options/price','PATCH /options/status','PATCH /items/status']);
    expect(sequenciaOficial(s.historico).proxima).toBeNull();
  });
  it('não adota uma categoria pelo nome após interrupção do POST',async()=>{
    const s=simular(9);
    expect((await s.executar()).estado).toBe('INCERTO');
    expect(sequenciaOficial(s.historico).proxima).toBeNull();
    expect((await s.executar(true)).estado).toBe('FALHA');
    expect(s.efeitos).toHaveLength(1);
  });
  it('vincula o código enviado em duas leituras se o 201 não informar id',async()=>{
    const s=simular(0,true);
    const r=await s.executar();
    expect(r.estado).toBe('CONFIRMADO');
    expect(r.recibo.categoriaId).toBe(categoria);
    expect(s.efeitos).toHaveLength(1);
  });
  it('impede homônimo, troca de canal, revogação ou identidade compartilhada',async()=>{
    const a=simular();
    a.categorias[1].name=' TESTE HOMOLOGAÇÃO ';
    expect((await a.executar()).estado).toBe('FALHA');
    expect(a.efeitos).toEqual([]);
    const b=simular();
    b.revogar();
    expect((await b.executar()).estado).toBe('FALHA');
    expect(b.efeitos).toEqual([]);
    const c=simular();
    expect((await c.executar()).estado).toBe('CONFIRMADO');
    const ids=(c.historico[0].dados as {ids:string[]}).ids;
    c.externo.item.productId=c.externo.products[0].id=ids[1];
    expect((await c.executar()).estado).toBe('FALHA');
    expect(c.efeitos).toHaveLength(1);
    const d=simular();
    d.externo.item.contextModifiers[0].catalogContext='INDOOR';
    expect((await d.executar()).estado).toBe('FALHA');
    expect(d.efeitos).toEqual([]);
  });
});
