import { z } from 'zod';
import { ErroContratoCatalog } from './catalog-listagem';

const uuid = z.guid().transform(id => id.toLowerCase());
const texto = z.string().refine(valor => valor.trim().length > 0);
export const statusCatalog = z.enum(['AVAILABLE', 'UNAVAILABLE']);
const loja = z.object({ merchantId: uuid.optional() });
const contexto = z.object({
  catalogContext: texto, itemContextId: uuid, externalCode: z.string().nullish(), status: statusCatalog,
});
const itemFlat = loja.extend({
  id: uuid, name: z.unknown().optional(), categoryId: texto, status: statusCatalog, contextModifiers: z.array(contexto),
});
const itemVendavel = loja.extend({
  itemId: uuid, categoryId: texto, itemExternalCode: z.string().nullish(),
  itemPrice: z.object({ value: z.number().nonnegative().nullish() }).nullish(),
});

function exigir(condicao: unknown, motivo: string): asserts condicao {
  if (!condicao) throw new ErroContratoCatalog('ESQUEMA', motivo);
}

export function conferirItemFlat(merchantId: string, itemId: string, dados: unknown) {
  const corpo = loja.extend({ item: z.unknown().optional() }).parse(dados);
  const item = itemFlat.parse(corpo.item === undefined ? dados : corpo.item);
  exigir([corpo.merchantId, item.merchantId].every(id => id === undefined || id === merchantId)
    && item.id === itemId, 'A identidade do item diverge da consulta.');
  const padroes = item.contextModifiers.filter(c => c.catalogContext === 'DEFAULT');
  exigir(padroes.length === 1, 'O contexto DEFAULT não é único.');
  const alvo = padroes[0];
  exigir(item.contextModifiers.filter(c => c.itemContextId === alvo.itemContextId).length === 1,
    'O identificador de venda é ambíguo.');
  const nome = typeof item.name === 'string' ? item.name.trim() : '';
  return { nome: nome && nome.length <= 200 ? nome : null, categoryId: item.categoryId, status: item.status, contexto: alvo };
}

export function conferirPresencaVendavel(merchantId: string, item: ReturnType<typeof conferirItemFlat>, dados: unknown) {
  let linhas = dados;
  if (!Array.isArray(dados)) {
    // Outros formatos podem trazer uma página parcial, inclusive quando há uma lista vazia.
    const envelope = z.strictObject({ items: z.array(z.unknown()).optional(), data: z.array(z.unknown()).optional() }).parse(dados);
    exigir((envelope.items === undefined) !== (envelope.data === undefined), 'A lista de vendáveis é ambígua.');
    linhas = envelope.items ?? envelope.data;
  }
  const itens = z.array(itemVendavel).parse(linhas);
  exigir(itens.every(linha => linha.merchantId === undefined || linha.merchantId === merchantId),
    'A lista de vendáveis indica outra loja.');
  const candidatos = itens.filter(linha => linha.itemId === item.contexto.itemContextId);
  exigir(candidatos.length <= 1, 'O item foi repetido nos vendáveis.');
  if (!candidatos.length) return { listagem: 'ausente' as const };
  const alvo = candidatos[0];
  exigir(alvo.categoryId === item.categoryId, 'A categoria diverge do item consultado.');
  exigir(alvo.itemExternalCode == null || item.contexto.externalCode == null || alvo.itemExternalCode === item.contexto.externalCode,
    'O código externo do item diverge no mesmo contexto.');
  return {
    listagem: 'presente' as const, preco: alvo.itemPrice?.value ?? null,
    codigoExterno: alvo.itemExternalCode ?? item.contexto.externalCode ?? null,
  };
}
