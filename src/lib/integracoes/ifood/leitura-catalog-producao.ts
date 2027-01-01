import { createHash } from 'node:crypto';
import { capturarCatalogDetalhado } from './captura-catalog-detalhada';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { REFERENCIA_CATALOG as segredo } from '../core/campos';
import { baseDaApiIfood, exigirConfiguracao, lerSegredo } from '../core/cofre';
import { ServicoDeToken, type ArmazemDeToken } from './auth';
import { statusCatalog } from './catalog-item';
import { chamadaDaListagemCatalog, conferirCatalogos, ErroContratoCatalog } from './catalog-listagem';
import { conferirRespostaCatalogTeste } from './catalog-test-resposta';
import { criarClienteIfood } from './http';
import { conflitoDaListagem, conflitoDeOrigem, ErroInventario, lerInventario, type Inventario } from './inventario-producao';
import type { Limitador } from './limitador';
import type { Transporte } from './transporte';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const uuid = z.guid().toLowerCase();
const instante = z.int().positive().max(8_640_000_000_000_000);
const alvo = z.strictObject({
  parceiroId: id, conexaoId: id, lojaId: id, marcaId: id.nullable(), merchantId: uuid,
  appId: id, clientId: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/),
});
export { alvo as alvoCatalogProducao };
export type AlvoCatalogProducao = z.infer<typeof alvo>;
const pedido = alvo.extend({ autorizacaoId: id });
const origem = z.strictObject({
  alvo, provedor: z.literal('IFOOD'), ambiente: z.literal('PRODUCAO'), conexao: z.literal('ATIVA'),
  parceiroAtivo: z.literal(true), lojaAtiva: z.literal(true), marcaAtiva: z.literal(true).nullable(),
  homologacao: z.literal('HOMOLOGADO'), modulos: z.tuple([z.literal('CATALOG')]), nomeDoSegredo: z.literal(segredo),
  moduloId: id, modulo: z.literal('CATALOG'), estado: z.literal('AUTORIZADO'), autorizadoEm: instante,
  revisaoApp: instante, revisaoModulo: instante, revisaoConexao: instante,
}).refine(o => (o.alvo.marcaId === null) === (o.marcaAtiva === null));
export const consumoCatalog = z.strictObject({
  autorizacaoId: id, operacao: z.enum(['LISTAR_CATALOGOS', 'IMPORTAR_INVENTARIO']), origem,
});
const permissao = consumoCatalog.extend({
  expiraEm: instante,
});
type Pedido = z.infer<typeof pedido>;
type Permissao = z.infer<typeof permissao>;

/** O vínculo direto exige marca nula explícita nos dois lados. A conexão e o merchant
 * continuam obrigatórios. A autorização específica não é devolvida após uma falha. */
export interface DependenciasCatalogProducao {
  anterior?: (cadastro: z.infer<typeof origem>) => Promise<Inventario | null>;
  origem: (destino: z.infer<typeof alvo>) => Promise<unknown>;
  consumirUmaVez: (pedido: Omit<Permissao, 'expiraEm'>) => Promise<unknown>;
  env: Readonly<Record<string, string | undefined>>;
  relogio: () => number;
  armazem: ArmazemDeToken;
  transporte: Transporte;
  limitador: Limitador;
}

// Examine a resposta bruta antes que a projeção descarte erros e a identidade devolvida.
const linha = z.strictObject({
  catalogId: z.string().trim().min(1), merchantId: uuid.optional(), groupId: z.string().trim().min(1).optional(),
  merchant: z.strictObject({ id: uuid }).optional(), items: z.array(z.unknown()).optional(),
  context: z.array(z.string().trim().min(1)), status: statusCatalog, modifiedAt: z.union([z.number(), z.string()]),
});

// O validador comum já limita a profundidade e compara merchantId. O eco merchant.id é alternativo.
function mesmoMerchant(valor: unknown, esperado: string): boolean {
  if (valor === null || typeof valor !== 'object') return true;
  if ('merchant' in valor && z.object({ id: uuid }).safeParse(valor.merchant).data?.id !== esperado) return false;
  return Object.values(valor).every(parte => mesmoMerchant(parte, esperado));
}

function contar(merchantId: string, dados: unknown) {
  const lista = z.array(linha).parse(dados);
  const { catalogos } = conferirCatalogos({ merchantId }, lista);
  const vistos = new Set<string>();
  for (const c of lista) {
    // O validador compartilhado apenas inspeciona dados, inclusive erros aninhados em items.
    conferirRespostaCatalogTeste(c, { merchantId, catalogId: c.catalogId });
    const chave = uuid.safeParse(c.catalogId).data ?? c.catalogId;
    if (!mesmoMerchant(c, merchantId) || vistos.has(chave)) return null;
    vistos.add(chave);
  }
  return catalogos.length;
}

export async function conferirCatalogProducao(entrada: Pedido, d: DependenciasCatalogProducao) {
  return executar(entrada, d, null);
}

type Detalhado = Awaited<ReturnType<typeof capturarCatalogDetalhado>>;
export type ReciboCatalog = { recurso: string; resposta: string; http: number; inicio: string };
type SalvarDetalhado = (cadastro: z.infer<typeof origem>, autorizacaoId: string, dados: Detalhado, recibos: ReciboCatalog[]) => Promise<boolean>;

export function importarCatalogDetalhado(entrada: Pedido, d: DependenciasCatalogProducao, gravar: SalvarDetalhado) {
  return executar(entrada, d, null, gravar);
}

type SalvarInventario = (cadastro: z.infer<typeof origem>, autorizacaoId: string, dados: Inventario) => Promise<boolean>;

// Não serializar a exceção, chaves desconhecidas, índices, IDs, campos livres ou o corpo HTTP.
const campoPublico = z.enum([
  'catalogId', 'groupId', 'context', 'merchantId', 'merchant', 'modifiedAt', 'items', 'products', 'options',
  'optionGroups', 'categoryId', 'itemId', 'id', 'item', 'productId', 'status', 'name', 'index', 'itemCount',
  'itemsCount', 'contextModifiers', 'catalogContext', 'itemContextId', 'externalCode', 'categorias', 'itens',
  'nome', 'nomeProduto', 'codigoExterno', 'produtoId', 'itemContextoId', 'catalogoId', 'grupoId',
]);
function falhaDeInventario(erro: unknown, etapaDetalhada?: string) {
  if (erro instanceof ErroInventario) {
    const regra = z.enum(['origem', 'contexto', 'cobertura', 'contradicao', 'repeticao', 'limite', 'estrutura']);
    if (erro.regra === 'origem' && etapaDetalhada && ['catalogos', 'categorias', 'itens', 'detalhe'].includes(etapaDetalhada)) {
      const diagnostico = conflitoDeOrigem.safeParse(erro.diagnostico);
      if (diagnostico.success) return { regra: erro.regra, ...diagnostico.data };
    }
    if (erro.regra === 'contradicao' && (etapaDetalhada === 'itens'
        || (etapaDetalhada === 'detalhe' && erro.diagnostico?.conflito === 'lista-detalhe'))) {
      const diagnostico = conflitoDaListagem.safeParse(erro.diagnostico);
      if (diagnostico.success) return { regra: erro.regra, ...diagnostico.data };
    }
    const campo = campoPublico.safeParse(erro.campo).data;
    return { regra: regra.safeParse(erro.regra).data ?? 'estrutura', ...(campo && { campo }) };
  }
  if (erro instanceof ErroContratoCatalog) return { regra: 'contrato' };
  if (!(erro instanceof z.ZodError)) return { regra: 'execucao' };
  const causa = erro.issues[0];
  const campo = campoPublico.safeParse(causa?.path.at(-1)).data ?? 'colecao';
  const codigo = z.enum(['invalid_type', 'invalid_format', 'invalid_value', 'too_big', 'too_small', 'unrecognized_keys']);
  return { regra: codigo.safeParse(causa?.code).data ?? 'estrutura', campo };
}

export function importarCatalogProducao(entrada: Pedido, d: DependenciasCatalogProducao, salvar: SalvarInventario) {
  return executar(entrada, d, salvar);
}

// A seleção de operação é feita pelo comando, nunca pelo conteúdo recebido do iFood.
async function executar(entrada: Pedido, d: DependenciasCatalogProducao, salvarV1: SalvarInventario | null, salvarV2?: SalvarDetalhado) {
  const salvar = salvarV1 ?? salvarV2;
  const recibos: ReciboCatalog[] = [];
  const sha = (valor: string) => createHash('sha256').update(valor).digest('hex');
  const leitura: { http: number | null; inicioGet: string | null; duracaoMs: number | null } = {
    http: null, inicioGet: null, duracaoMs: null,
  };
  let fase: 'preparo' | 'consumo' | 'consulta' = 'preparo';
  let etapa: 'inicio' | 'catalogos' | 'categorias' | 'itens' | 'detalhe' | 'revalidacao' | 'gravacao' = 'inicio';
  let consultas = 0;
  let paginada = false;
  let recebida = false;
  const falha = (motivo: string, codigo: 1 | 2 = fase === 'preparo' ? 2 : 1) => ({
    codigo,
    recibo: { estado: codigo === 2 ? 'RECUSADA' : 'INCONCLUSIVA', motivo, ...leitura, catalogos: null,
      ...(salvarV2 && fase === 'consulta' && { versao: 2, etapa, consultas, recibos }) },
  });
  try {
    const { autorizacaoId, ...destino } = pedido.parse(entrada);
    const env = d.env;
    if (env.SERVICO_DA_INTEGRACAO !== '1' || !exigirConfiguracao([segredo], env)) return falha('configuracao');
    const credencial = lerSegredo(segredo, env);
    const ler = async () => origem.parse(await d.origem({ ...destino }));
    const cadastro = await ler();
    const tokenDesde = Math.max(cadastro.revisaoApp, cadastro.revisaoModulo, cadastro.revisaoConexao, cadastro.autorizadoEm);
    const agora = () => instante.parse(d.relogio());
    if (!isDeepStrictEqual(cadastro.alvo, destino) || tokenDesde > agora()) return falha('origem');
    const solicitado: z.infer<typeof consumoCatalog> = {
      autorizacaoId, operacao: salvar ? 'IMPORTAR_INVENTARIO' : 'LISTAR_CATALOGOS', origem: cadastro,
    };
    const anterior = salvarV2 && d.anterior ? await d.anterior(cadastro) : null;
    if (salvarV2 && !anterior) return falha('captura-anterior-indisponivel');
    // A resposta pode se perder após o commit. Só null confirma que o consumo foi recusado.
    fase = 'consumo';
    const retorno = await d.consumirUmaVez(structuredClone(solicitado));
    if (retorno === null) return falha('autorizacao', 2);
    const aceite = permissao.parse(retorno);
    if (!isDeepStrictEqual(aceite, { ...solicitado, expiraEm: aceite.expiraEm })) return falha('consumo');
    fase = 'consulta';
    if (aceite.expiraEm <= agora()) return falha('autorizacao-vencida');

    const dentroDoPrazo = (ms: number) => ms >= tokenDesde && ms < aceite.expiraEm;
    const vigente = async () => isDeepStrictEqual(cadastro, await ler()) && dentroDoPrazo(agora())
      && env.SERVICO_DA_INTEGRACAO === '1' && lerSegredo(segredo, env) === credencial && exigirConfiguracao([segredo], env);
    if (!await vigente()) return falha('origem-alterada');
    const app = { id: destino.appId, clientId: destino.clientId, nomeDoSegredo: segredo,
      ambiente: cadastro.ambiente, homologacao: cadastro.homologacao };
    const chamada = chamadaDaListagemCatalog({ merchantId: destino.merchantId });
    const base = baseDaApiIfood(env);
    const raiz = '/catalog/v2.0/merchants/' + destino.merchantId;
    const visitadas = new Set<string>();
    let esperada = base + chamada.caminho;
    let primeiroGet: number | undefined;
    let autenticou = false;
    const transporte: Transporte = async p => {
      if (!await vigente()) throw new Error('Consulta bloqueada.');
      if (!autenticou && !visitadas.size && p.metodo === 'POST' && p.url === base + '/authentication/v1.0/oauth/token') {
        autenticou = true;
        // O serviço grava o token ao receber a resposta. Não deixe uma revisão vencida entrar no cache.
        const resposta = await d.transporte(p).catch(() => { throw new Error('Autenticação interrompida.'); });
        if (resposta.status !== 200 || !await vigente()) throw new Error('Autenticação inconclusiva.');
        return resposta;
      }
      if (p.metodo !== 'GET' || p.corpo !== undefined || p.url !== esperada || visitadas.has(p.url)
          || visitadas.size >= (salvar ? 400 : 1)) {
        throw new Error('Rota fora do escopo.');
      }
      const inicio = agora();
      if (!dentroDoPrazo(inicio)) throw new Error('Autorização fora do prazo.');
      visitadas.add(p.url);
      consultas = visitadas.size;
      primeiroGet ??= inicio;
      leitura.inicioGet ??= new Date(inicio).toISOString();
      leitura.http = null;
      const desde = primeiroGet;
      const resposta = await d.transporte(p).finally(() => {
        leitura.duracaoMs = z.int().nonnegative().parse(agora() - desde);
      });
      leitura.http = z.int().min(100).max(599).parse(resposta.status);
      if (salvarV2) {
        // Não guardar OAuth, cabeçalhos, URL ou o corpo não validado.
        recibos.push({ recurso: sha(esperada), resposta: sha(resposta.corpo),
          http: leitura.http, inicio: new Date(inicio).toISOString() });
      }
      if (salvar && leitura.http === 200 && (/rel\s*=\s*"?next\b/i.test(resposta.cabecalhos.link ?? '')
        || resposta.cabecalhos['x-next-page'] || resposta.cabecalhos['x-next-cursor'])) {
        paginada = true;
        throw new Error('O catálogo tem outra página. Nenhum dado foi importado.');
      }
      // O cliente renova em 401 mesmo com maxTentativas=1. Invalide só o token usado e pare.
      if (leitura.http === 401) {
        await tokens.invalidar(app, p.cabecalhos.Authorization.slice('Bearer '.length));
        throw new Error('Token recusado.');
      }
      return resposta;
    };
    const opcoes = { transporte, limitador: d.limitador, env, relogio: agora };
    const tokens = new ServicoDeToken({ ...opcoes, armazem: d.armazem, emitidoDesde: tokenDesde, repetirAposLimite: false });
    const cliente = criarClienteIfood({ ...opcoes, app, tokens, maxTentativas: 1 });
    if (salvar) {
      const repetidos = new Set<string>();
      let produtosDivergentes = 0;
      const consultar = async (caminho: string) => {
        const rota = caminho.slice(raiz.length);
        etapa = rota === '/catalogs' ? 'catalogos' : rota.startsWith('/catalogs/') ? 'categorias'
          : rota.startsWith('/categories/') ? 'itens' : 'detalhe';
        recebida = false;
        if (!caminho.startsWith(raiz + '/') || caminho.includes('..') ||
          !/^\/(?:catalogs|catalogs\/[\w.~:-]+\/categories\?includeItems=false|categories\/[\w.~:-]+\/items|items\/[\w.~:-]+\/flat)$/.test(rota)) {
          throw new Error('Rota de inventário inválida.');
        }
        esperada = base + caminho;
        const resposta = await cliente.chamar({ metodo: 'GET', familia: 'catalog',
          caminho: caminho.split('?')[0], consulta: rota.includes('?') ? { includeItems: 'false' } : undefined });
        if (!resposta.ok || resposta.status !== 200) throw new Error('Leitura de inventário inconclusiva.');
        recebida = true;
        return resposta.dados;
      };
      const observar = (campo: string) => {
        if (campo === 'produtoDivergente') produtosDivergentes++;
        else repetidos.add(campo);
      };
      const detalhado = salvarV2 ? await capturarCatalogDetalhado({
        parceiroId: destino.parceiroId, lojaId: destino.lojaId, marcaId: destino.marcaId,
        merchantId: destino.merchantId, moduloId: cadastro.moduloId,
      }, consultar, observar, anterior, () => { etapa = 'itens'; }) : null;
      const inventario = detalhado ? detalhado.inventario : await lerInventario(destino.merchantId, consultar, observar);
      const itens = inventario.categorias.flatMap(c => c.itens);
      if (!itens.length) return falha('sem-itens');
      etapa = 'revalidacao';
      if (!await vigente()) return falha('origem-alterada');
      etapa = 'gravacao';
      const ok = detalhado && salvarV2
        ? await salvarV2(cadastro, autorizacaoId, detalhado, recibos)
        : await salvarV1?.(cadastro, autorizacaoId, inventario);
      if (!ok) return falha('gravacao');
      const ofertas = detalhado?.ofertas.flatMap(i => [i, ...i.opcoes]);
      return { codigo: 0, recibo: { estado: 'IMPORTADO', ...leitura, catalogos: 1, consultas: visitadas.size,
        ...(detalhado && ofertas && { versao: 2, respostas: sha(JSON.stringify(recibos)),
          ocorrencias: ofertas.length, opcoes: ofertas.length - detalhado.ofertas.length,
          precos: ofertas.filter(o => o.preco !== null).length, descricoes: ofertas.filter(o => o.descricao).length,
          imagens: ofertas.filter(o => o.imagem).length }),
        categorias: inventario.categorias.length, itens: itens.length,
        produtos: new Set(itens.flatMap(i => i.produtoId ? [i.produtoId] : [])).size,
        semProduto: itens.filter(i => !i.produtoId).length,
        pendentes: itens.filter(i => i.pendencia || !i.produtoId).length, produtosDivergentes,
        produtoRepetido: repetidos.has('products'), itemRepetido: repetidos.has('items'),
        contextoCompartilhado: repetidos.has('itemContextId') } };
    }
    const resposta = await cliente.chamar(chamada);
    if (!resposta.ok || resposta.status !== 200) return falha('consulta');
    const catalogos = contar(destino.merchantId, resposta.dados);
    if (catalogos === null) return falha('resposta-divergente');
    if (!await vigente()) return falha('origem-alterada');
    if (!catalogos) return falha('lista-vazia');
    return { codigo: 0, recibo: { estado: 'OBSERVADA', ...leitura, catalogos } };
  } catch (erro) {
    if (salvar && fase === 'consulta') {
      const resultado = falha(fase);
      const detalhe = paginada ? { regra: 'paginacao' } : !recebida ? { regra: 'requisicao' }
        : falhaDeInventario(erro, salvarV2 ? etapa : undefined);
      return { ...resultado, recibo: { ...resultado.recibo, etapa, consultas, ...detalhe } };
    }
    return falha(fase);
  }
}
