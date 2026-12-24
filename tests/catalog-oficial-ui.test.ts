import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { lerGestaoCatalogTeste, solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { dadosOficiais } from '@/lib/integracoes/ifood/catalog-oficial-plano';
import { GestaoCatalogo } from '@/app/rodolfo/(painel)/erp/[slug]/fichas/ofertas-ifood/gestao';
import { solicitarEtapaOficial } from '@/app/rodolfo/(painel)/erp/[slug]/fichas/ofertas-ifood/acoes-oficial';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: vi.fn(), exigirPermissao: vi.fn() }));
vi.mock('@/lib/integracoes/core/gestao-catalog-test', () => ({
  lerGestaoCatalogTeste: vi.fn(), solicitarGestaoCatalogTeste: vi.fn(),
}));

const slug = 'cozinha-teste';
const ctx = { parceiro: { slug } } as unknown as ContextoDoParceiro;
const ofertaId = 'oferta-sintetica';
type Painel = NonNullable<Awaited<ReturnType<typeof lerGestaoCatalogTeste>>>;
type Oficial = NonNullable<Painel['oficial']>;
function recibo(etapa: number, estado: Oficial['historico'][number]['estado'] = 'CONFIRMADO', tentativa = 1) {
  return { etapa, tentativa, estado, solicitadoEm: new Date('2026-01-01T12:00:00Z'),
    concluidoEm: new Date('2026-01-01T12:00:01Z'), mensagem: 'Recibo de teste.', http: [201, 200], duracaoMs: 950 };
}
function oficial(proxima: number | null): Oficial {
  return { clientId: 'aplicativo-sintetico', proxima, conferir: false,
    historico: Array.from({ length: (proxima ?? 18) - 9 }, (_, i) => recibo(i + 9)) };
}
async function tela(roteiro?: Oficial, anteriores = 8) {
  vi.mocked(lerGestaoCatalogTeste).mockResolvedValueOnce({
    loja: 'Cozinha de teste', merchantFinal: '9999', categoria: 'FlowFoods TEST exemplo',
    simples: 'Simples', precoSimples: 1280, composto: 'Composto', precoComposto: 2345, precoQueijo: 350,
    historico: Array.from({ length: anteriores }, (_, i) => recibo(i + 1)), oficial: roteiro,
  });
  return renderToStaticMarkup(await GestaoCatalogo({ ctx, ofertaId })).replaceAll('\u00a0', ' ');
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(exigirParceiro).mockResolvedValue(ctx);
  vi.mocked(solicitarGestaoCatalogTeste).mockResolvedValue({ ok: true, mensagem: 'Registrada.' });
});

describe('Roteiro oficial no catálogo TEST', () => {
  it('aguarda a liberação do servidor e as oito etapas anteriores antes de mostrar o aplicativo', async () => {
    for (const html of [await tela(), await tela(oficial(9), 7), await tela({ ...oficial(9), clientId: '' })]) {
      expect(html).not.toMatch(/catalogo-oficial|client_id|aplicativo-sintetico|Teste Homologação/);
      expect(html).toContain('Histórico do catálogo');
    }
  });

  it.each([
    [9, 'Criar categoria', []],
    [10, 'Produto Teste · R$ 22,90', ['sanduiche']],
    [11, 'Queijo · R$ 3,50', ['queijo', 'tomate']],
    [12, 'Produto Teste para Produto Teste Especial', ['especial']],
    [13, 'Tomate para Tomate Assado', ['assado']],
    [14, 'De R$ 22,90 para R$ 24,90', []],
    [15, 'De R$ 2,50 para R$ 3,00', []],
    [16, 'Pausar somente Tomate Assado', []],
    [17, 'Pausar Produto Teste Especial', []],
  ] as const)('apresenta a prévia e pede autorização somente da operação %i', async (etapa, texto, fotos) => {
    const html = await tela(oficial(etapa));
    for (const trecho of ['Teste Homologação', 'Aplicativo TEST · client_id', 'aplicativo-sintetico',
      'Horário do computador', 'Testes anteriores · 8 de 8', 'FlowFoods TEST exemplo', texto]) {
      expect(html).toContain(trecho);
    }
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html.match(/<img\b/g) ?? []).toHaveLength(fotos.length);
    for (const foto of fotos) expect(html).toContain('/catalogo-test/' + foto + '.jpg');
    if (etapa === 11) expect(html).toContain('Tomate · R$ 2,50');
    const campo = html.match(/<input[^>]*name="confirmado"[^>]*>/)?.[0];
    expect(campo).toContain('value="enviar-' + etapa + '"');
    expect(campo).toContain('required');
    expect(campo).not.toContain('checked');
    expect(html.match(/<button[^>]*type="submit"[^>]*>/)?.[0]).toContain('disabled');
    expect(html).not.toMatch(/type="file"|name="preco"/);
  });

  it('só permite leitura para a operação incerta e mantém ambos os recibos depois de conferida', async () => {
    const roteiro = oficial(11);
    roteiro.historico.push(recibo(11, 'INCERTO'));
    expect(await tela(roteiro)).not.toContain('<form');
    const html = await tela({ ...roteiro, conferir: true });
    expect(html).toContain('value="conferir-11"');
    expect(html).toContain('sem repetir o envio');
    expect(html).not.toMatch(/value="enviar-|<img\b/);
    roteiro.historico.push(recibo(11, 'CONFIRMADO', 2));
    const proxima = await tela({ ...roteiro, proxima: 12 });
    for (const texto of ['Sem confirmação', 'Conferência por leitura', 'HTTP 201, 200', '950 ms', 'value="enviar-12"']) {
      expect(proxima).toContain(texto);
    }
  });

  it.each(['PENDENTE', 'EM_EXECUCAO', 'FALHA'] as const)('bloqueia reenvio em %s', async estado => {
    const roteiro = oficial(12);
    roteiro.historico.push(recibo(12, estado));
    const html = await tela({ ...roteiro, proxima: null });
    expect(html).not.toContain('<form');
    expect(html).toContain(estado === 'FALHA' ? 'Envio bloqueado' : 'Aguardando o recibo');
    expect(html).toContain('Atualizar andamento');
  });

  it('não oferece envio em caso de divergência ou fim do fluxo', async () => {
    for (const dados of [{ ...oficial(9), proxima: 10 }, { ...oficial(9), conferir: true },
      { ...oficial(10), proxima: null }, { ...oficial(14), proxima: 13 }]) {
      expect(await tela(dados)).not.toContain('<form');
    }
    const html = await tela(oficial(null));
    expect(html).toContain('3 de 3 cenários');
    expect(html).toContain('confirmados pelo ERP');
    expect(html).not.toMatch(/<form|aria-current="step"/);
  });
});

function formulario(etapa: number, conferir = false) {
  const dados = new FormData();
  dados.set('confirmado', (conferir ? 'conferir-' : 'enviar-') + etapa);
  return dados;
}
const enviar = (etapa: number, conferir = false, dados = formulario(etapa, conferir)) =>
  solicitarEtapaOficial(slug, ofertaId, etapa, conferir, dados);

describe('Ação do roteiro oficial', () => {
  it('valida as permissões e define os preços no servidor', async () => {
    for (const [n, entrada] of [[9, {}], [14, { centavos: 2490 }], [15, { centavos: 300 }], [16, {}], [17, {}]] as const) {
      expect(await enviar(n)).toEqual({ ok: true, mensagem: 'Registrada.' });
      expect(solicitarGestaoCatalogTeste).toHaveBeenLastCalledWith(ctx, ofertaId, n, entrada, true);
    }
    expect(exigirParceiro).toHaveBeenCalledWith(slug);
    expect(vi.mocked(exigirPermissao).mock.calls.slice(0, 4).map(c => c[1])).toEqual([
      'fichas.ver', 'fichas.editar', 'precos.editar', 'integracao.ver',
    ]);
    expect(revalidatePath).toHaveBeenCalledWith('/rodolfo/erp/cozinha-teste/fichas/ofertas-ifood');
  });

  it('usa apenas os JPEG fictícios aprovados e na ordem das opções', async () => {
    async function foto(nome: string) {
      const bytes = await readFile('public/catalogo-test/' + nome + '.jpg');
      return 'data:image/jpeg;base64,' + bytes.toString('base64');
    }
    for (const [n, nome] of [[10, 'sanduiche'], [11, 'queijo'], [12, 'especial'], [13, 'assado']] as const) {
      expect((await enviar(n)).ok).toBe(true);
      const entrada = { foto: await foto(nome), ...(n === 11 ? { segundaFoto: await foto('tomate') } : {}) };
      expect(solicitarGestaoCatalogTeste).toHaveBeenLastCalledWith(ctx, ofertaId, n, entrada, true);
      // Exercita também o validador de upload do catálogo com os bytes exatos da implantação.
      expect(Object.keys(dadosOficiais(n, entrada, randomUUID()))).toEqual(Object.keys(entrada));
    }
  });

  it('manda apenas a intenção de conferir quando há dúvida', async () => {
    for (const n of [9, 11, 14, 16]) {
      expect((await enviar(n, true)).ok).toBe(true);
      expect(solicitarGestaoCatalogTeste).toHaveBeenLastCalledWith(ctx, ofertaId, n, { conferir: true }, true);
    }
  });

  it('recusa autorização ausente, duplicada, de outra ação ou acompanhada de dados do cliente', async () => {
    for (const campo of ['confirmado', 'foto', 'centavos', 'ofertaId', 'appId', 'clientId', 'merchantId', 'usuarioId', 'lojaId', 'categoriaId']) {
      const dados = formulario(10);
      dados.append(campo, 'enviar-10');
      expect((await enviar(10, false, dados)).ok).toBe(false);
    }
    for (const etapa of [8, 18, 9.5]) expect((await enviar(etapa)).ok).toBe(false);
    expect((await enviar(10, false, new FormData())).ok).toBe(false);
    expect((await enviar(10, false, formulario(11))).ok).toBe(false);
    expect((await enviar(10, true, formulario(10))).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('não reenvia nem mostra informações internas diante de resposta desconhecida', async () => {
    vi.mocked(solicitarGestaoCatalogTeste).mockRejectedValueOnce(new Error('mensagem interna'));
    const resposta = await enviar(11);
    expect(resposta.ok).toBe(false);
    expect(resposta.mensagem).not.toContain('mensagem interna');
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledTimes(1);
  });
});
