import { createHash } from 'node:crypto';
import { prepararFoto } from './foto';

export type CopiaComercial = { url: string; sha256: string; bytes: Uint8Array };

/** Recebe bytes de uma origem já autorizada pelo servidor. Não resolve URLs,
 * não busca imagens nem aceita o host de uma solicitação do navegador. */
export async function fotoComercial(caminho: string | null, host: string | undefined, copia: CopiaComercial) {
  if (!host || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(host) || !caminho ||
      !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(caminho) || /(^|\/)\.{1,2}(\/|$)|\/\//.test(caminho) ||
      copia.url !== 'https://' + host + '/' + caminho) return null;
  const foto = prepararFoto(copia.bytes);
  if (!foto.ok || createHash('sha256').update(copia.bytes).digest('hex') !== copia.sha256) return null;
  try {
    // Mesmo decodificador utilizado pelo otimizador de imagens do Next.
    const { default: sharp } = await import('sharp');
    const imagem = sharp(foto.bytes, { limitInputPixels: 24000000, failOn: 'warning' });
    const meta = await imagem.metadata();
    if ((meta.pages ?? 1) !== 1 || 'image/' + meta.format !== foto.mime) return null;
    const thumb = await imagem.resize(168, 168, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
    return {
      fotoHash: copia.sha256, fotoMime: foto.mime, foto: new Uint8Array(foto.bytes), miniatura: new Uint8Array(thumb),
    };
  } catch {
    return null;
  }
}
