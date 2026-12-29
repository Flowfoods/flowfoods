'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Dialogo } from '@/components/erp/ui/Dialogo';
import { CAMPO, Campo, MARCAR } from '@/components/erp/ui/campos';
import type { RespostaDeAcao } from '@/components/erp/ui/botoes';
import { classeDeBotao, classeDeBotaoDaCozinha } from '@/components/erp/ui/estilos';
import { Selo } from '@/components/erp/ui/superficies';
import type { AcaoCozinhaTest, OperacaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';
import type { AcaoDoFluxoTest, MotivoCancelamentoTest } from '@/lib/integracoes/ifood/cozinha-regras-test';

type Cancelamento = NonNullable<OperacaoCozinhaTest['cancelamento']>;
type OperacaoVisivel = Omit<OperacaoCozinhaTest, 'cancelamento'> & {
  cancelamento?: Omit<Cancelamento, 'consulta'> & {
    consulta?: Omit<NonNullable<Cancelamento['consulta']>, 'id'>;
  };
};

const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', timeStyle: 'medium' });
const dataHora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });
const estadosDaJanela = {
  ABERTA: 'Sem fechamento registrado', COM_EVENTOS: 'Encerrada com eventos da loja',
  SEM_EVENTOS: 'Encerrada sem eventos da loja', EXPIRADA: 'Prazo vencido', FALHA: 'Falha registrada',
};
const nomes: Record<AcaoDoFluxoTest, string> = {
  CONFIRMAR: 'Aceitar pedido', PREPARAR: 'Iniciar preparo', PRONTO: 'Marcar como pronto', DESPACHAR: 'Despachar pedido',
  MOTIVOS: 'Consultar motivos de cancelamento', CANCELAR: 'Solicitar cancelamento',
};
const situacoes = {
  PENDENTE: 'Na fila', ENVIANDO: 'Em envio', ACEITO: 'Aguardando evento', CONFIRMADO: 'Evento confirmado',
  INCERTO: 'A conferir', RECUSADO: 'Recusado', BLOQUEADO: 'Bloqueado',
  CONSULTADO: 'Consulta concluída', ENCERRADO: 'Pedido encerrado', FALHA_CANCELAMENTO: 'Falha no cancelamento',
} as const;

function useAtualizacao(automatica: boolean) {
  const router = useRouter();
  const [atualizando, iniciar] = useTransition();
  useEffect(() => {
    if (!automatica || atualizando) return;
    const consultar = () => {
      if (document.visibilityState === 'visible') iniciar(() => router.refresh());
    };
    const intervalo = window.setInterval(consultar, 5000);
    document.addEventListener('visibilitychange', consultar);
    return () => {
      window.clearInterval(intervalo);
      document.removeEventListener('visibilitychange', consultar);
    };
  }, [automatica, atualizando, router]);

  return { automatica, atualizando, atualizar: () => iniciar(() => router.refresh()) };
}

function BotaoDeAtualizacao({ automatica, atualizando, atualizar }: ReturnType<typeof useAtualizacao>) {
  return <div className="flex flex-wrap items-center gap-2">
    {automatica && <span className="text-sm text-suave">Atualização a cada 5 s</span>}
    <button type="button" disabled={atualizando} aria-busy={atualizando} className={classeDeBotao('secundario')}
      onClick={atualizar}>{atualizando ? 'Atualizando…' : 'Atualizar'}</button>
  </div>;
}

export function AtualizarCozinha() {
  const atualizacao = useAtualizacao(true);
  return <BotaoDeAtualizacao {...atualizacao} />;
}

function Historico({ comandos }: Pick<OperacaoCozinhaTest, 'comandos'>) {
  if (!comandos.length) return null;
  return <ol aria-label="Ações da cozinha" aria-live="polite" className="divide-y divide-linha text-sm">
    {comandos.map(c => {
      const erro = ['RECUSADO', 'INCERTO', 'BLOQUEADO', 'FALHA_CANCELAMENTO'].includes(c.situacao);
      return <li key={`${c.acao}/${c.solicitadoEm.getTime()}`} className="space-y-1 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span><time>{hora.format(c.solicitadoEm)}</time> · <strong>{nomes[c.acao]}</strong></span>
          <Selo tom={erro ? 'erro' : ['CONFIRMADO', 'CONSULTADO'].includes(c.situacao) ? 'ok' : 'alerta'}>{situacoes[c.situacao]}</Selo>
        </div>
        {c.motivoCancelamento && <p className="break-words">Motivo solicitado · {c.motivoCancelamento.codigo} · {c.motivoCancelamento.descricao}</p>}
        <p className={erro ? 'text-erro' : 'text-suave'}>{c.mensagem}</p>
      </li>;
    })}
  </ol>;
}

export function ConfirmacaoDeCancelamento({ numero, motivo, limiteAcompanhamento, ciente, marcar }: {
  numero: string; motivo: MotivoCancelamentoTest; limiteAcompanhamento: Date; ciente: boolean; marcar: (valor: boolean) => void;
}) {
  return <>
    <p className="break-words"><strong>Motivo oficial</strong> · {motivo.codigo} · {motivo.descricao}</p>
    <p>O Barney enviará ao iFood uma solicitação para cancelar todo o pedido de teste.
      Aguarde o evento oficial para saber o resultado.</p>
    <label className="flex min-h-14 cursor-pointer items-start gap-3 py-2">
      <input type="checkbox" className={MARCAR} checked={ciente} onChange={e => marcar(e.target.checked)} />
      <span>Confirmo a solicitação de cancelamento do pedido TEST {numero} pelo motivo {motivo.codigo}.
        O Barney deve ser o único receptor desta loja TEST até {dataHora.format(limiteAcompanhamento)} (Brasília)
        ou até o encerramento do pedido, o que ocorrer primeiro. O acompanhamento dura até 60 minutos desde a criação do pedido.</span>
    </label>
  </>;
}

export function OperacaoDoPedido({ loja, numero, estado, conflito, recente, limiteAcompanhamento, operacao, solicitar,
  consultarMotivosAction, cancelarAction }: {
  loja: string; numero: string; estado: string; conflito: boolean; recente: boolean; operacao: OperacaoVisivel | null;
  limiteAcompanhamento: Date;
  solicitar: (acao: AcaoCozinhaTest) => Promise<RespostaDeAcao>;
  consultarMotivosAction?: () => Promise<RespostaDeAcao>;
  cancelarAction?: (codigo: string, confirmado: true) => Promise<RespostaDeAcao>;
}) {
  const router = useRouter();
  const [confirmacao, confirmar] = useState<AcaoDoFluxoTest | null>(null);
  const [codigo, selecionar] = useState('');
  const [ciente, marcarCiencia] = useState(false);
  const [incerto, registrarIncerteza] = useState(false);
  const enviando = useRef(false);
  const botaoDaAcao = useRef<HTMLButtonElement>(null);
  const avisoDePrazo = useRef<HTMLParagraphElement>(null);
  const avisoDaLista = useRef<HTMLParagraphElement>(null);
  const [pendente, iniciar] = useTransition();
  const [resposta, responder] = useState<RespostaDeAcao | null>(null);
  const [relogio, marcar] = useState(0);
  const encerrado = estado === 'CANCELLED' || estado === 'CONCLUDED';
  const atualizacao = useAtualizacao(recente && !encerrado && !pendente && !confirmacao && !conflito);
  const emAndamento = operacao?.comandos.some(c => c.situacao === 'PENDENTE' || c.situacao === 'ENVIANDO');
  const aguardandoCancelamento = operacao?.comandos.some(c => c.acao === 'CANCELAR' &&
    (c.situacao === 'ACEITO' || c.situacao === 'INCERTO'));
  const bloqueado = conflito || encerrado || emAndamento || aguardandoCancelamento || incerto || !!operacao?.aviso;
  const acoes = bloqueado ? [] : operacao?.acoes ?? [];
  const agora = operacao?.agora.getTime() ?? 0;
  const prazo = operacao?.prazoConfirmacao.getTime() ?? 0;
  const aguardaAceite = estado === 'PLACED' && !conflito && !!operacao &&
    operacao.comandos.every(c => c.acao === 'MOTIVOS' || c.situacao === 'RECUSADO' || c.situacao === 'BLOQUEADO');
  const instante = Math.max(relogio, agora);
  const segundos = Math.max(0, Math.ceil((prazo - instante) / 1000));
  const expirou = aguardaAceite && segundos === 0;
  const tempo = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;
  const cancelamento = operacao?.cancelamento;
  const consulta = cancelamento?.consulta;
  const validade = consulta?.expiraEm.getTime() ?? 0;
  const listaVencida = !!consulta && instante >= validade;
  const elegivel = !bloqueado && !expirou && (estado === 'PLACED' || estado === 'CONFIRMED') &&
    !operacao?.comandos.some(c => c.acao !== 'MOTIVOS' && ['ACEITO', 'INCERTO', 'FALHA_CANCELAMENTO'].includes(c.situacao));
  const podeConsultar = elegivel && cancelamento?.podeConsultar && !consulta?.motivos.length && !!consultarMotivosAction;
  const motivos = elegivel && !listaVencida && cancelarAction ? consulta?.motivos ?? [] : [];
  const motivo = motivos.find(m => m.codigo === codigo);
  const ocupado = pendente || atualizacao.atualizando || !!resposta?.ok;
  const podeEnviar = !ocupado && !expirou && !bloqueado && !!confirmacao &&
    (confirmacao === 'MOTIVOS' ? podeConsultar : confirmacao === 'CANCELAR' ? !!motivo && ciente : acoes.includes(confirmacao));

  // O relógio do tablet pode estar incorreto. Conte a partir da hora do servidor.
  useEffect(() => {
    if (expirou || (!aguardaAceite && (!validade || listaVencida))) return;
    const inicio = Date.now();
    const intervalo = window.setInterval(() => marcar(agora + Date.now() - inicio), 1000);
    return () => window.clearInterval(intervalo);
  }, [agora, aguardaAceite, expirou, validade, listaVencida]);

  function abrir(acao: AcaoDoFluxoTest, botao: HTMLButtonElement) {
    // No Safari, o toque pode abrir o diálogo sem antes focar o botão.
    botaoDaAcao.current = botao;
    responder(null);
    marcarCiencia(false);
    confirmar(acao);
  }

  function enviar() {
    if (!confirmacao || !podeEnviar || enviando.current) return;
    enviando.current = true;
    confirmar(null);
    marcarCiencia(false);
    iniciar(async () => {
      try {
        if (confirmacao === 'MOTIVOS') {
          if (consultarMotivosAction) responder(await consultarMotivosAction());
        } else if (confirmacao === 'CANCELAR') {
          if (cancelarAction && motivo && ciente) responder(await cancelarAction(motivo.codigo, ciente));
        } else {
          responder(await solicitar(confirmacao));
        }
      } catch {
        registrarIncerteza(true);
        responder({ ok: false, mensagem: 'Não foi possível verificar o envio. Não repita a solicitação. Atualize e confira o histórico e os eventos.' });
      } finally {
        enviando.current = false;
      }
      router.refresh();
    });
  }

  return <section aria-label="Operação iFood TEST" className="mb-4 space-y-3 border-b border-linha pb-4">
    {aguardaAceite && <p ref={avisoDePrazo} tabIndex={-1} className="font-semibold tabular-nums">
      {expirou ? <span className="text-erro">Prazo de aceite encerrado.</span> :
        <>Aceite até {hora.format(prazo)} · <span className={segundos <= 60 ? 'text-erro' : 'text-atencao'}>Restam {tempo}</span></>}
    </p>}
    {!conflito && encerrado && <p role="status" className="font-semibold">
      {estado === 'CONCLUDED' ? 'Conclusão confirmada pelo iFood.' : 'Cancelamento confirmado pelo iFood.'}
    </p>}
    {!operacao && !encerrado && <p className="text-sm text-suave">Somente consulta. Ações de teste indisponíveis para este pedido.</p>}
    {!encerrado && !expirou && operacao?.aviso && <p role="status" className="text-sm text-atencao">{operacao.aviso}</p>}
    {!expirou && acoes.length > 0 && <div className="flex flex-wrap gap-2">{acoes.map((acao, indice) =>
      <button key={acao} type="button" aria-haspopup="dialog" className={classeDeBotaoDaCozinha(indice ? 'secundario' : 'primario', 'grow')}
        disabled={ocupado} onClick={evento => abrir(acao, evento.currentTarget)}>
        {nomes[acao]}
      </button>)}</div>}
    {!encerrado && !conflito && cancelamento && <div className="space-y-2 border-t border-linha pt-3">
      {cancelamento.mensagem && <p role="status" className="text-sm text-atencao">{cancelamento.mensagem}</p>}
      {aguardandoCancelamento && <p role="status" className="text-sm text-atencao">
        Solicitação de cancelamento sem desfecho. Não repita o envio. Aguarde o evento oficial do iFood.
      </p>}
      {podeConsultar && <>
        <button type="button" className={classeDeBotaoDaCozinha('secundario')} aria-haspopup="dialog"
          disabled={ocupado} onClick={evento => abrir('MOTIVOS', evento.currentTarget)}>
          {nomes.MOTIVOS}
        </button>
        <p className="text-sm text-suave">A consulta ao iFood não cancela o pedido.</p>
      </>}
      {!expirou && listaVencida && <p role="status" ref={avisoDaLista} tabIndex={-1} className="text-sm text-atencao">
        A lista de motivos venceu. Atualize o pedido antes de continuar.
      </p>}
      {motivos.length > 0 && <>
        <Campo id="motivo-cancelamento-test" rotulo="Motivo oficial do iFood"
          ajuda={`Válido até ${hora.format(validade)} (Brasília) para o pedido TEST ${numero}.`}>
          <select className={CAMPO} id="motivo-cancelamento-test" value={codigo} disabled={ocupado}
            onChange={e => { selecionar(e.target.value); marcarCiencia(false); responder(null); }}>
            <option value="">Escolha o motivo do cancelamento</option>
            {motivos.map(m => <option key={m.codigo} value={m.codigo}>{m.codigo} · {m.descricao}</option>)}
          </select>
        </Campo>
        <button type="button" aria-haspopup="dialog" className={classeDeBotaoDaCozinha('perigo')}
          disabled={!motivo || ocupado} onClick={evento => abrir('CANCELAR', evento.currentTarget)}>
          {nomes.CANCELAR}
        </button>
      </>}
    </div>}
    {pendente ? <p role="status">Registrando solicitação…</p> : resposta &&
      <p role="status" className={resposta.ok ? 'text-suave' : 'text-erro'}>{resposta.mensagem}</p>}
    {operacao && <Historico comandos={operacao.comandos} />}
    {operacao?.ultimaJanela && <div className="space-y-1 text-sm text-suave">
      <p><strong>Última janela automática iniciada por este pedido</strong> · {estadosDaJanela[operacao.ultimaJanela.estado]}</p>
      <p>Início em {dataHora.format(operacao.ultimaJanela.solicitadoEm)} (Brasília).</p>
      <p>{operacao.ultimaJanela.rodadasConfirmadas} de {operacao.ultimaJanela.tentativas}{' '}
        {operacao.ultimaJanela.tentativas === 1 ? 'tentativa' : 'tentativas'} com confirmação do sistema.</p>
    </div>}
    {!encerrado && operacao?.acompanharAte && <p className="text-sm text-suave">
      Barney como único receptor TEST até {hora.format(operacao.acompanharAte)} ou o encerramento do pedido.
    </p>}
    <BotaoDeAtualizacao {...atualizacao} />
    <Dialogo aberto={!!confirmacao} aoFechar={() => confirmar(null)}
      voltarPara={expirou ? avisoDePrazo : listaVencida && confirmacao === 'CANCELAR' ? avisoDaLista : botaoDaAcao} focoNoTitulo sheet
      titulo={confirmacao ? `${nomes[confirmacao]}?` : ''}>
      <div className="space-y-4 p-5">
        <p><strong>Pedido {numero}</strong> · {loja}</p>
        <p>iFood TEST · Não prepare nem entregue produtos reais.</p>
        {confirmacao === 'MOTIVOS' && <p>O Barney consultará os motivos de cancelamento disponíveis no iFood para este pedido.
          A consulta não solicita cancelamento.</p>}
        {confirmacao === 'CANCELAR' && (motivo
          ? <ConfirmacaoDeCancelamento numero={numero} motivo={motivo} limiteAcompanhamento={limiteAcompanhamento}
              ciente={ciente} marcar={marcarCiencia} />
          : <p role="alert" className="text-erro">O motivo perdeu a validade. Volte e confira o pedido.</p>)}
        {confirmacao === 'CONFIRMAR' && <>
          <p>O Barney deve ser o único receptor desta loja durante o acompanhamento, por até 60 minutos da criação do pedido.</p>
          <p className="font-semibold tabular-nums">{expirou ? 'Prazo de aceite encerrado.' : `Tempo para aceitar · ${tempo}`}</p>
        </>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={classeDeBotaoDaCozinha('secundario')} onClick={() => confirmar(null)}>Voltar</button>
          <button type="button" className={classeDeBotaoDaCozinha(confirmacao === 'CANCELAR' ? 'perigo' : 'primario')}
            onClick={enviar} disabled={!podeEnviar}>
            {confirmacao === 'CANCELAR' ? 'Enviar solicitação no TEST'
              : confirmacao === 'MOTIVOS' ? 'Consultar no TEST' : 'Confirmar no TEST'}
          </button>
        </div>
      </div>
    </Dialogo>
  </section>;
}
