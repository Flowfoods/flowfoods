import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { resumoCiclo, type AlvosCiclo } from '../core/ciclo-catalogo-test';
import { chamadaDaListagemCatalog, chamadaDaListagemCategoriasCatalog, conferirCategoriasCatalog,
  conferirGrupoCatalog, segmentoCatalog } from './catalog-listagem';
import { exigirCompleto, inventarioTeste, itensCategoriaTeste } from './catalog-test-inventario';
import { conferirRespostaCatalogTeste } from './catalog-test-resposta';
import type { ChamadaIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';

type Destino = { merchantId: string; catalogId: string; grupo: string; alvos: AlvosCiclo };
type Enviar = (pedido: ChamadaIfood) => Promise<{ http: number; dados: unknown }>;
type Registrar = (passo: Record<string, string | number | boolean>) => Promise<void>;
const id = z.guid().toLowerCase();
const estado = z.enum(['AVAILABLE','UNAVAILABLE']);
const venda = z.looseObject({ id, productId: id, status: estado,
  contextModifiers: z.array(z.looseObject({ catalogContext: z.literal('DEFAULT'), status: estado.optional() })).max(1).nullish(),
});
const detalhe = z.looseObject({ item: venda, options: z.array(venda) });
function exigir(ok: unknown): asserts ok {
  if (!ok) throw new Error('Leitura ou autorização insuficiente para o ciclo TEST.');
}

// A raiz e o modificador de DEFAULT podem ser distintos. Só aceitamos o
// contexto único e comparamos todos os outros campos da captura por recurso.
async function fotografar(d: Destino, enviar: Enviar) {
  const { alvos: a, merchantId, catalogId } = d;
  const base = '/catalog/v2.0/merchants/' + id.parse(merchantId);
  const get = async (pedido: ChamadaIfood) => {
    const r = await enviar(pedido);
    exigir(r.http === 200);
    conferirRespostaCatalogTeste(r.dados, { merchantId, catalogId });
    exigirCompleto(r.dados);
    return r.dados;
  };
  const catalogos = async () => {
    const dados = await get(chamadaDaListagemCatalog({ merchantId }));
    const c = conferirGrupoCatalog({ merchantId, catalogId }, dados);
    exigir(c.status === 'AVAILABLE' && c.groupId === d.grupo);
    return z.tuple([z.object({ context: z.tuple([z.literal('DEFAULT')]), modifiedAt: z.union([z.number(), z.string()]) })])
      .parse(dados)[0].modifiedAt;
  };
  const versao = await catalogos();
  const lista = await get(chamadaDaListagemCategoriasCatalog({ merchantId, catalogId }));
  const categorias = conferirCategoriasCatalog({ merchantId, catalogId }, lista).categorias;
  exigir(categorias.length === 3 && categorias.every(c => c.status === 'AVAILABLE' && (!c.template || c.template === 'DEFAULT')));
  const grupos = new Map<string, string>();
  const brutos = new Map<string, ReturnType<typeof detalhe.parse>>();
  const inventario = await inventarioTeste(categorias, a.referencia, 14, async categoria => {
    const dados = await get({ metodo: 'GET', familia: 'catalog', caminho: base + '/categories/' + segmentoCatalog.parse(categoria) + '/items' });
    // Exigir as quatro coleções para comparar inclusive o status próprio da opção com o GET flat.
    z.object({ items: z.array(z.unknown()), options: z.array(z.unknown()),
      products: z.array(z.unknown()), optionGroups: z.array(z.unknown()) }).parse(dados);
    const resultado = itensCategoriaTeste(dados, categoria, d);
    for (const item of resultado.itens.keys()) grupos.set(item, categoria);
    return resultado;
  }, async item => {
    const r = await get({ metodo: 'GET', familia: 'catalog', caminho: base + '/items/' + item + '/flat' });
    brutos.set(item, detalhe.parse(r));
    return r;
  });
  exigir(versao === await catalogos() && grupos.get(a.referencia) === a.categoriaOrigem);
  const estados = new Map<string, string>();
  const originais = new Map<string, unknown>();
  function observar(v: z.infer<typeof venda>, produto: string) {
    exigir(v.productId === produto && !estados.has(v.id));
    const contexto = v.contextModifiers?.[0];
    estados.set(v.id, contexto?.status ?? v.status);
    originais.set(v.id, [v.status, contexto?.status]);
    // Preservar preços, estoque, texto, fotos, IDs, vínculos e campos desconhecidos.
    v.status = 'AVAILABLE';
    if (contexto) delete contexto.status;
  }
  for (const i of a.itens) {
    const f = brutos.get(i.id);
    exigir(f && grupos.get(i.id) === i.categoria && f.item.contextModifiers?.length === 1);
    // O roteiro aceita DEFAULT sem ID de contexto. Lista e detalhe são
    // comparados por inteiro e a presença do campo também deve ser preservada.
    id.optional().parse(f.item.contextModifiers[0].itemContextId);
    observar(f.item, i.produto);
  }
  for (const [chave, { flat }] of inventario) {
    const bruto = brutos.get(chave)!;
    if (chave !== a.pai) {
      const texto = JSON.stringify(bruto).toLowerCase();
      exigir(![a.grupo, a.opcao, a.produto].some(k => texto.includes(k)));
      continue;
    }
    const g = flat.optionGroups.get(a.grupo);
    exigir(g && g.status === 'AVAILABLE' && g.optionIds.includes(a.controle) && g.optionIds.includes(a.opcao));
    exigir(flat.products.get(flat.item.productId)?.optionGroups?.some(x => x.id === a.grupo));
    exigir([...flat.optionGroups.values()].filter(x => x.optionIds.includes(a.opcao)).length === 1);
    const opcao = bruto.options.find(o => o.id === a.opcao);
    exigir(opcao && bruto.options.some(o => o.id === a.controle));
    observar(opcao, a.produto);
  }
  exigir(estados.size === 4);
  const fixos = { categorias: lista, brutos };
  const porId = [...brutos].sort(([a], [b]) => a.localeCompare(b));
  const hash = resumoCiclo([d, lista, porId, [...originais]]);
  return { fixos, estados, originais, versao, hash };
}

// Cada intenção é confirmada no banco ANTES de um único PATCH. Um resultado
// incerto jamais é reenviado. Só a releitura permite compensar um efeito.
export async function executarCicloCatalogo(d: Destino, enviar: Enviar, registrar: Registrar,
  podePausar: () => boolean = () => true) {
  const a = d.alvos;
  let tentado = false, falha = false;
  let motivo = 'precondicao';
  try {
    const lojas = await enviar({ metodo: 'GET', familia: 'merchant', caminho: CAMINHO_DAS_LOJAS });
    exigir(lojas.http === 200);
    conferirRespostaCatalogTeste(lojas.dados);
    exigirCompleto(lojas.dados);
    exigir(z.array(z.object({ id, merchantId: id.optional() }).refine(x => !x.merchantId || x.id === x.merchantId))
      .parse(lojas.dados).filter(x => x.id === d.merchantId).length === 1);
    const inicio = await fotografar(d, enviar);
    motivo = 'estado-inicial';
    const chaves = [a.opcao, ...a.itens.map(i => i.id)];
    const inversa = chaves.every(k => inicio.estados.get(k) === 'UNAVAILABLE');
    exigir(chaves.length === 4 && new Set(chaves).size === 4 &&
      (inversa || chaves.every(k => inicio.estados.get(k) === 'AVAILABLE')));
    // DEFAULT explícito prevalece. Preservar também a raiz de cada recurso no retorno.
    const sequencia = inversa ? [...chaves].reverse() : chaves;
    const estados = JSON.stringify(chaves.map(k => [k, inicio.originais.get(k)]));
    await registrar({ tipo: 'INICIAL', hash: inicio.hash, estados, inversa });
    const alterados = new Set<string>();
    let atual = inicio;
    const alterar = async (alvo: string, ida: boolean) => {
      const pausa = ida !== inversa;
      const status = pausa ? 'UNAVAILABLE' : 'AVAILABLE';
      const opcao = alvo === a.opcao;
      const indice = chaves.indexOf(alvo);
      exigir(indice >= 0 && alterados.has(alvo) !== ida);
      const catalogo = { merchantId: d.merchantId, catalogId: d.catalogId };
      const versoes = await enviar(chamadaDaListagemCatalog({ merchantId: d.merchantId }));
      exigir(versoes.http === 200);
      conferirRespostaCatalogTeste(versoes.dados, d);
      exigirCompleto(versoes.dados);
      exigir(conferirGrupoCatalog(catalogo, versoes.dados).groupId === d.grupo);
      z.tuple([z.object({ modifiedAt: z.literal(atual.versao), status: z.literal('AVAILABLE'),
        context: z.tuple([z.literal('DEFAULT')]) })]).parse(versoes.dados);
      await registrar({ tipo: 'INTENCAO', indice, status });
      tentado = true;
      const pedido: ChamadaIfood = { metodo: 'PATCH', familia: 'catalog',
        caminho: '/catalog/v2.0/merchants/' + d.merchantId + (opcao ? '/options/status' : '/items/status'),
        corpo: opcao ? { optionId: alvo, status } : { itemId: alvo, status } };
      let http = 0, aceito = false;
      try {
        const r = await enviar(pedido);
        http = r.http;
        conferirRespostaCatalogTeste(r.dados, d);
        aceito = [200, 201, 202, 204].includes(http);
      } catch { /* conferir em leitura, nunca repetir */ }
      const anterior = atual;
      atual = await fotografar(d, enviar);
      exigir(isDeepStrictEqual(atual.fixos, inicio.fixos));
      for (const [k, v] of atual.estados) {
        if (k !== alvo) exigir(v === anterior.estados.get(k) &&
          isDeepStrictEqual(atual.originais.get(k), anterior.originais.get(k)));
      }
      const mudou = atual.estados.get(alvo) === status;
      await registrar({ tipo: 'LEITURA', indice, http, mudou, aceito });
      if (!mudou) {
        // Apenas uma recusa definitiva permite desfazer as pausas anteriores.
        exigir(ida && [400, 404, 422].includes(http) && isDeepStrictEqual(atual.originais.get(alvo), inicio.originais.get(alvo)));
        falha = true;
        return;
      }
      // Mudança coincidente após erro pode pertencer a terceiro.
      exigir(aceito);
      if (ida) alterados.add(alvo);
      else {
        exigir(isDeepStrictEqual(atual.originais.get(alvo), inicio.originais.get(alvo)));
        alterados.delete(alvo);
      }
    };
    motivo = 'leitura-inconclusiva';
    for (const alvo of sequencia) {
      if (!podePausar()) {
        exigir(alterados.size > 0);
        falha = true;
        break;
      }
      await alterar(alvo, true);
      if (falha) break;
    }
    for (const alvo of [...alterados].reverse()) await alterar(alvo, false);
    exigir(!alterados.size && isDeepStrictEqual(atual.originais, inicio.originais));
    exigir(inicio.hash === atual.hash);
    await registrar({ tipo: 'FINAL', hash: atual.hash });
    return falha ? { estado: 'RESTAURADO', motivo: 'prova-parcial' } : { estado: 'CONFIRMADO', motivo: null };
  } catch {
    return { estado: tentado ? 'INCERTO' : 'BLOQUEADO', motivo };
  }
}
