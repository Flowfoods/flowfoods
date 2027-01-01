import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { LIMITE_DA_FOTO, tipoPelosBytes } from '@/lib/erp/foto';
import { fotoComercial } from '@/lib/erp/foto-comercial';
import { JPG_LIMPO, PNG_LIMPO, pngComGps, temGps } from './erp-fotos-teste';

const loja = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const outra = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const host = 'static-images.ifood.com.br';
const base = 'https://' + host + '/pratos/';
const chave = loja + '/Prato_A-2.png';
const oficial = base + chave;
const copia = (url = oficial, bytes: Uint8Array = PNG_LIMPO) =>
  ({ url, bytes, sha256: createHash('sha256').update(bytes).digest('hex') });

describe('C4 • cópia comercial entregue pelo servidor', () => {
  it.each([chave, oficial])('confere a origem e prepara a miniatura localmente para %s', async caminho => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Acesso externo proibido'));
    try {
      const enviada = copia(oficial, pngComGps());
      const foto = await fotoComercial(caminho, host, enviada, loja);
      expect(fetch).not.toHaveBeenCalled();
      expect(foto).toMatchObject({ fotoHash: enviada.sha256, fotoMime: 'image/png' });
      expect(temGps(foto!.foto)).toBe(false);
      expect(tipoPelosBytes(foto!.miniatura)).toBe('webp');
      expect(temGps(foto!.miniatura)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it('reconhece o UUID da loja sem mudar a chave literal do arquivo', async () => {
    const caminho = loja.toUpperCase() + '/Prato.JPEG';
    const enviada = copia(base + caminho, JPG_LIMPO);
    expect(await fotoComercial(caminho, host, enviada, loja)).toMatchObject({ fotoMime: 'image/jpeg' });
    for (const trocada of [caminho.replace(loja.toUpperCase(), loja), caminho.replace('Prato', 'prato')]) {
      expect(await fotoComercial(trocada, host, enviada, loja)).toBeNull();
      expect(await fotoComercial(base + trocada, host, enviada, loja)).toBeNull();
    }
  });

  it('bloqueia pasta alheia ou sem UUID de origem mesmo se os dois caminhos coincidirem', async () => {
    for (const merchant of [outra, '', 'loja-invalida']) {
      expect(await fotoComercial(chave, host, copia(), merchant)).toBeNull();
      expect(await fotoComercial(oficial, host, copia(), merchant)).toBeNull();
    }
    const invalida = 'pasta/prato.jpg';
    expect(await fotoComercial(invalida, host, copia(base + invalida), 'pasta')).toBeNull();
  });

  it('exige o host autorizado no servidor e o prefixo oficial exato', async () => {
    for (const autorizado of [undefined, host + '.example.invalid', 'https://' + host, host + ':443']) {
      expect(await fotoComercial(chave, autorizado, copia(), loja)).toBeNull();
      expect(await fotoComercial(oficial, autorizado, copia(), loja)).toBeNull();
    }
    for (const url of [
      'https://' + host + '/' + chave, 'http://' + host + '/pratos/' + chave, base + '/' + chave,
      oficial + '?v=1', oficial + '#x', oficial.replace(host, host + '.example.invalid'),
      oficial.replace(host, host + ':443'), oficial.replace(host, 'user@' + host),
    ]) {
      expect(await fotoComercial(chave, host, copia(url), loja)).toBeNull();
      expect(await fotoComercial(url, host, copia(url), loja)).toBeNull();
    }
  });

  it('recusa atalhos, caminhos ambíguos e extensões fora do contrato', async () => {
    for (const caminho of [
      'pratos/' + chave, '/' + chave, loja + '/../' + chave, loja + '//prato.png',
      loja + '/pasta/prato.png', loja + '/x%2Fa.png', loja + '/x\\a.png',
      loja + '/prato.svg', loja + '/prato.png?v=1', loja + '/prato.png#x',
      loja + '/' + 'a'.repeat(2048) + '.png',
    ]) {
      expect(await fotoComercial(caminho, host, copia(base + caminho), loja)).toBeNull();
      expect(await fotoComercial(base + caminho, host, copia(base + caminho), loja)).toBeNull();
    }
    expect(await fotoComercial(null, host, copia(), loja)).toBeNull();
  });

  it('mantém os controles de hash, tipo, decodificação e limite de bytes', async () => {
    const grande = new Uint8Array(LIMITE_DA_FOTO + 1);
    grande.set(PNG_LIMPO);
    for (const enviada of [
      { ...copia(), sha256: '0'.repeat(64) }, copia(oficial, new Uint8Array([1, 2, 3])),
      copia(oficial, PNG_LIMPO.slice(0, 24)), copia(oficial, grande),
    ]) expect(await fotoComercial(chave, host, enviada, loja)).toBeNull();
  });

  it('preserva a origem relativa já autorizada pelo servidor sem aceitar URLs absolutas de outros hosts', async () => {
    const anterior = 'fotos.example.invalid';
    const caminho = 'imagens/lanche.png';
    const enviada = copia('https://' + anterior + '/' + caminho);
    expect(await fotoComercial(caminho, anterior, enviada, loja)).toMatchObject({ fotoHash: enviada.sha256 });
    expect(await fotoComercial(enviada.url, anterior, enviada, loja)).toBeNull();
    expect(await fotoComercial(caminho, host, enviada, loja)).toBeNull();
    expect(await fotoComercial(caminho, anterior, copia(), loja)).toBeNull();
    const cruzado = 'pasta/' + outra + '/foto.png';
    expect(await fotoComercial(cruzado, anterior, copia('https://' + anterior + '/' + cruzado), loja)).toBeNull();
  });
});
