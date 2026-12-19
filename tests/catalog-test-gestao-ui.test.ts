import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { lerGestaoCatalogTeste, solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { GestaoCatalogo } from '@/app/rodolfo/(painel)/erp/[slug]/fichas/ofertas-ifood/gestao';
import { solicitarEtapaCatalogo } from '@/app/rodolfo/(painel)/erp/[slug]/fichas/ofertas-ifood/acoes-gestao';
import { JPG_LIMPO, PNG_LIMPO, WEBP_LIMPO } from './erp-fotos-teste';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: vi.fn(), exigirPermissao: vi.fn() }));
vi.mock('@/lib/integracoes/core/gestao-catalog-test', () => ({
  lerGestaoCatalogTeste: vi.fn(), solicitarGestaoCatalogTeste: vi.fn(),
}));

const ctx = {
  parceiro: { slug: 'cozinha-teste' }, sessao: { userId: 'admin-sintetico' },
} as unknown as ContextoDoParceiro;
const ofertaId = 'oferta-sintetica';
type Painel = NonNullable<Awaited<ReturnType<typeof lerGestaoCatalogTeste>>>;
function painel(confirmadas: number): Painel {
  return {
    loja: 'Cozinha de teste', merchantFinal: '9999', categoria: confirmadas ? 'FlowFoods TEST exemplo' : null,
    simples: confirmadas >= 2 ? 'Simples' : null, precoSimples: confirmadas >= 2 ? 1280 : null,
    composto: confirmadas >= 3 ? 'Composto' : null, precoComposto: confirmadas >= 3 ? 2345 : null,
    precoQueijo: confirmadas >= 3 ? 350 : null,
    historico: Array.from({ length: confirmadas }, (_, i) => ({
      etapa: i + 1, estado: 'CONFIRMADO', solicitadoEm: new Date('2026-01-01T12:00:00Z'),
      concluidoEm: new Date('2026-01-01T12:00:01Z'), mensagem: 'Etapa conferida.', http: [201, 200], duracaoMs: 950,
    })),
  };
}

async function tela(dados: Painel | null) {
  vi.mocked(lerGestaoCatalogTeste).mockResolvedValueOnce(dados);
  return renderToStaticMarkup(await GestaoCatalogo({ ctx, ofertaId }));
}

function formulario() {
  const dados = new FormData();
  dados.set('confirmado', 'sim');
  dados.set('preco', '15,25');
  dados.set('nome', ' Item sintético ');
  dados.set('descricao', ' Descrição de teste ');
  return dados;
}
const enviar = (etapa: number, dados = formulario()) => solicitarEtapaCatalogo(ctx.parceiro.slug, ofertaId, etapa, dados);
const arquivo = (bytes: Uint8Array, type: string) => new File([new Uint8Array(bytes)], 'foto-teste', { type });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(exigirParceiro).mockResolvedValue(ctx);
  vi.mocked(solicitarGestaoCatalogTeste).mockResolvedValue({ ok: true, mensagem: 'Registrada.' });
});

describe('painel do catálogo iFood TEST', () => {
  it('não expõe a gestão quando o alvo não está habilitado', async () => {
    expect(await tela(null)).toBe('');
    expect(lerGestaoCatalogTeste).toHaveBeenCalledWith(ctx, ofertaId);
  });

  it.each([
    [1, 'Criar categoria exclusiva de teste'], [2, 'Adicionar item simples'], [3, 'Molho da casa por R$ 1,50'],
    [4, 'Composto, hoje em R$ 23,45'], [5, 'Queijo em Composto, hoje em R$ 3,50'],
    [6, 'Queijo ficará indisponível em Composto'], [7, 'Simples ficará indisponível'],
    [8, 'Composto ficará indisponível'],
  ] as const)('mostra somente a etapa %i com o alvo e a confirmação obrigatória', async (etapa, aviso) => {
    const html = (await tela(painel(etapa - 1))).replaceAll('\u00a0', ' ');
    expect(html).toContain('Cozinha de teste · Loja iFood final 9999');
    expect(html).toContain('Etapa ' + etapa + ' · ');
    expect(html.replace(/<[^>]+>/g, '')).toContain(aviso);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    const confirmacao = html.match(/<input[^>]*name="confirmado"[^>]*>/)?.[0];
    expect(confirmacao).toContain('type="checkbox"');
    expect(confirmacao).toContain('required');
    expect(confirmacao).not.toContain('checked');
    expect(html.match(/<button[^>]*type="submit"[^>]*>/)?.[0]).toContain('disabled');
    expect(html.includes('name="preco"')).toBe(etapa >= 2 && etapa <= 5);
    expect(html.includes('name="foto"')).toBe(etapa === 2 || etapa === 3);
    expect(html).toContain('Atualizar andamento');
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each(['PENDENTE', 'EM_EXECUCAO', 'INCERTO', 'FALHA'])('não permite avançar ou reenviar em %s', async estado => {
    const dados = painel(2);
    dados.historico[1].estado = estado;
    const html = await tela(dados);
    expect(html).not.toContain('<form');
    expect(html).toContain('HTTP 201, 200');
    expect(html).toContain('950 ms');
    expect(html).toContain('09:00:00');
    expect(html).toContain('Atualizar andamento');
  });

  it('impede envio com lacuna no histórico ou sequência concluída', async () => {
    const dados = painel(2);
    dados.historico.shift();
    expect(await tela(dados)).not.toContain('<form');
    const final = await tela(painel(8));
    expect(final).not.toContain('<form');
    expect(final).toContain('Todas as etapas do catálogo TEST foram confirmadas.');
  });
});

describe('ação de gestão do catálogo iFood TEST', () => {
  it.each(['fichas.ver', 'fichas.editar', 'precos.editar', 'integracao.ver'])('bloqueia sem %s', async negada => {
    vi.mocked(exigirPermissao).mockImplementation((contexto, permissao) => {
      expect(contexto).toBe(ctx);
      if (permissao === negada) throw new Error('Sem permissão');
    });
    await expect(enviar(1)).rejects.toThrow('Sem permissão');
    expect(exigirParceiro).toHaveBeenCalledWith(ctx.parceiro.slug);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([0, 1.5, 9, NaN])('descarta a etapa %s', async etapa => {
    expect((await enviar(etapa)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([[], ['on'], ['sim', 'sim']])('exige confirmação única e explícita (%#)', async (...valores) => {
    const dados = formulario();
    dados.delete('confirmado');
    for (const valor of valores) dados.append('confirmado', valor);
    expect((await enviar(1, dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([1, 6, 7, 8])('ignora alvos e valores fornecidos pelo navegador na etapa %i', async etapa => {
    const dados = formulario();
    dados.set('merchantId', 'outra-loja');
    dados.set('ofertaId', 'outra-oferta');
    dados.set('id', 'outro-item');
    expect((await enviar(etapa, dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, etapa, {}, true);
    expect(revalidatePath).toHaveBeenCalledWith('/rodolfo/erp/cozinha-teste/fichas/ofertas-ifood');
  });

  it.each([[4, '0,01', 1], [5, '999,99', 99999], [4, '3,5', 350]] as const)(
    'envia apenas o preço em centavos na etapa %i (%s)', async (etapa, preco, centavos) => {
      const dados = formulario();
      dados.set('preco', preco);
      await enviar(etapa, dados);
      expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, etapa, { centavos }, true);
    },
  );

  it.each(['', '0', '-1', '1.00', '1e2', '0,001', '1000', '999,999'])('recusa o preço %s', async preco => {
    const dados = formulario();
    dados.set('preco', preco);
    expect((await enviar(4, dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([['nome', 'a'.repeat(101)], ['descricao', 'a'.repeat(501)], ['nome', ' '], ['descricao', '<tag>']])(
    'recusa texto inválido em %s (%#)', async (campo, valor) => {
      const dados = formulario();
      dados.set(campo, valor);
      expect((await enviar(2, dados)).ok).toBe(false);
      expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    },
  );

  it.each([[2, PNG_LIMPO, 'image/png'], [3, JPG_LIMPO, 'image/jpeg']] as const)(
    'encaminha os campos do item e a foto local na etapa %i', async (etapa, bytes, tipo) => {
      const dados = formulario();
      dados.set('foto', arquivo(bytes, tipo));
      await enviar(etapa, dados);
      expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, etapa, {
        nome: 'Item sintético', descricao: 'Descrição de teste', centavos: 1525,
        foto: 'data:' + tipo + ';base64,' + Buffer.from(bytes).toString('base64'),
      }, true);
    },
  );

  it('aceita cadastro sem foto nos limites de texto', async () => {
    const dados = formulario();
    dados.set('nome', 'A'.repeat(100));
    dados.set('descricao', 'B'.repeat(500));
    dados.set('foto', new File([], ''));
    expect((await enviar(2, dados)).ok).toBe(true);
    expect(vi.mocked(solicitarGestaoCatalogTeste).mock.calls[0][3]).not.toHaveProperty('foto');
  });

  it.each([2, 3])('aceita campo de foto opcional serializado como texto vazio na etapa %i', async etapa => {
    const dados = formulario();
    dados.set('foto', '');
    expect((await enviar(etapa, dados)).ok).toBe(true);
    expect(vi.mocked(solicitarGestaoCatalogTeste).mock.calls[0][3]).not.toHaveProperty('foto');
  });

  it('recusa arquivo nomeado vazio, excedente, de tipo divergente, repetido ou remoto', async () => {
    const grande = new Uint8Array(240 * 1024 + 1);
    grande.set(PNG_LIMPO);
    const png = arquivo(PNG_LIMPO, 'image/png');
    for (const fotos of [[arquivo(new Uint8Array(), 'image/png')], [arquivo(grande, 'image/png')],
      [arquivo(JPG_LIMPO, 'image/png')], [arquivo(WEBP_LIMPO, 'image/webp')], [png, png], ['', png], ['', ''],
      [' '], ['https://example.invalid/a.png']]) {
      const dados = formulario();
      for (const foto of fotos) dados.append('foto', foto);
      expect((await enviar(3, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it('preserva o bloqueio do núcleo e não reenvia quando a resposta se perde', async () => {
    const bloqueio = { ok: false, mensagem: 'Alvo indisponível.' };
    vi.mocked(solicitarGestaoCatalogTeste).mockResolvedValueOnce(bloqueio).mockRejectedValueOnce(new Error('detalhe interno'));
    expect(await enviar(1)).toEqual(bloqueio);
    const resposta = await enviar(1);
    expect(resposta.ok).toBe(false);
    expect(resposta.mensagem).not.toContain('detalhe interno');
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledTimes(2);
  });
});
