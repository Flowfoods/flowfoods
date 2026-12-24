import { z } from 'zod';
import { chamadaDaListagemCategoriasCatalog, ErroContratoCatalog, segmentoCatalog } from './catalog-listagem';
import { montarAlteracaoTeste } from './catalog-test-alteracao';
import { prepararCadastroOficial, type EntradaItemTeste } from './catalog-test-item';
import type { ChamadaIfood } from './http';

function invalida(): never {
  throw new ErroContratoCatalog('PARAMETROS', 'Dados inválidos para esta etapa da homologação de catálogo.');
}

// O executor valida a exclusividade da loja, do contexto DEFAULT e das identidades antes do envio.
// Cada etapa gera uma única escrita de catálogo, sem reenvio nem troca de rota em caso de dúvida.
export function montarEscritaOficial(merchantId: string, etapa: number, categoriaId: string | null,
  entrada: EntradaItemTeste | null, catalogoId: string, codigo?:string): ChamadaIfood {
  const loja = z.guid().toLowerCase().safeParse(merchantId).data;
  if (!loja || !Number.isInteger(etapa) || etapa < 9 || etapa > 17 ||
      !segmentoCatalog.safeParse(catalogoId).success || catalogoId.toLowerCase() === loja) invalida();
  if (etapa === 9) {
    if (entrada !== null || categoriaId !== null || !codigo || !/^ff-[a-f0-9]{32}$/.test(codigo)) invalida();
    const { caminho } = chamadaDaListagemCategoriasCatalog({ merchantId: loja, catalogId: catalogoId });
    return { metodo: 'POST', familia: 'catalog', caminho,
      corpo: { name: 'Teste Homologação', externalCode:codigo, status: 'AVAILABLE', template: 'DEFAULT' } };
  }
  if (!entrada || !categoriaId || !segmentoCatalog.safeParse(categoriaId).success ||
      categoriaId.toLowerCase() === loja || categoriaId.toLowerCase() === catalogoId.toLowerCase()) invalida();
  const { item, opcoes, ids, cadastrar } = prepararCadastroOficial(loja, categoriaId, entrada, etapa === 10 ? 'simples' : 'grupo');
  if (ids.includes(catalogoId.toLowerCase())) invalida();
  if (etapa === 10 || etapa === 11) {
    if (item.nome !== 'Produto Teste') invalida();
    return cadastrar();
  }
  const segunda = opcoes[1];
  const base = '/catalog/v2.0/merchants/' + loja;
  // Nome e foto pertencem ao produto. Nunca reenviar o grupo completo para alterar esses campos.
  if (etapa === 12 || etapa === 13) {
    const alvo = etapa === 12 ? item : segunda;
    return { metodo: 'PATCH', familia: 'catalog', caminho: base + '/products/' + alvo.produtoId,
      corpo: { name: alvo.nome, imagePath: alvo.imagem } };
  }

  // https://developer.ifood.com.br/en-US/docs/food/guides/modules/catalog/endpoints
  // Uma única identidade autorizada por operação, mesmo nas rotas que também admitem lote.
  if (etapa === 14) return { metodo: 'PATCH', familia: 'catalog', caminho: base + '/items/price',
    corpo: { itemId: item.id, price: { value: item.precoCentavos / 100 } } };
  if (etapa === 15) return montarAlteracaoTeste(loja, {
    alvo: 'opcao', id: segunda.id, campo: 'preco', centavos: segunda.precoCentavos,
  });
  if (etapa === 16) return montarAlteracaoTeste(loja, {
    alvo: 'opcao', id: segunda.id, campo: 'status', status: 'UNAVAILABLE',
  });
  return { metodo: 'PATCH', familia: 'catalog', caminho: base + '/items/status',
    corpo: { itemId: item.id, status: 'UNAVAILABLE' } };
}
