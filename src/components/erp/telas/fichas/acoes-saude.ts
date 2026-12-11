'use server';

/**
 * Guarda, no aparelho, se a Saúde do cardápio fica aberta para esta pessoa
 * (decisão 548). Mesmo padrão do tema e do menu recolhido (`shell/acoes.ts`):
 * cookie de um ano, `SameSite=Lax`, só o servidor lê. Não lê o banco e não
 * concede nada: a única coisa que muda é como a lista de fichas abre.
 */

import { cookies } from 'next/headers';
import { sessaoSegura } from '@/lib/erp/sessao-cookie';
import { VALIDADE_DA_PREFERENCIA_S } from '@/lib/erp/tema';
import { COOKIE_SAUDE, lembrarSaude, pessoaValida } from '@/lib/erp/saude-preferencia';

export async function acaoGuardarSaude(pessoa: string, aberta: boolean): Promise<void> {
  if (!pessoaValida(pessoa) || typeof aberta !== 'boolean') return;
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
}
