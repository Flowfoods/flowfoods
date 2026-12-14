import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ErroDeTenant } from '@/lib/erp/tenant';
import { ConflitoReviewPolitica, resolverReviewPoliticaNaTransacao, versionarReviewPolitica } from '../ifood/review-politica';
import { novaReviewPoliticaSchema } from '../ifood/review-politica-campos';
import { origemDoPeriodoReview, podeVerReviewTest } from './consulta-periodo-review-test';

const campos = ['tom', 'assinatura', 'exemplos', 'restricoes', 'limiteEditorial', 'motivo'] as const;
type Resultado = { ok: true } | { ok: false; mensagem: string };
const indisponivel = { ok: false, mensagem: 'Cadastro indisponível para esta loja e origem TEST.' } as const;
const existente = { ok: false, mensagem: 'Já existe uma política aplicável. Atualize a página para consultá-la.' } as const;

export function lerPrimeiraPoliticaReviewTest(lojaId: string, dados: FormData) {
  if (!(dados instanceof FormData)) return null;
  const valores = new Map<string, string>();
  for (const [nome, valor] of dados) {
    // Metadados internos do formulário do Next não fazem parte da política.
    if (nome.startsWith('$ACTION_')) continue;
    if (!campos.some(c => c === nome) || valores.has(nome) || typeof valor !== 'string' || valor.includes('\0')) return null;
    valores.set(nome, valor);
  }
  if (valores.size !== campos.length) return null;
  const limite = valores.get('limiteEditorial')!;
  if (!/^[1-9]\d{0,4}$/.test(limite)) return null;
  const linhas = (nome: 'exemplos' | 'restricoes') => valores.get(nome)!.split(/\r\n?|\n/).filter(linha => linha.trim());
  const entrada = novaReviewPoliticaSchema.safeParse({
    lojaId, versaoEsperada: 0, motivo: valores.get('motivo'),
    conteudo: { tom: valores.get('tom'), assinatura: valores.get('assinatura'),
      exemplos: linhas('exemplos'), restricoes: linhas('restricoes'), limiteEditorial: Number(limite) },
  });
  return entrada.success ? entrada.data : null;
}

/** Cadastro inicial interno. A autoria vem da sessão N1 e não existe envio ao canal. */
export async function cadastrarPrimeiraPoliticaReviewTest(ctx: ContextoDoParceiro, lojaId: string, dados: FormData): Promise<Resultado> {
  if (!podeVerReviewTest(ctx, lojaId) || !ctx.podeEscrever || ctx.bloqueio || ctx.cliente.somenteLeitura ||
    !ctx.sessao.userId.trim() || !ctx.sessao.autorNome.trim()) return indisponivel;
  const entrada = lerPrimeiraPoliticaReviewTest(lojaId, dados);
  if (!entrada) return { ok: false, mensagem: 'Confira o tom, o motivo e o limite inteiro de 1 a 10.000. Use até 20 linhas por lista, com até 5.000 caracteres por linha.' };
  try {
    return await ctx.cliente.transacao(async tx => {
      if (!await origemDoPeriodoReview(tx, lojaId, true)) return indisponivel;
      if (await resolverReviewPoliticaNaTransacao(tx, lojaId)) return existente;
      await versionarReviewPolitica(tx, ctx.sessao, entrada);
      return { ok: true };
    });
  } catch (erro) {
    if (erro instanceof ConflitoReviewPolitica) return existente;
    if (erro instanceof ErroDeTenant) return indisponivel;
    throw erro;
  }
}
