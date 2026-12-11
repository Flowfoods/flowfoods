/**
 * Guarda se a Saúde do cardápio fica aberta para a pessoa (decisão 548). Quem chama são as rotas `POST .../fichas/saude`
 * do ERP e do Barney, ao lado da lista de fichas.
 *
 * É uma rota simples, não uma ação do servidor: no Next, gravar cookie numa ação faz a página inteira ser montada de
 * novo (cerca de 1 MB a cada toque, medido na revisão de 11/12). Aqui a resposta é só o 204 com o cookie.
 *
 * A pessoa vem da SESSÃO, resolvida pela rota no servidor ("erp:<id>" ou "barney:<id>"), nunca do corpo do pedido.
 * Sem sessão: 401. Sem acesso à Saúde (a rota do ERP confere a permissão) ou pedido de outra origem: 403. Corpo fora
 * do formato (`{"aberta": true|false}` em JSON): 400. Tudo isso antes de ler o corpo inteiro, e em nenhum desses casos o
 * cookie muda. Não lê nem grava dado do parceiro: só muda como a lista de fichas abre.
 */

import { cookies } from 'next/headers';
import { lerComTeto } from './corpo-limitado';
import { mesmaOrigem } from './mesma-origem';
import { COOKIE_SAUDE, lembrarSaude, pessoaValida } from './saude-preferencia';
import { sessaoSegura } from './sessao-cookie';
import { VALIDADE_DA_PREFERENCIA_S } from './tema';

/** `{"aberta":false}` tem 16 bytes; nada legítimo passa de 64. */
const TETO_DO_CORPO = 64;

const resposta = (status: number) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

async function abertaDoCorpo(req: Request): Promise<boolean | null> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return null;
  const bytes = await lerComTeto(req, TETO_DO_CORPO);
  if (!bytes) return null;
  try {
    const corpo: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const aberta = (corpo as { aberta?: unknown } | null)?.aberta;
    return typeof aberta === 'boolean' ? aberta : null;
  } catch {
    return null;
  }
}

/** `permitido`: a pessoa vê a Saúde (no ERP, quem vê fichas e preços; pelo Barney, a sessão da administração). */
export async function guardarSaudeDaPessoa(req: Request, pessoa: string | null, permitido = true): Promise<Response> {
  if (!pessoaValida(pessoa)) return resposta(401);
  if (!permitido || !mesmaOrigem(req)) return resposta(403);
  const aberta = await abertaDoCorpo(req);
  if (aberta === null) return resposta(400);
  const c = await cookies();
  const valor = lembrarSaude(c.get(COOKIE_SAUDE)?.value, pessoa, aberta);
  c.set(COOKIE_SAUDE, valor, {
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
    secure: sessaoSegura(),
    // Ninguém mais com a Saúde aberta neste aparelho: o cookie vence na hora.
    maxAge: valor ? VALIDADE_DA_PREFERENCIA_S : 0,
  });
  return resposta(204);
}
