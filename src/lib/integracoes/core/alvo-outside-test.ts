import { createHash } from 'node:crypto';

// Fixação adicional deste piloto a uma única combinação de loja interna e merchant.
// Não substitui autorização, identidade do aplicativo ou comprovação do ambiente pelo iFood.
export function alvoOutsidePermitido(lojaId: string, merchantId: string) {
  return createHash('sha256').update(lojaId + '|' + merchantId).digest('hex') ===
    '975d4baddb9ab8ac04e6771bd9341316bfe040f561aea7b08691ee9c64cf14a3';
}
