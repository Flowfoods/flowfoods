import { z } from 'zod';
import { LIMITES_DO_PRECO } from '../../erp/preco-campos';
import { statusCatalog } from './catalog-item';
import { ErroContratoCatalog, segmentoCatalog } from './catalog-listagem';
import { modeloOficial } from './catalog-oficial-plano';
import { conferirEnvelopeTeste } from './catalog-test-inventario';
import { conferirUploadTeste } from './catalog-test-alteracao';
import type { ChamadaIfood } from './http';

const uuid = z.guid().toLowerCase();
const novoId = z.uuidv4().toLowerCase();
const texto = z.string().regex(/^[^\p{Cc}\p{Cf}<>]+$/u).refine(s => s.trim() === s);
const nome = texto.max(100);
const centavos = z.int().nonnegative().max(LIMITES_DO_PRECO.centavos);
const opcao = z.strictObject({
  id: novoId, produtoId: novoId, nome, precoCentavos: centavos, imagem: z.string().optional(),
});
const grupo = z.strictObject({
  id: novoId, nome, min: z.int().nonnegative(), max: z.int().positive(), opcoes: z.array(opcao).min(1),
}).refine(g => g.min <= g.max);
const entradaItem = opcao.extend({
  descricao: texto.max(500), precoCentavos: centavos.positive(),
  grupos: z.array(grupo),
});
export type EntradaItemTeste = z.infer<typeof entradaItem>;

const parametros = z.strictObject({
  merchantId: uuid, categoriaId: segmentoCatalog, entrada: entradaItem,
  pausa: z.strictObject({ item: z.boolean().optional(), opcaoId: novoId.optional(), entregaSimples: z.literal(true).optional() }),
});
type Pausa = z.input<typeof parametros>['pausa'];
const parametrosInvalidos = () => new ErroContratoCatalog('PARAMETROS', 'Dados inválidos para o item do catálogo TEST.');

function validar(merchantId: string, categoriaId: string, entrada: EntradaItemTeste, pausa: Pausa,
  formato: 'ensaio' | 'simples' | 'grupo' = 'ensaio') {
  const resultado = parametros.safeParse({ merchantId, categoriaId, entrada, pausa });
  if (!resultado.success) throw parametrosInvalidos();
  const { merchantId: loja, entrada: item, pausa: estado } = resultado.data;
  const opcoes = item.grupos.flatMap(g => g.opcoes);
  // O ensaio histórico admite zero ou pelo menos dois grupos. A homologação tem outro roteiro.
  if (formato === 'ensaio' && item.grupos.length === 1) throw parametrosInvalidos();
  if (formato === 'simples' && item.grupos.length !== 0) throw parametrosInvalidos();
  if (formato === 'grupo' && (item.grupos.length !== 1 || opcoes.length !== 2)) throw parametrosInvalidos();
  if (estado.entregaSimples && (!estado.item || item.grupos.length !== 0)) throw parametrosInvalidos();
  if (estado.opcaoId && !opcoes.some(o => o.id === estado.opcaoId)) throw parametrosInvalidos();
  const ids = [item.id, item.produtoId, ...item.grupos.map(g => g.id), ...opcoes.flatMap(o => [o.id, o.produtoId])];
  if (new Set(ids).size !== ids.length || ids.includes(loja) || ids.includes(categoriaId.toLowerCase())) throw parametrosInvalidos();
  const produtos = [item, ...opcoes];
  if (formato !== 'ensaio' && (produtos.some(p => !p.imagem || p.precoCentavos <= 0) ||
      new Set(produtos.map(p => p.imagem)).size !== produtos.length)) throw parametrosInvalidos();
  for (const produto of produtos) {
    if (produto.imagem === undefined) continue;
    try {
      conferirUploadTeste(loja, { imagePath: produto.imagem });
    } catch {
      throw parametrosInvalidos();
    }
  }
  return { loja, item, opcoes, estado, ids };
}

type Opcao = z.infer<typeof opcao>;
function produto(p: Opcao, serving: 'SERVES_1' | 'NOT_APPLICABLE') {
  return {
    id: p.produtoId, name: p.nome, externalCode: p.produtoId, serving,
    ...(p.imagem && { imagePath: p.imagem }),
  };
}

function oferta(p: Opcao) {
  return {
    id: p.id, productId: p.produtoId, externalCode: p.id, price: { value: p.precoCentavos / 100 },
    status: 'AVAILABLE',
  };
}

// PUT substitui a estrutura inteira. O chamador deve confirmar antes que o catálogo TEST é exclusivo de DEFAULT.
// https://developer.ifood.com.br/pt-BR/docs/references — Food / Catalog v2, FullItemDto.
// O PUT de criação não envia sobrescritas por canal.
export function montarItemTeste(merchantId: string, categoriaId: string, entrada: EntradaItemTeste): ChamadaIfood {
  return montarCadastro(categoriaId, validar(merchantId, categoriaId, entrada, {}));
}

/** Compartilha a validação de imagens, identidades e vínculos sem liberar o novo formato no ensaio antigo. */
export function prepararCadastroOficial(merchantId: string, categoriaId: string, entrada: EntradaItemTeste,
  formato: 'simples' | 'grupo') {
  const dados = validar(merchantId, categoriaId, entrada, {}, formato);
  return { item: dados.item, opcoes: dados.opcoes, ids: dados.ids, cadastrar: () => montarCadastro(categoriaId, dados) };
}

function montarCadastro(categoriaId: string, { loja, item, opcoes }: ReturnType<typeof validar>): ChamadaIfood {
  const vinculos = item.grupos.map(({ id, min, max }, index) => ({ id, min, max, index }));
  return {
    metodo: 'PUT', familia: 'catalog', caminho: '/catalog/v2.0/merchants/' + loja + '/items',
    corpo: {
      item: { ...oferta(item), type: 'DEFAULT', categoryId: categoriaId },
      products: [
        { ...produto(item, 'SERVES_1'), description: item.descricao, ...(vinculos.length && { optionGroups: vinculos }) },
        ...opcoes.map(o => produto(o, 'NOT_APPLICABLE')),
      ],
      optionGroups: item.grupos.map((g, i) => ({
        ...vinculos[i], externalCode: g.id, name: g.nome, status: 'AVAILABLE',
        optionGroupType: 'OFFER_UNIT', optionIds: g.opcoes.map(o => o.id),
      })),
      options: item.grupos.flatMap(g => g.opcoes.map((o, index) => ({
        ...oferta(o), index, fractions: [], contextModifiers: [],
      }))),
    },
  };
}

function esquemaFlat(loja: string) {
  // O GET já é por loja. Em qualquer nível que a resposta também a declare, ela deve coincidir.
  const origem = z.object({ merchantId: uuid.pipe(z.literal(loja)).optional() });
  const preco = origem.extend({ value: z.number() });
  const contexto = origem.extend({
    catalogContext: z.literal('DEFAULT'), status: statusCatalog.optional(),
    price: preco.optional(), externalCode: z.string().optional(),
  });
  const venda = origem.extend({
    id: uuid, productId: uuid, name: z.string().optional(), status: statusCatalog,
    price: preco, externalCode: z.string(), contextModifiers: z.array(contexto).max(1).optional(),
  });
  const vinculo = origem.extend({ id: uuid, min: z.int().optional(), max: z.int().optional() });
  return origem.extend({
    success: z.literal(true).optional(), error: z.null().optional(), errors: z.array(z.never()).nullish(),
    item: venda.extend({ type: z.literal('DEFAULT'), categoryId: segmentoCatalog }),
    products: z.array(origem.extend({
      id: uuid, name: z.string(), description: z.string().nullish(), externalCode: z.string(),
      imagePath: z.string().nullish(), optionGroups: z.array(vinculo).nullish(), serving: z.string().optional(),
    })),
    optionGroups: z.array(origem.extend({
      id: uuid, name: z.string(), status: z.literal('AVAILABLE'), optionGroupType: z.literal('OFFER_UNIT'),
      optionIds: z.array(uuid), min: z.int().optional(), max: z.int().optional(), externalCode: z.string().optional(),
    })),
    options: z.array(venda.extend({index:z.unknown().optional()})),
  });
}

function exigir(condicao: unknown): asserts condicao {
  if (!condicao) throw new ErroContratoCatalog('ESQUEMA', 'O iFood não confirmou o item esperado no catálogo TEST.');
}

/** Na lista já indexada por ID, exigir os dois preços na mesma linha e validar cada ocorrência. */
export function conferirPrecoListaTeste(dados: unknown, base: number, efetivo: number) {
  const venda = z.object({
    price: z.object({ value: z.literal(base / 100) }).optional(),
    contextModifiers: z.tuple([z.object({
      catalogContext: z.literal('DEFAULT'), price: z.object({ value: z.literal(efetivo / 100) }),
    })]).optional(),
  });
  const linha = venda.extend({ item: venda.optional() }).safeParse(dados).data;
  exigir(linha && (linha.price ?? linha.item?.price) && (linha.contextModifiers ?? linha.item?.contextModifiers));
}

/** Explica uma recusa da leitura de preço sem persistir a resposta ou flexibilizar o contrato. */
export function divergenciaPrecoTeste(loja: string, categoriaId: string, esperado: EntradaItemTeste,
  dados: unknown, precoBase?: number) {
  const flat = esquemaFlat(loja).safeParse(dados).data;
  if (!flat || flat.item.id !== esperado.id || flat.item.productId !== esperado.produtoId ||
      flat.item.categoryId !== categoriaId) return 'O detalhe do item não corresponde à estrutura ou à identidade esperada.';
  const valor = esperado.precoCentavos / 100;
  const contexto = flat.item.contextModifiers?.[0]?.price;
  if (precoBase !== undefined) {
    if (flat.item.price.value !== precoBase / 100) return 'O preço-base do item diverge do valor de criação.';
    if (contexto?.value !== valor) return 'O contexto DEFAULT não confirma o preço solicitado.';
  } else {
    if (contexto && contexto.value !== flat.item.price.value) return 'O preço do contexto DEFAULT diverge do preço do item.';
    if (flat.item.price.value !== valor) return 'O detalhe do item ainda não mostra o preço solicitado.';
  }
  return 'O preço confere, mas há diferença nos demais dados do item ou dos complementos.';
}

// O catálogo pode devolver o nome de exibição com outra capitalização.
// Não remover espaços ou acentos e nunca aplicar a equivalência a códigos ou IDs.
const mesmoNome = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Mesmas identidades, sem depender da ordem das listas retornadas pelo iFood. */
function indexar<T extends { id: string }>(lista: T[], quantidade: number) {
  const mapa = new Map(lista.map(registro => [registro.id, registro]));
  exigir(mapa.size === lista.length && mapa.size === quantidade);
  return (id: string) => {
    const registro = mapa.get(id);
    exigir(registro);
    return registro;
  };
}

export function conferirItemTeste(
  merchantId: string, categoriaId: string, entrada: EntradaItemTeste, dados: unknown,
  pausa: Pausa = {}, precoBase?: number,
): void {
  conferirDetalhe(categoriaId, dados, validar(merchantId, categoriaId, entrada, pausa), { precoBase });
}

/** O estado esperado é o da etapa comprovada pelo GET, inclusive ao conferir antes da próxima escrita. */
export function conferirItemOficial(
  merchantId: string, categoriaId: string, entrada: EntradaItemTeste, dados: unknown, etapa: number, catalogId?: string,
) {
  if (!Number.isInteger(etapa) || etapa < 10 || etapa > 17) throw parametrosInvalidos();
  const esperado = validar(merchantId, categoriaId, entrada, {}, etapa === 10 ? 'simples' : 'grupo');
  conferirEnvelopeTeste(dados, esperado.item.id, categoriaId, catalogId);
  const flat = conferirDetalhe(categoriaId, dados, esperado, { etapa });
  if (etapa < 14) return;
  const segunda = flat.options.find(o => o.id === esperado.opcoes[1].id);
  exigir(segunda);
  return {
    precoItem: Math.round(flat.item.price.value * 100),
    precoOpcao: Math.round(segunda.price.value * 100),
    statusOpcao: segunda.status,
  };
}

function conferirDetalhe(categoriaId: string, dados: unknown,
  { loja, item, opcoes, estado }: ReturnType<typeof validar>,
  regra: { etapa: number } | { precoBase?: number }) {
  const resposta = esquemaFlat(loja).safeParse(dados);
  exigir(resposta.success);
  const flat = resposta.data;
  exigir(flat.item.categoryId === categoriaId);
  const buscarProduto = indexar(flat.products, opcoes.length + 1);
  const buscarGrupo = indexar(flat.optionGroups, item.grupos.length);
  const buscarOpcao = indexar(flat.options, opcoes.length);
  const principal = buscarProduto(item.produtoId);
  exigir(principal.description === item.descricao);
  const buscarVinculo = indexar(principal.optionGroups ?? [], item.grupos.length);

  function conferirVenda(esperada: Opcao, venda: typeof flat.options[number], pausada: boolean) {
    const p = buscarProduto(esperada.produtoId);
    exigir(mesmoNome(p.name, esperada.nome) && p.externalCode === esperada.produtoId);
    exigir(p.serving === undefined || p.serving === (esperada === item ? 'SERVES_1' : 'NOT_APPLICABLE'));
    // O GET flat também devolve a URL completa do caminho relativo já validado no upload.
    if (esperada.imagem !== undefined) {
      exigir(p.imagePath === esperada.imagem || p.imagePath === 'https://static-images.ifood.com.br/pratos/' + esperada.imagem);
    }
    exigir(venda.id === esperada.id && venda.productId === p.id && venda.externalCode === esperada.id);
    exigir(venda.name === undefined || mesmoNome(venda.name, p.name));
    const contexto = venda.contextModifiers?.[0];
    exigir(contexto?.externalCode === undefined || contexto.externalCode === venda.externalCode);
    if ('etapa' in regra) {
      const { etapa } = regra;
      const pausa = (esperada === item && etapa === 17) || (esperada === opcoes[1] && etapa >= 16);
      if (pausa) exigir((contexto?.status ?? venda.status) === 'UNAVAILABLE');
      else exigir(venda.status === 'AVAILABLE' && (contexto?.status ?? venda.status) === 'AVAILABLE');

      // Só a venda já reajustada pode conservar na raiz o valor de criação do roteiro.
      // DEFAULT explícito prevalece. Uma raiz arbitrária nunca comprova o reajuste.
      const inicial = esperada === item && etapa >= 14 ? modeloOficial.precoItem :
        esperada === opcoes[1] && etapa >= 15 ? modeloOficial.precoSegunda : undefined;
      const atual = esperada.precoCentavos / 100;
      exigir((contexto?.price ?? venda.price).value === atual);
      exigir(venda.price.value === atual || (inicial !== undefined && venda.price.value === inicial / 100));
      return;
    }
    const { precoBase } = regra;
    // Catalog v2 / workflow: o status de DEFAULT prevalece sobre o da raiz para a entrega.
    // Só na releitura do simples com lista completa, exigindo pausa explícita no canal.
    if (estado.entregaSimples && esperada === item) {
      exigir(contexto?.status === 'UNAVAILABLE');
    } else {
      exigir(venda.status === (pausada ? 'UNAVAILABLE' : 'AVAILABLE'));
      exigir(contexto?.status === undefined || contexto.status === venda.status);
    }
    if (esperada === item && precoBase !== undefined) {
      exigir(item.grupos.length === 2 && centavos.positive().safeParse(precoBase).success && precoBase !== item.precoCentavos);
      exigir(venda.price.value === precoBase / 100 && contexto?.price?.value === item.precoCentavos / 100);
    } else {
      exigir(venda.price.value === esperada.precoCentavos / 100);
      exigir(contexto?.price === undefined || contexto.price.value === venda.price.value);
    }
  }

  conferirVenda(item, flat.item, estado.item === true);
  for (const g of item.grupos) {
    const vinculo = buscarVinculo(g.id);
    const observado = buscarGrupo(g.id);
    exigir(observado.name === g.nome && (observado.externalCode === undefined || observado.externalCode === g.id));
    // Os limites podem vir no vínculo ou no grupo. Sem prova dos dois valores, parar.
    exigir((vinculo.min ?? observado.min) === g.min && (vinculo.max ?? observado.max) === g.max);
    exigir((observado.min ?? g.min) === g.min && (observado.max ?? g.max) === g.max);
    const ids = new Set(observado.optionIds);
    exigir(ids.size === observado.optionIds.length && ids.size === g.opcoes.length);
    for (const o of g.opcoes) {
      exigir(ids.has(o.id) && !buscarProduto(o.produtoId).optionGroups?.length);
      const opcao = buscarOpcao(o.id);
      if ('etapa' in regra && opcao.index!=null) exigir(opcao.index===g.opcoes.indexOf(o));
      conferirVenda(o, opcao, estado.opcaoId === o.id);
    }
  }
  return flat;
}
