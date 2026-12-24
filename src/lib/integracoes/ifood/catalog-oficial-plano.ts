import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { GestaoCatalogTest } from '@prisma/client';
import { conferirUploadTeste, montarUploadTeste } from './catalog-test-alteracao';
import { statusCatalog } from './catalog-item';
import type { EntradaItemTeste } from './catalog-test-item';

export const modeloOficial = {
  categoria: 'Teste Homologação', item: 'Produto Teste', atualizado: 'Produto Teste Especial',
  grupo: 'Adicionais', primeira: 'Queijo', segunda: 'Tomate', alterada: 'Tomate Assado',
  precoItem: 2290, precoPrimeira: 350, precoSegunda: 250, novoPrecoItem: 2490, novoPrecoSegunda: 300,
} as const;
export const operacoesOficiais = [
  'OFICIAL_CATEGORIA','OFICIAL_ITEM','OFICIAL_GRUPO','OFICIAL_EDITAR_ITEM','OFICIAL_EDITAR_OPCAO',
  'OFICIAL_PRECO_ITEM','OFICIAL_PRECO_OPCAO','OFICIAL_PAUSAR_OPCAO','OFICIAL_PAUSAR_ITEM',
] as const;

const foto = z.string().startsWith('data:image/jpeg;base64,').max(350000);
const nenhuma = z.strictObject({});
const novasFotos = z.strictObject({foto});
const novasOpcoes = novasFotos.extend({segundaFoto:foto});
const ids = z.strictObject({ids:z.array(z.uuidv4().toLowerCase()).length(7)});
const precoItem = z.strictObject({centavos:z.literal(modeloOficial.novoPrecoItem)});
const precoOpcao = z.strictObject({centavos:z.literal(modeloOficial.novoPrecoSegunda)});
const esquemas = [ids,novasFotos,novasOpcoes,novasFotos,novasFotos,precoItem,precoOpcao,nenhuma,nenhuma];

export function exigirOficial(ok: unknown): asserts ok {
  if (!ok) throw new Error('O catálogo não confere com o roteiro oficial.');
}

export function dadosOficiais(etapa:number, entrada:unknown, loja:string) {
  if (etapa === 9) {
    nenhuma.parse(entrada);
    return {ids:Array.from({length:7},()=>randomUUID())};
  }
  const dados = esquemas[etapa-9].parse(entrada);
  function limpar(valor:string) {
    return novasFotos.parse({foto:z.object({image:foto}).parse(montarUploadTeste(loja,valor).corpo).image}).foto;
  }
  if ('foto' in dados) return {foto:limpar(dados.foto),
    ...('segundaFoto' in dados ? {segundaFoto:limpar(dados.segundaFoto)} : {})};
  return dados;
}

export type RegistroOficial = Pick<GestaoCatalogTest,'etapa'|'tentativa'|'operacao'|'dados'|'estado'|'recibo'>;
// Só estes campos admitem duas raízes diferentes para o mesmo DEFAULT.
// Cada PATCH protege os que já foram alterados nas etapas anteriores.
const precoBase = z.strictObject({
  precoItem: z.literal([modeloOficial.precoItem, modeloOficial.novoPrecoItem]),
});
const precosBase = precoBase.extend({
  precoOpcao: z.literal([modeloOficial.precoSegunda, modeloOficial.novoPrecoSegunda]),
});
const bases = precosBase.extend({ statusOpcao: statusCatalog });
export function esquemaRaizes(etapa: number) {
  exigirOficial(etapa === 15 || etapa === 16 || etapa === 17);
  return etapa === 15 ? precoBase : etapa === 16 ? precosBase : bases;
}

const comprovante = z.object({
  categoriaId:z.guid().toLowerCase().optional(), imagens:z.array(z.string()).max(2).optional(),
  vinculos:z.array(z.string()).max(15).optional(),
  raizes:z.unknown().optional(),
});
const falhaDeLeitura = z.strictObject({
  mensagem:z.literal('Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.'),
  chamadas:z.array(z.strictObject({
    metodo:z.literal('GET'),etapa:z.enum(['lojas','catálogos','categorias','itens da categoria','conferir item','revalidar catálogo']),
    http:z.literal([200,502,503,504]),tentativa:z.literal(1),inicio:z.iso.datetime({precision:3}),
    ms:z.int().nonnegative(),requestId:z.guid().nullable(),
  })).min(3).max(35),
  vinculos:z.array(z.string()).max(15).optional(),raizes:z.unknown().optional(),
});

/** Só deliberar uma nova reserva se o executor parou antes de entrar no
 * transporte de escrita. A confirmação é diferente do envio e da releitura. */
export function permiteRetomadaOficial(linha:RegistroOficial) {
  if (linha.etapa<14 || linha.etapa>17 || linha.estado!=='FALHA' || linha.tentativa!==1 ||
    linha.operacao!==operacoesOficiais[linha.etapa-9]) return false;
  const prova=falhaDeLeitura.safeParse(linha.recibo).data;
  if (!prova || (prova.raizes!==undefined && (!prova.vinculos || linha.etapa===14 ||
    !esquemaRaizes(linha.etapa).safeParse(prova.raizes).success))) return false;
  const chamadas=prova.chamadas;
  return chamadas[0].etapa==='lojas' && chamadas[1].etapa==='catálogos' && chamadas[2].etapa==='categorias' &&
    chamadas.every((c,i)=>(i<2 || !['lojas','catálogos'].includes(c.etapa)) &&
      (i===0 || c.inicio>=chamadas[i-1].inicio) && (i===chamadas.length-1 ? c.http!==200 : c.http===200));
}

export function sequenciaOficial(fila: RegistroOficial[]) {
  const vigentes:RegistroOficial[] = [];
  for (const linha of fila) {
    const ultima = vigentes.at(-1);
    if (linha.tentativa === 2 || linha.tentativa === 3) {
      exigirOficial(ultima?.etapa === linha.etapa && ultima.tentativa+1===linha.tentativa &&
        ultima.operacao===operacoesOficiais[linha.etapa-9] && isDeepStrictEqual(ultima.dados,linha.dados));
      if (linha.operacao==='OFICIAL_CONFERIR') exigirOficial(ultima.estado==='INCERTO');
      else exigirOficial(linha.operacao===ultima.operacao && permiteRetomadaOficial(ultima));
      vigentes.pop();
    } else {
      exigirOficial(linha.tentativa === 1 && linha.etapa === 9+vigentes.length &&
        linha.operacao === operacoesOficiais[vigentes.length] && (!ultima || ultima.estado==='CONFIRMADO'));
    }
    esquemas[linha.etapa-9].parse(linha.dados);
    vigentes.push(linha);
  }
  const ultima = vigentes.at(-1);
  const prova = comprovante.safeParse(ultima?.recibo).data;
  const retomar = !!ultima && permiteRetomadaOficial(ultima);
  const conferir = ultima?.estado==='INCERTO' && ultima.operacao!=='OFICIAL_CONFERIR' && (ultima.etapa<12 || !!prova?.vinculos) &&
    (ultima.etapa<15 || esquemaRaizes(ultima.etapa).safeParse(prova?.raizes).success) &&
    (ultima.etapa===9 ? !!prova?.categoriaId : ultima.etapa>=14 ||
      prova?.imagens?.length===(ultima.etapa===11?2:1));
  const proxima = conferir || retomar ? ultima!.etapa : !ultima ? 9 :
    ultima.estado==='CONFIRMADO' && ultima.etapa<17 ? ultima.etapa+1 : null;
  return {vigentes,proxima,conferir,retomar};
}

export function planoOficial(fila:RegistroOficial[],loja:string) {
  const {vigentes} = sequenciaOficial(fila);
  const atual = vigentes.at(-1);
  exigirOficial(atual?.estado==='EM_EXECUCAO' && atual.recibo===null);
  const etapa = atual.etapa;
  const leitura = atual.operacao==='OFICIAL_CONFERIR';
  const original = leitura ? fila.at(-2)! : atual;
  const raizesOriginais = leitura && etapa >= 15
    ? esquemaRaizes(etapa).parse(comprovante.parse(original.recibo).raizes) : undefined;
  const dados = ids.parse(vigentes[0].dados);
  exigirOficial(new Set(dados.ids).size===7 && !dados.ids.includes(loja));
  const [item,produto,grupo,op1,p1,op2,p2] = dados.ids;
  const categoriaId = etapa===9 && !leitura ? null :
    z.guid().toLowerCase().parse(comprovante.parse(etapa===9?original.recibo:vigentes[0].recibo).categoriaId);
  exigirOficial(!categoriaId || !dados.ids.includes(categoriaId));
  const imagens = (n:number) => {
    const registro = n===etapa ? original : vigentes[n-9];
    const lista = comprovante.parse(registro.recibo).imagens;
    exigirOficial(lista?.length===(n===11?2:1));
    return lista.map(imagePath=>conferirUploadTeste(loja,{imagePath}));
  };
  const fotos:string[] = [];
  if (!leitura && etapa>=10 && etapa<=13) {
    fotos.push(novasFotos.strip().parse(atual.dados).foto);
    if (etapa===11) fotos.push(novasOpcoes.parse(atual.dados).segundaFoto);
  }
  const m = modeloOficial;
  function entrada(n:number, novas:string[]=[]):EntradaItemTeste|null {
    if (n<10) return null;
    const fotoDe = (i:number) => i===etapa && !leitura ? novas : imagens(i);
    const base = fotoDe(10)[0];
    const extras = n>=11 ? fotoDe(11) : [];
    const especial = n>=12 ? fotoDe(12)[0] : undefined;
    const assado = n>=13 ? fotoDe(13)[0] : undefined;
    const usadas = [base,...extras,...(n>=12?[especial]:[]),...(n>=13?[assado]:[])];
    exigirOficial(usadas.every(Boolean) && new Set(usadas).size===usadas.length);
    return {id:item, produtoId:produto, nome:n>=12?m.atualizado:m.item,
      descricao:'Sanduíche de frango para demonstração de cardápio.', imagem:especial??base,
      precoCentavos:n>=14?m.novoPrecoItem:m.precoItem, grupos:n<11?[]:[
        {id:grupo,nome:m.grupo,min:0,max:2,opcoes:[
          {id:op1,produtoId:p1,nome:m.primeira,precoCentavos:m.precoPrimeira,imagem:extras[0]},
          {id:op2,produtoId:p2,nome:n>=13?m.alterada:m.segunda,
            precoCentavos:n>=15?m.novoPrecoSegunda:m.precoSegunda,imagem:assado??extras[1]},
        ]},
      ]};
  }
  return {etapa,leitura,categoriaId,ids:dados.ids,fotos,antes:entrada(etapa-1),reciboOriginal:original.recibo,raizesOriginais,
    depois:(novas:string[])=>entrada(etapa,novas),imagensAnteriores:leitura && etapa>=10 && etapa<=13 ? imagens(etapa):[]};
}
