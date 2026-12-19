import { describe, expect, it } from 'vitest';
import { conferirUploadTeste, montarAlteracaoTeste, montarUploadTeste, type AlteracaoTeste } from '@/lib/integracoes/ifood/catalog-test-alteracao';
import { ErroContratoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';
import { JPG_LIMPO, PNG_LIMPO, WEBP_LIMPO, jpgComGps, temGps } from './erp-fotos-teste';

const loja = 'aa000000-0000-4000-8000-000000000001';
const outra = 'aa000000-0000-4000-8000-000000000002';
const id = 'bb000000-0000-4000-8000-000000000003';
const base = `/catalog/v2.0/merchants/${loja}`;
const imagem = (tipo: string, foto: Uint8Array) => `data:image/${tipo};base64,${Buffer.from(foto).toString('base64')}`;
const png = imagem('png', PNG_LIMPO);
const caminho = `${loja}/202612191130_foto-teste.png`;
const privado = 'detalhe-que-nao-deve-sair';

describe('alterações unitárias no Catalog v2 TEST', () => {
  it.each([
    { alvo: 'item', preco: 'items/' + id, pausa: 'items/' + id, identificador: {} },
    { alvo: 'opcao', preco: 'options/price', pausa: 'options/status', identificador: { optionId: id } },
  ] as const)('monta os PATCH de $alvo sem outros campos, contextos ou reenvio', ({ alvo, preco, pausa, identificador }) => {
    const alvoTeste = { alvo, id: id.toUpperCase() };
    expect(montarAlteracaoTeste(loja.toUpperCase(), { ...alvoTeste, campo: 'preco', centavos: 1029 })).toStrictEqual({
      familia: 'catalog', metodo: 'PATCH', caminho: `${base}/${preco}`, corpo: { ...identificador, price: { value: 10.29 } },
    });
    for (const status of ['AVAILABLE', 'UNAVAILABLE'] as const) {
      expect(montarAlteracaoTeste(loja, { ...alvoTeste, campo: 'status', status })).toStrictEqual({
        familia: 'catalog', metodo: 'PATCH', caminho: `${base}/${pausa}`, corpo: { ...identificador, status },
      });
    }
  });

  it('preserva adicional sem acréscimo', () => {
    const chamada = montarAlteracaoTeste(loja, { alvo: 'opcao', id, campo: 'preco', centavos: 0 });
    expect(chamada.corpo).toEqual({ optionId: id, price: { value: 0 } });
  });

  it.each([
    null, {}, { alvo: 'produto', id, campo: 'preco', centavos: 1 },
    { alvo: 'item', id: '../' + id, campo: 'preco', centavos: 1 },
    { alvo: 'opcao', id, campo: 'status', status: 'PAUSADO' },
    { alvo: 'opcao', id, campo: 'status', status: 'AVAILABLE', centavos: 10 },
    { alvo: 'item', id, campo: 'preco', centavos: 10, priceByCatalog: [] },
    { alvo: 'item', id, campo: 'excluir' },
    ...[-1, 0.5, 10_000_001, Infinity, NaN, '15', null].map(centavos => ({ alvo: 'item', id, campo: 'preco', centavos })),
  ])('recusa alteração inválida ou ambígua (%#)', alteracao => {
    expect(() => montarAlteracaoTeste(loja, alteracao as AlteracaoTeste)).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
  });
});

describe('imagem de Catalog v2 TEST', () => {
  it('conta a pasta da loja no limite de 120 caracteres do caminho do produto', () => {
    const imagePath = loja + '/' + 'a'.repeat(79) + '.jpg';
    expect(imagePath).toHaveLength(120);
    expect(conferirUploadTeste(loja, { imagePath })).toBe(imagePath);
    expect(() => conferirUploadTeste(loja, { imagePath: imagePath.replace('.jpg', 'a.jpg') })).toThrow(ErroContratoCatalog);
  });

  it.each([
    { tipo: 'png', bytes: PNG_LIMPO, mime: 'png' },
    { tipo: 'jpeg', bytes: JPG_LIMPO, mime: 'jpeg' },
    { tipo: 'jpg', bytes: JPG_LIMPO, mime: 'jpeg' },
  ])('monta o POST de $tipo com uma imagem válida', ({ tipo, bytes, mime }) => {
    expect(montarUploadTeste(loja.toUpperCase(), imagem(tipo, bytes))).toStrictEqual({
      metodo: 'POST', familia: 'catalog', caminho: base + '/image/upload', corpo: { image: imagem(mime, bytes) },
    });
  });

  it('remove localização da foto antes de montar o corpo', () => {
    const original = jpgComGps();
    expect(temGps(original)).toBe(true);
    const { image } = montarUploadTeste(loja, imagem('jpeg', original)).corpo as { image: string };
    expect(temGps(Buffer.from(image.split(',')[1], 'base64'))).toBe(false);
  });

  it.each([
    '', 'https://example.invalid/foto.png', 'data:image/png;base64,', png + '\n', png + '=', png.replace(',', ', '),
    imagem('png', JPG_LIMPO), imagem('jpeg', PNG_LIMPO), imagem('webp', WEBP_LIMPO), imagem('png', WEBP_LIMPO),
    imagem('jpeg', JPG_LIMPO.slice(0, -2)), imagem('png', PNG_LIMPO.slice(0, 8)),
    imagem('svg+xml', Buffer.from('<svg/>')), imagem('png', Buffer.from('qualquer texto')),
  ])('rejeita formato indevido, corpo incompleto ou base64 não canônico (%#)', entrada => {
    expect(() => montarUploadTeste(loja, entrada)).toThrow(expect.objectContaining({ codigo: 'PARAMETROS' }));
  });

  it('aplica o limite antes da remoção de metadados, inclusive com o mesmo tamanho em base64', () => {
    const excedente = Buffer.alloc(5 * 1024 * 1024 + 1);
    excedente.set(JPG_LIMPO);
    expect(() => montarUploadTeste(loja, imagem('jpeg', excedente))).toThrow(ErroContratoCatalog);
  });

  it('preserva apenas o caminho relativo ao merchant confirmado', () => {
    expect(conferirUploadTeste(loja, { imagePath: caminho })).toBe(caminho);
    for (const ext of ['jpeg', 'jpg']) {
      const imagePath = loja + '/foto-1.' + ext;
      expect(conferirUploadTeste(loja.toUpperCase(), { merchantId: loja, imagePath })).toBe(imagePath);
    }
  });

  it.each([
    null, {}, [], { imagePath: 1 }, { imagePath: caminho, merchantId: outra }, { imagePath: caminho, error: { code: privado } },
    { imagePath: caminho, success: false }, { imagePath: caminho, errors: [privado] },
    ...[outra + '/foto.png', 'https://example.invalid/' + caminho, '/' + caminho, '//' + caminho, caminho + '?p=1', caminho + '#abc',
      loja + '/https://example.invalid/foto.png', loja + '/./foto.png', loja + '/../foto.png', loja + '/%2e%2e%2ffoto.png',
      loja + '/sub/foto.jpg', loja + '/a\\b.png', loja + '/foto.svg', loja + '/foto.png\n', loja + '/.png',
    ].map(imagePath => ({ imagePath })),
  ])('recusa resposta ambígua, externa ou de outra loja (%#)', dados => {
    expect(() => conferirUploadTeste(loja, dados)).toThrow(expect.objectContaining({ codigo: 'ESQUEMA' }));
  });
});

it('impede loja inválida nas três operações e não inclui valores recebidos nas falhas', () => {
  const preco = { alvo: 'item', id, campo: 'preco', centavos: 1 } as const;
  for (const executar of [
    () => montarAlteracaoTeste(privado, preco),
    () => montarUploadTeste(privado, png),
    () => conferirUploadTeste(privado, { imagePath: caminho }),
    () => montarAlteracaoTeste(loja, { ...preco, id: privado }),
    () => montarUploadTeste(loja, 'data:image/jpeg;base64,' + privado),
    () => conferirUploadTeste(loja, { imagePath: caminho, error: privado }),
  ]) {
    expect(executar).toThrow(ErroContratoCatalog);
    expect(executar).not.toThrow(privado);
  }
});
