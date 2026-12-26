'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { MensagemDeResposta, type RespostaDeAcao } from '@/components/erp/ui/botoes';
import { MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import type { ModoOficial } from './acoes-oficial';

export function RelogioLocal() {
  const [agora, definir] = useState<Date | null>(null);
  useEffect(() => {
    const atualizar = () => definir(new Date());
    const inicio = window.setTimeout(atualizar, 0);
    const intervalo = window.setInterval(atualizar, 1000);
    return () => { window.clearTimeout(inicio); window.clearInterval(intervalo); };
  }, []);
  return <time className="tabular-nums font-semibold" dateTime={agora?.toISOString()}>
    {agora ? agora.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }) : 'Lendo o relógio…'}
  </time>;
}

// Atualizar a tela só relê a fila do ERP. Não chama o serviço nem reenvia a ação.
export function AcompanharFila({ releituras = 30 }: { releituras?: number }) {
  const router = useRouter();
  const [atualizando, iniciar] = useTransition();
  const tentativas = useRef(0);
  useEffect(() => {
    if (atualizando || tentativas.current >= releituras) return;
    const proxima = window.setTimeout(() => {
      tentativas.current++;
      iniciar(() => router.refresh());
    }, 3000);
    return () => window.clearTimeout(proxima);
  }, [atualizando, router, releituras]);
  return <p role="status">Aguardando o recibo do ERP. Confira o resultado antes da próxima operação.</p>;
}

type Confirmacao = { rotulo: string; aviso: string; solicitar: (dados: FormData) => Promise<RespostaDeAcao> };

export function FormularioOficial({ etapa, modo, ...confirmacao }: Confirmacao & { etapa: number; modo: ModoOficial }) {
  return <FormularioConfirmado {...confirmacao} valor={`${modo}-${etapa}`} perigo={etapa >= 16 && modo !== 'conferir'} />;
}

/** Uma operação por montagem: exige a caixa marcada, envia uma vez e só volta a valer com uma nova chave. */
export function FormularioConfirmado({ valor, perigo, solicitar, rotulo, aviso }: Confirmacao & { valor: string; perigo: boolean }) {
  const [confirmado, confirmar] = useState(false);
  const [resposta, responder] = useState<RespostaDeAcao | null>(null);
  const [pendente, iniciar] = useTransition();
  const enviou = useRef(false);
  const bloqueado = pendente || !!resposta;

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!confirmado || bloqueado || enviou.current) return;
    enviou.current = true;
    const dados = new FormData(evento.currentTarget);
    confirmar(false);
    iniciar(async () => {
      try {
        responder(await solicitar(dados));
      } catch {
        responder({ ok: false, mensagem: 'A resposta não chegou. Atualize a página e confira o histórico antes de continuar.' });
      }
    });
  }

  return <form method="post" onSubmit={enviar} className="space-y-3" aria-busy={pendente}>
    <label className="flex items-start gap-2 leading-5">
      <input name="confirmado" type="checkbox" className={MARCAR} required disabled={bloqueado}
        checked={confirmado} value={valor}
        onChange={e => confirmar(e.target.checked)} />
      <span>{aviso}</span>
    </label>
    <button type="submit" disabled={!confirmado || bloqueado}
      className={classeDeBotao(perigo ? 'perigo' : 'primario')}>
      {pendente ? 'Solicitando…' : rotulo}
    </button>
    <MensagemDeResposta resposta={resposta} />
  </form>;
}
