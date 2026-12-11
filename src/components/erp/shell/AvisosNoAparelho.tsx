'use client';

import { useEffect, useRef, useState } from 'react';
import { registrarPwaErp } from '@/lib/erp/pwa-cliente';
import { classeDeBotao } from '../ui/estilos';

type Area = 'barney' | 'erp';
class FalhaNoAviso extends Error {}
type Situacao =
  | { fase: 'aguardando' | 'instalar' | 'incompativel' | 'bloqueada' | 'salvando' }
  | { fase: 'erro'; mensagem: string }
  | { fase: 'desativada'; registro: ServiceWorkerRegistration; chave: Uint8Array<ArrayBuffer> }
  | { fase: 'ativada'; inscricao: PushSubscription };

const mensagens = {
  aguardando: 'Verificando a permissão deste aparelho…',
  instalar: 'No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Abra o ERP pelo ícone para ativar os avisos.',
  incompativel: 'Este navegador não oferece notificações neste aparelho.',
  bloqueada: 'Os avisos estão bloqueados. Permita as notificações do FlowFoods nas configurações deste aparelho e volte ao sino.',
  salvando: 'Atualizando os avisos…',
  ativada: 'Os avisos desta conta estão ativos neste aparelho.',
};

function chaveDoServidor(base64: string): Uint8Array<ArrayBuffer> {
  const texto = base64.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(texto), caractere => caractere.charCodeAt(0));
}

async function consultarServidor(rota: string, signal: AbortSignal, corpo?: object) {
  const resposta = await fetch(rota, {
    credentials: 'same-origin',
    cache: 'no-store',
    method: corpo ? 'POST' : 'GET',
    headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal,
  });
  if (resposta.status === 401 || resposta.status === 403 || resposta.status === 409) {
    throw new FalhaNoAviso('A sessão mudou. Atualize a página e confira a conta conectada.');
  }
  if (!resposta.ok) throw new FalhaNoAviso('Os avisos estão indisponíveis agora. Tente novamente em instantes.');
  return resposta.json() as Promise<{ chavePublica?: string; ativa?: boolean }>;
}

async function lerSituacao(rota: string, contexto: string, signal: AbortSignal): Promise<Situacao> {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalado = window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (ios && !instalado) return { fase: 'instalar' };
  if (!window.isSecureContext || !('Notification' in window) || !('PushManager' in window) || !('serviceWorker' in navigator)) {
    return { fase: 'incompativel' };
  }
  if (Notification.permission === 'denied') return { fase: 'bloqueada' };
  const registro = await registrarPwaErp();
  const inscricao = await registro.pushManager.getSubscription();
  if (inscricao) {
    const { ativa } = await consultarServidor(rota, signal, { acao: 'consultar', contexto, endpoint: inscricao.endpoint });
    if (ativa && Notification.permission === 'granted') return { fase: 'ativada', inscricao };
  }
  const { chavePublica } = await consultarServidor(rota, signal);
  if (!chavePublica) throw new FalhaNoAviso('Não foi possível preparar as notificações. Tente novamente.');
  return { fase: 'desativada', registro, chave: chaveDoServidor(chavePublica) };
}

export function AvisosNoAparelho({ area, contexto }: { area: Area; contexto: string }) {
  const [estado, setEstado] = useState<Situacao>({ fase: 'aguardando' });
  const [tentativa, setTentativa] = useState(0);
  const consulta = useRef<AbortController | null>(null);
  const rota = `/api/pwa/assinatura/${area}`;

  useEffect(() => {
    const controle = new AbortController();
    consulta.current = controle;
    lerSituacao(rota, contexto, controle.signal).then(situacao => {
      if (!controle.signal.aborted) setEstado(situacao);
    }).catch(erro => {
      if (!controle.signal.aborted) setEstado({ fase: 'erro', mensagem: mensagemDeErro(erro) });
    });
    return () => controle.abort();
  }, [rota, contexto, tentativa]);

  async function alternar() {
    const signal = consulta.current?.signal;
    if (!signal || signal.aborted || (estado.fase !== 'ativada' && estado.fase !== 'desativada')) return;
    setEstado({ fase: 'salvando' });
    try {
      if (estado.fase === 'ativada') {
        const { ativa } = await consultarServidor(rota, signal, { acao: 'desativar', contexto, endpoint: estado.inscricao.endpoint });
        if (ativa !== false) throw new FalhaNoAviso('Não foi possível desativar os avisos.');
        // A inscrição do navegador pode já estar em uso por outra aba. Somente o vínculo desta conta foi removido.
      } else {
        // O iOS exige que a permissão parta diretamente do toque da pessoa.
        const permissao = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
        if (signal.aborted) return;
        if (permissao !== 'granted') {
          setEstado(permissao === 'denied' ? { fase: 'bloqueada' } : estado);
          return;
        }
        let inscricao = await estado.registro.pushManager.getSubscription();
        const chaveAnterior = inscricao?.options.applicationServerKey;
        if (inscricao && chaveAnterior) {
          const bytes = new Uint8Array(chaveAnterior);
          if (bytes.length !== estado.chave.length || !bytes.every((v, i) => v === estado.chave[i])) {
            await inscricao.unsubscribe();
            inscricao = null;
          }
        }
        if (signal.aborted) return;
        inscricao ??= await estado.registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: estado.chave });
        const { ativa } = await consultarServidor(rota, signal, { acao: 'ativar', contexto, assinatura: inscricao.toJSON() });
        if (ativa !== true) throw new FalhaNoAviso('Não foi possível ativar os avisos.');
      }
      if (!signal.aborted) setTentativa(n => n + 1);
    } catch (erro) {
      if (!signal.aborted) setEstado({ fase: 'erro', mensagem: mensagemDeErro(erro) });
    }
  }

  const descricao = area === 'barney'
    ? 'Receba avisos de formulários enviados, solicitações, mensagens e movimentações das lojas.'
    : 'Receba avisos de pedidos, compras e estoque das lojas às quais você tem acesso.';
  const mensagem = estado.fase === 'erro' ? estado.mensagem : estado.fase === 'desativada' ? descricao : mensagens[estado.fase];
  return (
    <div className="border-t border-linha px-3 py-3">
      <p className="text-[14px] font-semibold text-texto">Avisos neste aparelho</p>
      <p role="status" className="mt-1 text-[13px] text-suave">{mensagem}</p>
      {(estado.fase === 'ativada' || estado.fase === 'desativada') && (
        <button type="button" onClick={alternar} className={classeDeBotao('secundario', 'mt-3')}>
          {estado.fase === 'ativada' ? 'Desativar avisos' : 'Ativar avisos'}
        </button>
      )}
      {(estado.fase === 'erro' || estado.fase === 'bloqueada') && (
        <button type="button" className={classeDeBotao('secundario', 'mt-3')} onClick={() => {
          setEstado({ fase: 'aguardando' });
          setTentativa(n => n + 1);
        }}>{estado.fase === 'erro' ? 'Tentar novamente' : 'Verificar permissão'}</button>
      )}
    </div>
  );
}

function mensagemDeErro(erro: unknown) {
  if (erro instanceof FalhaNoAviso) return erro.message;
  return 'Não foi possível atualizar os avisos. Confira sua conexão e tente novamente.';
}
