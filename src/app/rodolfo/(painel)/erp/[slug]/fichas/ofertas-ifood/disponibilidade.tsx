import { BotaoAcao } from '@/components/erp/ui/botoes';
import { Aviso, Painel } from '@/components/erp/ui/superficies';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ErroDeRelatorio } from '@/lib/erp/tenant';
import { lerReleituraStatusMerchantTest } from '@/lib/integracoes/core/releitura-status-merchant-test';
import { consultarDisponibilidade } from './actions';
import { AtualizarAndamento } from './atualizar-andamento';

const horario = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});
const situacoes = {
  PENDENTE: 'Aguardando consulta de disponibilidade.',
  EM_EXECUCAO: 'Consultando a disponibilidade no iFood.',
  INCONCLUSIVA: 'O iFood não confirmou a disponibilidade deste canal.',
  FALHA: 'Falha ao consultar a disponibilidade da loja.',
};
const estadosDoCanal = new Map([
  ['OK', 'Normal'], ['WARNING', 'Atenção'], ['CLOSED', 'Fechado'], ['ERROR', 'Erro'],
  ['UNAVAILABLE', 'Operação não configurada ou desabilitada'],
]);
const nomesDasValidacoes = new Map([
  ['is-connected', 'Conexão com o iFood'],
  ['is.connected.config', 'Conexão com o iFood'],
  ['is.not.connected.config', 'Sem conexão com o iFood'],
  ['opening-hours', 'Horário de funcionamento'],
  ['during.opening-hours.config', 'Dentro do horário de funcionamento'],
  ['catalog-enabled', 'Cardápio habilitado'],
  ['delivery-area', 'Área de entrega'],
  ['unavailabilities', 'Interrupções'],
  ['logistics-blocked', 'Bloqueio de logística'],
  ['payout-blocked', 'Bloqueio de repasse'],
  ['terms-service-violation', 'Termos de serviço'],
  ['radius-restriction', 'Restrição do raio de entrega'],
  ['status-availability', 'Disponibilidade da loja'],
  ['OUTRO', 'Outra validação'],
]);

function rotuloComCodigo(nomes: Map<string, string>, codigo: string) {
  const nome = nomes.get(codigo);
  return nome ? `${nome} (${codigo})` : codigo;
}

export async function DisponibilidadeDaLoja({ ctx, ofertaId }: {
  ctx: ContextoDoParceiro; ofertaId: string;
}) {
  let leitura;
  try {
    leitura = await lerReleituraStatusMerchantTest(ctx, ofertaId);
  } catch (erro) {
    if (!(erro instanceof ErroDeRelatorio)) throw erro;
    return <Aviso titulo="Não foi possível abrir a consulta de disponibilidade."><AtualizarAndamento /></Aviso>;
  }
  if (leitura === null) return null;
  const recibo = leitura === 'SEM_SOLICITACAO' ? null : leitura;
  const processando = recibo?.estado === 'PENDENTE' || recibo?.estado === 'EM_EXECUCAO';
  let observacao = 'Disponibilidade sem confirmação.';
  if (recibo?.estado === 'OBSERVADA' && recibo.disponivel !== null) {
    const estadoFechado = ['CLOSED', 'ERROR', 'UNAVAILABLE'].includes(recibo.estadoCanal ?? '');
    if ((recibo.disponivel && estadoFechado) || (!recibo.disponivel && recibo.estadoCanal === 'OK')) {
      observacao = 'A disponibilidade e o estado do canal informados pelo iFood divergem.';
    } else {
      observacao = recibo.disponivel ? 'Loja disponível para entrega no momento da consulta.'
        : 'Loja indisponível para entrega no momento da consulta.';
    }
  }
  return <Painel id="disponibilidade-loja-test" titulo="Disponibilidade da loja TEST" subtitulo="Entrega pelo aplicativo iFood">
    <div className="space-y-3 text-sm">
      {recibo ? <>
        <p>{recibo.estado === 'OBSERVADA' ? observacao : situacoes[recibo.estado]}</p>
        {recibo.motivo && <p className="text-suave">{recibo.motivo}</p>}
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-suave">Solicitada em · horário de Brasília</dt>
            <dd><time dateTime={recibo.solicitadoEm.toISOString()}>{horario.format(recibo.solicitadoEm)}</time></dd></div>
          {recibo.concluidoEm && <div><dt className="text-suave">Concluída em · horário de Brasília</dt>
            <dd><time dateTime={recibo.concluidoEm.toISOString()}>{horario.format(recibo.concluidoEm)}</time></dd></div>}
          {recibo.httpStatus !== null && <div><dt className="text-suave">Resposta da API de status</dt><dd>HTTP {recibo.httpStatus}</dd></div>}
          {recibo.canalRecebido && <div><dt className="text-suave">Canal informado pelo iFood</dt><dd>{recibo.canalRecebido}</dd></div>}
          {recibo.disponivel !== null && <div><dt className="text-suave">Disponível segundo o iFood</dt><dd>{recibo.disponivel ? 'Sim' : 'Não'}</dd></div>}
          {recibo.estadoCanal && <div><dt className="text-suave">Estado do canal</dt>
            <dd>{rotuloComCodigo(estadosDoCanal, recibo.estadoCanal)}</dd></div>}
          {recibo.quantidadeValidacoes !== null && <div><dt className="text-suave">Validações recebidas</dt><dd>{recibo.quantidadeValidacoes}</dd></div>}
        </dl>
        {recibo.validacoes.length > 0 && <ul aria-label="Validações do iFood" className="list-disc space-y-1 pl-5">
          {recibo.validacoes.map(({ codigo, estado }) => <li key={`${codigo}:${estado}`}>
            {rotuloComCodigo(nomesDasValidacoes, codigo)} · {estado}
          </li>)}
        </ul>}
      </> : <p>Nenhuma consulta de disponibilidade solicitada para esta loja.</p>}
      {processando ? <AtualizarAndamento /> :
        <BotaoAcao acao={consultarDisponibilidade.bind(null, ctx.parceiro.slug, ofertaId)} className="w-fit">
          Consultar disponibilidade no iFood TEST
        </BotaoAcao>}
    </div>
  </Painel>;
}
