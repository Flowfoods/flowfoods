import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import type { Grade, LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { aplicarOcorrenciasNaGrade, revisaoDasOfertas } from '@/lib/erp/ocorrencia-grade';
import { chaveDaGrade } from '@/lib/integracoes/core/linhas-cardapio';
import { WEBP_LIMPO, JPG_LIMPO } from './erp-fotos-teste';

const comercial = 'data:image/webp;base64,' + Buffer.from(WEBP_LIMPO).toString('base64');
const manual = { id: 'ficha', nome: 'Prato', foto: 'versao' };
const oferta: LinhaGrade = {
  chave: 'chave', categoriaId: 'categoria', categoria: 'Lanches', nome: 'Lanche', grupo: null, principal: null,
  contexto: 'Padrão', pausas: ['item'], pendente: false, descricao: null, ficha: manual, financeiro: null,
};

function telas(linha: LinhaGrade, base = '/erp') {
  const dados: Grade = { vitrines: [{ chave: 'v', nome: 'Centro' }], selecionada: 'v', linhas: [linha],
    cobertura: 'itensEComplementos', observadoEm: '2026-12-31T16:03:00.000Z' };
  const props = { dados, base, parceiro: 'Teste' };
  return [renderToStaticMarkup(createElement(GradeIntegrada, props)), renderToStaticMarkup(createElement(Disponibilidade, props))];
}

describe('Foto da ocorrência na grade e em Disponibilidade', () => {
  it.each(['/erp', '/rodolfo/erp/teste'])('prioriza a cópia local sobre a foto interna e conserva a ficha em %s', base => {
    const item = { ...oferta, miniaturaComercial: comercial, fotoComercialPendente: false };
    const [grade, disponibilidade] = telas(item, base);
    for (const html of [grade, disponibilidade]) {
      expect(html).toContain('src="' + comercial + '"');
      expect(html).toContain('Foto comercial do iFood');
      expect(html).not.toMatch(/foto\?v=|Foto comercial pendente|https?:\/\/[^"]*\.webp/);
    }
    expect(grade).toContain('data-pausada="true"');
    expect(disponibilidade).toContain('grayscale');
    expect(item.ficha).toEqual(manual);
  });

  it('recusa uma URL remota, SVG ou identidade pendente e identifica a origem da foto manual', () => {
    for (const falha of [{ miniaturaComercial: 'https://example.invalid/foto.webp' },
      { miniaturaComercial: 'data:image/svg+xml;base64,PHN2Zy8+' },
      { miniaturaComercial: comercial, pendente: true },
      { miniaturaComercial: comercial, fotoComercialPendente: true }]) {
      const [grade, disponibilidade] = telas({ ...oferta, ...falha });
      for (const html of [grade, disponibilidade]) {
        expect(html).toContain('/erp/fichas/ficha/foto?v=versao');
        expect(html).not.toMatch(/example\.invalid|data:image\//);
      }
      expect(disponibilidade).toContain('Foto da ficha · Foto comercial pendente');
    }
  });

  it('permite miniatura do complemento sem ficha e mantém placeholder sem cópia', () => {
    const extra = { ...oferta, grupo: 'Extras', principal: 'Lanche', nome: 'Bacon', ficha: null };
    const comImagem = telas({ ...extra, miniaturaComercial: comercial });
    for (const html of comImagem) expect(html).toContain(comercial);
    expect(comImagem[0]).toContain('data-sem-foto="false"');
    const [grade, disponibilidade] = telas({ ...extra, fotoComercialPendente: true });
    expect(grade).toContain('data-sem-foto="true"');
    for (const html of [grade, disponibilidade]) {
      expect(html).toContain('Sem foto');
      expect(html).not.toContain('<img');
    }
    expect(disponibilidade).toContain('Foto comercial pendente');
  });
});

describe('Projeção da cópia local da última decisão', () => {
  const origem = { parceiroId: 'parceiro', lojaId: 'loja', marcaId: null, moduloId: 'modulo', merchantId: 'merchant',
    catalogId: 'catalogo', groupId: null };
  const inventario = { lojaId: origem.lojaId, marcaId: null, merchantId: origem.merchantId, origemSha256: 'origem',
    autorizacaoId: 'autorizacao', dados: { catalogoId: origem.catalogId, grupoId: null } };
  const fotoHash = createHash('sha256').update(JPG_LIMPO).digest('hex');
  const produto = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const grupo = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const extra = { grupoId: grupo, opcaoId: 'opcao', opcaoContextoId: null, produtoId: 'ProdutoExtra' };
  const ofertas = [{ imagem: 'privado/origem.jpg', categoriaId: 'categoria', itemId: 'item',
    contexto: 'DEFAULT', itemContextId: 'contexto', produtoId: produto.toUpperCase(),
    opcoes: [{ ...extra, grupoId: grupo.toUpperCase() }] }];
  const revisao = (foto?: string) =>
    revisaoDasOfertas('autor', 'origem', 'autorizacao', origem, ofertas, foto);
  const ficha = { id: manual.id, nome: manual.nome, itens: [] };
  const decisao = { autorizacaoId: 'autorizacao', nome: oferta.nome, chave: 'identidade', versao: 3, acao: 'VINCULAR',
    fichaId: ficha.id, fichaRevisao: createHash('sha256').update(JSON.stringify(ficha)).digest('hex'),
    itemId: 'item', categoriaId: 'categoria', itemContextoId: 'contexto', fotoHash, autorId: 'autor', revisao: revisao(fotoHash),
    produtoItemId: produto, produtoId: produto, grupoId: null, opcaoId: null, opcaoContextoId: null };
  async function exibir(alteracao = {}, miniatura = WEBP_LIMPO, versao = 3, complemento = false) {
    const ids = ['categoria', 'item', 'contexto', ...(complemento ? [grupo, extra.opcaoId, extra.opcaoContextoId] : [])];
    const linha = { ...oferta, chave: chaveDaGrade('v', [origem.catalogId, null], ids),
      ficha: null, fotoComercialPendente: true };
    const consultas: string[] = [];
    const tx = { parceiroId: origem.parceiroId, fichaTecnica: { findMany: () => [{ ...ficha, fotoArquivo: manual.foto }] },
      ocorrenciaCatalogFicha: { findMany: (args: object) => {
        consultas.push(JSON.stringify(args));
        return consultas.length === 1 ? [{ ...decisao, ...(complemento && extra), ...alteracao }]
          : [{ chave: decisao.chave, versao, miniatura }];
      } } };
    type Parametros = Parameters<typeof aplicarOcorrenciasNaGrade>;
    await aplicarOcorrenciasNaGrade(tx as unknown as Parametros[0], inventario as unknown as Parametros[1],
      origem.moduloId, 'v', [linha], ofertas as unknown as Parametros[5]);
    expect(consultas.join('')).not.toContain('"foto":true');
    expect(consultas[0]).not.toContain('"miniatura":true');
    return { linha: linha as LinhaGrade, consultas };
  }
  it('mantém a revisão original com e sem hash de foto', () => {
    for (const hash of [fotoHash, undefined]) {
      const original = ['autor', 'origem', 'autorizacao', origem, ofertas, hash];
      expect(revisao(hash)).toBe(createHash('sha256').update(JSON.stringify(original)).digest('hex'));
    }
  });
  it('seleciona apenas a miniatura da versão vigente no escopo exato', async () => {
    const { linha, consultas } = await exibir();
    expect(linha).toMatchObject({ ficha: manual, miniaturaComercial: comercial, fotoComercialPendente: false });
    expect(JSON.stringify(linha)).not.toMatch(/origem\.jpg|autorizacao|autor|fotoHash/);
    expect(JSON.parse(consultas[1])).toEqual(expect.objectContaining({
      where: { moduloId: 'modulo', lojaId: 'loja', marcaId: null, merchantId: 'merchant', catalogoId: 'catalogo',
        grupoCatalogoId: null, contexto: 'DEFAULT', autorizacaoId: 'autorizacao', OR: [{ chave: decisao.chave, versao: 3 }] },
      select: { chave: true, versao: true, miniatura: true },
    }));
  });
  it('não lê bytes após remoção, revisão vencida, troca de autorização ou contexto', async () => {
    for (const alteracao of [{ acao: 'REMOVER' }, { revisao: revisao() }, { autorizacaoId: 'outra' },
      { fichaRevisao: 'anterior' }, { itemContextoId: 'outro' }]) {
      const { linha, consultas } = await exibir(alteracao);
      expect(consultas).toHaveLength(1);
      expect(linha.miniaturaComercial).toBeUndefined();
      expect(linha.fotoComercialPendente).toBe(true);
    }
    expect((await exibir({ revisao: revisao() })).linha.ficha).toEqual(manual);
  });
  it('não herda a ficha nem busca foto pelo nome quando o produto da oferta não confere', async () => {
    for (const alteracao of [{ produtoId: 'outro', produtoItemId: 'outro' }, { grupoId: grupo }, { opcaoContextoId: 'outro' }]) {
      const { linha, consultas } = await exibir(alteracao);
      expect(linha.ficha).toBeNull();
      expect(linha.vinculoDaOferta).toBeUndefined();
      expect(linha.miniaturaComercial).toBeUndefined();
      expect(consultas).toHaveLength(1);
    }
  });
  it('confere o produto pai, produto da opção, grupo e contexto antes de atribuir a ficha ou foto do complemento', async () => {
    for (const alteracao of [{ produtoItemId: 'outro' }, { produtoId: 'produtoextra' }, { grupoId: 'outro' },
      { opcaoId: 'outra' }, { opcaoContextoId: 'outro' }, { itemId: 'outro' }, { categoriaId: 'Categoria' },
      { acao: 'MONTAGEM', produtoId: 'outro', fichaId: null }]) {
      const { linha, consultas } = await exibir(alteracao, WEBP_LIMPO, 3, true);
      expect(linha.ficha).toBeNull();
      expect(linha.vinculoDaOferta).toBeUndefined();
      expect(linha.miniaturaComercial).toBeUndefined();
      expect(consultas).toHaveLength(1);
    }
  });
  it('preserva IDs opacos, UUIDs em caixa diferente, opções sem modificador e montagem sem ficha', async () => {
    const { linha, consultas } = await exibir({}, WEBP_LIMPO, 3, true);
    expect(linha).toMatchObject({ ficha: manual, vinculoDaOferta: true, miniaturaComercial: comercial });
    expect(JSON.parse(consultas[0]).select).toMatchObject({ produtoItemId: true, produtoId: true });
    expect(JSON.stringify(linha)).not.toMatch(/ProdutoExtra|aaaaaaaa-bbbb/i);
    const montagem = await exibir({ acao: 'MONTAGEM', fichaId: null }, WEBP_LIMPO, 3, true);
    expect(montagem.linha).toMatchObject({ ficha: null, miniaturaComercial: comercial });
    const semCopia = await exibir({ revisao: revisao(), fotoHash: null }, WEBP_LIMPO, 3, true);
    expect(semCopia.linha).toMatchObject({ ficha: manual, vinculoDaOferta: true, fotoComercialPendente: true });
  });
  it('mantém o vínculo e o aviso se a miniatura estiver inválida, grande demais ou desatualizada', async () => {
    for (const { linha } of [await exibir({}, JPG_LIMPO), await exibir({}, new Uint8Array(65537)), await exibir({}, WEBP_LIMPO, 1)]) {
      expect(linha).toMatchObject({ ficha: manual, fotoComercialPendente: true, vinculoDaOferta: true });
      expect(linha.miniaturaComercial).toBeUndefined();
    }
  });
});
