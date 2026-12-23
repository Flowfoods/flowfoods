'use client';

/**
 * Lojas, Equipe e Histórico em TELA INTEIRA no Barney (link direto, recarga ou endereço antigo). Dali, mudar o filtro ou seguir
 * para uma dessas telas recarrega a página (ver `MolduraDaJanela`), e recarregar apaga o que foi digitado. Aqui a tela inteira
 * ganha o cuidado que a janela de módulo já tem, com a mesma regra de alteração não salva:
 *
 * - com alteração não salva, o filtro, um link, a busca e o voltar do navegador perguntam antes de sair, com o foco em
 *   "Continuar editando". Recarregar, fechar ou voltar para uma página de antes da carga pede a confirmação do próprio navegador;
 * - depois da carga que o filtro pediu, o foco volta ao botão Filtro; se ele sumiu com a lista vazia, vai ao título da tela.
 */

import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Dialogo } from '../ui/Dialogo';
import { classeDeBotao } from '../ui/estilos';
import { campoComRascunho, destinoDoClique, devolverFoco, filtroDaCarga, lembrarFiltro, NAVEGAR_SEM_LINK, registrarEnvio, rolarAteOFoco, type EnviosDaTela } from './saida-da-tela';
import { VOLTAR_DO_NAVEGADOR } from './voltar-do-navegador';

// A posição da entrada, inclusive depois de recarregar a aba. O navegador antigo pode não expor a Navigation API.
function posicaoAtual() {
  return (window as Window & { navigation?: { currentEntry?: { index: number } | null } }).navigation?.currentEntry?.index ?? -1;
}

const botaoDoDialogo = (id: string) => document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(id)}"]`);

/** `endereco`: o caminho e a busca da tela aberta, lidos na hora. */
export function SaidaDaTelaInteira({ endereco }: { endereco: () => string }) {
  const [destino, setDestino] = useState<string | null>(null);
  const consequencia = useId();
  const envios = useRef<EnviosDaTela>(new WeakMap());
  const descartou = useRef(false);
  const continuar = useRef<HTMLButtonElement>(null);
  const descartar = useRef<HTMLAnchorElement>(null);
  const pedido = useRef<{ quem: HTMLElement | null; campo: HTMLElement; filtro: string | null } | null>(null);
  // Ao continuar, o foco volta a quem pediu para sair; se ele não está mais à vista (um menu, a busca), ao campo alterado.
  const voltarPara = useMemo(() => ({
    get current() {
      const { quem, campo } = pedido.current ?? { quem: null, campo: null };
      return quem?.getClientRects().length ? quem : campo;
    },
  }), []);

  useEffect(() => {
    const filtro = filtroDaCarga(window.location.pathname + window.location.search);
    // Quem já começou a mexer na página nova fica onde está.
    if (!filtro || document.activeElement !== document.body) return;
    devolverFoco(botaoDoDialogo(filtro));
    rolarAteOFoco();
  }, []);

  useEffect(() => {
    let posicao = posicaoAtual();
    let restaurando = false;
    let passoPendente = 0;
    let passoConfirmado = false;
    const comRascunho = () => campoComRascunho(document.getElementById('conteudo'), envios.current);

    /** Pergunta, se a tela tem alteração não salva. `filtro`: o id do pop-up, quando foi ele que pediu. */
    function perguntar(para: string, quem: HTMLElement | null, filtro: string | null = null) {
      const campo = comRascunho();
      if (!campo) return false;
      passoPendente = 0;
      pedido.current = { quem, campo, filtro };
      // Só depois do clique: o pop-up ou a busca que o recebeu fecha antes e devolve a rolagem da página, que a pergunta trava.
      window.setTimeout(() => setDestino(para), 0);
      return true;
    }

    // Na captura da `window`: antes do filete de carregamento, do link do Next e da carga da tela inteira.
    function aoClicar(e: MouseEvent) {
      descartou.current = false;
      const url = destinoDoClique(e);
      if (!url || e.defaultPrevented) return;
      const link = (e.target as Element).closest<HTMLElement>('a[href]')!;
      // Um link de dentro de um diálogo some com ele: quem pediu foi o botão que o abriu.
      const dialogo = link.closest('dialog');
      const quem = dialogo ? botaoDoDialogo(dialogo.id) : link;
      let filtro = link.closest('form[data-filtro]') && dialogo ? dialogo.id : null;
      if (link === descartar.current) {
        descartou.current = true;
        filtro = pedido.current?.filtro ?? null;
        window.setTimeout(() => setDestino(null), 0);
        if (passoPendente) {
          e.preventDefault();
          passoConfirmado = true;
          window.history.go(passoPendente);
          return;
        }
      } else if (perguntar(url.pathname + url.search + url.hash, quem, filtro)) {
        e.preventDefault();
        return;
      }
      if (filtro) lembrarFiltro(filtro, url.pathname + url.search);
    }

    // O navegador já trocou o endereço, mas o Next ainda não sabe: ele não recebe o passo, e o endereço da tela aberta volta.
    function aoVoltar(e: Event) {
      const { pathname, search, hash } = window.location;
      const atual = posicaoAtual();
      if (restaurando && atual === posicao) {
        restaurando = false;
        e.preventDefault();
        return;
      }
      if (passoConfirmado || pathname + search === endereco() || !perguntar(pathname + search + hash, null)) {
        posicao = atual;
        passoConfirmado = false;
        return;
      }
      e.preventDefault();
      if (posicao >= 0 && atual >= 0 && atual !== posicao) {
        // Volta à entrada da edição sem criar outra nem apagar os passos seguintes.
        // Se a pessoa descartar, repetir o passo original em vez de abrir um link novo.
        passoPendente = atual - posicao;
        restaurando = true;
        window.history.go(-passoPendente);
        return;
      }
      // Sem a posição da entrada, priorizar o rascunho mantendo o endereço da tela aberta.
      History.prototype.pushState.call(window.history, {}, '', endereco());
      window.history.replaceState(null, '', endereco());
    }

    function aoNavegarSemLink(e: Event) {
      if (perguntar((e as CustomEvent<string>).detail, null)) e.preventDefault();
    }

    function aoDescarregar(e: BeforeUnloadEvent) {
      if (descartou.current || !comRascunho()) return;
      e.preventDefault();
      e.returnValue = '';
    }

    const aoEnviar = (e: Event) => registrarEnvio(envios.current, e.target);
    window.addEventListener('click', aoClicar, true);
    // Na propagação, para que a confirmação de pessoa ou perfil possa interromper o primeiro envio.
    window.addEventListener('submit', aoEnviar);
    window.addEventListener(VOLTAR_DO_NAVEGADOR, aoVoltar);
    window.addEventListener(NAVEGAR_SEM_LINK, aoNavegarSemLink);
    window.addEventListener('beforeunload', aoDescarregar);
    return () => {
      window.removeEventListener('click', aoClicar, true);
      window.removeEventListener('submit', aoEnviar);
      window.removeEventListener(VOLTAR_DO_NAVEGADOR, aoVoltar);
      window.removeEventListener(NAVEGAR_SEM_LINK, aoNavegarSemLink);
      window.removeEventListener('beforeunload', aoDescarregar);
    };
  }, [endereco]);

  // A pergunta abre com o foco na escolha que não perde nada.
  useEffect(() => {
    if (destino !== null) continuar.current?.focus();
  }, [destino]);

  const fechar = () => setDestino(null);
  return (
    <Dialogo aberto={destino !== null} aoFechar={fechar} titulo="Há alteração não salva nesta tela" voltarPara={voltarPara} className="w-[min(28rem,calc(100vw-2rem))]">
      {destino !== null && (
        <div className="space-y-4 p-5">
          <p id={consequencia} className="text-sm">
            Sair desta tela descarta o que foi digitado.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button ref={continuar} type="button" aria-describedby={consequencia} className={classeDeBotao('secundario')} onClick={fechar}>
              Continuar editando
            </button>
            <Link ref={descartar} href={destino} prefetch={false} className={classeDeBotao('perigo')}>
              Descartar e sair
            </Link>
          </div>
        </div>
      )}
    </Dialogo>
  );
}
