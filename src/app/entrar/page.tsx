/**
 * Porta única (login unificado): o mesmo e-mail e senha para as pessoas dos parceiros (ERP) e para a administração
 * (Barney). As contas e as sessões continuam separadas (`actions.ts`); quem decide o destino é a conta conferida no
 * servidor (`src/lib/entrada-destino.ts`).
 */

import { redirect } from 'next/navigation';
import { AJUDA_DE_ACESSO_ERP } from '@/lib/constants';
import { destinoDeQuemJaEntrou, lerRetorno } from '@/lib/entrada-destino';
import { configDoRosto, rostoPossivel } from '@/lib/erp/rosto';
import { origemDoSite, sessaoDaRequisicao } from '@/lib/erp/sessao';
import { sessaoAdministrativaDaRequisicao } from '@/lib/rodolfo/sessao';
import { EsqueciASenha } from './ajuda';
import { FormEntrar } from './form-entrar';

export const dynamic = 'force-dynamic';

const AVISOS: Record<string, string> = {
  criada: 'Senha criada. Agora entre com o seu e-mail e a senha nova.',
  saiu: 'Você saiu. Até a próxima.',
  // O Sair apagou as sessões do aparelho, mas o banco não confirmou que desligou as notificações (decisão 549).
  saiuSemDesligarAvisos:
    'Você saiu, mas as notificações deste aparelho podem não ter sido desligadas. Se ele for compartilhado, bloqueie as notificações deste site no navegador.',
};

/** O rosto só funciona em https (ou localhost): em http o botão nem aparece. */
function rostoNoSite(): boolean {
  try {
    return rostoPossivel(configDoRosto());
  } catch {
    return false;
  }
}

type Parametros = { senha?: string; saiu?: string; retorno?: string | string[]; callbackUrl?: string | string[] };
const umTexto = (v: string | string[] | undefined) => (typeof v === 'string' ? v : null);

export default async function EntrarPage(props: { searchParams: Promise<Parametros> }) {
  const searchParams = await props.searchParams;
  // `retorno` vem do /erp e do /rodolfo/login; `callbackUrl`, do next-auth. Validado aqui e de novo na action.
  const retorno = lerRetorno(umTexto(searchParams.retorno) ?? umTexto(searchParams.callbackUrl), await origemDoSite());
  const [erp, administracao] = await Promise.all([sessaoDaRequisicao(), sessaoAdministrativaDaRequisicao()]);
  // Sessões de pessoas diferentes no mesmo aparelho (cookie antigo): ninguém segue direto; quem entrar limpa a outra.
  const misturadas = !!erp && !!administracao && administracao.email !== erp.usuario.email;
  const destino = misturadas
    ? null
    : destinoDeQuemJaEntrou({ erp: erp ? { escolher: !erp.parceiro } : null, administracao: !!administracao }, retorno);
  if (destino) redirect(destino);
  const semDesligarAvisos = searchParams.senha !== 'criada' && searchParams.saiu === 'avisos';
  const aviso =
    searchParams.senha === 'criada'
      ? AVISOS.criada
      : semDesligarAvisos
        ? AVISOS.saiuSemDesligarAvisos
        : searchParams.saiu
          ? AVISOS.saiu
          : null;
  const rosto = rostoNoSite();

  return (
    <>
      <section aria-labelledby="entrar-titulo" className="ff-entrada-cartao">
        <h1 id="entrar-titulo" tabIndex={-1} className="font-display text-[28px] font-bold leading-[1.15] tracking-tight min-[400px]:text-[30px] sm:text-[34px]">
          Acesse sua conta
        </h1>
        <p className="mb-7 mt-1 text-[16px] leading-relaxed text-suave">Entre com seu e-mail e senha.</p>
        <FormEntrar aviso={aviso} avisoDeAtencao={semDesligarAvisos} rosto={rosto} retorno={retorno?.caminho ?? ''} />
        <div id="esqueci-a-senha" tabIndex={-1} className="ff-entrada-esqueci mt-7 border-t border-linha pt-5">
          <EsqueciASenha />
          <a
            href="#entrar-titulo"
            className="mt-4 inline-flex min-h-11 items-center text-[15px] font-semibold text-acento underline-offset-4 hover:underline"
          >
            Voltar para a entrada
          </a>
        </div>
      </section>
      {/* Fora do cartão, direto sobre o vídeo: texto claro da cena, nos dois temas. */}
      <p className="ff-entrada-cena mt-8 text-center text-[16px] leading-relaxed text-suave">
        Precisa de ajuda?{' '}
        <a
          href={AJUDA_DE_ACESSO_ERP.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-acento underline-offset-4 hover:underline"
        >
          Fale com a FlowFoods<span className="sr-only"> pelo WhatsApp (abre em outra aba)</span>
        </a>
      </p>
    </>
  );
}
