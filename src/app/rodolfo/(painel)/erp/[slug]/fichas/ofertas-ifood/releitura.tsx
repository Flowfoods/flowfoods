import { BotaoAcao } from '@/components/erp/ui/botoes';
import { Aviso, Painel } from '@/components/erp/ui/superficies';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ErroDeRelatorio } from '@/lib/erp/tenant';
import { lerReleituraOfertaCatalogTest } from '@/lib/integracoes/core/releitura-oferta-catalog-test';
import { solicitarReleitura } from './actions';
import { AtualizarAndamento } from './atualizar-andamento';

const resultado = {
  PENDENTE: 'Aguardando leitura pelo worker.',
  EM_EXECUCAO: 'Consulta ao catálogo em andamento.',
  VENDAVEL: 'Oferta vendável no momento da releitura.',
  INDISPONIVEL: 'Oferta indisponível no momento da releitura.',
  INCONCLUSIVA: 'Venda da oferta selecionada não confirmada.',
  FALHA: 'Falha técnica na releitura do catálogo.',
} as const;

const formato = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});

export async function ReleituraDoCatalogo({ ctx, ofertaId, atual }: {
  ctx: ContextoDoParceiro; ofertaId: string; atual: boolean;
}) {
  let leitura;
  try {
    leitura = await lerReleituraOfertaCatalogTest(ctx, ofertaId);
  } catch (erro) {
    if (!(erro instanceof ErroDeRelatorio)) throw erro;
    return <Aviso titulo="Não foi possível consultar a releitura TEST."><AtualizarAndamento /></Aviso>;
  }
  if (leitura === null) return null;
  const recibo = leitura === 'SEM_SOLICITACAO' ? null : leitura;
  const processando = recibo?.estado === 'PENDENTE' || recibo?.estado === 'EM_EXECUCAO';
  return <Painel id="releitura-catalogo" titulo="Releitura do catálogo TEST">
    <div className="space-y-3 text-sm">
      {recibo ? <>
        <p>{resultado[recibo.estado]}</p>
        {recibo.motivo && <p className="text-suave">{recibo.motivo}</p>}
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-suave">Solicitação · horário de Brasília</dt>
            <dd><time dateTime={recibo.solicitadoEm.toISOString()}>{formato.format(recibo.solicitadoEm)}</time></dd></div>
          {recibo.concluidoEm && <div><dt className="text-suave">Conclusão · horário de Brasília</dt>
            <dd><time dateTime={recibo.concluidoEm.toISOString()}>{formato.format(recibo.concluidoEm)}</time></dd></div>}
        </dl>
      </> : <p>Nenhuma releitura solicitada para esta oferta.</p>}
      {processando ? <AtualizarAndamento />
        : atual && <BotaoAcao acao={solicitarReleitura.bind(null, ctx.parceiro.slug, ofertaId)} className="w-fit">
          Reler oferta no iFood TEST
        </BotaoAcao>}
    </div>
  </Painel>;
}
