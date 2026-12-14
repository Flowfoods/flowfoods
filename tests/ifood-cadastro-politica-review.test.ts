import { describe, expect, it } from 'vitest';
import { lerPrimeiraPoliticaReviewTest } from '@/lib/integracoes/core/cadastro-politica-review-test';

function formulario() {
  const f = new FormData();
  f.set('tom', 'Objetivo');
  f.set('assinatura', '');
  f.set('exemplos', 'Primeiro\r\n\nSegundo');
  f.set('restricoes', '');
  f.set('limiteEditorial', '200');
  f.set('motivo', 'Ensaio');
  return f;
}

describe('primeira política editorial em TEST', () => {
  it('exige escolha expressa, admite assinatura vazia e separa linhas não vazias', () => {
    const f = formulario();
    f.set('$ACTION_KEY', 'metadado');
    expect(lerPrimeiraPoliticaReviewTest('loja', f)).toEqual({
      lojaId: 'loja', versaoEsperada: 0, motivo: 'Ensaio',
      conteudo: { tom: 'Objetivo', assinatura: '', exemplos: ['Primeiro', 'Segundo'], restricoes: [], limiteEditorial: 200 },
    });
  });

  it.each(['lojaId', 'parceiroId', 'autorUserId', 'versaoEsperada', 'tom', 'demonstracao', 'enviar'])('recusa campo extra ou duplicado %s', nome => {
    const f = formulario();
    f.append(nome, 'valor');
    expect(lerPrimeiraPoliticaReviewTest('loja', f)).toBeNull();
  });

  it.each(['0', '-1', '1.1', '1e3', '10001', '', ' 1'])('recusa limite inválido %s', valor => {
    const f = formulario();
    f.set('limiteEditorial', valor);
    expect(lerPrimeiraPoliticaReviewTest('loja', f)).toBeNull();
  });

  it.each([
    ['tom', '   '], ['motivo', ''], ['restricoes', 'linha\n'.repeat(21)],
    ['exemplos', 'x'.repeat(5001)], ['assinatura', 'nulo\0'],
  ])('confere conteúdo de %s', (nome, valor) => {
    const f = formulario();
    f.set(nome, valor);
    expect(lerPrimeiraPoliticaReviewTest('loja', f)).toBeNull();
  });

  it('recusa uma solicitação sem formulário', () => {
    expect(lerPrimeiraPoliticaReviewTest('loja', null as unknown as FormData)).toBeNull();
  });

  it('rejeita omissão de campo e arquivo', () => {
    const f = formulario();
    f.delete('assinatura');
    expect(lerPrimeiraPoliticaReviewTest('loja', f)).toBeNull();
    f.set('assinatura', new Blob(['texto']));
    expect(lerPrimeiraPoliticaReviewTest('loja', f)).toBeNull();
  });
});
