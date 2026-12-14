/**
 * Escolha depois de entrar, só para quem tem mais de um ambiente: mais de um parceiro (consultor, sócio de rede) e/ou,
 * pela porta única, a administração FlowFoods aberta junto com o ERP (contas de mesmo e-mail que conferiram, cada uma
 * pela própria senha). O servidor confere o vínculo antes de gravar o parceiro na sessão; a administração só aparece
 * com a sessão dela válida e da mesma pessoa.
 */

import { EnvioComEstado } from '@/components/erp/ui/botoes';
import { redirect } from 'next/navigation';
import { INICIO_DA_ADMINISTRACAO, lerRetorno } from '@/lib/entrada-destino';
import { STATUS_DO_PARCEIRO } from '@/lib/erp/parceiros';
import { origemDoSite, sessaoDaRequisicao } from '@/lib/erp/sessao';
import { sessaoAdministrativaDaRequisicao } from '@/lib/rodolfo/sessao';
import { Ponto } from '@/components/erp/ui/superficies';
import { acaoEscolherParceiro, acaoSair } from '../actions';

export const dynamic = 'force-dynamic';

const LINHA = 'flex min-h-[64px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-texto/5';

export default async function EscolherPage(props: { searchParams: Promise<{ retorno?: string | string[] }> }) {
  const { retorno: pedido } = await props.searchParams;
  const [sessao, adm] = await Promise.all([sessaoDaRequisicao(), sessaoAdministrativaDaRequisicao()]);
  if (!sessao) redirect('/entrar');
  // A administração só aparece se a sessão dela for da MESMA pessoa (mesmo e-mail) da sessão do ERP.
  const administracao = !!adm && adm.email === sessao.usuario.email;
  // Só o retorno do ERP segue para depois da escolha do parceiro.
  const retorno = lerRetorno(typeof pedido === 'string' ? pedido : null, await origemDoSite());
  const retornoDoErp = retorno?.area === 'erp' ? retorno.caminho : '';

  // Num cartão, como a entrada: sobre o vídeo do fundo (decisão 552), o texto só fica legível na superfície do tema.
  return (
    <section className="ff-entrada-cartao">
      <div className="mb-2 text-center text-[12px] font-semibold uppercase tracking-[0.18em] text-suave">
        Olá, {sessao.usuario.nome.split(' ')[0]}
      </div>
      <h1 className="text-center font-display text-[28px] font-bold leading-tight tracking-tight sm:text-[30px]">
        {administracao ? 'Onde você vai trabalhar?' : 'Com qual parceiro vai trabalhar?'}
      </h1>
      <p className="mb-6 mt-2 text-center text-[15px] text-suave">
        {administracao ? 'Sua conta tem os dois ambientes, abertos neste aparelho. Sair encerra os dois. Ao fechar o navegador, a administração fecha; o ERP só continua se você marcou “Manter conectado”.' : 'Dá para trocar depois, pelo topo da tela.'}
      </p>
      {administracao && (
        <>
          <h2 className="mb-2 text-[13px] font-semibold text-suave">Administração</h2>
          <div className="mb-6 overflow-hidden rounded-cartao border border-linha bg-painel">
            {/* Navegação completa: a sessão da administração já está no cookie, e o /rodolfo a confere de novo. */}
            <a href={INICIO_DA_ADMINISTRACAO} className={LINHA}>
              <span className="min-w-0">
                <span className="block truncate font-medium text-texto">Administração FlowFoods</span>
                <span className="mt-0.5 block text-[12px] text-suave">Barney OS</span>
              </span>
              <span aria-hidden className="text-suave">
                →
              </span>
            </a>
          </div>
          <h2 className="mb-2 text-[13px] font-semibold text-suave">ERP do parceiro</h2>
        </>
      )}
      <ul className="overflow-hidden rounded-cartao border border-linha bg-painel">
        {sessao.parceiros.map((p) => {
          const s = STATUS_DO_PARCEIRO[p.status];
          const atual = sessao.parceiro?.id === p.id;
          return (
            <li key={p.id} className="border-t border-linha first:border-t-0">
              <form action={acaoEscolherParceiro}>
                <input type="hidden" name="parceiroId" value={p.id} />
                {retornoDoErp && <input type="hidden" name="retorno" value={retornoDoErp} />}
                <EnvioComEstado className={LINHA}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-texto">{p.nome}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-[12px] text-suave">
                      <Ponto tom={s.tom} />
                      {s.rotulo}
                      {atual && ' · aberto agora'}
                    </span>
                  </span>
                  <span aria-hidden className="text-suave">
                    →
                  </span>
                </EnvioComEstado>
              </form>
            </li>
          );
        })}
      </ul>
      <form action={acaoSair} className="mt-6 text-center">
        <EnvioComEstado pendente="Saindo…" className="min-h-11 text-[14px] text-suave underline-offset-4 transition hover:text-texto hover:underline">
          Sair
        </EnvioComEstado>
      </form>
    </section>
  );
}
