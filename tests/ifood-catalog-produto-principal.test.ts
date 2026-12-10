import { describe, expect, it } from 'vitest';
import { conferirItemFlat } from '@/lib/integracoes/ifood/catalog-item';

const loja = 'deaf0000-0000-4000-8000-000000000001';
const outraLoja = 'deaf0000-0000-4000-8000-000000000002';
const idItem = 'deaf0000-0000-4000-8000-000000000003';
const idContexto = 'deaf0000-0000-4000-8000-000000000004';
const idPrincipal = 'deaf0000-0000-4000-8000-000000000005';
const idAdicional = 'deaf0000-0000-4000-8000-000000000006';
const contexto = { catalogContext: 'DEFAULT', itemContextId: idContexto, status: 'AVAILABLE', externalCode: 'SKU-OFERTA' };
const item = {
  id: idItem, name: 'Nome da oferta', categoryId: 'categoria', status: 'AVAILABLE',
  productId: idPrincipal.toUpperCase(), contextModifiers: [contexto],
};
const principal = { id: idPrincipal, merchantId: loja, name: 'Produto principal', externalCode: 'SKU-PRINCIPAL' };
const adicional = { id: idAdicional, name: 'Adicional', externalCode: 'SKU-ADICIONAL' };

describe('produto principal no GET flat do Catalog', () => {
  it.each([
    { forma: 'envelope item e products', dados: { merchantId: loja, item, products: [adicional, principal], options: [{ productId: idAdicional }] } },
    { forma: 'item na raiz', dados: { ...item, products: [adicional, principal] } },
  ])('seleciona o registro por item.productId em $forma', ({ dados }) => {
    expect(conferirItemFlat(loja, idItem, dados).produtoPrincipal).toEqual({
      id: idPrincipal, nome: principal.name, codigoExterno: principal.externalCode,
    });
  });

  it.each([
    { caso: 'referência ausente', dados: { item: { ...item, productId: undefined }, products: [principal] } },
    { caso: 'referência inválida', dados: { item: { ...item, productId: 'SKU-PRINCIPAL' }, products: [principal] } },
    { caso: 'lista ausente', dados: { item } },
    { caso: 'opções sem product correspondente', dados: { item, products: [adicional], options: [{ productId: idPrincipal }] } },
    { caso: 'item e produto com SKU igual sem o ID correspondente', dados: { item, products: [{ ...adicional, externalCode: contexto.externalCode }] } },
    { caso: 'IDs repetidos', dados: { item, products: [principal, { ...principal, id: idPrincipal.toUpperCase() }] } },
    { caso: 'produto sem identidade', dados: { item, products: [principal, {}] } },
    { caso: 'produto alvo de outra loja', dados: { item, products: [{ ...principal, merchantId: outraLoja }] } },
    { caso: 'lista mistura lojas', dados: { item, products: [principal, { ...adicional, merchantId: outraLoja }] } },
  ])('preserva a oferta sem comprovar o produto quando há $caso', ({ dados }) => {
    const oferta = conferirItemFlat(loja, idItem, dados);
    expect(oferta.contexto).toEqual(contexto);
    expect(oferta).not.toHaveProperty('produtoPrincipal');
  });

  it.each([
    { id: idPrincipal },
    { id: idPrincipal, name: 12, externalCode: {} },
    { id: idPrincipal, name: ' ', externalCode: ' ' },
  ])('não utiliza nome ou SKU da oferta para completar o registro do produto', registro => {
    expect(conferirItemFlat(loja, idItem, { item, products: [registro, adicional] }).produtoPrincipal)
      .toEqual({ id: idPrincipal, nome: null, codigoExterno: null });
  });
});
