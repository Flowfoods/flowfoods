/**
 * O que a janela de módulo e a tela inteira do Barney têm em comum na hora de sair: para onde um clique leva, se algum
 * formulário guarda alteração não salva, para onde vai o foco e o aviso de quem navega sem link. Só lê a página na hora; nada
 * do que foi digitado é guardado.
 */

import { campoAlterado, contaComoRascunho, formularioComRascunho, fotografiaDosCampos, type CampoDoRascunho } from '@/lib/erp/janela';

/** O destino de um clique num link interno (botão principal, sem tecla modificadora, na mesma aba); `null` nos outros. */
export function destinoDoClique(e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'target'>): URL | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.('a[href]');
  if (!(a instanceof HTMLAnchorElement)) return null;
  if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return null;
  const href = a.getAttribute('href') ?? '';
  if (href.startsWith('#')) return null;
  let destino: URL;
  try {
    destino = new URL(href, window.location.href);
  } catch {
    return null;
  }
  if (destino.origin !== window.location.origin || !['http:', 'https:'].includes(destino.protocol)) return null;
  return destino;
}

/** Erro que a tela mostra depois de um envio: campo marcado como inválido, alerta ou o texto de erro do kit. */
const ERRO_NA_TELA = '[aria-invalid="true"], [role="alert"], p.text-erro, span.text-erro';

/** O que havia nos campos de cada formulário no último envio. */
export type EnviosDaTela = WeakMap<HTMLFormElement, string>;

const camposDe = (form: HTMLFormElement) => form.elements as unknown as ArrayLike<CampoDoRascunho>;

/** O que foi enviado fica registrado: o mesmo conteúdo sem erro na tela não pergunta de novo (ver a regra). */
export function registrarEnvio(envios: EnviosDaTela, form: EventTarget | null) {
  if (form instanceof HTMLFormElement) envios.set(form, fotografiaDosCampos(camposDe(form)));
}

/** O primeiro campo com alteração não salva dentro de `raiz` (avaliado na hora: ver `formularioComRascunho`); `null` sem nenhum. */
export function campoComRascunho(raiz: ParentNode | null, envios: EnviosDaTela): HTMLElement | null {
  for (const form of Array.from(raiz?.querySelectorAll('form') ?? [])) {
    const conta = contaComoRascunho({ metodo: form.getAttribute('method'), papel: form.getAttribute('role'), filtro: form.hasAttribute('data-filtro') });
    const campos = camposDe(form);
    if (!conta || !formularioComRascunho({ campos, enviado: envios.get(form) ?? null, comErro: form.querySelector(ERRO_NA_TELA) !== null })) continue;
    return Array.from(campos).find(campoAlterado) as unknown as HTMLElement;
  }
  return null;
}

/** Devolve o foco a `alvo`; se ele sumiu (o menu do celular, o filtro de uma lista vazia), ao título da página. */
export function devolverFoco(alvo: HTMLElement | null) {
  const visivel = (x: HTMLElement) => x.isConnected && x.getClientRects().length > 0 && !x.closest('[inert], dialog:not([open])');
  if (alvo && visivel(alvo)) {
    alvo.focus({ preventScroll: true });
    return;
  }
  const titulo = document.querySelector<HTMLElement>('#conteudo h1');
  if (!titulo) return;
  if (!titulo.hasAttribute('tabindex')) {
    titulo.setAttribute('tabindex', '-1');
    titulo.addEventListener('blur', () => titulo.removeAttribute('tabindex'), { once: true });
  }
  titulo.focus({ preventScroll: true });
}

/**
 * Leva a página até o foco, se ele ficou abaixo da dobra ou atrás da barra do celular. De uma vez, sem o deslize que o site usa
 * ao rolar: logo depois da carga, um toque durante o deslize cairia fora do alvo.
 */
export function rolarAteOFoco() {
  const foco = document.activeElement;
  const barra = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
  if (foco && foco.getBoundingClientRect().bottom > window.innerHeight - barra) foco.scrollIntoView({ block: 'center', behavior: 'instant' });
}

const FILTRO_DA_CARGA = 'ff:filtro-da-carga';

/** O filtro vai recarregar a página: guarda nesta aba o id do pop-up e o endereço pedido, para a página nova devolver o foco. */
export function lembrarFiltro(id: string, endereco: string) {
  try {
    window.sessionStorage.setItem(FILTRO_DA_CARGA, `${id} ${endereco}`);
  } catch {
    // Sem armazenamento, o filtro funciona igual; só o foco não volta.
  }
}

/** O id do pop-up que pediu a carga deste endereço. Vale uma vez; `null` nas outras cargas. */
export function filtroDaCarga(endereco: string): string | null {
  try {
    const [id, pedido] = (window.sessionStorage.getItem(FILTRO_DA_CARGA) ?? '').split(' ');
    window.sessionStorage.removeItem(FILTRO_DA_CARGA);
    return pedido === endereco ? id : null;
  } catch {
    return null;
  }
}

/** Aviso de navegação sem link, na `window`: `detail` é o endereço. Quem cancela assume a saída (pergunta antes). */
export const NAVEGAR_SEM_LINK = 'ff:navegar-sem-link';

/** Para quem navega sem link (a busca): `false` quando a tela aberta tem alteração não salva e vai perguntar antes. */
export function podeNavegarSemLink(href: string): boolean {
  return window.dispatchEvent(new CustomEvent(NAVEGAR_SEM_LINK, { detail: href, cancelable: true }));
}
