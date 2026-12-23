/**
 * Convenção do Next: roda no navegador antes de a página ficar interativa, portanto antes de o Next registrar o ouvinte dele para
 * o voltar e o avançar. No Chrome, os ouvintes desse evento rodam na ordem em que foram registrados (a captura não passa à
 * frente); por isso só daqui uma tela consegue perguntar antes de o Next trocar a página. Sem ninguém que segure o passo, nada muda.
 */
import { VOLTAR_DO_NAVEGADOR } from '@/components/erp/shell/voltar-do-navegador';

window.addEventListener(
  'popstate',
  (e) => {
    const segue = window.dispatchEvent(new Event(VOLTAR_DO_NAVEGADOR, { cancelable: true }));
    if (!segue) e.stopImmediatePropagation();
  },
  true,
);
