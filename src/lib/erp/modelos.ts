/**
 * Listas do portão de tenant, sem dependência nenhuma: `src/lib/db.ts` (que
 * trava o prisma do portal) e `src/lib/erp/tenant.ts` (que abre o portão) leem
 * daqui sem import circular.
 */

/**
 * Todo modelo do ERP com `parceiroId` entra nesta lista (nome do delegate do
 * Prisma). `tests/erp-tenant-portao.test.ts` confere contra o esquema: modelo
 * com `parceiroId` fora da lista reprova.
 */
export const MODELOS_DE_TENANT = [
  'insumo',
  // I.1a: a categoria de insumo da rede (natureza do insumo para o CMV).
  'categoriaInsumo',
  // I.2a: uso da categoria por loja, metas por categoria (conjunto e linha) e o retrato do estoque por insumo.
  'categoriaNaLoja',
  'metaCmvConjunto',
  'metaCmvCategoria',
  'contagemRetratoItem',
  'loja',
  'reviewPolitica',
  'reviewPoliticaVersao',
  'reviewSugestao',
  'casoReview',
  'reviewSugestaoRevisao',
  'reviewSugestaoAprovacao',
  'marca',
  'colaborador',
  'fornecedor',
  'insumoVariante',
  'fichaTecnica',
  'secaoFicha',
  'subsecaoFicha',
  'fichaItem',
  'produtoVenda',
  'produtoCanal',
  'produtoEmbalagem',
  'canalConfig',
  'notaEntrada',
  'pedidoCompra',
  'pedidoCompraItem',
  'recebimentoCompra',
  'recebimentoCompraItem',
  'notaEntradaItem',
  // F.1b: o documento fiscal recebido por XML, os itens dele e a memória código do fornecedor → insumo.
  'documentoFiscal',
  'documentoFiscalItem',
  'vinculoItemFornecedor',
  'saldoEstoque',
  'movimentoEstoque',
  'contagem',
  'contagemItem',
  'requisicao',
  'requisicaoItem',
  'ordemProducao',
  // 3.2: a lista do dia e as linhas dela.
  'listaProducao',
  'listaProducaoItem',
  'etiqueta',
  // 3.4: cada pedido de impressão de uma etiqueta, o lote do fornecedor e a abertura de embalagem.
  'etiquetaImpressao',
  'loteDeInsumo',
  'aberturaDeLote',
  'faturamentoLancamento',
  'dreLinha',
  'dreMeta',
  'despesa',
  'periodoApuracao',
  'regraDoPeriodo',
  'dreFotografia',
  'dreFotografiaLinha',
  'farolFaixa',
  'historicoAlteracao',
  // INT-1.1: a Central de Integrações (a loja do provedor ligada à Loja e o estado de cada módulo) e a liberação de módulos.
  'integracaoConexao',
  'integracaoConexaoModulo',
  'autorizacaoLeituraCatalog',
  'inventarioCatalogProducao',
  'detalheCatalogProducao',
  'vinculoInventarioCatalog',
  'ocorrenciaCatalogFicha',
  'integracaoExecucao',
  'integracaoPayload',
  'integracaoSnapshot',
  'integracaoPagamentoSnapshot',
  'integracaoDistribuicaoSnapshot',
  'kpiIfoodDia',
  'integracaoFaturamentoDia',
  'integracaoFaturamentoFonte',
  'integracaoReciboFinancial',
  'integracaoEvidenciaEventosFinancial',
  'integracaoTentativaFinancial',
  'integracaoSomasFinancial',
  'integracaoEventoIfood',
  'integracaoEventoIfoodAck',
  'pedidoVenda',
  'pedidoVendaItem',
  'ofertaCatalogFicha',
  'releituraCatalogTest',
  'gestaoCatalogTest',
  'releituraStatusMerchantTest',
  'comandoCozinhaTest',
  'operacaoReviewTest',
  'cotacaoShippingTest',
  'consultaMerchantTest',
  'cicloMerchantTest',
  'cicloCatalogoTest',
  'pedidoOutsideTest',
  'janelaEventsTest',
  'importacaoRecebimentoJanelaTest',
  'liberacaoDeModulo',
  'consultaPeriodoReviewTest',
  'consultoriaFonteAdicional',
] as const;

export type ModeloDeTenant = (typeof MODELOS_DE_TENANT)[number];

/**
 * E os nomes das relações do lado do ParceiroFlow: incluir `insumos` num
 * `parceiroFlow.findMany` leria dado de tenant pelo prisma cru. O `prisma` do
 * portal recusa em runtime; o teste-guarda reprova o uso no código e confere
 * esta lista contra o esquema. Nenhum
 * modelo fora do tenant aponta para modelo de tenant além do ParceiroFlow.
 */
export const RELACOES_DE_TENANT = [
  'insumos',
  'erpCategoriasInsumo',
  'erpCategoriasNaLoja',
  'erpMetasCmvConjuntos',
  'erpMetasCmvCategorias',
  'erpContagemRetratoItens',
  'erpLojas',
  'erpReviewPoliticas',
  'erpConsultasPeriodoReview',
  'erpReviewPoliticaVersoes',
  'erpReviewSugestoes',
  'erpCasosReview',
  'erpReviewSugestaoRevisoes',
  'erpReviewSugestaoAprovacoes',
  'erpMarcas',
  'erpColaboradores',
  'erpFornecedores',
  'erpInsumoVariantes',
  'erpFichasTecnicas',
  'erpSecoesFicha',
  'erpSubsecoesFicha',
  'erpFichaItens',
  'erpProdutosVenda',
  'erpProdutoCanais',
  'erpProdutoEmbalagens',
  'erpCanaisConfig',
  'erpNotasEntrada',
  'erpPedidosCompra',
  'erpNotaEntradaItens',
  'erpDocumentosFiscais',
  'erpDocumentoFiscalItens',
  'erpVinculosItemFornecedor',
  'erpSaldosEstoque',
  'erpMovimentosEstoque',
  'erpContagens',
  'erpContagemItens',
  'erpRequisicoes',
  'erpRequisicaoItens',
  'erpOrdensProducao',
  'erpListasProducao',
  'erpListaProducaoItens',
  'erpEtiquetas',
  'erpEtiquetaImpressoes',
  'erpLotesDeInsumo',
  'erpAberturasDeLote',
  'erpFaturamentos',
  'erpDreLinhas',
  'erpDreMetas',
  'erpDespesas',
  'erpPeriodosApuracao',
  'erpRegrasDoPeriodo',
  'erpDreFotografias',
  'erpDreFotografiaLinhas',
  'erpFarolFaixas',
  'erpHistoricoAlteracoes',
  'erpIntegracaoConexoes',
  'erpIntegracaoConexaoModulos',
  'erpAutorizacoesCatalog',
  'erpInventariosCatalog',
  'erpDetalhesCatalog',
  'erpVinculosInventarioCatalog',
  'erpOcorrenciasCatalogFicha',
  'erpIntegracaoExecucoes',
  'erpIntegracaoPayloads',
  'erpIntegracaoSnapshots',
  'erpIntegracaoPagamentoSnapshots',
  'erpIntegracaoDistribuicaoSnapshots',
  'erpKpisIfoodDia',
  'erpIntegracaoFaturamentoDias',
  'erpIntegracaoFaturamentoFontes',
  'erpIntegracaoRecibosFinancial',
  'erpEvidenciasEventosFinancial',
  'erpTentativasFinancial',
  'erpIntegracaoSomasFinancial',
  'erpIntegracaoEventosIfood',
  'erpIntegracaoEventosIfoodAck',
  'erpPedidosVenda',
  'erpPedidoVendaItens',
  'erpOfertasCatalogFicha',
  'erpReleiturasCatalogTest',
  'erpGestaoCatalogTest',
  'erpReleiturasStatusMerchant',
  'erpComandosCozinhaTest',
  'erpOperacoesReviewTest',
  'erpCotacoesShippingTest',
  'erpConsultasMerchantTest',
  'erpCiclosMerchantTest',
  'erpCiclosCatalogoTest',
  'erpPedidosOutsideTest',
  'erpJanelasEventsTest',
  'erpImportacoesRecebimentoTest',
  'erpLiberacoesDeModulo',
] as const;

const NOMES_DE_MODELO = new Set<string>(MODELOS_DE_TENANT.map((m) => m[0].toUpperCase() + m.slice(1)));

/** `model` como o Prisma passa à extensão ("FichaItem"). */
export function ehModeloDeTenant(model: string | undefined): boolean {
  return !!model && NOMES_DE_MODELO.has(model);
}

/**
 * Acesso das pessoas dos parceiros (0.3): FORA do tenant de propósito — e-mail,
 * senha, link, rosto e sessão são lidos ANTES de saber o parceiro (no login).
 * Três deles têm `parceiroId` (o vínculo, o link e a sessão) e mesmo assim não
 * são dado de negócio do parceiro: o que muda neles vai para o histórico DO
 * parceiro. Só `src/lib/erp/credenciais.ts` toca nestes modelos: o `prisma` do
 * portal recusa em runtime e o teste-guarda reprova uso fora do módulo.
 */
export const MODELOS_DE_CREDENCIAL = [
  'usuarioErp',
  'acessoParceiro',
  'conviteAcesso',
  'passkeyErp',
  'desafioWebauthn',
  'sessaoErp',
  'tentativaEntradaErp',
  // 0.4: perfil próprio do parceiro. Lido na validação da sessão (antes do
  // contexto do parceiro), por isso mora aqui e não no tenant.
  'perfilAcesso',
  // 0.6: o que a pessoa escolheu sobre as caixas de ajuda. Lida junto com a
  // sessão (antes de saber o parceiro), por isso mora aqui e não no tenant.
  'preferenciaErp',
  // Decisão 536: os atalhos da barra de Módulos, por vínculo pessoa × parceiro. Lidos junto com a sessão, como a
  // preferência de ajuda.
  'atalhosDaBarraErp',
] as const;

/** Relações do ParceiroFlow que chegam nas credenciais (mesma trava do portal). */
export const RELACOES_DE_CREDENCIAL = ['erpAcessos', 'erpConvites', 'erpSessoes', 'erpPerfis'] as const;

const NOMES_DE_CREDENCIAL = new Set<string>(MODELOS_DE_CREDENCIAL.map((m) => m[0].toUpperCase() + m.slice(1)));

export function ehModeloDeCredencial(model: string | undefined): boolean {
  return !!model && NOMES_DE_CREDENCIAL.has(model);
}

/**
 * Onboarding (0.5): o pedido de acesso de um futuro parceiro mora FORA do
 * tenant — nasce antes de existir parceiro, e spam nunca vira ParceiroFlow.
 * Só `src/lib/erp/pedidos.ts` e a ativação em `credenciais.ts` tocam nestes
 * modelos: o `prisma` do portal recusa em runtime, o teste-guarda reprova o
 * resto e o papel `erp_tenant` não tem GRANT. Nenhum carrega `parceiroId` (o
 * vínculo com o parceiro criado se chama `parceiroCriadoId`).
 */
export const MODELOS_DE_PEDIDO = ['pedidoParceiro', 'pedidoParceiroEvento', 'tentativaPedidoParceiro'] as const;

/** Relações do ParceiroFlow que chegam nos pedidos (mesma trava do portal). */
export const RELACOES_DE_PEDIDO = ['erpPedidoDeOrigem'] as const;

const NOMES_DE_PEDIDO = new Set<string>(MODELOS_DE_PEDIDO.map((m) => m[0].toUpperCase() + m.slice(1)));

export function ehModeloDePedido(model: string | undefined): boolean {
  return !!model && NOMES_DE_PEDIDO.has(model);
}

export class ErroDeTenant extends Error {
  constructor(mensagem: string) {
    super(`[tenant] ${mensagem}`);
    this.name = 'ErroDeTenant';
  }
}

// A mesma instalação pode receber avisos de uma conta administrativa ou da operação de um parceiro.
// O escopo do evento é opcional. Estas tabelas são privadas do serviço de notificações.
export const TABELAS_DE_PUSH = ['PwaAssinatura', 'PwaEntrega', 'PwaSessaoEncerrada'] as const;
export function ehModeloDePush(model: string | undefined): boolean {
  return TABELAS_DE_PUSH.some((nome) => nome === model);
}
