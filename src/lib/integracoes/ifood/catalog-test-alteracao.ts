import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { prepararImagemIdentidade } from '../../erp/identidade-imagem';
import { LIMITES_DO_PRECO } from '../../erp/preco-campos';
import { statusCatalog } from './catalog-item';
import { ErroContratoCatalog } from './catalog-listagem';
import type { ChamadaIfood } from './http';

// Contrato unitário de Catalog v2. O chamador confere a origem TEST e a autorização antes de enviar.
// https://developer.ifood.com.br/en-US/docs/food/guides/modules/catalog/endpoints
export type AlteracaoTeste = { alvo: 'item' | 'opcao'; id: string } & (
  { campo: 'preco'; centavos: number } | { campo: 'status'; status: 'AVAILABLE' | 'UNAVAILABLE' }
);

const uuid = z.guid().toLowerCase();
const alvo = { alvo: z.enum(['item', 'opcao']), id: uuid };
const alteracaoSchema = z.discriminatedUnion('campo', [
  z.strictObject({ ...alvo, campo: z.literal('preco'), centavos: z.int().nonnegative().max(LIMITES_DO_PRECO.centavos) }),
  z.strictObject({ ...alvo, campo: z.literal('status'), status: statusCatalog }),
]);

function loja(merchantId: string): string {
  const id = uuid.safeParse(merchantId);
  if (!id.success) throw new ErroContratoCatalog('PARAMETROS', 'Loja inválida para o catálogo TEST.');
  return id.data;
}

/** A alteração vale para o recurso inteiro. Não envia modificadores de contexto nem uma operação em lote. */
export function montarAlteracaoTeste(merchantId: string, alteracao: AlteracaoTeste): ChamadaIfood {
  const origem = loja(merchantId);
  const resultado = alteracaoSchema.safeParse(alteracao);
  if (!resultado.success) throw new ErroContratoCatalog('PARAMETROS', 'Alteração inválida para o catálogo TEST.');
  const a = resultado.data;
  const recurso = a.alvo === 'item' ? 'items' : 'options';
  const identificador = a.alvo === 'item' ? { itemId: a.id } : { optionId: a.id };
  const caminho = `/catalog/v2.0/merchants/${origem}/${recurso}`;
  return a.campo === 'preco'
    ? { metodo: 'PATCH', familia: 'catalog', caminho: caminho + '/price', corpo: { ...identificador, price: { value: a.centavos / 100 } } }
    : { metodo: 'PATCH', familia: 'catalog', caminho: caminho + '/status', corpo: { ...identificador, status: a.status } };
}

const limiteImagem = 5 * 1024 * 1024;
const limiteBase64 = Math.ceil(limiteImagem / 3) * 4;
const imagemInvalida = () => new ErroContratoCatalog('PARAMETROS', 'Imagem inválida para o catálogo TEST.');

export function montarUploadTeste(merchantId: string, imagem: string): ChamadaIfood {
  const origem = loja(merchantId);
  const prefixo = typeof imagem === 'string' && /^data:image\/(png|jpe?g);base64,/.exec(imagem);
  if (!prefixo || imagem.length > prefixo[0].length + limiteBase64) throw imagemInvalida();
  const conteudo = imagem.slice(prefixo[0].length);
  const bytes = Buffer.from(conteudo, 'base64');
  // Buffer aceita espaços, alfabeto de URL e preenchimento incorreto. Exigir a representação canônica.
  if (bytes.length > limiteImagem || bytes.toString('base64') !== conteudo) throw imagemInvalida();
  const foto = prepararImagemIdentidade(bytes);
  if (!foto.ok || foto.extensao !== (prefixo[1] === 'png' ? 'png' : 'jpg')) throw imagemInvalida();
  const image = `data:${foto.mime};base64,${Buffer.from(foto.bytes).toString('base64')}`;
  return { metodo: 'POST', familia: 'catalog', caminho: `/catalog/v2.0/merchants/${origem}/image/upload`, corpo: { image } };
}

const respostaUpload = z.strictObject({ imagePath: z.string().max(292), merchantId: uuid.optional() });
const arquivo = /^[a-z0-9][a-z0-9_-]*\.(?:jpe?g|png)$/i;

/** A resposta da API identifica um arquivo relativo na pasta da própria loja. */
export function conferirUploadTeste(merchantId: string, dados: unknown): string {
  const origem = loja(merchantId);
  const resultado = respostaUpload.safeParse(dados);
  if (resultado.success) {
    const { imagePath, merchantId: declarada } = resultado.data;
    const partes = imagePath.split('/');
    if ((!declarada || declarada === origem) && partes.length === 2
        && partes[0].toLowerCase() === origem && arquivo.test(partes[1])) return imagePath;
  }
  throw new ErroContratoCatalog('ESQUEMA', 'O iFood não confirmou o caminho da imagem na loja TEST.');
}
