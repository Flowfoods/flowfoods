import { describe, expect, it } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { executarEtapaCatalogTeste } from '@/lib/integracoes/ifood/catalog-test-execucao';
import type { LinhaCatalog } from '@/lib/integracoes/ifood/catalog-test-plano';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import { FalhaDeRede, type PedidoHttp, type RespostaHttp, type Transporte } from '@/lib/integracoes/ifood/transporte';
import { PNG_LIMPO } from './erp-fotos-teste';

const app: AppDeIntegracao = {
  id: 'app-sintetico', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT'],
  nome: 'Teste local', clientId: 'cliente-teste', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
const env = {
  SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
  IFOOD_TEST_CLIENT_SECRET: 'segredo-sintetico', INTEGRACAO_CHAVE_CIFRAGEM: 'd'.repeat(64),
};
const id = (n: number) => 'abcd0000-0000-4000-8000-' + String(n).padStart(12, '0');
const loja = id(1), outra = id(2);
const alvo = { appId: app.id, merchantId: loja, catalogoId: 'catalogo-test', itemId: id(3) };
const lote = id(4);
const etapa: LinhaCatalog = { etapa: 1, operacao: 'CRIAR_CATEGORIA', estado: 'EM_EXECUCAO', dados: { lote }, recibo: null };
const catalogo = { catalogId: alvo.catalogoId, groupId: 'grupo', status: 'AVAILABLE', context: ['DEFAULT'], modifiedAt: 1 };
const categoria = { id: 'categoria-test', name: 'FlowFoods TEST ' + lote.slice(0, 12), index: 0, status: 'AVAILABLE', template: 'DEFAULT' };
const oauth = '/authentication/v1.0/oauth/token';
const base = '/catalog/v2.0/merchants/' + loja;
const catalogos = base + '/catalogs';
const categorias = catalogos + '/' + alvo.catalogoId + '/categories';
const upload = base + '/image/upload';
const privado = 'detalhe-privado-sintetico';

function json(dados: unknown, status = 200): RespostaHttp {
  return { status, cabecalhos: { 'x-request-id': privado }, corpo: JSON.stringify(dados) };
}

type Cenario = {
  lojas?: unknown;
  catalogos?: unknown;
  antes?: unknown;
  post?: RespostaHttp | FalhaDeRede;
  depois?: unknown;
  revogarApos?: string;
  armazem?: ReturnType<typeof armazemEmMemoria>;
};

async function executar(c: Cenario = {}, linhas: LinhaCatalog[] = [etapa]) {
  const pedidos: PedidoHttp[] = [];
  const escritas: string[] = [];
  let autorizado = true;
  const transporte: Transporte = async p => {
    pedidos.push(p);
    const caminho = new URL(p.url).pathname;
    if (caminho === c.revogarApos) autorizado = false;
    if (caminho === oauth) return json({ accessToken: 'token-sintetico', expiresIn: 3600 });
    if (p.metodo !== 'GET') escritas.push(p.metodo + ' ' + caminho);
    if (p.metodo === 'GET' && caminho === CAMINHO_DAS_LOJAS) return json(c.lojas ?? [{ id: outra }, { id: loja }]);
    if (p.metodo === 'GET' && caminho === catalogos) return json(c.catalogos ?? [catalogo]);
    if (p.metodo === 'GET' && caminho === categorias) return json(escritas.length ? c.depois ?? [categoria] : c.antes ?? []);
    if (p.metodo === 'POST' && caminho === categorias) {
      if (c.post instanceof FalhaDeRede) throw c.post;
      return c.post ?? json({ id: categoria.id }, 201);
    }
    if (p.metodo === 'GET' && caminho === base + '/categories/' + categoria.id + '/items') return json([]);
    if (p.metodo === 'POST' && caminho === upload) return json({ imagePath: loja + '/teste.png' });
    throw new Error('Rota fora da simulação.');
  };
  const resultado = await executarEtapaCatalogTeste(alvo, linhas, {
    env, transporte, buscarApp: async () => app, armazem: c.armazem ?? armazemEmMemoria(),
  }, async () => autorizado);
  expect(JSON.stringify(resultado)).not.toContain(privado);
  return { ...resultado, pedidos, escritas };
}

describe('autorização e confirmação da gestão de catálogo TEST', () => {
  it('confirma somente após reler a categoria criada na loja autorizada', async () => {
    const { estado, recibo, pedidos, escritas } = await executar();
    expect(estado).toBe('CONFIRMADO');
    expect(escritas).toEqual(['POST ' + categorias]);
    expect(pedidos.map(p => new URL(p.url).pathname)).toEqual([oauth, CAMINHO_DAS_LOJAS, catalogos, categorias, categorias, categorias]);
    expect(pedidos.slice(1).every(p => p.cabecalhos['x-request-homologation'] === 'true')).toBe(true);
    expect(JSON.parse(pedidos[4].corpo!)).toStrictEqual({ name: categoria.name, status: 'AVAILABLE', template: 'DEFAULT' });
    expect(recibo.categoriaId).toBe(categoria.id);
    expect(recibo.chamadas.map(c => c.http)).toEqual([200, 200, 200, 201, 200]);
    expect(JSON.stringify(recibo)).not.toMatch(/token-sintetico|segredo-sintetico|Bearer/);
  });

  it.each<[string, Cenario]>([
    ['loja ausente', { lojas: [{ id: outra }] }],
    ['loja duplicada', { lojas: [{ id: loja }, { id: loja }] }],
    ['loja com identidades divergentes', { lojas: [{ id: loja, merchantId: outra }] }],
    ['loja com erro em HTTP 200', { lojas: [{ id: loja, success: false, error: privado }] }],
    ['catálogo com erro em HTTP 200', { catalogos: [{ ...catalogo, error: privado }] }],
    ['catálogo com outro canal', { catalogos: [{ ...catalogo, context: ['DEFAULT', 'INDOOR'] }] }],
    ['segundo catálogo', { catalogos: [catalogo, { ...catalogo, catalogId: 'outro', context: ['INDOOR'] }] }],
    ['outra loja em objeto aninhado', { catalogos: [{ ...catalogo, detalhe: { merchantId: outra } }] }],
    ['categoria preexistente com o mesmo nome', { antes: [{ ...categoria, id: 'antiga' }] }],
  ])('bloqueia antes da escrita quando há %s', async (_, cenario) => {
    const r = await executar(cenario);
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
  });

  it('interrompe o envio se a autorização for revogada depois da consulta', async () => {
    const r = await executar({ revogarApos: categorias });
    expect(r.estado).toBe('FALHA');
    expect(new URL(r.pedidos.at(-1)!.url).pathname).toBe(categorias);
    expect(r.escritas).toEqual([]);
  });

  it('bloqueia a criação de item se a categoria confirmada mudou de template', async () => {
    const r = await executar({ antes: [{ ...categoria, template: 'PIZZA' }] }, [
      { ...etapa, estado: 'CONFIRMADO', recibo: { categoriaId: categoria.id } },
      { etapa: 2, operacao: 'CRIAR_SIMPLES', estado: 'EM_EXECUCAO', recibo: null,
        dados: { nome: 'Produto', descricao: 'Teste', ids: [id(5), id(6)], centavos: 2450 } },
    ]);
    expect(r.estado).toBe('FALHA');
    expect(r.escritas).toEqual([]);
  });

  it('revalida a autorização entre o envio da foto e o PUT do item', async () => {
    const foto = 'data:image/png;base64,' + Buffer.from(PNG_LIMPO).toString('base64');
    const r = await executar({ antes: [categoria], revogarApos: upload }, [
      { ...etapa, estado: 'CONFIRMADO', recibo: { categoriaId: categoria.id } },
      { etapa: 2, operacao: 'CRIAR_SIMPLES', estado: 'EM_EXECUCAO', recibo: null,
        dados: { nome: 'Produto', descricao: 'Teste', ids: [id(5), id(6)], centavos: 2450, foto } },
    ]);
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + upload]);
    expect(JSON.stringify(r.recibo)).not.toContain(foto);
  });

  it.each<[string, Cenario]>([
    ['202 sem categoria na releitura', { post: json({ id: categoria.id }, 202), depois: [] }],
    ['status de erro em HTTP 200', { post: json({ id: categoria.id, status: 'ERROR' }) }],
    ['erro aninhado em HTTP 200', { post: json({ id: categoria.id, resultado: [{ errors: [privado] }] }) }],
    ['catálogo divergente no POST', { post: json({ id: categoria.id, catalogId: 'outro' }) }],
    ['nome divergente no POST', { post: json({ id: categoria.id, name: 'Outro' }) }],
    ['erro na categoria relida', { depois: [{ ...categoria, success: false, errors: [privado] }] }],
    ['template divergente na releitura', { depois: [{ ...categoria, template: 'PIZZA' }] }],
    ['ID divergente na releitura', { depois: [{ ...categoria, id: 'outra' }] }],
    ['perda da resposta por timeout', { post: new FalhaDeRede('tempo-esgotado') }],
  ])('mantém resultado incerto sem reenvio em caso de %s', async (_, cenario) => {
    const r = await executar(cenario);
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
  });

  it('não repete o POST após 401 mesmo que o armazém volte a apresentar o mesmo token', async () => {
    const armazem = armazemEmMemoria();
    const trava = armazem.comTrava.bind(armazem);
    armazem.comTrava = async (appId, operacao) => {
      const anterior = armazem.dados.get(appId);
      const valor = await trava(appId, operacao);
      // Simula uma renovação concorrente entre invalidar o token e consultar o armazém de novo.
      if (anterior && !armazem.dados.has(appId)) armazem.dados.set(appId, { ...anterior, emitidoEm: new Date() });
      return valor;
    };
    const r = await executar({ armazem, post: json(null, 401) });
    expect(r.estado).toBe('INCERTO');
    expect(r.escritas).toEqual(['POST ' + categorias]);
    expect(r.recibo.chamadas.filter(c => c.http === 401)).toHaveLength(1);
  });
});
