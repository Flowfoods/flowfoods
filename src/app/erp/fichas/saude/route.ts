/**
 * Guarda se a Saúde do cardápio fica aberta para a pessoa do parceiro (decisão 548). A pessoa vem da SESSÃO
 * (`erp:<id>`, o mesmo que a lista de fichas usa para chegar aberta ou fechada), nunca do pedido. Só guarda quem vê a
 * Saúde: a lista de fichas ("ver fichas técnicas") com preços ("ver preços"), como a página. Regras em
 * `src/lib/erp/saude-preferencia-rota.ts`.
 */

import { parceiroDaSessaoOuNada, pode } from '@/lib/erp/contexto';
import { guardarSaudeDaPessoa } from '@/lib/erp/saude-preferencia-rota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const ctx = await parceiroDaSessaoOuNada();
  if (!ctx) return guardarSaudeDaPessoa(req, null);
  const veASaude = pode(ctx.alcance, 'fichas.ver') && pode(ctx.alcance, 'precos.ver');
  return guardarSaudeDaPessoa(req, `erp:${ctx.sessao.userId}`, veASaude);
}
