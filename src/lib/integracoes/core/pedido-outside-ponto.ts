import type { DestinoOutsideTest } from '../ifood/shipping-outside-test';

// Ponto aproximado do CEP, sem residência ou dados pessoais. Somente para pedidos fictícios em TEST.
// https://brasilapi.com.br/api/cep/v2/69926480 e https://viacep.com.br/ws/69926480/json/
export const DESTINO_OUTSIDE_TEST: DestinoOutsideTest = Object.freeze({
  latitude: -9.83056, longitude: -67.95222, cep: '69926480', logradouro: 'Avenida Parque',
  numero: 'S/N', bairro: 'Gama', cidade: 'Bujari', uf: 'AC',
});

export const versaoPontoOutside = 'bujari-parque-01';
