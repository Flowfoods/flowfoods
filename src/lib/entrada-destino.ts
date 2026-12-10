/**
 * Porta única do `/entrar` (parceiros e administração): para onde vai quem entrou, ou quem já chega com sessão. Puro: sem
 * banco e sem cookie; quem chama passa os ambientes que o SERVIDOR conferiu.
 *
 * - O ambiente vem da credencial conferida no servidor (sessão do ERP aberta, conta da administração conferida). O
 *   `retorno` só escolhe a página DENTRO de um ambiente que a conta já tem: retorno para `/rodolfo` com conta só de
 *   parceiro (ou para `/erp` com conta só da administração) é ignorado, e quem decide o que a página mostra continua sendo
 *   ela (permissão, loja, parceiro da sessão).
 * - Retorno só do próprio site e só de `/erp…` ou `/rodolfo…` (`destinoSeguro`): `javascript:`, `//outro.site`,
 *   `https://outro.site` e qualquer outro caminho caem no destino padrão.
 * - Escolha depois de entrar só quando a conta tem mais de um ambiente (ERP e administração, ou mais de um parceiro) e o
 *   retorno não resolve sozinho.
 */

import { AREA_DO_RODOLFO, destinoSeguro } from './destino-seguro';

/** Área do ERP aceita como retorno pedido pela URL (a escolha de parceiro não é retorno). */
export const AREA_DE_RETORNO_DO_ERP = /^\/erp(\/|$)/;
/** Páginas do `/rodolfo` que são da própria entrada: como retorno, voltariam para cá. */
const ENTRADA_DA_ADMINISTRACAO = /^\/rodolfo\/(login|setup)(\/|$|\?|#)/;

export const ESCOLHER = '/entrar/escolher';
export const INICIO_DO_ERP = '/erp';
export const INICIO_DA_ADMINISTRACAO = '/rodolfo';

export type Retorno = { area: 'erp' | 'administracao'; caminho: string } | null;

/** Lê o retorno pedido (`?retorno=` ou o `callbackUrl` do next-auth). Qualquer coisa fora das duas áreas: null. */
export function lerRetorno(pedido: unknown, origem: string): Retorno {
  if (typeof pedido !== 'string' || !pedido || pedido.length > 2000) return null;
  const administracao = destinoSeguro(pedido, origem, AREA_DO_RODOLFO, '');
  if (administracao) return ENTRADA_DA_ADMINISTRACAO.test(administracao) ? null : { area: 'administracao', caminho: administracao };
  const erp = destinoSeguro(pedido, origem, AREA_DE_RETORNO_DO_ERP, '');
  return erp ? { area: 'erp', caminho: erp } : null;
}

/** O que a conta abriu (ou já tem aberto) neste aparelho. */
export interface Ambientes {
  /** Sessão do ERP; `escolher` = ainda sem parceiro escolhido (mais de um). */
  erp: { escolher: boolean } | null;
  administracao: boolean;
}

export function escolherCom(retorno: Retorno): string {
  return retorno ? `${ESCOLHER}?retorno=${encodeURIComponent(retorno.caminho)}` : ESCOLHER;
}

/** Depois de conferir a senha (ou o rosto). Pelo menos um ambiente aberto. */
export function destinoDaEntrada(a: Ambientes, retorno: Retorno): string {
  if (retorno?.area === 'administracao' && a.administracao) return retorno.caminho;
  if (retorno?.area === 'erp' && a.erp) return a.erp.escolher ? escolherCom(retorno) : retorno.caminho;
  if (a.erp && a.administracao) return ESCOLHER;
  if (a.administracao) return INICIO_DA_ADMINISTRACAO;
  if (a.erp?.escolher) return ESCOLHER;
  return INICIO_DO_ERP;
}

/**
 * Quem abre o `/entrar` já com sessão segue direto; null = mostra o formulário. Retorno para um ambiente sem sessão
 * mostra o formulário (é para entrar nele), mesmo com a outra sessão aberta. Só a sessão da administração, sem retorno
 * para ela, também mostra o formulário: num aparelho compartilhado, quem abre a tela de entrar não é levado à
 * administração de outra pessoa (quem quer o `/rodolfo` chega por ele, com o retorno).
 */
export function destinoDeQuemJaEntrou(a: Ambientes, retorno: Retorno): string | null {
  if (!a.erp && !a.administracao) return null;
  if (retorno && !(retorno.area === 'erp' ? a.erp : a.administracao)) return null;
  if (!retorno && !a.erp) return null;
  return destinoDaEntrada(a, retorno);
}

/** Depois de escolher o parceiro: o retorno do ERP, se veio; senão o início do ERP. */
export function destinoDepoisDeEscolher(pedido: unknown, origem: string): string {
  const retorno = lerRetorno(pedido, origem);
  return retorno?.area === 'erp' ? retorno.caminho : INICIO_DO_ERP;
}
