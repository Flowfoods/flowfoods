import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
import { ALCANCE_FLOWFOODS, ErroDePermissao } from '@/lib/erp/permissoes';
import { filtrarInventario, previaInventario } from '@/lib/erp/previa-inventario';
import CatalogoNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/catalogo/page';

const { exigirParceiro, lerInventarioSalvo, listar } = vi.hoisted(() => ({
  exigirParceiro: vi.fn(), lerInventarioSalvo: vi.fn(), listar: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', async () => ({
  exigirParceiro, exigirPermissao: (await import('@/lib/erp/permissoes')).exigirPermissao,
}));
vi.mock('@/lib/integracoes/core/inventario-salvo', () => ({ lerInventarioSalvo }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404'); } }));

const item = {
  id: 'privado-item', produtoId: 'privado-produto', itemContextoId: 'privado-contexto', nome: 'Pão de queijo',
  nomeProduto: 'Porção pequena', codigoExterno: 'ABC-123', status: 'AVAILABLE',
} as const;
const dados: Inventario = {
  catalogoId: 'privado-catalogo', grupoId: 'privado-grupo', categorias: [
    { id: 'privado-01', nome: 'Lanches', status: 'AVAILABLE', itens: [item] },
    { id: 'privado-02', nome: 'Bebidas', status: 'UNAVAILABLE', itens: [] },
    { id: 'privado-03', nome: 'Lanches', status: 'UNAVAILABLE', itens: [
      { ...item, id: 'privado-outro', nome: null, codigoExterno: null, itemContextoId: null, status: 'UNAVAILABLE' },
    ] },
  ],
};
const previa = previaInventario(dados);

describe('Revisão local de catálogo', () => {
  it('preserva categorias vazias, homônimos e itens sem nome e omite identificadores', () => {
    expect(previa.categorias.map(c => c.total)).toEqual([1, 0, 1]);
    expect(previa.itens.map(i => i.disponivel)).toEqual([true, false]);
    expect(JSON.stringify(previa)).not.toContain('privado-');
    expect(filtrarInventario(previa, '1', '')).toEqual([]);
    expect(filtrarInventario(previa, '2', 'porcao')).toEqual([previa.itens[1]]);
    expect(filtrarInventario(previa, '0', '')).toEqual([previa.itens[0]]);
  });

  it('busca pelo item, produto e código sem selecionar um vínculo', () => {
    expect(filtrarInventario(previa, '', ' PAO   de ')).toEqual([previa.itens[0]]);
    expect(filtrarInventario(previa, '', 'porcao')).toHaveLength(2);
    expect(filtrarInventario(previa, '', 'abc-12')).toEqual([previa.itens[0]]);
    expect(filtrarInventario(previa, '', 'privado')).toEqual([]);
  });
});

const parceiro = { id: 'privado-parceiro', slug: 'exemplo', nome: 'Exemplo', status: 'ATIVO', homologacaoDeIntegracao: false };
const ctx = { parceiro, cliente: { parceiroId: parceiro.id, produtoVenda: { findMany: listar } }, alcance: ALCANCE_FLOWFOODS };
const salvo = {
  dados, loja: 'Loja exemplo', lojaId: 'privado-loja', marcaId: 'privado-marca', merchantId: 'privado-merchant',
  observadoEm: new Date('2026-01-02T16:30:00Z'),
};
function abrir(modulo: string | string[] = 'modulo') {
  return CatalogoNoNivel1({ params: Promise.resolve({ slug: parceiro.slug }), searchParams: Promise.resolve({ modulo }) });
}

describe('Catálogo no nível 1', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exigirParceiro.mockResolvedValue(ctx);
    lerInventarioSalvo.mockResolvedValue(salvo);
    listar.mockResolvedValue([{
      id: 'privado-produto-erp', marcaId: salvo.marcaId, nome: 'Produto interno', codigoExterno: item.codigoExterno,
      fichaId: 'privado-ficha', ficha: { nome: 'Ficha candidata' },
    }]);
  });

  it('limita candidatos à marca ou rede, sem selecionar mesmo com código igual', async () => {
    const html = renderToStaticMarkup(await abrir());
    expect(lerInventarioSalvo).toHaveBeenCalledWith(ctx, 'modulo');
    expect(listar).toHaveBeenCalledWith(expect.objectContaining({ where: {
      OR: [{ marcaId: salvo.marcaId }, { marcaId: null }], ativo: true, ficha: { ativa: true, tipo: 'PRATO' },
      canais: { none: { canal: 'IFOOD', ativo: false } },
    } }));
    expect(html).toContain('02/01/2026');
    expect(html).toContain('13:30');
    expect(html).toContain('Comparar ficha');
    expect(html).toContain('Nenhum vínculo é salvo');
    expect(html).not.toMatch(/privado-|Ficha candidata|<form|type="submit"/);
  });

  it('não mistura produtos de marcas em loja sem marca', async () => {
    lerInventarioSalvo.mockResolvedValue({ ...salvo, marcaId: null });
    listar.mockResolvedValue([]);
    const html = renderToStaticMarkup(await abrir());
    expect(listar.mock.calls[0][0].where.OR).toEqual([{ marcaId: null }]);
    expect(html).toContain('Nenhum produto elegível');
    expect(html).not.toContain('Comparar ficha');
  });

  it('recusa parâmetro ambíguo, contexto divergente, homologação e nível de parceiro antes da leitura', async () => {
    await expect(abrir(['a', 'b'])).rejects.toThrow('404');
    for (const alteracao of [
      { parceiro: { ...parceiro, id: 'outro' } }, { parceiro: { ...parceiro, homologacaoDeIntegracao: true } },
      { parceiro: { ...parceiro, status: 'SUSPENSO' } }, { alcance: { ...ctx.alcance, nivel: 'PARCEIRO' } },
    ]) {
      exigirParceiro.mockResolvedValue({ ...ctx, ...alteracao });
      await expect(abrir()).rejects.toThrow('404');
    }
    expect(lerInventarioSalvo).not.toHaveBeenCalled();
  });

  it('exige as duas permissões e o alcance da loja antes de carregar os produtos', async () => {
    for (const unica of ['integracao.ver', 'fichas.ver']) {
      exigirParceiro.mockResolvedValue({ ...ctx, alcance: { ...ctx.alcance, permissoes: new Set([unica]) } });
      await expect(abrir()).rejects.toThrow(ErroDePermissao);
    }
    expect(lerInventarioSalvo).not.toHaveBeenCalled();
    exigirParceiro.mockResolvedValue({ ...ctx, alcance: { ...ctx.alcance, lojas: ['outra'] } });
    await expect(abrir()).rejects.toThrow(ErroDePermissao);
    expect(listar).not.toHaveBeenCalled();
  });

  it('não carrega fichas quando a leitura não existe no escopo atual', async () => {
    lerInventarioSalvo.mockResolvedValue(null);
    await expect(abrir()).rejects.toThrow('404');
    expect(listar).not.toHaveBeenCalled();
  });
});
