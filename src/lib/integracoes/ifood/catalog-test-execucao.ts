import { isDeepStrictEqual } from 'node:util';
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
import { montarItemTeste, conferirItemTeste, conferirPrecoListaTeste, divergenciaPrecoTeste,
  type EntradaItemTeste } from './catalog-test-item';
import { planoCatalogTeste, type LinhaCatalog } from './catalog-test-plano';
import { conferirRespostaCatalogTeste } from './catalog-test-resposta';
import { conferirPausaListaTeste, exigirCompleto, inventarioTeste, itensCategoriaTeste } from './catalog-test-inventario';
import { conferirCategoriaCriada, conferirExclusividadePausa, conferirPausaComposto } from './catalog-test-conferencia';
import { planoOficial, type RegistroOficial } from './catalog-oficial-plano';
import { executarRoteiroOficial } from './catalog-oficial-execucao';

type Registro = { metodo:string; etapa:string; http:number|null; tentativa:number; inicio:string; ms:number; requestId:string|null };
type Recibo = { mensagem:string; chamadas:Registro[]; categoriaId?:string; imagem?:string; imagens?:string[]; duracaoMs?:number };
type Resultado = { estado:'CONFIRMADO'|'INCERTO'|'FALHA'; recibo:Recibo };
type Alvo = { merchantId:string; appId:string; catalogoId:string; itemId:string;
  grupoId?:string; categoriaId?:string; itemContextoId?:string; produtoPrincipalIfoodId?:string|null;
  codigoExterno?:string|null; conteudoSha256?:string };
const exigir = (ok: boolean) => { if (!ok) throw new Error('Conferência indisponível.'); };
const lojaDeclarada = z.object({merchantId:z.guid().optional()});
const id = z.guid().toLowerCase();
const limiteChamadas = 40;

/** A reserva durável vem do worker. Revalidar também no transporte, imediatamente antes de cada efeito. */
export async function executarEtapaCatalogTeste(alvo:Alvo, linhas:LinhaCatalog[], d:DependenciasLeituraOferta,
  aindaAutorizado:()=>Promise<boolean>, oficiais:RegistroOficial[]=[]):Promise<Resultado> {
  const recibo:Recibo = {mensagem:'',chamadas:[]};
  const oficial = oficiais.length>0;
  const conferirCategoria = linhas.at(-1)?.operacao === 'CONFERIR_CATEGORIA';
  const conferirSimples = linhas.at(-1)?.operacao === 'CONFERIR_SIMPLES';
  const conferirPreco = linhas.at(-1)?.operacao === 'CONFERIR_PRECO_ITEM';
  const conferirPausaSimples = linhas.at(-1)?.operacao === 'CONFERIR_PAUSA_SIMPLES';
  const conferirPausa = conferirPausaSimples || linhas.at(-1)?.operacao === 'CONFERIR_PAUSA_OPCAO';
  const somenteLeitura = oficial ? oficiais.at(-1)?.operacao==='OFICIAL_CONFERIR' :
    conferirCategoria || conferirSimples || conferirPreco || conferirPausa;
  let divergenciaPreco: string | undefined;
  let enviado = false, etapa = 'origem', inicio = 0;
  const agora = d.agora ?? Date.now;
  try {
    exigir(d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env) && await aindaAutorizado());
    const app = await d.buscarApp(alvo.appId);
    if (!app || app.id !== alvo.appId || !ehAppIfoodDeTeste(app) || !app.modulos.includes('MERCHANT') ||
      !segredoCombinaComAmbiente('TEST',app.nomeDoSegredo)) throw new Error('App inválido.');
    exigirConfiguracao([app.nomeDoSegredo],d.env);
    const n = linhas.length;
    exigir(oficial ? n===8 : !somenteLeitura || n === (conferirCategoria ? 1 : conferirSimples ? 2 : conferirPreco ? 4 : conferirPausaSimples ? 7 : 6));
    const plano = planoCatalogTeste(linhas,oficial);
    const pausaSimplesLida = linhas[6]?.operacao === 'CONFERIR_PAUSA_SIMPLES';
    const pausaFinal = !oficial && n === 8 && pausaSimplesLida;
    if (pausaFinal) exigir(linhas[7].tentativa === 1 && linhas[7].recibo === null);
    const merchantId = id.parse(alvo.merchantId);
    const catalogId = segmentoCatalog.parse(alvo.catalogoId);
    const catalogo = {merchantId,catalogId};
    const roteiro = oficial ? planoOficial(oficiais,merchantId) : null;
    const base = '/catalog/v2.0/merchants/' + merchantId;
    const categorias = chamadaDaListagemCategoriasCatalog(catalogo);
    const limitador = new Limitador(d.agora);
    let credencial: string|undefined;
    let recusado = false;
    let chamadas = 0;
    const efeitos = new Map<string,number>();
    const transporte: Transporte = async p => {
      exigir(!recusado && chamadas < limiteChamadas);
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
          const limite = roteiro?.etapa===11 && p.metodo==='POST' && caminho===base+'/image/upload' ? 2 : 1;
          const vezes = efeitos.get(caminho) ?? 0;
          exigir(!somenteLeitura && vezes<limite && caminho.startsWith(base + '/') && await aindaAutorizado());
          efeitos.set(caminho,vezes+1);
          inicio = agora();
          enviado = true;
        }
      }
      chamadas++;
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
      exigir(!somenteLeitura || c.metodo === 'GET');
      etapa = nome;
      const r = await cliente.chamar<unknown>(c);
      if (!r.ok || (c.metodo === 'GET' ? r.status !== 200 : ![200,201,202,204].includes(r.status))) {
        throw new Error('Sem resposta conclusiva.');
      }
      conferirRespostaCatalogTeste(r.dados, c.familia === 'merchant' ? undefined : catalogo);
      // Recusar paginação ou recorte também nas linhas de catálogo/categoria,
      // antes de projetar os campos de identidade e exclusividade.
      if (oficial && c.metodo==='GET') exigirCompleto(r.dados);
      return r.dados;
    }
    const ler = (nome:string, caminho:string) => consultar(nome,{metodo:'GET',familia:'catalog',caminho});
    const lojas = z.array(z.object({id,merchantId:id.optional()}).refine(l=>!l.merchantId || l.merchantId === l.id))
      .parse(await consultar('lojas',{metodo:'GET',familia:'merchant',caminho:CAMINHO_DAS_LOJAS}));
    exigir(lojas.filter(l=>l.id === merchantId).length === 1);
    const catalogos = await consultar('catálogos',chamadaDaListagemCatalog({merchantId}));
    const catalogoAtual = conferirGrupoCatalog(catalogo,catalogos);
    if (oficial || conferirPausa || pausaFinal) exigir(catalogoAtual.groupId === alvo.grupoId);
    // Os PATCH abaixo são globais. Não inferir que outro canal deve herdar o preço.
    exigir(catalogoAtual.status === 'AVAILABLE');
    const unico = z.tuple([z.object({catalogId:z.literal(catalogId), context:z.tuple([z.literal('DEFAULT')]),
      status:z.literal('AVAILABLE'), groupId:z.literal(catalogoAtual.groupId), modifiedAt:z.union([z.number(),z.string()])})]);
    const [original] = unico.parse(catalogos);
    const revalidar = async (antesDeEnviar: boolean) => {
      const dados = await consultar('revalidar catálogo',chamadaDaListagemCatalog({merchantId}));
      conferirGrupoCatalog(catalogo,dados);
      const [atual] = unico.parse(dados);
      if (antesDeEnviar) exigir(atual.modifiedAt === original.modifiedAt);
    };
    const lista = async () => {
      const dados = await consultar('categorias',categorias);
      z.array(lojaDeclarada.extend({catalogId:z.literal(catalogId).optional(),merchantId:z.literal(merchantId).optional()})).parse(dados);
      return conferirCategoriasCatalog(catalogo,dados).categorias;
    };
    if (roteiro) {
      await executarRoteiroOficial({roteiro,catalogo,referencia:alvo.itemId,origem:alvo.categoriaId,
        interna:plano.categoriaId,lista,ler,consultar,revalidar,aindaAutorizado,recibo,decorrido:()=>Math.max(0,agora()-inicio)});
      return {estado:'CONFIRMADO',recibo};
    }
    const antes = await lista();
    if (conferirPausa || pausaFinal) exigir(antes.every(c=>c.status === 'AVAILABLE' && (c.template == null || c.template === 'DEFAULT')));
    if (pausaFinal) exigir(plano.categoriaId !== alvo.categoriaId && antes.length === 2 &&
      antes.some(c => c.id === alvo.categoriaId));
    const listarItens = async (categoria:string) => {
      const dados = await ler('itens da categoria',base + '/categories/' + segmentoCatalog.parse(categoria) + '/items');
      if ((conferirPausa || pausaSimplesLida) && categoria === plano.categoriaId) {
        conferirPausaListaTeste(dados, plano.composto!.grupos[0].opcoes[0].id,
          pausaSimplesLida ? plano.simples!.id : undefined);
      }
      return itensCategoriaTeste(dados,categoria,catalogo);
    };
    const lerExterno = (item:string) => ler(n === 1 ? 'conferir inventário' : 'conferir exclusividade',
      base + '/items/' + item + '/flat');
    const mesmoNome = (c:{name:string})=>c.name.trim().toLowerCase() === plano.nomeCategoria.toLowerCase();
    const disponivel = (c:typeof antes[number],categoriaId:string) => c.id === categoriaId && mesmoNome(c) &&
      c.status === 'AVAILABLE' && (c.template == null || c.template === 'DEFAULT');
    if (conferirCategoria) {
      const categoriaId = await conferirCategoriaCriada(alvo,catalogoAtual.groupId,plano.nomeCategoria,antes,{
        categorias:lista, listarItens, lerItem:lerExterno, autorizado:aindaAutorizado,
        vendaveis:()=>ler('vendáveis',base + '/catalogs/' + catalogoAtual.groupId + '/sellableItems'),
      });
      await revalidar(true);
      exigir(await aindaAutorizado());
      recibo.categoriaId = categoriaId;
      recibo.mensagem = 'Categoria de teste confirmada por leitura, sem novo envio.';
      return {estado:'CONFIRMADO',recibo};
    }
    if (n === 1) {
      exigir(linhas[0].operacao === 'CRIAR_CATEGORIA');
      exigir(!antes.some(mesmoNome));
      // Reservar antes do POST as duas passagens pelo inventário e cinco chamadas:
      // revalidar o catálogo, criar, reler categorias, conferir a nova e reler o catálogo.
      const limite = Math.floor((limiteChamadas - chamadas - 5) / 2);
      const inventario = await inventarioTeste(antes,alvo.itemId,limite,listarItens,lerExterno);
      await revalidar(true);
      const nova = await consultar('criar categoria',{metodo:'POST',familia:'catalog',caminho:categorias.caminho,
        corpo:{name:plano.nomeCategoria,status:'AVAILABLE',template:'DEFAULT'}});
      const criada = z.object({id:segmentoCatalog,name:z.literal(plano.nomeCategoria).optional(),
        status:z.literal('AVAILABLE').optional(),template:z.literal('DEFAULT').optional()}).parse(nova).id;
      exigir(!antes.some(c=>c.id === criada));
      recibo.categoriaId = criada;
      const depois = await lista();
      exigir(depois.filter(mesmoNome).length === 1 && depois.some(c=>disponivel(c,criada)));
      // A única diferença autorizada é a categoria nova. Nunca repetir o POST em caso de dúvida.
      const porId = new Map(depois.map(c => [c.id, c]));
      exigir(depois.length === antes.length + 1 && antes.every(c => {
        const atual = porId.get(c.id);
        return atual && atual.name === c.name && atual.status === c.status && atual.index === c.index &&
          atual.externalCode === c.externalCode && atual.template === c.template;
      }));
      const revisao = await inventarioTeste(antes,alvo.itemId,limite,listarItens,lerExterno);
      exigir(isDeepStrictEqual(inventario,revisao));
      const vazia = await listarItens(criada);
      exigir(vazia.itens.size === 0);
      vazia.conferir([]);
      await revalidar(false);
    } else {
      const categoriaId = segmentoCatalog.parse(plano.categoriaId);
      exigir(antes.filter(mesmoNome).length === 1 && antes.some(c=>disponivel(c,categoriaId)));
      const simples = plano.simples!;
      const composto = plano.composto;
      const alvoItem = n === 2 || n === 7 ? simples : composto!;
      const precoBase = (item:EntradaItemTeste) => item === composto ? plano.precoBaseComposto : undefined;
      const listarProprios = async () => {
        const atual = await listarItens(categoriaId);
        if (plano.precoBaseComposto !== undefined) {
          conferirPrecoListaTeste(atual.itens.get(composto!.id), plano.precoBaseComposto, composto!.precoCentavos);
        }
        return atual;
      };
      const revalidarCategorias = async () => {
        const atuais = await lista();
        exigir(atuais.length === antes.length && antes.every(c=>atuais.some(a=>isDeepStrictEqual(a,c))) &&
          atuais.some(c=>disponivel(c,categoriaId)));
      };
      // Comparar a categoria em duas passagens, sem repetir a operação original.
      if (conferirSimples || conferirPreco || conferirPausa) {
        const imagem = conferirUploadTeste(merchantId, { imagePath: simples.imagem });
        const esperados = conferirSimples ? [simples] : [simples, composto!];
        exigir(!plano.foto && !plano.alteracao &&
          esperados.every(item => item.id !== alvo.itemId && item.produtoId !== alvo.produtoPrincipalIfoodId) &&
          categoriaId !== alvo.categoriaId && antes.length === 2 && antes.some(c => c.id === alvo.categoriaId) &&
          catalogoAtual.groupId === alvo.grupoId);
        const passagem = async () => {
          const listaAtual = await listarProprios();
          exigir(listaAtual.itens.size === esperados.length && esperados.every(item => listaAtual.itens.has(item.id)));
          const detalhes: unknown[] = [];
          for (const item of esperados) {
            const detalhe = await ler('conferir item', base + '/items/' + item.id + '/flat');
            try {
              const pausa = conferirPausa && item === composto ? {opcaoId:item.grupos[0].opcoes[0].id}
                : conferirPausaSimples && item === simples ? {item:true,entregaSimples:true as const} : {};
              conferirItemTeste(merchantId, categoriaId, item, detalhe, pausa, precoBase(item));
            } catch (erro) {
              if (conferirPreco && item === composto) {
                divergenciaPreco = divergenciaPrecoTeste(merchantId, categoriaId, item, detalhe, precoBase(item));
              }
              throw erro;
            }
            detalhes.push(detalhe);
          }
          listaAtual.conferir(detalhes);
          const externo = conferirPausa ? await conferirExclusividadePausa(alvo, composto!, [...listaAtual.itens.keys()],
            { listarItens, lerItem:lerExterno }, conferirPausaSimples ? simples : undefined) : undefined;
          return { lista: listaAtual.itens, detalhes, externo };
        };
        const primeira = await passagem();
        exigir(await aindaAutorizado());
        exigir(isDeepStrictEqual(primeira, await passagem()));
        if (conferirPausa) await revalidarCategorias();
        await revalidar(true);
        exigir(await aindaAutorizado());
        if (conferirSimples) {
          recibo.imagem = imagem;
          recibo.mensagem = 'Item simples confirmado por leitura, sem novo envio.';
        } else if (conferirPausaSimples) {
          recibo.mensagem = 'Pausa do item simples confirmada por leitura, sem novo envio.';
        } else if (conferirPausa) {
          recibo.mensagem = 'Pausa do complemento Queijo confirmada por leitura, sem novo envio.';
        } else {
          // O tempo desta leitura não mede a propagação do PATCH original.
          recibo.mensagem = 'Preço do item confirmado por leitura, sem novo envio.';
        }
        return {estado:'CONFIRMADO',recibo};
      }
      const anteriores = n === 2 ? [] : n === 3 ? [simples] : [simples,composto!];
      const listaAtual = await listarProprios();
      const ids = [...listaAtual.itens.keys()];
      exigir(ids.length === anteriores.length && anteriores.every(a=>ids.includes(a.id)));
      const lerDetalhe = (item:EntradaItemTeste) => ler('conferir item',base + '/items/' + item.id + '/flat');
      const conferir = (item:EntradaItemTeste, apos:number, dados:unknown) => {
        const opcaoId = item === composto && apos >= 6 ? item.grupos[0].opcoes[0].id : undefined;
        conferirItemTeste(merchantId,categoriaId,item,dados,{item:apos >= (item === simples ? 7 : 8),opcaoId,
          entregaSimples:pausaSimplesLida && item === simples ? true : undefined},precoBase(item));
        return dados;
      };
      exigir(alvoItem.id !== alvo.itemId && anteriores.every(a=>a.id !== alvo.itemId));
      const detalhes: unknown[] = [];
      for (const item of anteriores) detalhes.push(conferir(item,n-1,await lerDetalhe(item)));
      listaAtual.conferir(detalhes);
      // PATCH de opção é global. Se outro item passou a compartilhar a opção, nem o preço nem a pausa são locais.
      if (plano.alteracao?.alvo === 'opcao') {
        // As tentativas de OAuth contam no transporte, mas não no recibo. Reservar
        // as duas revalidações, o PATCH e a leitura de confirmação antes de escrever.
        const limite = Math.min(34 - recibo.chamadas.length, limiteChamadas - chamadas - 4);
        await inventarioTeste(antes.filter(c=>c.id !== categoriaId),alvo.itemId,limite,
          listarItens,lerExterno,{proprios:ids,composto:composto!});
        await revalidarCategorias();
        await revalidar(true);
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
      const depois = await lerDetalhe(alvoItem);
      if (pausaFinal) exigir(enviado && await aindaAutorizado());
      if (pausaFinal && conferirPausaComposto(detalhes[1],depois) === 'entrega') {
        // A categoria deve continuar completa, inclusive o simples e a opção já pausados.
        // Comparar com a prévia e repetir só as leituras. Qualquer divergência deixa o envio incerto.
        const conferirLista = async () => {
          const atual = await listarProprios();
          atual.conferir([detalhes[0],depois]);
        };
        await conferirLista();
        exigir(await aindaAutorizado() && isDeepStrictEqual(depois,await lerDetalhe(alvoItem)));
        await conferirLista();
        await revalidarCategorias();
        await revalidar(false);
        exigir(await aindaAutorizado());
        recibo.duracaoMs = Math.max(0,agora()-inicio);
        recibo.mensagem = 'Pausa do item com complementos confirmada na entrega.' +
          (recibo.duracaoMs > 2000 ? ' A verificação excedeu dois segundos.' : '');
        return {estado:'CONFIRMADO',recibo};
      }
      conferir(alvoItem,n,depois);
    }
    recibo.duracaoMs = Math.max(0,agora()-inicio);
    recibo.mensagem = n >= 4 && recibo.duracaoMs > 2000
      ? 'Alteração confirmada na consulta. A verificação excedeu dois segundos.'
      : 'Etapa confirmada por nova consulta ao catálogo TEST.';
    return {estado:'CONFIRMADO',recibo};
  } catch {
    if (conferirPausa) {
      const alvoPausa = conferirPausaSimples ? 'item simples' : 'Queijo';
      recibo.mensagem = 'A pausa do ' + alvoPausa + ' não foi confirmada por leitura. Confira o histórico e a oferta no Portal. Nenhuma alteração foi reenviada.';
      return {estado:'FALHA',recibo};
    }
    if (conferirPreco) {
      recibo.mensagem = (divergenciaPreco ?? 'O preço não foi confirmado por leitura. Confira o histórico e a oferta no Portal.') +
        ' Nenhuma alteração foi reenviada.';
      return {estado:'FALHA',recibo};
    }
    if (conferirSimples) {
      recibo.mensagem = 'O item não foi confirmado por leitura. Confira o histórico e a oferta no Portal. Nenhum produto foi reenviado.';
      return {estado:'FALHA',recibo};
    }
    recibo.mensagem = enviado ? 'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.'
      : 'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.';
    return {estado:enviado ? 'INCERTO' : 'FALHA',recibo};
  }
}
