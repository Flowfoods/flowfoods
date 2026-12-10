import { Aviso, Painel } from '@/components/erp/ui/superficies';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ErroDeRelatorio } from '@/lib/erp/tenant';
import { lerJanelaEventsTest } from '@/lib/integracoes/core/janela-events-test';
import { AtualizarAndamento } from './atualizar-andamento';
import { IniciarRecepcao } from './iniciar-recepcao';

const horario = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});
const estados = {
  ABERTA: 'Janela aberta para recepção.',
  COM_EVENTOS: 'Janela encerrada após receber eventos.',
  SEM_EVENTOS: 'Dez consultas concluídas sem eventos.',
  EXPIRADA: 'O prazo da janela terminou antes de completar as dez consultas.',
  FALHA: 'A recepção foi interrompida. Confira as consultas confirmadas.',
};
const confirmacoes = {
  'sem-lote-disponivel': 'Nenhum lote disponível para confirmar nesta rodada',
  aceito: 'Lote de confirmação aceito pelo iFood',
  pendente: 'Confirmação pendente',
  inconclusivo: 'Resposta inconclusiva',
};
const estadosDaImportacao = {
  PENDENTE: 'Aguardando importação',
  EM_EXECUCAO: 'Consultando o pedido no iFood',
  IMPORTADO: 'Pedido importado',
  JA_IMPORTADO: 'Pedido já presente na cozinha',
  INDISPONIVEL: 'Origem ou pedido indisponível',
  FORA_DA_JANELA: 'Prazo de consulta encerrado',
  FALHA: 'Falha na importação',
};

function Instante({ data }: { data: Date }) {
  return <time dateTime={data.toISOString()}>{horario.format(data)}</time>;
}

export async function JanelaDeRecepcao({ ctx, ofertaId }: { ctx: ContextoDoParceiro; ofertaId: string }) {
  let leitura;
  try {
    leitura = await lerJanelaEventsTest(ctx, ofertaId);
  } catch (erro) {
    if (!(erro instanceof ErroDeRelatorio)) throw erro;
    return <Aviso titulo="Não foi possível consultar a janela de recepção."><AtualizarAndamento /></Aviso>;
  }
  if (leitura === null) return null;
  const recibo = leitura === 'SEM_SOLICITACAO' ? null : leitura;
  const importando = recibo?.importacoes?.some(grupo => grupo.estado === 'PENDENTE' || grupo.estado === 'EM_EXECUCAO');
  return <Painel id="janela-recepcao-test" titulo="Recepção de pedidos TEST" subtitulo="Eventos FOOD desta loja">
    <div className="space-y-3 text-sm">
      <p>Abra a janela quando o consumidor estiver pronto no app de testes. O Barney consulta a loja
        por até cinco minutos e encerra a recepção ao receber eventos. Se você tiver acesso a Pedidos na Cozinha
        e o módulo estiver liberado, o Barney importa os detalhes dos pedidos dessa janela.</p>
      {recibo && <>
        <p><strong>{estados[recibo.estado]}</strong></p>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-suave">Solicitada em · Brasília</dt><dd><Instante data={recibo.solicitadoEm} /></dd></div>
          <div><dt className="text-suave">Prazo · Brasília</dt><dd><Instante data={recibo.limiteEm} /></dd></div>
          {recibo.concluidoEm && <div><dt className="text-suave">Encerrada em · Brasília</dt><dd><Instante data={recibo.concluidoEm} /></dd></div>}
          <div><dt className="text-suave">Rodadas iniciadas</dt><dd>{recibo.tentativas} de 10</dd></div>
          <div><dt className="text-suave">Consultas confirmadas</dt><dd>{recibo.rodadasConfirmadas}</dd></div>
          {recibo.httpPolling !== null && <div><dt className="text-suave">Última resposta da API de eventos</dt><dd>HTTP {recibo.httpPolling}</dd></div>}
          {(recibo.rodadasConfirmadas > 0 || recibo.novos + recibo.reentregues > 0) && <>
            <div><dt className="text-suave">Eventos novos</dt><dd>{recibo.novos}</dd></div>
            <div><dt className="text-suave">Eventos reentregues</dt><dd>{recibo.reentregues}</dd></div>
          </>}
          {recibo.ack && <div><dt className="text-suave">Última confirmação de recebimento</dt><dd>{confirmacoes[recibo.ack]}</dd></div>}
          {recibo.disponivel !== null && <div><dt className="text-suave">Entrega pelo app na consulta de disponibilidade</dt>
            <dd>{recibo.disponivel ? 'Disponível' : 'Indisponível'}{recibo.estadoCanal && ` (${recibo.estadoCanal})`}</dd></div>}
          {recibo.statusMerchantEm && <div><dt className="text-suave">Disponibilidade consultada em · Brasília</dt>
            <dd><Instante data={recibo.statusMerchantEm} /></dd></div>}
        </dl>
        {recibo.importacoes && <section aria-label="Importação de pedidos da janela" className="space-y-2">
          <h3 className="font-semibold">Importação de pedidos da janela</h3>
          {recibo.importacoes.length ? <>
            <p className="text-suave">Cada recebimento tem um resultado. Um pedido pode gerar vários eventos.</p>
            <dl className="grid gap-2 sm:grid-cols-2">{recibo.importacoes.map(grupo =>
              <div key={grupo.estado}><dt>{estadosDaImportacao[grupo.estado]}</dt><dd>{grupo.quantidade}</dd></div>
            )}</dl>
            {recibo.importacoes.some(grupo => grupo.estado === 'IMPORTADO' || grupo.estado === 'JA_IMPORTADO') &&
              <a className="font-medium underline underline-offset-4" href="#conferencia-pedido-cozinha">Conferir pedidos com esta oferta</a>}
          </> : <p>{recibo.importarPedidos ? 'Nenhum recebimento encaminhado à importação nesta janela.' :
            'Esta janela foi aberta somente para recepção de eventos.'}</p>}
        </section>}
      </>}
      {(recibo?.estado === 'ABERTA' || importando) && <AtualizarAndamento />}
      {recibo?.estado !== 'ABERTA' && <IniciarRecepcao key={recibo?.id ?? 'primeira'} slug={ctx.parceiro.slug}
        ofertaId={ofertaId} ultimaJanelaId={recibo?.id ?? null} />}
    </div>
  </Painel>;
}
