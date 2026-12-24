import { createHash, randomUUID } from 'node:crypto';
import type { GestaoCatalogTest } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { lerGestaoCatalogTeste, solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { dadosCatalogTeste, etapasCatalog } from '@/lib/integracoes/ifood/catalog-test-plano';
import { JPG_LIMPO } from './erp-fotos-teste';

const buscarApp = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({ prisma: { integracaoApp: { findUnique: buscarApp } } }));

const imagem = 'data:image/jpeg;base64,' + Buffer.from(JPG_LIMPO).toString('base64');
const operacoes = [
  'OFICIAL_CATEGORIA', 'OFICIAL_ITEM', 'OFICIAL_GRUPO', 'OFICIAL_EDITAR_ITEM', 'OFICIAL_EDITAR_OPCAO',
  'OFICIAL_PRECO_ITEM', 'OFICIAL_PRECO_OPCAO', 'OFICIAL_PAUSAR_OPCAO', 'OFICIAL_PAUSAR_ITEM',
];
function entrada(etapa: number) {
  switch (etapa) {
    case 10: case 12: case 13: return { foto: imagem };
    case 11: return { foto: imagem, segundaFoto: imagem };
    case 14: return { centavos: 2490 };
    case 15: return { centavos: 300 };
    default: return {};
  }
}

type Pedido = Omit<GestaoCatalogTest, 'id' | 'estado' | 'solicitadoEm' | 'iniciadoEm' | 'concluidoEm' | 'recibo'>;

// Substitui apenas os acessos de persistência. As regras de contexto, destino, fila, fotos e plano são as de produção.
function ambiente() {
  const parceiroId = 'rede-teste', usuarioId = 'autor-teste', ofertaId = 'oferta-teste';
  const app = { id: 'app-teste', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', clientId: randomUUID(),
    nomeDoSegredo: 'NOME_RESERVADO' };
  buscarApp.mockReset().mockResolvedValue(app);
  const merchantId = randomUUID(), categoriaId = randomUUID();
  const origem = { appId: app.id, merchantId, conexaoId: 'conexao-teste', consultaSha256: 'a'.repeat(64),
    atual: true, lojaId: 'loja-teste', marcaId: 'marca-teste' };
  const identidade = [parceiroId, ofertaId, app.id, merchantId, usuarioId];
  const env = { IFOOD_CATALOG_TEST_ALVO: 'sha256:' + createHash('sha256').update(JSON.stringify(identidade)).digest('hex') };
  const vinculo = { parceiroId, usuarioId, ofertaId, conexaoId: origem.conexaoId, consultaSha256: origem.consultaSha256 };
  const fila: GestaoCatalogTest[] = etapasCatalog.map(([operacao], i) => {
    const etapa = i + 1;
    const dados = dadosCatalogTeste(etapa, etapa === 2 || etapa === 3
      ? { nome: 'Produto anterior', descricao: 'Exemplo', centavos: 1790 }
      : etapa === 4 || etapa === 5 ? { centavos: 250 } : {});
    return { ...vinculo, id: randomUUID(), etapa, tentativa: 1, operacao, estado: 'CONFIRMADO',
      solicitadoEm: new Date(), iniciadoEm: new Date(), concluidoEm: new Date(), dados: JSON.parse(JSON.stringify(dados)),
      recibo: { mensagem: 'Etapa anterior.', chamadas: [{ http: 200 }], ...(etapa === 1 ? { categoriaId: randomUUID() } : {}) } };
  });
  const criar = vi.fn(async ({ data }: { data: Pedido }) => {
    const linha = { ...data, id: randomUUID(), estado: 'PENDENTE', solicitadoEm: new Date(),
      iniciadoEm: null, concluidoEm: null, recibo: null };
    fila.push(linha);
    return linha;
  });
  const tx = {
    parceiroId,
    sql: vi.fn(async (partes: TemplateStringsArray) => partes[0].includes('erp_catalog_origens_test') ? [origem] : []),
    ofertaCatalogFicha: { findFirst: vi.fn(async () => origem) },
    loja: { findFirst: vi.fn(async () => ({ nome: 'Loja de teste' })) },
    gestaoCatalogTest: { findMany: vi.fn(async () => [...fila]), create: criar },
  };
  const ctx = { alcance: { nivel: 'FLOWFOODS' }, podeEscrever: true, sessao: { userId: usuarioId },
    parceiro: { id: parceiroId, status: 'ATIVO', homologacaoDeIntegracao: true },
    cliente: { parceiroId, somenteLeitura: false, transacao: async (f: (cliente: typeof tx) => unknown) => f(tx) },
  } as unknown as ContextoDoParceiro;
  function concluir(estado = 'CONFIRMADO') {
    const linha = fila.at(-1)!;
    const n = linha.etapa;
    const imagens = n === 11 ? [merchantId + '/opcao1.jpg', merchantId + '/opcao2.jpg']
      : [merchantId + '/foto' + n + '.jpg'];
    linha.iniciadoEm = new Date();
    linha.concluidoEm = new Date();
    linha.estado = estado;
    linha.recibo = { mensagem: 'Resultado de teste.', chamadas: [{ http: 200 }, { http: null }], duracaoMs: 90,
      ...(n === 9 ? { categoriaId } : {}), ...(n >= 10 && n <= 13 ? { imagens } : {}), ...(n>=12?{vinculos:[]}:{}),
      ...(estado === 'INCERTO' && n >= 15 && { raizes: {
        precoItem: 2290, ...(n >= 16 && { precoOpcao: 250 }), ...(n === 17 && { statusOpcao: 'AVAILABLE' }),
      } }) };
  }
  return { app, origem, fila, concluir, criar, vinculo, env, ctx,
    ler: () => lerGestaoCatalogTeste(ctx, ofertaId, env),
    pedir: (n: number, dados: unknown = entrada(n), confirmado = true) =>
      solicitarGestaoCatalogTeste(ctx, ofertaId, n, dados, confirmado, env) };
}

describe('Serviço de gestão do catálogo oficial TEST', () => {
  it('só retoma com confirmação distinta após uma falha transitória exclusivamente de leitura',async()=>{
    const {pedir,ler,concluir,fila}=ambiente();
    for(let n=9;n<14;n++){expect((await pedir(n)).ok).toBe(true);concluir();}
    expect((await pedir(14)).ok).toBe(true);
    concluir('FALHA');
    const escrita=fila.at(-1)!;
    const chamadas=['lojas','catálogos','categorias'].map((etapa,i)=>({etapa,metodo:'GET',http:i===2?502:200,
      ms:30,requestId:null,inicio:new Date(1000*i).toISOString(),tentativa:1}));
    const recibo={mensagem:'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.',chamadas};
    for(const ultima of [{http:200},{http:403},{http:429},{http:null},{metodo:'PATCH'},{metodo:'PUT'},
      {tentativa:2},{ms:-1},{inicio:'inválido'},{requestId:'inválido'},{etapa:'escrita'}]) {
      escrita.recibo={...recibo,chamadas:[...chamadas.slice(0,2),{...chamadas[2],...ultima}]};
      expect((await pedir(14,{retomar:true})).ok).toBe(false);
    }
    escrita.recibo=recibo;
    expect((await ler())?.oficial).toMatchObject({retomar:true,conferir:false,proxima:14});
    expect((await pedir(14)).ok).toBe(false);
    expect((await pedir(14,{retomar:true,centavos:2490})).ok).toBe(false);
    expect((await pedir(14,{conferir:true})).ok).toBe(false);
    expect((await pedir(14,{retomar:true})).ok).toBe(true);
    expect(fila.at(-1)).toMatchObject({tentativa:2,operacao:'OFICIAL_PRECO_ITEM',dados:escrita.dados});
    expect((await ler())?.oficial?.historico.at(-1)?.retomada).toBe(true);
    expect((await pedir(14,{retomar:true})).ok).toBe(false);
    concluir('INCERTO');
    expect((await pedir(14,{retomar:true})).ok).toBe(false);
    expect((await pedir(14,{conferir:true})).ok).toBe(true);
    expect(fila.at(-1)).toMatchObject({tentativa:3,operacao:'OFICIAL_CONFERIR'});
    concluir();
    expect((await ler())?.oficial?.proxima).toBe(15);
    expect(escrita.recibo).toEqual(recibo);
  });
  it.each([false, true])('preserva as oito etapas e atravessa o roteiro uma vez, com conferência %s', async conferir => {
    const { ler, pedir, concluir, fila, app, origem, criar, vinculo } = ambiente();
    const base = structuredClone(fila);
    for (let n = 9; n <= 17; n++) {
      const painel = await ler();
      expect(painel?.historico).toHaveLength(8);
      expect(painel?.oficial).toMatchObject({ clientId: app.clientId, proxima: n, conferir: false });
      expect((await pedir(n, { conferir: true })).ok).toBe(false);
      expect((await pedir(n)).ok).toBe(true);
      const escrita = fila.at(-1)!;
      expect(escrita).toMatchObject({ ...vinculo, etapa: n, tentativa: 1, operacao: operacoes[n - 9], estado: 'PENDENTE' });
      expect((await ler())?.oficial?.proxima).toBeNull();
      expect((await pedir(n)).ok).toBe(false);
      expect((await pedir(n + 1)).ok).toBe(false);
      if (conferir) {
        concluir('INCERTO');
        const preservada = structuredClone(escrita);
        expect((await ler())?.oficial).toMatchObject({ proxima: n, conferir: true });
        expect((await pedir(n)).ok).toBe(false);
        expect((await pedir(n, { conferir: true, centavos: 1 })).ok).toBe(false);
        expect((await pedir(n, { conferir: true })).ok).toBe(true);
        expect(fila.at(-1)).toMatchObject({ ...vinculo, etapa: n, tentativa: 2, operacao: 'OFICIAL_CONFERIR',
          estado: 'PENDENTE', dados: escrita.dados });
        expect((await pedir(n, { conferir: true })).ok).toBe(false);
        expect(fila.at(-2)).toEqual(preservada);
      }
      concluir();
    }
    const final = await ler();
    expect(final?.oficial).toMatchObject({ proxima: null, conferir: false });
    expect(final?.oficial?.historico.at(-1)).toMatchObject({ etapa: 17, estado: 'CONFIRMADO', http: [200], duracaoMs: 90 });
    expect(final?.oficial?.historico).toHaveLength(conferir ? 18 : 9);
    for (const campo of [app.nomeDoSegredo, origem.merchantId, origem.conexaoId, 'data:image', 'categoriaId', 'imagens']) {
      expect(JSON.stringify(final)).not.toContain(campo);
    }
    expect((await pedir(17)).ok).toBe(false);
    expect((await pedir(8)).ok).toBe(false);
    expect(criar).toHaveBeenCalledTimes(conferir ? 18 : 9);
    expect(fila.slice(0, 8)).toEqual(base);
  });

  it.each([15, 16, 17])('não libera a conferência da etapa %i sem as raízes da prévia', async etapa => {
    const { pedir, concluir, ler, fila } = ambiente();
    for (let n = 9; n <= etapa; n++) {
      expect((await pedir(n)).ok).toBe(true);
      concluir(n === etapa ? 'INCERTO' : 'CONFIRMADO');
    }
    const original = fila.at(-1)!;
    const recibo = original.recibo as Record<string, unknown>;
    for (const raizes of [undefined, {}, { precoItem: 2345 }, { precoItem: 2290, statusOpcao: 'AVAILABLE' }]) {
      original.recibo = JSON.parse(JSON.stringify({ ...recibo, raizes }));
      expect((await ler())?.oficial).toMatchObject({ proxima: null, conferir: false });
      expect((await pedir(etapa, { conferir: true })).ok).toBe(false);
      expect((await pedir(etapa)).ok).toBe(false);
    }
  });

  it('não libera o painel ou a fila antes das oito confirmações', async () => {
    const { ler, pedir, fila, criar } = ambiente();
    fila[7].estado = 'INCERTO';
    expect((await ler())?.oficial).toBeUndefined();
    expect((await pedir(9)).ok).toBe(false);
    fila.pop();
    expect((await ler())?.oficial).toBeUndefined();
    expect((await pedir(9)).ok).toBe(false);
    expect(buscarApp).not.toHaveBeenCalled();
    expect(criar).not.toHaveBeenCalled();
  });

  it('não expõe o identificador e não enfileira quando o aplicativo é inválido ou divergente', async () => {
    const { app, ler, pedir, criar } = ambiente();
    for (const substituto of [null, { ...app, id: 'outro' }, { ...app, ambiente: 'PRODUCAO' },
      { ...app, categoria: 'PROFISSIONAL' }, { ...app, clientId: 'dado-invalido' }]) {
      buscarApp.mockResolvedValue(substituto);
      const painel = await ler();
      expect(painel?.historico).toHaveLength(8);
      expect(painel?.oficial).toBeUndefined();
      expect(JSON.stringify(painel)).not.toContain(app.clientId);
      expect((await pedir(9)).ok).toBe(false);
    }
    expect(criar).not.toHaveBeenCalled();
  });

  it.each(['usuarioId', 'conexaoId', 'consultaSha256'] as const)('recusa recibo de outra origem em %s', async campo => {
    const { ler, pedir, concluir, fila, criar } = ambiente();
    expect((await pedir(9)).ok).toBe(true);
    concluir();
    fila.at(-1)![campo] = 'divergente';
    expect(await ler()).toBeNull();
    expect((await pedir(10)).ok).toBe(false);
    expect(criar).toHaveBeenCalledOnce();
  });

  it('recusa destino diferente, oferta desatualizada ou parceiro sem habilitação', async () => {
    const { ler, pedir, env, origem, ctx, criar } = ambiente();
    async function bloquear() {
      expect(await ler()).toBeNull();
      expect((await pedir(9)).ok).toBe(false);
    }
    const alvo = env.IFOOD_CATALOG_TEST_ALVO;
    env.IFOOD_CATALOG_TEST_ALVO = 'sha256:' + 'f'.repeat(64);
    await bloquear();
    env.IFOOD_CATALOG_TEST_ALVO = alvo;
    origem.atual = false;
    await bloquear();
    origem.atual = true;
    Object.assign(ctx.parceiro, { homologacaoDeIntegracao: false });
    await bloquear();
    expect(criar).not.toHaveBeenCalled();
  });

  it('bloqueia saltos, falta de confirmação, imagens inválidas, preços fora do roteiro e pausas com campos extras', async () => {
    const { pedir, concluir, criar } = ambiente();
    expect((await pedir(9, {}, false)).ok).toBe(false);
    expect((await pedir(10)).ok).toBe(false);
    expect((await pedir(9, { ids: [randomUUID()] })).ok).toBe(false);
    for (let n = 9; n < 17; n++) {
      expect((await pedir(n)).ok).toBe(true);
      concluir();
      expect((await pedir(n + 1, n === 10 ? { foto: imagem } : n < 13 ? { foto: 'arquivo.jpg' } : { centavos: 1 })).ok).toBe(false);
    }
    expect(criar).toHaveBeenCalledTimes(8);
  });

  it.each(['FALHA', 'INCERTO'])('a leitura final %s não permite reenviar a categoria', async estado => {
    const { pedir, concluir, ler, criar } = ambiente();
    expect((await pedir(9)).ok).toBe(true);
    concluir('INCERTO');
    expect((await pedir(9, { conferir: true })).ok).toBe(true);
    concluir(estado);
    expect((await ler())?.oficial).toMatchObject({ proxima: null, conferir: false });
    expect((await pedir(9, { conferir: true })).ok).toBe(false);
    expect((await pedir(9)).ok).toBe(false);
    expect((await pedir(10)).ok).toBe(false);
    expect(criar).toHaveBeenCalledTimes(2);
  });
});
