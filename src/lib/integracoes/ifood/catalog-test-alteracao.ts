import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { prepararImagemIdentidade } from '../../erp/identidade-imagem';
import { LIMITES_DO_PRECO } from '../../erp/preco-campos';
import { statusCatalog } from './catalog-item';
import { ErroContratoCatalog } from './catalog-listagem';
import type { ChamadaIfood } from './http';

// Contrato unitário de Catalog v2. O chamador confere a origem TEST e a autorização antes de enviar.
// https://developer.ifood.com.br/pt-BR/docs/references — Food / Catalog v2, Item e Option.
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
  const base = `/catalog/v2.0/merchants/${origem}`;
  const corpo = a.campo === 'preco' ? { price: { value: a.centavos / 100 } } : { status: a.status };
  // Merge Patch de item identifica o recurso na URL. Opções ainda usam as rotas por campo.
  if (a.alvo === 'item') return { metodo: 'PATCH', familia: 'catalog', caminho: base + '/items/' + a.id, corpo };
  const campo = a.campo === 'preco' ? 'price' : 'status';
  return { metodo: 'PATCH', familia: 'catalog', caminho: base + '/options/' + campo, corpo: { optionId: a.id, ...corpo } };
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

// O caminho completo precisa caber em ProductDto.imagePath antes do PUT.
const respostaUpload = z.strictObject({ imagePath: z.string().max(120), merchantId: uuid.optional() });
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
