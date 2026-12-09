import { TelaConsultoriaDelivery } from '@/components/erp/telas/consultoria-delivery';
import { BotaoAcao } from '@/components/erp/ui/botoes';
import { Painel } from '@/components/erp/ui/superficies';
import { exigirParceiro } from '@/lib/erp/contexto';
import { moduloLiberado, opcoesDeRecorteDaConsultoria, recorteDaConsultoria } from '@/lib/erp/liberacao';
import { lerConsultoriaDelivery } from '@/lib/integracoes/core/consultoria-delivery';
import { acaoLiberarConsultoria, acaoPausarConsultoria } from './actions';
import { FormularioDoRecorte } from './formulario';

export const dynamic = 'force-dynamic';

export default async function ConsultoriaNoBarney(props: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  const filtros = await props.searchParams;
  const teste = ctx.parceiro.homologacaoDeIntegracao;
  const [resultado, recorte, opcoes, permiteDemonstracao] = await Promise.all([
    lerConsultoriaDelivery(ctx.cliente, ctx.alcance, { parceiroId: ctx.parceiro.id, homologacaoDeIntegracao: teste },
      { lojaId: filtros?.loja, fonteId: filtros?.fonte, dia: filtros?.dia, inicio: filtros?.inicio, fim: filtros?.fim, vitrines: filtros?.vitrines, marca: filtros?.marca }),
    recorteDaConsultoria(ctx.cliente),
    ctx.podeEscrever ? opcoesDeRecorteDaConsultoria(ctx.cliente, teste ? 'TEST' : 'PRODUCAO') : [],
    teste && moduloLiberado(ctx.cliente, 'integracao'),
  ]);
  const liberada = recorte.liberado;
  const totalOrigens = 1 + recorte.conexoesAdicionais.length;
  const totalLojas = recorte.lojas.length;
  const inicio = `/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}`;
  return <TelaConsultoriaDelivery
    base={`${inicio}/consultoria-delivery`} inicio={inicio} resultado={resultado} teste={teste} parceiro={ctx.parceiro.nome}
    baseFinanceiro={`/rodolfo/integracoes/${encodeURIComponent(ctx.parceiro.slug)}/financial`}
    linkDemonstracao={permiteDemonstracao ? `${inicio}/crm-clube/voz-do-cliente` : undefined}
    administracao={<Painel titulo="Acesso à prévia" subtitulo={ctx.parceiro.nome}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-suave">{liberada
            ? (totalLojas > 1 ? `Liberada para ${totalOrigens} origens em ${totalLojas} lojas`
              : totalOrigens === 1 ? 'Liberada para a origem selecionada' : `Liberada para ${totalOrigens} origens da mesma loja`)
            : 'Bloqueada neste parceiro'}</p>
          {ctx.podeEscrever && liberada && <BotaoAcao
            acao={acaoPausarConsultoria.bind(null, ctx.parceiro.slug, recorte.versaoRecorte)}
            confirmar="Pausar a prévia para este parceiro?"
          >Pausar prévia</BotaoAcao>}
        </div>
        {ctx.podeEscrever && (opcoes.length > 0 ? <FormularioDoRecorte
          acao={acaoLiberarConsultoria.bind(null, ctx.parceiro.slug)}
          opcoes={opcoes} atual={recorte.consultoriaConexaoId} adicionais={recorte.conexoesAdicionais}
          versao={recorte.versaoRecorte} liberada={liberada}
        /> : <p className="text-sm text-suave">Nenhuma origem Analytics ativa neste ambiente.</p>)}
      </div>
    </Painel>}
  />;
}
