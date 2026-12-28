import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Inventario } from '@/lib/integracoes/ifood/inventario-producao';
import { ALCANCE_FLOWFOODS, ErroDePermissao } from '@/lib/erp/permissoes';
import {
  filtrarInventario, ofertasDaRevisao, pedidoConfirmado, podeAlterar, previaInventario, restaurarTela, type DadosRevisao,
} from '@/lib/erp/previa-inventario';
import CatalogoNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/catalogo/page';

const { exigirParceiro, carregarRevisao, salvarVinculo } = vi.hoisted(() => ({
  exigirParceiro: vi.fn(), carregarRevisao: vi.fn(), salvarVinculo: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', async () => ({
  exigirParceiro, exigirPermissao: (await import('@/lib/erp/permissoes')).exigirPermissao,
}));
vi.mock('@/lib/erp/vinculos-inventario', () => ({ carregarRevisao }));
vi.mock('@/app/rodolfo/(painel)/integracoes/[slug]/catalogo/acoes', () => ({ salvarVinculo }));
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
const ctx = { parceiro, cliente: { parceiroId: parceiro.id }, alcance: ALCANCE_FLOWFOODS };
const salvo = {
  dados, loja: 'Loja exemplo', lojaId: 'privado-loja', marcaId: 'privado-marca', merchantId: 'privado-merchant',
  observadoEm: new Date('2026-01-02T16:30:00Z'),
};
const produto = { nome: 'Produto interno', codigo: item.codigoExterno, ficha: 'Ficha candidata', daMarca: true };
const inicial = { versao: 0, vinculado: null, desatualizado: false, historico: [] };
function leitura(inventario = dados): DadosRevisao & { salvo: typeof salvo } {
  const previa = previaInventario(inventario);
  return {
    previa, produtos: [produto], editavel: true, revisao: 'revisao', salvo: { ...salvo, dados: inventario },
    estados: Object.fromEntries(previa.itens.map(i => [i.chave, { ...inicial }])),
  };
}
function abrir(modulo: string | string[] = 'modulo') {
  return CatalogoNoNivel1({ params: Promise.resolve({ slug: parceiro.slug }), searchParams: Promise.resolve({ modulo }) });
}

describe('Escolhas por oferta', () => {
  it('exige confirmação nova para vincular ou desfazer e envia só a posição de uma oferta', () => {
    const d = leitura(comPendencias);
    const [oferta, bloqueada] = d.previa.itens;
    expect(pedidoConfirmado(d, bloqueada, 0, 0, true)).toBeNull();
    expect(pedidoConfirmado(d, oferta, 0, 0, false)).toBeNull();
    expect(pedidoConfirmado(d, oferta, 0, 0, true)).toStrictEqual({
      revisao: 'revisao', chave: '0-0', versao: 0, produto: 0, confirmado: true,
    });
    d.estados[oferta.chave] = { ...inicial, versao: 1, vinculado: 0 };
    expect(pedidoConfirmado(d, oferta, 0, null, true)).toBeNull();
    expect(pedidoConfirmado(d, oferta, 1, null, false)).toBeNull();
    expect(pedidoConfirmado(d, oferta, 1, null, true)).toStrictEqual({
      revisao: 'revisao', chave: '0-0', versao: 1, produto: null, confirmado: true,
    });
  });

  it('separa os vínculos atuais da revisão, mesmo com candidato na posição zero', () => {
    const d = leitura(comPendencias);
    const [vinculada, divergente, ambigua, ausente] = d.previa.itens;
    d.estados[vinculada.chave].vinculado = 0;
    d.estados[divergente.chave].desatualizado = true;
    const tela = restaurarTela(d);
    expect(ofertasDaRevisao(d, tela)).toEqual({
      todos: d.previa.itens, revisar: [divergente, ambigua, ausente], vinculados: [vinculada],
    });
    expect(ofertasDaRevisao(d, { ...tela, busca: 'abc', categoria: '0', bloqueados: true })).toEqual({
      todos: [divergente, ambigua], revisar: [divergente, ambigua], vinculados: [],
    });
    expect(podeAlterar(d, vinculada, 0, 0)).toBe(false);
    expect(podeAlterar(d, vinculada, 0, null)).toBe(true);
    expect(podeAlterar(d, divergente, 0, 0)).toBe(false);
    expect(podeAlterar(d, divergente, 0, null)).toBe(true);
    expect(podeAlterar(d, ausente, 0, null)).toBe(false);
  });

  it('preserva filtros e outros rascunhos ao atualizar uma oferta, sem recuperar confirmação', () => {
    const d = leitura();
    const [primeira, segunda] = d.previa.itens;
    const anterior = { categoria: '0', pagina: 0, busca: 'abc', bloqueados: false, situacao: 'revisar' as const,
      escolhas: { [primeira.chave]: { versao: 0, produto: 0 }, [segunda.chave]: { versao: 0, produto: 0 } } };
    expect(restaurarTela(d, anterior)).toEqual(anterior);
    d.estados[primeira.chave].versao++;
    const rascunho = restaurarTela(d, { ...anterior, ...{ confirmado: true } });
    expect(rascunho).toEqual({ ...anterior, escolhas: { [segunda.chave]: { versao: 0, produto: 0 } } });
    expect(podeAlterar(d, primeira, 0, 0)).toBe(false);
    expect(podeAlterar(d, segunda, 0, 0)).toBe(true);
    expect(restaurarTela({ ...d, editavel: false }, anterior).escolhas).toEqual({});
  });

  it('recusa posições inválidas e descarta rascunhos bloqueados ou de ofertas desconhecidas', () => {
    const d = leitura(comPendencias);
    const [primeira, segunda] = d.previa.itens;
    for (const indice of [-1, 1, 0.5, NaN]) {
      expect(podeAlterar(d, primeira, 0, indice)).toBe(false);
      expect(restaurarTela(d, { categoria: '999', pagina: -5, escolhas: {
        [primeira.chave]: { versao: 0, produto: indice }, [segunda.chave]: { versao: 0, produto: 0 },
        '99-99': { versao: 0, produto: 0 },
      } })).toEqual(restaurarTela(d));
    }
  });
});

describe('Catálogo no nível 1', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exigirParceiro.mockResolvedValue(ctx);
    carregarRevisao.mockResolvedValue(leitura());
  });

  it('mostra filtros e prioriza o nome da oferta ou do produto, sem selecionar por código', async () => {
    const html = renderToStaticMarkup(await abrir());
    expect(carregarRevisao).toHaveBeenCalledWith(ctx, 'modulo');
    expect(html).toContain('02/01/2026');
    expect(html).toContain('13:30');
    expect(html).toContain('Escolher ficha');
    expect(html).toContain('Nada é enviado ao iFood');
    expect(html).toContain('Todos (2)');
    expect(html).toContain('Para revisar (2)');
    expect(html).toContain('Vinculados (0)');
    expect(html).toContain('Pão de queijo</h3>');
    expect(html).toContain('Porção pequena</h3>');
    expect(html).not.toMatch(/privado-|Ficha candidata|Item sem nome|Salvar vínculo|Desfazer vínculo/);
    expect(salvarVinculo).not.toHaveBeenCalled();
  });

  it('mostra os totais e bloqueia todas as pendências mesmo com código igual ao da ficha', async () => {
    carregarRevisao.mockResolvedValue(leitura(comPendencias));
    const html = renderToStaticMarkup(await abrir());
    expect(html).toMatch(/Categorias<\/div><div[^>]*>3<\/div>/);
    expect(html).toMatch(/Itens do iFood<\/div><div[^>]*>4<\/div>/);
    expect(html).toMatch(/Itens bloqueados<\/div><div[^>]*>3<\/div>/);
    expect(html).toMatch(/Produtos com ficha elegível<\/div><div[^>]*>1<\/div>/);
    expect(html).toContain('Somente bloqueados');
    expect(html).toContain('Itens bloqueados não permitem escolher uma ficha');
    expect(html).not.toMatch(/privado-|Ficha candidata/);
    const linhas = html.match(/<li\b[\s\S]*?<\/li>/g) ?? [];
    expect(linhas).toHaveLength(4);
    expect(linhas[0]).toContain('Escolher ficha');
    expect(linhas[1]).toContain('Os dados do produto divergem');
    expect(linhas[1]).toContain('Bolo de maçã');
    expect(linhas[1]).toContain('Código ABC-123');
    expect(linhas[2]).toContain('O identificador do canal de entrega é ambíguo');
    expect(linhas[3]).toContain('Não foi possível confirmar o produto principal');
    for (const linha of linhas.slice(1)) {
      expect(linha).toContain('Bloqueado');
      expect(linha).not.toMatch(/<button|<select|Escolher ficha|Trocar ficha/);
    }
  });

  it('mostra ficha, histórico e remoção separada do vínculo desatualizado sem liberar escolha para bloqueados', async () => {
    const d = leitura(comPendencias);
    d.estados['0-0'] = { ...inicial, vinculado: 0, versao: 1, historico: [
      { autor: 'Pessoa de teste', quando: '2026-01-02T16:40:00Z', produto: 'Produto interno', ficha: 'Ficha candidata' },
    ] };
    d.estados['0-1'] = { ...inicial, desatualizado: true, versao: 2 };
    carregarRevisao.mockResolvedValue(d);
    const html = renderToStaticMarkup(await abrir());
    expect(html).toContain('Vinculados (1)');
    expect(html).toContain('Para revisar (3)');
    expect(html).toContain('Ficha vinculada');
    expect(html).toContain('Ficha candidata');
    expect(html).toContain('Histórico de vínculos (1)');
    expect(html).toContain('Pessoa de teste');
    expect(html).toContain('13:40');
    expect(html).toContain('Vínculo anterior desatualizado');
    expect(html.match(/Desfazer vínculo/g)).toHaveLength(2);
    expect(html).not.toMatch(/privado-|Escolher ficha|Confirmar remoção|Salvar vínculo/);
    expect(salvarVinculo).not.toHaveBeenCalled();
  });

  it('preserva o histórico em modo consulta sem controles para alterar vínculos', async () => {
    const d = leitura();
    d.estados['0-0'] = { ...inicial, vinculado: 0, versao: 3, historico: [
      { autor: 'Gestor', quando: '2026-01-02T16:40:00Z', produto: null, ficha: null },
    ] };
    d.editavel = false;
    carregarRevisao.mockResolvedValue(d);
    const html = renderToStaticMarkup(await abrir());
    expect(html).toContain('Consulta de vínculos');
    expect(html).toContain('Vínculo removido');
    expect(html).not.toMatch(/privado-|Escolher ficha|Trocar ficha|Desfazer vínculo/);
    expect(podeAlterar(d, d.previa.itens[0], 3, null)).toBe(false);
  });

  it('informa ausência de candidatos elegíveis', async () => {
    carregarRevisao.mockResolvedValue({ ...leitura(), produtos: [] });
    const html = renderToStaticMarkup(await abrir());
    expect(html).toContain('Nenhum produto elegível');
    expect(html).not.toContain('Escolher ficha');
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
    expect(carregarRevisao).not.toHaveBeenCalled();
  });

  it('exige as duas permissões e o alcance da loja antes de exibir a revisão', async () => {
    for (const unica of ['integracao.ver', 'fichas.ver']) {
      exigirParceiro.mockResolvedValue({ ...ctx, alcance: { ...ctx.alcance, permissoes: new Set([unica]) } });
      await expect(abrir()).rejects.toThrow(ErroDePermissao);
    }
    expect(carregarRevisao).not.toHaveBeenCalled();
    exigirParceiro.mockResolvedValue({ ...ctx, alcance: { ...ctx.alcance, lojas: ['outra'] } });
    await expect(abrir()).rejects.toThrow(ErroDePermissao);
    expect(salvarVinculo).not.toHaveBeenCalled();
  });

  it('retorna 404 se o carregador não encontra leitura no escopo atual', async () => {
    carregarRevisao.mockResolvedValue(null);
    await expect(abrir()).rejects.toThrow('404');
    expect(salvarVinculo).not.toHaveBeenCalled();
  });
});
