import { strict as assert } from 'node:assert';
import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { inventarioAnterior } from '@/lib/integracoes/core/detalhe-catalog';
import { travarOrigemCatalog } from '@/lib/integracoes/core/emissao-catalog-producao';
import { gravarInventario } from '@/lib/integracoes/core/inventario-salvo';
import { consumirLeituraCatalog, identificarLeituraCatalog } from '@/lib/integracoes/ifood/autorizacao-catalog-producao';
import { capturarCatalogDetalhado, validarCoberturaDetalhada } from '@/lib/integracoes/ifood/captura-catalog-detalhada';
import { consumoCatalog, type ReciboCatalog } from '@/lib/integracoes/ifood/leitura-catalog-producao';
import { buscarOrigemCatalogProducao } from '@/lib/integracoes/ifood/origem-catalog-producao';
import { criarVinculoCatalog, type criarAppCatalog, type criarLojaCatalog } from './ifood-catalog-producao-apoio';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Apenas para o PostgreSQL descartável. Reproduz um documento V2 aceito
 * em 559f7a6b (imagePath até 2048). O leitor sob teste não é substituído. */
export async function criarCapturaAnteriorComImagemLonga(
  db: PrismaClient, loja: Awaited<ReturnType<typeof criarLojaCatalog>>, app: Awaited<ReturnType<typeof criarAppCatalog>>,
) {
  const url = process.env.ERP_DB_TESTE;
  if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Exige banco local de teste.');
  const { cliente, parceiroId, lojaId } = loja;
  const { alvo, modulo: { id: moduloId } } = await criarVinculoCatalog(loja, app);
  const origem = await buscarOrigemCatalogProducao(alvo, db);
  assert(origem);
  const autorizar = async () => {
    const pedido = consumoCatalog.parse({ autorizacaoId: randomUUID(), operacao: 'IMPORTAR_INVENTARIO', origem });
    await cliente.autorizacaoLeituraCatalog.create({ data: {
      id: pedido.autorizacaoId, parceiroId, moduloId, autorId: 'operador-sintetico',
      origemSha256: identificarLeituraCatalog(pedido), expiraEm: new Date(Date.now() + 60_000),
    } });
    assert(await consumirLeituraCatalog(pedido, db));
    return pedido;
  };

  const status = 'AVAILABLE';
  const categoria = { id: randomUUID(), name: 'Categoria reservada', itemsCount: 1, status };
  const item = { id: randomUUID(), type: 'DEFAULT', categoryId: categoria.id, productId: randomUUID(), status,
    price: { value: 31.77 }, contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: randomUUID() }] };
  const caminho = (n: number) => alvo.merchantId + '/' + 'a'.repeat(n - alvo.merchantId.length - 5) + '.png';
  const imagem = caminho(121);
  const recursos = (imagePath: string) => {
    const products = [{ id: item.productId, name: 'Prato reservado', description: 'Descrição reservada', imagePath }];
    return [
      [{ catalogId: 'cardapio', context: ['DEFAULT'], status, modifiedAt: 1 }],
      [categoria], { categoryId: categoria.id, items: [item], products },
      { item, products, options: [], optionGroups: [] },
    ];
  };
  // Validar toda a estrutura e as relações com a chave de controle de 120.
  // Os recibos do documento histórico descrevem os recursos de 121.
  const controle = recursos(caminho(120)), antigos = recursos(imagem);
  const recibos: ReciboCatalog[] = [];
  const { inventario, envelope, ofertas } = await capturarCatalogDetalhado({ ...alvo, moduloId }, async rota => {
    const resposta = controle.shift(), anterior = antigos.shift();
    assert(resposta && anterior);
    recibos.push({ recurso: sha(rota), resposta: sha(JSON.stringify(anterior)), http: 200, inicio: new Date().toISOString() });
    return resposta;
  });
  assert.equal(recibos.length, 4);
  assert.equal(new Set(recibos.map(r => r.recurso)).size, 4);
  const produto = envelope.categorias[0].detalhes[0].products[0];
  assert.equal(produto.imagePath, caminho(120));
  assert.equal(imagem.length, 121);
  produto.imagePath = imagem;
  ofertas[0].imagem = imagem;

  const { autorizacaoId: autorizacaoV1 } = await autorizar();
  assert(await gravarInventario(origem, autorizacaoV1, inventario, db));
  const pedido = await autorizar();
  const autorizacaoV2 = pedido.autorizacaoId;
  const canonico = JSON.stringify([pedido.operacao, pedido.origem]);
  await cliente.transacao(async tx => {
    assert(await travarOrigemCatalog(tx, origem));
    const anterior = await inventarioAnterior(tx, origem);
    assert.deepEqual(anterior, JSON.parse(JSON.stringify(inventario)));
    assert(validarCoberturaDetalhada(inventario, envelope, ofertas, anterior));
    assert.equal(await tx.vinculoInventarioCatalog.count({ where: { moduloId } }), 0);
    // A mesma função transacional do gravador de detalhes confere a autorização
    // consumida, a origem e o vínculo, sem alterar uma captura já persistida.
    const [r] = await tx.sql<{ ok: boolean }>`SELECT erp_gravar_detalhe_catalog(
      ${parceiroId}, ${autorizacaoV2}, ${canonico}, ${JSON.stringify(inventario)}::jsonb,
      ${JSON.stringify(envelope)}::jsonb, ${JSON.stringify(recibos)}::jsonb) AS ok
      FROM "IntegracaoConexaoModulo" WHERE "parceiroId" = ${parceiroId} AND id = ${moduloId}`;
    assert(r?.ok);
  });
  const vitrine = sha(JSON.stringify([parceiroId, lojaId, moduloId]));
  return { moduloId, vitrine, autorizacaoV1, autorizacaoV2, imagem, envelope, inventario };
}
