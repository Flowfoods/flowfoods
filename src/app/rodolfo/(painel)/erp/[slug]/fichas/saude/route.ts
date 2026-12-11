/**
 * Guarda se a Saúde do cardápio fica aberta para quem abre o parceiro pelo Barney (decisão 548). A pessoa vem da sessão
 * da administração (`barney:<id>`, o mesmo que a lista de fichas do Barney usa), nunca do pedido; a escolha é da
 * pessoa, não do parceiro, por isso o slug não entra. Regras em `src/lib/erp/saude-preferencia-rota.ts`.
 */

import { guardarSaudeDaPessoa } from '@/lib/erp/saude-preferencia-rota';
import { sessaoAdministrativaDaRequisicao } from '@/lib/rodolfo/sessao';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const conta = await sessaoAdministrativaDaRequisicao();
  return guardarSaudeDaPessoa(req, conta ? `barney:${conta.id}` : null);
}
