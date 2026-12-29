import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Visao } from '@/lib/erp/visao';
import type { ResumoPausas } from '@/lib/integracoes/core/itens-pausados';

const atual = vi.hoisted(() => ({
  ctx: {
    parceiro: { id: 'casa', homologacaoDeIntegracao: false },
    cliente: { parceiroId: 'casa' },
    alcance: { nivel: 'LOJA', lojas: ['centro'], permissoes: new Set<string>() },
  },
  visao: { tipo: 'rede' } as Visao,
  modulo: vi.fn(), ler: vi.fn(), capacidades: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: (destino: string) => { throw new Error(destino); } }));
vi.mock('@/lib/erp/contexto', () => ({
  exigirParceiroDaSessao: async () => atual.ctx,
  exigirPermissaoNaPagina: (_ctx: unknown, p: string) => {
    if (!atual.ctx.alcance.permissoes.has(p)) throw new Error(p);
  },
  visaoDaRequisicao: async () => ({ visao: atual.visao }),
}));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: atual.modulo }));
vi.mock('@/lib/integracoes/core/itens-pausados', () => ({ lerItensPausados: atual.ler }));
vi.mock('@/lib/integracoes/core/do-parceiro', () => ({
  integracoesParaOParceiro: async () => [], capacidadesIfoodPorLoja: atual.capacidades,
}));
vi.mock('@/lib/integracoes/core/situacao-analytics', () => ({ lerSituacaoAnalyticsDaLoja: async () => ({ ok: false }) }));
vi.mock('@/components/erp/telas/integracoes/tela-integracoes', () => ({ TelaIntegracoes: () => null }));
vi.mock('@/components/erp/telas/integracoes/painel-situacao-analytics', () => ({ PainelSituacaoAnalytics: () => null }));

import Pausas from '@/app/erp/integracoes/itens-pausados/page';
import Central from '@/app/erp/integracoes/page';

const opcoes = [{ fonte: 'a', loja: 'Centro', vitrine: 'Almoço' }, { fonte: 'b', loja: 'Centro', vitrine: 'Almoço' }];
const semLeitura = { selecionada: null, observadoEm: null, resumo: null };
const observadoEm = new Date('2026-12-23T01:05:00.000Z');
const resumo: ResumoPausas = {
  totalItens: 2,
  categorias: [{ nome: 'Pratos', total: 2, pausada: true }, { nome: 'Extras', total: 0, pausada: true }],
  itens: [
    { nome: 'Feijão', codigo: 'F01', categoria: 0, itemPausado: true, contexto: 'padrao', pendente: false },
    { nome: null, codigo: null, categoria: 0, itemPausado: false, contexto: 'ambiguo', pendente: true },
  ],
};
const pagina = async (busca: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(await Pausas({ searchParams: Promise.resolve(busca) }));

beforeEach(() => {
  atual.ctx.alcance.permissoes = new Set(['integracao.ver', 'fichas.ver']);
  atual.ctx.parceiro.homologacaoDeIntegracao = false;
  atual.visao = { tipo: 'loja', nome: 'Centro', lojaId: 'centro' };
  atual.ler.mockReset().mockResolvedValue({ ...semLeitura, opcoes: [] });
  atual.modulo.mockReset().mockResolvedValue(true);
  atual.capacidades.mockReset().mockResolvedValue([{ modulosCadastrados: ['CATALOG'] }]);
});

describe('Central de itens pausados do ERP', () => {
  it.each(['integracao.ver', 'fichas.ver'])('bloqueia a URL direta sem %s', async permissao => {
    atual.ctx.alcance.permissoes.delete(permissao);
    await expect(pagina()).rejects.toThrow(permissao);
    expect(atual.ler).not.toHaveBeenCalled();
  });

  it('não consulta a vitrine quando a integração não está liberada', async () => {
    atual.modulo.mockResolvedValue(false);
    await expect(pagina()).rejects.toThrow('/erp?sem-modulo=integracao');
    expect(atual.modulo).toHaveBeenCalledWith(atual.ctx.cliente, 'integracao');
    expect(atual.ler).not.toHaveBeenCalled();
  });

  it('mostra o atalho mesmo sem faturamento e conserva a loja, mas respeita fichas, ambiente e módulo', async () => {
    const central = async () => renderToStaticMarkup(await Central({ searchParams: Promise.resolve({ loja: 'centro' }) }));
    const rota = '/erp/integracoes/itens-pausados?loja=centro';
    const html = await central();
    expect(html).toContain(rota);
    expect(html).not.toContain('/erp/integracoes/financial');
    atual.ctx.alcance.permissoes.delete('fichas.ver');
    expect(await central()).not.toContain(rota);
    atual.ctx.alcance.permissoes.add('fichas.ver');
    atual.ctx.parceiro.homologacaoDeIntegracao = true;
    expect(await central()).not.toContain(rota);
    atual.ctx.parceiro.homologacaoDeIntegracao = false;
    atual.capacidades.mockResolvedValue([]);
    expect(await central()).not.toContain(rota);
  });

  it('respeita a visão da sessão e não escolhe parceiro pela URL', async () => {
    const html = await pagina({ parceiroId: 'outro', ambiente: 'TEST' });
    expect(atual.ler).toHaveBeenCalledExactlyOnceWith(atual.ctx, { loja: 'centro', fonte: undefined });
    expect(html).toContain('Nenhuma vitrine disponível');
    expect(html).not.toContain('Ofertas afetadas');
    atual.visao = { tipo: 'nenhuma' };
    await pagina({ loja: 'centro' });
    expect(atual.ler).toHaveBeenLastCalledWith(atual.ctx, { loja: null, fonte: undefined });
  });

  it('exige seleção entre homônimas, conserva a loja e avisa de fonte antiga sem abrir outra', async () => {
    atual.ler.mockResolvedValue({ ...semLeitura, opcoes });
    const html = await pagina({ loja: 'centro' });
    expect(html).toContain('Selecione uma vitrine');
    expect(html).toContain('method="get"');
    expect(html).toContain('name="loja" value="centro"');
    expect(html).toContain('Centro · Almoço · Vitrine 1');
    expect(html).toContain('Centro · Almoço · Vitrine 2');
    expect(html).toContain('/erp/integracoes?loja=centro');
    expect(await pagina({ fonte: 'antiga' })).toContain('A vitrine selecionada está indisponível.');
    expect(atual.ler).toHaveBeenLastCalledWith(atual.ctx, { loja: 'centro', fonte: 'antiga' });
  });

  it('diferencia falta de dados e consulta válida sem ofertas afetadas', async () => {
    const escolha = { ...semLeitura, opcoes, selecionada: 'b' };
    atual.ler.mockResolvedValue(escolha);
    const antes = await pagina({ fonte: 'b' });
    expect(antes).toContain('Leitura do cardápio indisponível.');
    expect(antes).not.toContain('Ofertas afetadas');
    atual.ler.mockResolvedValue({ ...escolha, observadoEm, resumo: { totalItens: 0, itens: [], categorias: [] } });
    expect(await pagina({ fonte: 'b' })).toContain('Nenhuma oferta afetada nesta leitura.');
  });

  it('mostra observação histórica, lacunas, categorias vazias e dupla pausa sem duplicar a oferta', async () => {
    atual.ler.mockResolvedValue({ opcoes: [opcoes[0]], selecionada: 'a', observadoEm, resumo });
    const html = await pagina();
    expect(html.match(/<h3[^>]*>Feijão<\/h3>/g)).toHaveLength(1);
    for (const texto of ['22/12/2026', '22:05', 'Brasília', 'Extras · 0 itens', 'Código F01', 'Item sem nome',
      'Contexto ambíguo', 'Identificação pendente', 'Item pausado', 'Categoria pausada', 'Tipo de pausa',
      'Buscar por nome ou código', 'estoque zerado', 'restrição de horário', 'Grupos de adicionais']) {
      expect(html).toContain(texto);
    }
    expect(html).not.toMatch(/<form|Reativar|Sincronizar|Atualizar cardápio/i);
  });

  it('limita a primeira página a vinte ofertas', async () => {
    const itens = Array.from({ length: 21 }, (_, i) => ({ ...resumo.itens[0], nome: 'Prato ' + (i + 1) }));
    atual.ler.mockResolvedValue({ opcoes, selecionada: 'a', observadoEm, resumo: {
      totalItens: 21, categorias: [{ nome: 'Pratos', total: 21, pausada: false }], itens,
    } });
    const html = await pagina({ fonte: 'a' });
    expect(html).toContain('Página 1 de 2');
    expect(html).toContain('Prato 20');
    expect(html).not.toContain('Prato 21');
  });
});
