/**
 * Endereço antigo do login da administração. Desde o login unificado, a entrada é a porta única (`/entrar`): aqui só se
 * encaminha para lá, com a página pedida. Link salvo, favorito e `exigirNivel1` continuam funcionando.
 *
 * Sem página pedida, o retorno é o início da administração (quem abriu este endereço queria o `/rodolfo`). O retorno só
 * escolhe a página: a conta conferida no `/entrar` é quem decide se a administração abre.
 */

import { redirect } from 'next/navigation';
import { INICIO_DA_ADMINISTRACAO, lerRetorno } from '@/lib/entrada-destino';
import { origemDoSite } from '@/lib/erp/sessao';

export const dynamic = 'force-dynamic';

export default async function LoginDaAdministracao(props: { searchParams: Promise<{ callbackUrl?: string | string[] }> }) {
  const { callbackUrl } = await props.searchParams;
  const pedido = lerRetorno(typeof callbackUrl === 'string' ? callbackUrl : null, await origemDoSite());
  const retorno = pedido?.area === 'administracao' ? pedido.caminho : INICIO_DA_ADMINISTRACAO;
  redirect(`/entrar?retorno=${encodeURIComponent(retorno)}`);
}
