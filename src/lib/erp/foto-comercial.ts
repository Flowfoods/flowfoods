import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prepararFoto } from './foto';

export type CopiaComercial = { url: string; sha256: string; bytes: Uint8Array };

const hostIfood = 'static-images.ifood.com.br';
const pratos = 'https://' + hostIfood + '/pratos/';
const uuid = z.guid();

function mesmaOrigem(caminho: string, host: string, url: string, merchantId: string) {
  if (caminho.length > 2048 || !uuid.safeParse(merchantId).success) return false;
  if (host === hostIfood) {
    const chave = caminho.startsWith(pratos) ? caminho.slice(pratos.length) : caminho;
    const partes = chave.split('/');
    // Só a identidade da loja ignora a caixa do UUID. A chave deve ser literal.
    return partes.length === 2 && partes[0].toLowerCase() === merchantId.toLowerCase()
      && /^[a-z0-9][a-z0-9_-]*\.(?:jpe?g|png)$/i.test(partes[1]) && url === pratos + chave;
  }
  // Uma origem pré-autorizada também não pode trocar de loja em subpastas.
  return /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(host)
    && /^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(caminho) && !/(^|\/)\.{1,2}(\/|$)|\/\//.test(caminho)
    && caminho.split('/').slice(0, -1).every(p => !uuid.safeParse(p).success || p.toLowerCase() === merchantId.toLowerCase())
    && url === 'https://' + host + '/' + caminho;
}

/** Recebe bytes de uma origem já autorizada pelo servidor. Não resolve URLs,
 * não busca imagens nem aceita o host de uma solicitação do navegador. */
export async function fotoComercial(caminho: string | null, host: string | undefined, copia: CopiaComercial, merchantId: string) {
  if (!host || !caminho || !mesmaOrigem(caminho, host, copia.url, merchantId)) return null;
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
