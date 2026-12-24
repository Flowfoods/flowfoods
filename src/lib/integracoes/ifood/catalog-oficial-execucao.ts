import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { ChamadaIfood } from './http';
import { conferirCategoriasCatalog, segmentoCatalog } from './catalog-listagem';
import { esquemaRaizes, exigirOficial as exigir, modeloOficial, type planoOficial } from './catalog-oficial-plano';
import { montarEscritaOficial } from './catalog-oficial-escrita';
import { conferirUploadTeste, montarUploadTeste } from './catalog-test-alteracao';
import { inventarioTeste, itensCategoriaTeste } from './catalog-test-inventario';
import { conferirItemOficial, type EntradaItemTeste } from './catalog-test-item';

type Categorias = ReturnType<typeof conferirCategoriasCatalog>['categorias'];
type Execucao = {
  roteiro: ReturnType<typeof planoOficial>;
  catalogo: {merchantId:string;catalogId:string};
  referencia:string; origem?:string; interna?:string;
  lista:()=>Promise<Categorias>;
  ler:(nome:string,caminho:string)=>Promise<unknown>;
  consultar:(nome:string,c:ChamadaIfood)=>Promise<unknown>;
  revalidar:(antes:boolean)=>Promise<void>;
  aindaAutorizado:()=>Promise<boolean>;
  recibo:{mensagem:string;categoriaId?:string;imagens?:string[];duracaoMs?:number;vinculos?:string[];
    raizes?:ReturnType<typeof planoOficial>['raizesOriginais']};
  decorrido:()=>number;
};

const nome = (s:string) => s.normalize('NFC').trim().toLocaleLowerCase('pt-BR');
const criada = z.object({id:z.guid().toLowerCase().optional(),externalCode:z.string().nullish()});
const venda = z.object({id:z.guid(),contextModifiers:z.array(z.object({
  catalogContext:z.literal('DEFAULT'),itemContextId:z.guid().nullish(),optionContextId:z.guid().nullish(),
  status:z.string().nullish(),price:z.unknown().optional(),
})).max(1).nullish()});
const detalheVenda = z.object({item:venda,options:z.array(venda)});
function vinculos(dados:unknown) {
  const {item,options} = detalheVenda.parse(dados);
  return [item,...options].flatMap(v=>{
    const c=v.contextModifiers?.[0];
    if (!c) return [];
    const chaves = ['DEFAULT'];
    if (c.itemContextId) chaves.push('item:'+c.itemContextId);
    if (c.optionContextId) chaves.push('opcao:'+c.optionContextId);
    if (c.status) chaves.push('status');
    if (c.price) chaves.push('preco');
    return chaves.map(chave=>v.id+':'+chave);
  });
}

// O ID vem do POST ou de duas leituras do código único enviado nesta rodada.
// Cada PATCH usa somente IDs próprios e exige comparar o restante do catálogo.
export async function executarRoteiroOficial(d:Execucao) {
  const {roteiro:r,recibo,catalogo,ler} = d;
  const {merchantId,catalogId} = catalogo;
  const base = '/catalog/v2.0/merchants/'+merchantId;
  const outras = [segmentoCatalog.parse(d.origem),segmentoCatalog.parse(d.interna)];
  exigir(outras[0]!==outras[1] && !r.ids.some(id=>[catalogId,d.referencia,...outras].includes(id)));
  let categoria = r.categoriaId;
  const codigo='ff-'+r.ids[0].replaceAll('-','');
  const separar = (todas:Categorias) => {
    exigir(todas.length===(categoria?3:2) && todas.every(c=>c.status==='AVAILABLE' &&
      (c.template==null || c.template==='DEFAULT')));
    const externas = todas.filter(c=>outras.includes(c.id));
    exigir(externas.length===2 && externas.every(c=>nome(c.name)!==nome(modeloOficial.categoria) &&
      c.externalCode?.toLowerCase()!==codigo));
    if (categoria) exigir(![merchantId,catalogId,...outras,...r.ids].includes(categoria) &&
      todas.some(c=>c.id===categoria && nome(c.name)===nome(modeloOficial.categoria) &&
        (c.externalCode==null || c.externalCode===codigo)));
    return externas;
  };
  const externas = separar(await d.lista());
  const conferirCategorias = async () => {
    const atuais = separar(await d.lista());
    // O iFood pode recalcular os índices ao incluir a categoria.
    exigir(externas.every(c=>atuais.some(a=>isDeepStrictEqual(a,{...c,index:r.etapa===9?a.index:c.index}))));
  };
  const itens = async (id:string) => {
    const dados = await ler('itens da categoria',base+'/categories/'+segmentoCatalog.parse(id)+'/items');
    return itensCategoriaTeste(dados,id,catalogo);
  };
  const detalhe = (id:string) => ler('conferir item',base+'/items/'+id+'/flat');
  function exclusivo(valor:unknown) {
    const texto = JSON.stringify(valor).toLowerCase();
    exigir(!texto.includes(codigo) && !r.ids.some(id=>texto.includes(id)));
  }
  const inventario = () => inventarioTeste(externas,d.referencia,7,async id=>{
    const lista = await itens(id);
    exclusivo([...lista.itens]);
    return lista;
  },async id=>{
    const dados = await detalhe(id);
    exclusivo(dados);
    return dados;
  });
  if (r.leitura && r.etapa>=12) recibo.vinculos=z.object({vinculos:z.array(z.string()).max(15)}).parse(r.reciboOriginal).vinculos;
  const conferir = async (item:EntradaItemTeste|null,etapa:number) => {
    exigir(categoria);
    const dados = item ? await detalhe(item.id) : null;
    const venda = item && conferirItemOficial(merchantId,categoria,item,dados,etapa,catalogId);
    const raizes = r.etapa >= 15 && venda ? esquemaRaizes(r.etapa).parse({
      precoItem: venda.precoItem,
      ...(r.etapa >= 16 && { precoOpcao: venda.precoOpcao }),
      ...(r.etapa === 17 && { statusOpcao: venda.statusOpcao }),
    }) : undefined;
    if (r.etapa >= 15 && etapa === r.etapa) {
      const anteriores = r.leitura ? r.raizesOriginais : recibo.raizes;
      exigir(anteriores && isDeepStrictEqual(anteriores, raizes));
    }
    if (item && etapa===r.etapa && recibo.vinculos) {
      const atuais = vinculos(dados);
      exigir(recibo.vinculos.every(v=>atuais.includes(v)));
    }
    const tempo = d.decorrido();
    const lista = await itens(categoria);
    exigir(lista.itens.size===(item?1:0) && (!item || lista.itens.has(item.id)));
    lista.conferir(item?[dados]:[]);
    return {dados,tempo,raizes};
  };
  const anterior = await inventario();
  const imagens = [...r.imagensAnteriores];
  if (r.leitura) {
    // Duas observações completas e nenhuma chamada de escrita, inclusive de imagem.
    const esperado = r.depois(imagens);
    const primeira = await conferir(esperado,r.etapa);
    exigir(await d.aindaAutorizado());
    const segunda = await conferir(esperado,r.etapa);
    exigir(isDeepStrictEqual(primeira.dados,segunda.dados));
    if (imagens.length) recibo.imagens=imagens;
    if (r.etapa===9) recibo.categoriaId=categoria!;
  } else {
    if (categoria) {
      const previa = await conferir(r.antes,r.etapa-1);
      if (r.etapa>=12) recibo.vinculos=vinculos(previa.dados);
      if (previa.raizes) recibo.raizes=previa.raizes;
    }
    await d.revalidar(true);
    for (const foto of r.fotos) {
      const resposta = await d.consultar('enviar foto',montarUploadTeste(merchantId,foto));
      imagens.push(conferirUploadTeste(merchantId,resposta));
    }
    const esperado = r.depois(imagens);
    const escrita = montarEscritaOficial(merchantId,r.etapa,categoria,esperado,catalogId,codigo);
    await conferirCategorias();
    await d.revalidar(true);
    if (imagens.length) recibo.imagens=imagens;
    const resposta = await d.consultar('roteiro oficial '+r.etapa,escrita);
    if (r.etapa===9) {
      const retorno=criada.parse(resposta??{});
      exigir(retorno.externalCode==null || retorno.externalCode===codigo);
      if (retorno.id) categoria=retorno.id;
      else {
        const localizar = async () => {
          const lista = await d.lista();
          const possiveis = lista.filter(c=>c.externalCode===codigo && nome(c.name)===nome(modeloOficial.categoria));
          exigir(possiveis.length===1 && lista.length===3);
          return z.guid().toLowerCase().parse(possiveis[0].id);
        };
        categoria=await localizar();
        exigir(await d.aindaAutorizado() && categoria===await localizar());
      }
      exigir(![merchantId,catalogId,...outras,...r.ids].includes(categoria));
      recibo.categoriaId=categoria;
      await conferirCategorias();
    }
    const confirmado = await conferir(esperado,r.etapa);
    recibo.duracaoMs = esperado ? confirmado.tempo : d.decorrido();
  }
  await conferirCategorias();
  exigir(isDeepStrictEqual(anterior,await inventario()));
  await d.revalidar(r.leitura);
  exigir(await d.aindaAutorizado());
  // A prova só é necessária para reconferir um envio incerto. Manter o contrato de confirmação.
  delete recibo.raizes;
  recibo.mensagem = r.leitura ? 'Etapa confirmada por duas leituras, sem novo envio.' :
    'Etapa confirmada na API do catálogo de entrega. Confira o resultado no Portal.';
}
