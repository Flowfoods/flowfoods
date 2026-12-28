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
const comPendencias: Inventario = {
  ...dados,
  categorias: [
    { ...dados.categorias[0], itens: [
      item,
      { ...item, id: 'privado-a', itemContextoId: 'privado-a-canal', nome: 'Bolo de maçã', produtoId: null,
        nomeProduto: null, pendencia: 'PRODUTO_DIVERGENTE' },
      { ...item, id: 'privado-b', itemContextoId: null, nome: 'Bolo de fubá', pendencia: 'CONTEXTO_AMBIGUO' },
    ] },
    dados.categorias[1],
    { ...dados.categorias[2], itens: [
      { ...item, id: 'privado-c', itemContextoId: null, nome: 'Bolo de milho', produtoId: null,
        nomeProduto: null, codigoExterno: 'XYZ-001', status: 'UNAVAILABLE' },
    ] },
  ],
};

describe('Revisão local de catálogo', () => {
  it('preserva categorias vazias, homônimos e itens sem nome e omite identificadores', () => {
    expect(previa.categorias.map(c => c.total)).toEqual([1, 0, 1]);
    expect(previa.pendentes).toBe(0);
    expect(filtrarInventario(previa, '', '', true)).toEqual([]);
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

  it('conta itens pendentes uma vez, inclusive os de leituras sem produto identificado', () => {
    const revisao = previaInventario(comPendencias);
    expect(revisao.categorias.map(c => c.total)).toEqual([3, 0, 1]);
    expect(revisao.pendentes).toBe(3);
    expect(revisao.itens.map(i => i.pendencia)).toEqual([
      null, 'PRODUTO_DIVERGENTE', 'CONTEXTO_AMBIGUO', 'PRODUTO_AUSENTE',
    ]);
    expect(revisao.itens[1]).toMatchObject({ nome: 'Bolo de maçã', codigo: 'ABC-123', produto: null });
    expect(revisao.itens[3]).toMatchObject({ nome: 'Bolo de milho', codigo: 'XYZ-001', disponivel: false });
    expect(JSON.stringify(revisao)).not.toContain('privado-');
  });

  it('combina pendência, categoria e busca mantendo as chaves e posições originais', () => {
    const revisao = previaInventario(comPendencias);
    const [, divergente, ambiguo, ausente] = revisao.itens;
    expect(filtrarInventario(revisao, '', '', true)).toEqual([divergente, ambiguo, ausente]);
    expect(filtrarInventario(revisao, '0', 'abc-123', true)).toEqual([divergente, ambiguo]);
    expect(filtrarInventario(revisao, '0', 'maca', true)).toEqual([divergente]);
    expect(filtrarInventario(revisao, '', 'porcao', true)).toEqual([ambiguo]);
    expect(filtrarInventario(revisao, '2', 'milho', true)).toEqual([ausente]);
    expect(filtrarInventario(revisao, '1', '', true)).toEqual([]);
    expect(filtrarInventario(revisao, '', '', false)).toEqual(revisao.itens);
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

  it('mostra os totais e bloqueia todas as pendências mesmo com código igual ao da ficha', async () => {
    lerInventarioSalvo.mockResolvedValue({ ...salvo, dados: comPendencias });
    const html = renderToStaticMarkup(await abrir());
    expect(html).toMatch(/Categorias<\/div><div[^>]*>3<\/div>/);
    expect(html).toMatch(/Itens do iFood<\/div><div[^>]*>4<\/div>/);
    expect(html).toMatch(/Itens pendentes<\/div><div[^>]*>3<\/div>/);
    expect(html).toMatch(/Produtos com ficha elegível<\/div><div[^>]*>1<\/div>/);
    expect(html).toContain('Somente pendências');
    expect(html).toContain('Itens pendentes não permitem escolher uma ficha');
    expect(html).not.toMatch(/privado-|Ficha candidata|<form|type="submit"/);
    const linhas = html.match(/<li\b[\s\S]*?<\/li>/g) ?? [];
    expect(linhas).toHaveLength(4);
    expect(linhas[0]).toContain('Comparar ficha');
    expect(linhas[1]).toContain('Os dados do produto divergem');
    expect(linhas[1]).toContain('Bolo de maçã');
    expect(linhas[1]).toContain('Código ABC-123');
    expect(linhas[2]).toContain('O identificador do canal de entrega é ambíguo');
    expect(linhas[3]).toContain('Não foi possível confirmar o produto principal');
    for (const linha of linhas.slice(1)) {
      expect(linha).toContain('Pendente');
      expect(linha).not.toMatch(/<button|<select|Comparar ficha|Rever ficha|Prévia ·/);
    }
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
