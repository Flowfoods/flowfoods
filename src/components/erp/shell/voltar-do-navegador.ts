/**
 * Aviso, na `window`, de que o navegador voltou ou avançou, dado antes de o Next atender (ver `src/instrumentation-client.ts`).
 * Quem cancela segura o passo: o Next não fica sabendo dele. Fica num arquivo só, pois entra no pacote de todas as páginas.
 */
export const VOLTAR_DO_NAVEGADOR = 'ff:voltar-do-navegador';
