'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Dialogo } from '@/components/erp/ui/Dialogo';
import type { RespostaDeAcao } from '@/components/erp/ui/botoes';
import { classeDeBotao, classeDeBotaoDaCozinha } from '@/components/erp/ui/estilos';
import { Selo } from '@/components/erp/ui/superficies';
import type { AcaoCozinhaTest, OperacaoCozinhaTest } from '@/lib/integracoes/core/comando-cozinha-test';

const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', timeStyle: 'medium' });
const dataHora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });
const estadosDaJanela = {
  ABERTA: 'Sem fechamento registrado', COM_EVENTOS: 'Encerrada com eventos da loja',
  SEM_EVENTOS: 'Encerrada sem eventos da loja', EXPIRADA: 'Prazo vencido', FALHA: 'Falha registrada',
};
const nomes: Record<AcaoCozinhaTest, string> = {
  CONFIRMAR: 'Aceitar pedido', PREPARAR: 'Iniciar preparo', PRONTO: 'Marcar como pronto', DESPACHAR: 'Despachar pedido',
};
const situacoes = {
  PENDENTE: 'Na fila', ENVIANDO: 'Em envio', ACEITO: 'Aguardando evento', CONFIRMADO: 'Evento confirmado',
  INCERTO: 'A conferir', RECUSADO: 'Recusado', BLOQUEADO: 'Bloqueado',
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
      const erro = ['RECUSADO', 'INCERTO', 'BLOQUEADO'].includes(c.situacao);
      return <li key={`${c.acao}/${c.solicitadoEm.getTime()}`} className="space-y-1 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span><time>{hora.format(c.solicitadoEm)}</time> · <strong>{nomes[c.acao]}</strong></span>
          <Selo tom={erro ? 'erro' : c.situacao === 'CONFIRMADO' ? 'ok' : 'alerta'}>{situacoes[c.situacao]}</Selo>
        </div>
        <p className={erro ? 'text-erro' : 'text-suave'}>{c.mensagem}</p>
      </li>;
    })}
  </ol>;
}

export function OperacaoDoPedido({ loja, numero, estado, conflito, recente, operacao, solicitar }: {
  loja: string; numero: string; estado: string; conflito: boolean; recente: boolean; operacao: OperacaoCozinhaTest | null;
  solicitar: (acao: AcaoCozinhaTest) => Promise<RespostaDeAcao>;
}) {
  const router = useRouter();
  const [confirmacao, confirmar] = useState<AcaoCozinhaTest | null>(null);
  const botaoDaAcao = useRef<HTMLButtonElement>(null);
  const avisoDePrazo = useRef<HTMLParagraphElement>(null);
  const [pendente, iniciar] = useTransition();
  const [resposta, responder] = useState<RespostaDeAcao | null>(null);
  const [relogio, marcar] = useState(0);
  const encerrado = estado === 'CANCELLED' || estado === 'CONCLUDED';
  const atualizacao = useAtualizacao(recente && !encerrado && !pendente && !confirmacao && !conflito);
  const acoes = conflito || encerrado ? [] : operacao?.acoes ?? [];
  const agora = operacao?.agora.getTime() ?? 0;
  const prazo = operacao?.prazoConfirmacao.getTime() ?? 0;
  const aguardaAceite = estado === 'PLACED' && !conflito && !!operacao &&
    operacao.comandos.every(c => c.situacao === 'RECUSADO' || c.situacao === 'BLOQUEADO');
  const segundos = Math.max(0, Math.ceil((prazo - Math.max(relogio, agora)) / 1000));
  const expirou = aguardaAceite && segundos === 0;
  const tempo = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;

  // O relógio do tablet pode estar incorreto. Conte a partir da hora do servidor.
  useEffect(() => {
    if (!aguardaAceite || expirou) return;
    const inicio = Date.now();
    const intervalo = window.setInterval(() => marcar(agora + Date.now() - inicio), 1000);
    return () => window.clearInterval(intervalo);
  }, [agora, aguardaAceite, expirou]);

  function enviar() {
    if (!confirmacao || pendente || expirou || !acoes.includes(confirmacao)) return;
    confirmar(null);
    iniciar(async () => {
      try {
        responder(await solicitar(confirmacao));
      } catch {
        responder({ ok: false, mensagem: 'Não foi possível verificar o envio. Confira o histórico antes de tentar novamente.' });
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
        disabled={pendente || atualizacao.atualizando || resposta?.ok} onClick={(evento) => {
          // No Safari, o toque pode abrir o diálogo sem antes focar o botão.
          botaoDaAcao.current = evento.currentTarget;
          responder(null);
          confirmar(acao);
        }}>
        {nomes[acao]}
      </button>)}</div>}
    {pendente ? <p role="status">Registrando solicitação…</p> : resposta &&
      <p role="status" className={resposta.ok ? 'text-suave' : 'text-erro'}>{resposta.mensagem}</p>}
    {operacao && <Historico comandos={operacao.comandos} />}
    {operacao?.ultimaJanela && <div className="space-y-1 text-sm text-suave">
      <p><strong>Última janela automática</strong> · {estadosDaJanela[operacao.ultimaJanela.estado]}</p>
      <p>Início em {dataHora.format(operacao.ultimaJanela.solicitadoEm)} (Brasília).</p>
      <p>{operacao.ultimaJanela.rodadasConfirmadas} de {operacao.ultimaJanela.tentativas}{' '}
        {operacao.ultimaJanela.tentativas === 1 ? 'tentativa' : 'tentativas'} com confirmação do sistema.</p>
    </div>}
    {!encerrado && operacao?.acompanharAte && <p className="text-sm text-suave">
      Barney como único receptor TEST até {hora.format(operacao.acompanharAte)} ou o encerramento do pedido.
    </p>}
    <BotaoDeAtualizacao {...atualizacao} />
    <Dialogo aberto={!!confirmacao} aoFechar={() => confirmar(null)} voltarPara={expirou ? avisoDePrazo : botaoDaAcao} focoNoTitulo sheet
      titulo={confirmacao ? `${nomes[confirmacao]}?` : ''}>
      <div className="space-y-4 p-5">
        <p><strong>Pedido {numero}</strong> · {loja}</p>
        <p>iFood TEST · Não prepare nem entregue produtos reais.</p>
        {confirmacao === 'CONFIRMAR' && <>
          <p>O Barney deve ser o único receptor desta loja durante o acompanhamento, por até 60 minutos da criação do pedido.</p>
          <p className="font-semibold tabular-nums">{expirou ? 'Prazo de aceite encerrado.' : `Tempo para aceitar · ${tempo}`}</p>
        </>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={classeDeBotaoDaCozinha('secundario')} onClick={() => confirmar(null)}>Voltar</button>
          <button type="button" className={classeDeBotaoDaCozinha('primario')} onClick={enviar}
            disabled={pendente || expirou || !confirmacao || !acoes.includes(confirmacao)}>Confirmar no TEST</button>
        </div>
      </div>
    </Dialogo>
  </section>;
}
