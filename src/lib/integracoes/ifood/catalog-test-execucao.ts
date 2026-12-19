import { z } from 'zod';
import { ehAppIfoodDeTeste } from '../core/apps';
import { segredoCombinaComAmbiente } from '../core/campos';
import { exigirConfiguracao, integracaoIfoodAtiva } from '../core/cofre';
import { chamadaDaListagemCatalog, chamadaDaListagemCategoriasCatalog, conferirCategoriasCatalog,
  conferirGrupoCatalog, segmentoCatalog } from './catalog-listagem';
import type { DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { ServicoDeToken } from './auth';
import { criarClienteIfood, type ChamadaIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import type { Transporte } from './transporte';
import { montarAlteracaoTeste, montarUploadTeste, conferirUploadTeste } from './catalog-test-alteracao';
import { montarItemTeste, conferirItemTeste, type EntradaItemTeste } from './catalog-test-item';
import { planoCatalogTeste, type LinhaCatalog } from './catalog-test-plano';

type Registro = { metodo:string; etapa:string; http:number|null; tentativa:number; inicio:string; ms:number; requestId:string|null };
type Recibo = { mensagem:string; chamadas:Registro[]; categoriaId?:string; imagem?:string; duracaoMs?:number };
type Resultado = { estado:'CONFIRMADO'|'INCERTO'|'FALHA'; recibo:Recibo };
type Alvo = { merchantId:string; appId:string; catalogoId:string; itemId:string };
const exigir = (ok: boolean) => { if (!ok) throw new Error('Conferência indisponível.'); };
const lojaDeclarada = z.object({merchantId:z.guid().optional()});
const id = z.guid().toLowerCase();

function semErro(dados: unknown, merchantId?:string, catalogId?:string, nivel = 0) {
  exigir(nivel < 16);
  if (!dados || typeof dados !== 'object') return;
  if (Array.isArray(dados)) {
    for (const linha of dados) semErro(linha,merchantId,catalogId,nivel+1);
    return;
  }
  const r = dados as Record<string,unknown>;
  exigir((merchantId === undefined || r.merchantId === undefined || r.merchantId === merchantId) &&
    (catalogId === undefined || r.catalogId === undefined || r.catalogId === catalogId));
  exigir(!r.error && !r.errorCode && !r.error_code && !r.failure && !r.errorMessage &&
    (r.success === undefined || r.success === true) && (r.ok === undefined || r.ok === true) &&
    (r.errors == null || (Array.isArray(r.errors) && !r.errors.length)) &&
    !['FAILED','FAILURE','ERROR','REJECTED'].includes(String(r.status).toUpperCase()));
  for (const parte of Object.values(r)) if (parte && typeof parte === 'object') semErro(parte,merchantId,catalogId,nivel+1);
}

/** A reserva durável vem do worker. Revalidar também no transporte, imediatamente antes de cada efeito. */
export async function executarEtapaCatalogTeste(alvo:Alvo, linhas:LinhaCatalog[], d:DependenciasLeituraOferta,
  aindaAutorizado:()=>Promise<boolean>):Promise<Resultado> {
  const recibo:Recibo = {mensagem:'',chamadas:[]};
  let enviado = false, etapa = 'origem', inicio = 0;
  const agora = d.agora ?? Date.now;
  try {
    exigir(d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env) && await aindaAutorizado());
    const app = await d.buscarApp(alvo.appId);
    if (!app || app.id !== alvo.appId || !ehAppIfoodDeTeste(app) || !app.modulos.includes('MERCHANT') ||
      !segredoCombinaComAmbiente('TEST',app.nomeDoSegredo)) throw new Error('App inválido.');
    exigirConfiguracao([app.nomeDoSegredo],d.env);
    const n = linhas.length;
    const plano = planoCatalogTeste(linhas);
    const merchantId = id.parse(alvo.merchantId);
    const catalogId = segmentoCatalog.parse(alvo.catalogoId);
    const catalogo = {merchantId,catalogId};
    const base = '/catalog/v2.0/merchants/' + merchantId;
    const categorias = chamadaDaListagemCategoriasCatalog(catalogo);
    const limitador = new Limitador(d.agora);
    let credencial: string|undefined;
    let recusado = false;
    const efeitos = new Set<string>();
    const transporte: Transporte = async p => {
      exigir(!recusado);
      const caminho = new URL(p.url).pathname;
      if (caminho.startsWith('/authentication/')) {
        exigir(!credencial);
      } else {
        if (!credencial) {
          exigir(p.metodo === 'GET' && caminho === CAMINHO_DAS_LOJAS);
          credencial = p.cabecalhos.Authorization;
        }
        exigir(!!credencial && p.cabecalhos.Authorization === credencial);
        if (p.metodo !== 'GET') {
          exigir(!efeitos.has(caminho) && caminho.startsWith(base + '/') && await aindaAutorizado());
          efeitos.add(caminho);
          inicio = agora();
          enviado = true;
        }
      }
      const retorno = await d.transporte(p);
      if (retorno.status === 401 || retorno.status === 403) recusado = true;
      return retorno;
    };
    const tokens = new ServicoDeToken({armazem:d.armazem,transporte,limitador,env:d.env,relogio:d.agora});
    const cliente = criarClienteIfood({
      app:{id:app.id,ambiente:'TEST',clientId:app.clientId,nomeDoSegredo:app.nomeDoSegredo,homologacao:app.estadoHomologacao},
      tokens,transporte,limitador,env:d.env,relogio:d.agora,maxTentativas:1,
      registrar: r => recibo.chamadas.push({metodo:r.metodo,etapa,http:r.status,tentativa:r.tentativa,
        inicio:new Date(agora()-r.duracaoMs).toISOString(), ms:r.duracaoMs, requestId:id.safeParse(r.requestId).data ?? null}),
    });
    async function consultar(nome:string, c:ChamadaIfood) {
      etapa = nome;
      const r = await cliente.chamar<unknown>(c);
      if (!r.ok || (c.metodo === 'GET' ? r.status !== 200 : ![200,201,202,204].includes(r.status))) {
        throw new Error('Sem resposta conclusiva.');
      }
      if (c.familia === 'merchant') semErro(r.dados);
      else semErro(r.dados,merchantId,catalogId);
      return r.dados;
    }
    const ler = (nome:string, caminho:string) => consultar(nome,{metodo:'GET',familia:'catalog',caminho});
    const lojas = z.array(z.object({id,merchantId:id.optional()}).refine(l=>!l.merchantId || l.merchantId === l.id))
      .parse(await consultar('lojas',{metodo:'GET',familia:'merchant',caminho:CAMINHO_DAS_LOJAS}));
    exigir(lojas.filter(l=>l.id === merchantId).length === 1);
    const catalogos = await consultar('catálogos',chamadaDaListagemCatalog({merchantId}));
    const catalogoAtual = conferirGrupoCatalog(catalogo,catalogos);
    // Os PATCH abaixo são globais. Não inferir que outro canal deve herdar o preço.
    exigir(catalogoAtual.status === 'AVAILABLE');
    const unico = z.tuple([z.object({catalogId:z.literal(catalogId), context:z.tuple([z.literal('DEFAULT')]),
      status:z.literal('AVAILABLE'), groupId:z.literal(catalogoAtual.groupId), modifiedAt:z.union([z.number(),z.string()])})]);
    const [original] = unico.parse(catalogos);
    const lista = async () => {
      const dados = await consultar('categorias',categorias);
      z.array(lojaDeclarada.extend({catalogId:z.literal(catalogId).optional(),merchantId:z.literal(merchantId).optional()})).parse(dados);
      return conferirCategoriasCatalog(catalogo,dados).categorias;
    };
    const antes = await lista();
    const mesmoNome = (c:{name:string})=>c.name.trim().toLowerCase() === plano.nomeCategoria.toLowerCase();
    const disponivel = (c:typeof antes[number],categoriaId:string) => c.id === categoriaId && mesmoNome(c) &&
      c.status === 'AVAILABLE' && (c.template == null || c.template === 'DEFAULT');
    if (n === 1) {
      exigir(!antes.some(mesmoNome));
      const nova = await consultar('criar categoria',{metodo:'POST',familia:'catalog',caminho:categorias.caminho,
        corpo:{name:plano.nomeCategoria,status:'AVAILABLE',template:'DEFAULT'}});
      const criada = z.object({id:segmentoCatalog,name:z.literal(plano.nomeCategoria).optional(),
        status:z.literal('AVAILABLE').optional(),template:z.literal('DEFAULT').optional()}).parse(nova).id;
      exigir(!antes.some(c=>c.id === criada));
      recibo.categoriaId = criada;
      const depois = await lista();
      exigir(depois.filter(mesmoNome).length === 1 && depois.some(c=>disponivel(c,criada)));
    } else {
      const categoriaId = segmentoCatalog.parse(plano.categoriaId);
      exigir(antes.filter(mesmoNome).length === 1 && antes.some(c=>disponivel(c,categoriaId)));
      const simples = plano.simples!;
      const composto = plano.composto;
      const alvoItem = n === 2 || n === 7 ? simples : composto!;
      const anteriores = n === 2 ? [] : n === 3 ? [simples] : [simples,composto!];
      const listarItens = async (categoria:string) => {
        const dados = await ler('itens da categoria',base + '/categories/' + segmentoCatalog.parse(categoria) + '/items');
        const categoryId = z.literal(categoria);
        const origem = lojaDeclarada.extend({categoryId:categoryId.optional()});
        const linha = origem.extend({id:id.optional(),item:origem.extend({id}).optional()});
        // Catalog v2 declara a categoria no envelope e em cada item. Uma lista
        // parcial ou uma segunda coleção não comprova exclusividade da opção.
        const linhas = Array.isArray(dados) ? z.array(linha).parse(dados) : z.strictObject({
          categoryId, merchantId:z.literal(merchantId).optional(), catalogId:z.literal(catalogId).optional(),
          items:z.array(linha.extend({id,categoryId})),
        }).parse(dados).items;
        const itens = linhas.map(l=>{
          exigir(!l.id || !l.item || l.id === l.item.id);
          return id.parse(l.id ?? l.item?.id);
        });
        exigir(new Set(itens).size === itens.length);
        return itens;
      };
      const ids = await listarItens(categoriaId);
      exigir(ids.length === anteriores.length && anteriores.every(a=>ids.includes(a.id)));
      const conferir = async (item:EntradaItemTeste, apos:number) => {
        const dados = await ler('conferir item',base + '/items/' + item.id + '/flat');
        const opcaoId = item === composto && apos >= 6 ? item.grupos[0].opcoes[0].id : undefined;
        conferirItemTeste(merchantId,categoriaId,item,dados,{item:apos >= (item === simples ? 7 : 8),opcaoId});
      };
      exigir(alvoItem.id !== alvo.itemId && anteriores.every(a=>a.id !== alvo.itemId));
      for (const item of anteriores) await conferir(item,n-1);
      // PATCH de opção é global. Se outro item passou a compartilhar a opção, nem o preço nem a pausa são locais.
      if (plano.alteracao?.alvo === 'opcao') {
        const op = plano.alteracao.id;
        const verificados = new Set(ids);
        for (const categoria of antes) {
          if (categoria.id === categoriaId) continue;
          exigir(recibo.chamadas.length < 34);
          for (const externo of await listarItens(categoria.id)) {
            exigir(!verificados.has(externo) && recibo.chamadas.length < 34);
            verificados.add(externo);
            const resposta = await ler('conferir exclusividade',base + '/items/' + externo + '/flat');
            z.object({item:z.object({id:z.literal(externo),categoryId:z.literal(categoria.id)}),
              options:z.array(z.object({id}))}).parse(resposta);
            exigir(!JSON.stringify(resposta).toLowerCase().includes(op));
          }
        }
        exigir(verificados.has(id.parse(alvo.itemId)));
        const atuais = await lista();
        exigir(atuais.length === antes.length && antes.every(c=>atuais.some(a=>a.id === c.id)) &&
          atuais.some(c=>disponivel(c,categoriaId)));
        const [releitura] = unico.parse(await consultar('revalidar catálogo',chamadaDaListagemCatalog({merchantId})));
        exigir(releitura.modifiedAt === original.modifiedAt);
      }
      if (n === 2 || n === 3) {
        montarItemTeste(merchantId,categoriaId,alvoItem);
        if (plano.foto) {
          const dados = await consultar('enviar foto',montarUploadTeste(merchantId,plano.foto));
          alvoItem.imagem = recibo.imagem = conferirUploadTeste(merchantId,dados);
        }
        await consultar('criar item',montarItemTeste(merchantId,categoriaId,alvoItem));
      } else {
        const mudanca = plano.alteracao!;
        await consultar('alterar ' + mudanca.alvo,montarAlteracaoTeste(merchantId,mudanca));
        if (mudanca.campo === 'preco') {
          const recurso = mudanca.alvo === 'opcao' ? alvoItem.grupos[0].opcoes[0] : alvoItem;
          recurso.precoCentavos = mudanca.centavos;
        }
      }
      await conferir(alvoItem,n);
    }
    recibo.duracaoMs = Math.max(0,agora()-inicio);
    recibo.mensagem = n >= 4 && recibo.duracaoMs > 2000
      ? 'Alteração confirmada na consulta. A verificação excedeu dois segundos.'
      : 'Etapa confirmada por nova consulta ao catálogo TEST.';
    return {estado:'CONFIRMADO',recibo};
  } catch {
    recibo.mensagem = enviado ? 'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.'
      : 'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.';
    return {estado:enviado ? 'INCERTO' : 'FALHA',recibo};
  }
}
