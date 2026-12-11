/**
 * Shell do nível 1 (o Rodolfo): o MESMO shell do /erp, com os módulos do
 * Barney antigo (Comercial, Clientes, Sistema) e os Parceiros Flow. Fica num
 * grupo de rota para o login e a definição de senha ficarem de fora.
 *
 * A sessão é a do next-auth (`exigirNivel1`), separada da sessão das pessoas
 * dos parceiros. O layout não substitui a checagem: cada página continua
 * chamando a sua (o middleware também exige a sessão em /rodolfo).
 */

import { cache } from 'react';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/db';
import { AJUDA_DE_USO_ERP } from '@/lib/constants';
import { ajudaParaATela } from '@/lib/erp/ajuda';
import { diaDe } from '@/lib/erp/ajuda-rota';
import { exigirNivel1, leituraDoParceiro } from '@/lib/erp/contexto';
import { modulosLiberados, modulosNaoLiberados } from '@/lib/erp/liberacao';
import { VERSAO_DO_ERP } from '@/lib/erp/modulos';
import { STATUS_DO_PARCEIRO } from '@/lib/erp/parceiros';
import { COOKIE_MENU, COOKIE_TEMA, lerMenuRecolhido, lerTema } from '@/lib/erp/tema';
import { contarPedidosAbertos } from '@/lib/erp/pedidos';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { navegacaoDoNivel1 } from '@/lib/rodolfo/modulos';
import { contarRespostasSemClassificar } from '@/lib/rodolfo/notificacoes';
import { AppShell } from '@/components/erp/shell/AppShell';
import { escolherMarcaDoParceiro, identidadeDoParceiro } from '@/components/erp/shell/identidade-acoes';
import { obterFotoPessoalNivel1 } from '@/lib/erp/identidade';
import { EscopoDoRascunho } from '@/components/erp/telas/cadastro/rascunho';
import type { Notificacao } from '@/components/erp/shell/tipos';
import { acaoSair } from '@/app/entrar/actions';
import { acaoBuscarNoParceiro, acaoEscolherVisaoDoParceiro, acaoVisaoDoParceiro } from './acoes-do-shell';

export const dynamic = 'force-dynamic';

const parceirosDoShell = cache(() =>
  prisma.parceiroFlow.findMany({ select: { id: true, slug: true, nome: true, status: true }, orderBy: { nome: 'asc' } }),
);

/**
 * B0.1 · o que cada parceiro NÃO tem liberado, para o menu da operação aberta pelo Barney marcar as abas desses módulos
 * ("Não liberado"). Só leitura, pelo portão de tenant, uma consulta curta por parceiro (como a Central de Integrações),
 * em paralelo com as outras leituras do layout. Se a leitura de um parceiro falhar, ele fica sem a lista e o menu não
 * marca nada (falta de dado não vira estado); o log avisa, sem dado do parceiro, para uma falha repetida não passar calada.
 */
function naoLiberadosDe(ids: readonly string[]): Promise<(string[] | undefined)[]> {
  return Promise.all(
    ids.map((id) =>
      modulosLiberados(leituraDoParceiro(id)).then(
        (liberados) => modulosNaoLiberados(liberados) as string[],
        (erro: unknown) => {
          console.warn('B0.1 · menu do Barney sem a marca de liberação de um parceiro:', erro instanceof Error ? erro.name : 'erro');
          return undefined;
        },
      ),
    ),
  );
}

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const sessao = await exigirNivel1();
  const [[parceiros, naoLiberados], semClassificar, pedidos, fotoArquivo] = await Promise.all([
    parceirosDoShell().then(async (ps) => [ps, await naoLiberadosDe(ps.map((p) => p.id))] as const),
    contarRespostasSemClassificar(),
    contarPedidosAbertos(),
    obterFotoPessoalNivel1(sessao),
  ]);
  const c = await cookies();

  const notificacoes: Notificacao[] = [];
  if (pedidos.abertos > 0) {
    notificacoes.push({
      titulo: `${pedidos.abertos} ${pedidos.abertos === 1 ? 'pedido aguardando' : 'pedidos aguardando'} liberação`,
      detalhe: pedidos.atrasados > 0 ? `Parceiros Flow · ${pedidos.atrasados} com atraso` : 'Parceiros Flow · dentro do prazo',
      href: '/rodolfo/onboarding',
    });
  }
  if (semClassificar > 0) {
    notificacoes.push({
      titulo: `${semClassificar} resposta${semClassificar === 1 ? '' : 's'} sem classificar`,
      detalhe: 'Inbox · a IA ainda não leu',
      href: '/rodolfo/inbox',
    });
  }

  return (
    <AppShell
      chaveDoContexto={'n1:' + sessao.userId}
      navegacao={navegacaoDoNivel1()}
      contexto="Nível 1 · FlowFoods"
      usuario={{ nome: sessao.autorNome, papel: 'Nível 1 · FlowFoods', fotoUrl: fotoArquivo ? `/rodolfo/perfil/foto?v=${encodeURIComponent(fotoArquivo)}` : null }}
      identidade={{ modo: 'nivel1', revisao: Date.now(), carregar: identidadeDoParceiro, escolher: escolherMarcaDoParceiro }}
      tema={lerTema(c.get(COOKIE_TEMA)?.value)}
      menuRecolhido={lerMenuRecolhido(c.get(COOKIE_MENU)?.value)}
      versao={VERSAO_DO_ERP}
      visao={{
        modo: 'nivel1',
        parceiros: parceiros.map((p, i) => ({
          slug: p.slug,
          nome: p.nome,
          rotuloStatus: STATUS_DO_PARCEIRO[p.status].rotulo,
          ...(naoLiberados[i] ? { naoLiberados: naoLiberados[i] } : {}),
        })),
        carregar: acaoVisaoDoParceiro,
        escolher: acaoEscolherVisaoDoParceiro,
      }}
      notificacoes={notificacoes}
      links={[{ rotulo: 'Meu perfil', href: '/rodolfo/perfil' }, { rotulo: 'Regras de envio', href: '/rodolfo/config' }]}
      // Login unificado: o mesmo Sair do /erp encerra as duas sessões deste aparelho e volta à porta única.
      sair={acaoSair}
      buscarInsumosDoParceiro={acaoBuscarNoParceiro}
      // Nível 1: só o botão "?" dentro do parceiro (a ajuda lê o mesmo registro). Sem caixa, sem pergunta e sem preferência.
      ajuda={{ entradas: ajudaParaATela(ALCANCE_FLOWFOODS), preferencia: null, acoes: null, hoje: diaDe(new Date()), contato: AJUDA_DE_USO_ERP }}
    >
      <EscopoDoRascunho escopo={`n1:${sessao.userId}`}>{children}</EscopoDoRascunho>
    </AppShell>
  );
}
