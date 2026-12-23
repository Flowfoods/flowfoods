/**
 * Falhas de envio nas telas de entrada (porta única, rosto, link de senha, escolha do parceiro), quando o servidor não
 * chega a responder com a mensagem da própria tela.
 *
 * O caso que derrubava a entrada (16/12/2026): a tela foi aberta antes de um deploy e enviada depois. O servidor novo não
 * conhece a ação da tela antiga, o Next 16 lança `UnrecognizedActionError` no navegador e, sem limite de erro em `/entrar`,
 * a pessoa via a página genérica do Next, em inglês, mesmo com a senha certa (a senha nem chega a ser conferida). Só
 * recarregar resolve: o identificador da ação vem no JavaScript da página. O detector é o mesmo dos cadastros do ERP
 * (`ehVersaoNova`, INS-SALVAR-CONFIRMACAO), conferido contra a classe real do Next nos testes.
 */

import { ehVersaoNova } from '@/components/erp/telas/cadastro/versao-nova';

export { ehVersaoNova };

/** Este envio não foi processado (o servidor novo não rodou nada): vale para entrar, criar a senha e escolher o parceiro. */
export const TITULO_VERSAO_NOVA = 'O sistema foi atualizado';
/** Abaixo do título, no cartão do limite de erro (sem repetir o título). */
export const FRASE_VERSAO_NOVA_NO_CARTAO =
  'Este envio não foi processado porque a tela estava aberta desde antes da atualização. Recarregue a página e tente de novo.';
/** Sozinha, sem título (a entrada pelo rosto). */
export const FRASE_VERSAO_NOVA_NA_ENTRADA =
  'O sistema foi atualizado enquanto esta tela estava aberta, e este envio não foi processado. Recarregue a página e tente de novo.';

/** Qualquer outra falha sem resposta da tela (internet caiu, servidor fora do ar): o resultado não é sabido. */
export const TITULO_SEM_RESPOSTA = 'Não deu para continuar agora';
export const FRASE_SEM_RESPOSTA_NA_ENTRADA =
  'Confira a internet e tente de novo em instantes. Se continuar, fale com a FlowFoods.';

/** O que a entrada pelo rosto diz quando falha (o navegador, o aparelho ou o servidor). */
export function fraseDoErroDoRosto(erro: unknown): string {
  if (ehVersaoNova(erro)) return FRASE_VERSAO_NOVA_NA_ENTRADA;
  const nome = erro instanceof Error ? erro.name : '';
  if (nome === 'NotAllowedError' || nome === 'AbortError') return 'Cancelado. Tente de novo ou entre com a senha.';
  return 'Não deu para entrar com o rosto. Use e-mail e senha.';
}
