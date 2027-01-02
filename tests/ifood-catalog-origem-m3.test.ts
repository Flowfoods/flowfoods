import { describe, expect, it } from 'vitest';
import { capturarCatalogDetalhado } from '@/lib/integracoes/ifood/captura-catalog-detalhada';
import { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';

// Catalog V2, GET GetCategoryItemsDto.products[] e FullItemDto.products[].
// O maxLength de ProductDto.imagePath não é uma regra para GetItemDto
// nem para campos de extensão.
import { conflitoDeImagem } from '@/lib/integracoes/ifood/catalog-comparacao';
const uuid = (n: number) => 'abcd0000-0000-4000-8000-' + String(n).padStart(12, '0');
const origem = { parceiroId: 'rede', lojaId: 'loja', marcaId: null, moduloId: 'modulo', merchantId: uuid(1) };
const caminho = (tamanho: number) => origem.merchantId + '/' + 'a'.repeat(tamanho - origem.merchantId.length - 5) + '.png';

function cenario(naLista: string | undefined, noDetalhe: string) {
  const status = 'AVAILABLE';
  const base = '/catalog/v2.0/merchants/' + origem.merchantId;
  const categoria = { id: uuid(2), name: 'Pratos', status, itemsCount: 1 };
  const item = { id: uuid(3), productId: uuid(4), type: 'DEFAULT', categoryId: categoria.id, status,
    externalCode: 'prato', price: { value: 20 }, contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: uuid(5) }] };
  const produto = { id: item.productId, name: 'Prato', serving: 'SERVES_1', industrialized: false };
  const respostas = new Map<string, unknown>([
    [base + '/catalogs', [{ catalogId: 'menu', context: ['DEFAULT'], status, modifiedAt: 1 }]],
    [base + '/catalogs/menu/categories?includeItems=false', [categoria]],
    [base + '/categories/' + categoria.id + '/items', { categoryId: categoria.id, items: [item],
      products: [naLista === undefined ? produto : { ...produto, imagePath: naLista }] }],
    [base + '/items/' + item.id + '/flat', { item, products: [{ ...produto, imagePath: noDetalhe }], options: [], optionGroups: [] }],
  ]);
  const chamadas: string[] = [];
  const capturar = () => capturarCatalogDetalhado(origem, async rota => {
    chamadas.push(rota);
    if (!respostas.has(rota)) throw new Error('Rota inesperada');
    return structuredClone(respostas.get(rota));
  });
  return { capturar, chamadas, rotas: [...respostas.keys()] };
}

describe('C2/M3 · referência relativa de imagem no ProductDto de leitura', () => {
  it('conserva a chave da própria loja com exatamente 120 caracteres na captura e na releitura', async () => {
    const imagem = caminho(120);
    expect(imagem).toHaveLength(120);
    const t = cenario(imagem, imagem);
    const { ofertas, envelope } = await t.capturar();
    expect(t.chamadas).toEqual(t.rotas);
    expect(ofertas[0].imagem).toBe(imagem);
    expect(lerProjecaoCardapio(envelope.origem, envelope)).toMatchObject({ versao: 2, ofertas });
  });

  it('interrompe na listagem com 121 caracteres, ainda que o flat pudesse repetir a mesma chave', async () => {
    const imagem = caminho(121);
    expect(imagem).toHaveLength(121);
    const t = cenario(imagem, imagem);
    await expect(t.capturar()).rejects.toMatchObject({ regra: 'origem', diagnostico: {
      campo: 'imagePath', conflito: 'formato-imagem', posicaoImagem: 'produto', causaImagem: 'formato',
    } });
    expect(t.chamadas).toEqual(t.rotas.slice(0, 3));
  });

  it('rejeita a chave de 121 caracteres declarada apenas no flat', async () => {
    const t = cenario(undefined, caminho(121));
    await expect(t.capturar()).rejects.toMatchObject({ regra: 'origem', diagnostico: {
      campo: 'imagePath', conflito: 'formato-imagem', posicaoImagem: 'produto', causaImagem: 'formato',
    } });
    expect(t.chamadas).toEqual(t.rotas);
  });

  it('rejeita na releitura a chave de 121 caracteres em um produto da mesma loja', async () => {
    const { envelope } = await cenario(caminho(120), caminho(120)).capturar();
    envelope.categorias[0].detalhes[0].products[0].imagePath = caminho(121);
    expect(() => lerProjecaoCardapio(envelope.origem, envelope)).toThrow();
  });

  it('conta a URL inteira do produto e preserva a causa de origem quando a pasta também diverge', async () => {
    const base = 'https://static-images.ifood.com.br/pratos/';
    const limite = base + caminho(120 - base.length);
    expect((await cenario(limite, limite).capturar()).ofertas[0].imagem).toBe(limite);
    const longa = base + caminho(121 - base.length);
    await expect(cenario(longa, longa).capturar()).rejects.toMatchObject({
      diagnostico: { conflito: 'formato-imagem', posicaoImagem: 'produto' },
    });
    await expect(cenario(longa.replace(origem.merchantId, uuid(8)), longa).capturar()).rejects.toMatchObject({
      diagnostico: { conflito: 'pasta-imagem', causaImagem: 'pasta-inicial' },
    });
  });

  it('preserva o limite próprio da cópia aninhada e verifica sua pasta mesmo assim', () => {
    const imagePath = 'https://static-images.ifood.com.br/pratos/' + caminho(79);
    expect(imagePath).toHaveLength(121);
    const linha = { products: [{ imagePath }] };
    expect(conflitoDeImagem({ items: [linha] }, origem.merchantId, 'lista')).toBeNull();
    expect(conflitoDeImagem([linha], origem.merchantId, 'linha')).toBeNull();
    expect(conflitoDeImagem({ items: [linha] }, uuid(9), 'lista')).toMatchObject({
      conflito: 'pasta-imagem', posicaoImagem: 'produto',
    });
  });

  it('mantém a checagem de origem fora do produto, sem aplicar o limite de ProductDto', () => {
    const imagem = { imagePath: caminho(121) };
    const itens = { items: [imagem], extra: { products: [imagem] } };
    expect(conflitoDeImagem(itens, origem.merchantId, 'lista')).toBeNull();
    expect(conflitoDeImagem(itens, uuid(9), 'lista')).toMatchObject({ conflito: 'pasta-imagem', posicaoImagem: 'outro' });
    expect(conflitoDeImagem({ extra: itens.extra }, uuid(9), 'lista')).toMatchObject({
      conflito: 'pasta-imagem', posicaoImagem: 'extensao',
    });
  });
});
