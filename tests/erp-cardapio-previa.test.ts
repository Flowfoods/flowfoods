import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ResumoDiario } from '@/components/erp/telas/fichas/resumo-diario';
import { previaDaVitrine } from '@/lib/erp/cardapio-previa';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';

const vitrine = 'e'.repeat(64);
const grade: Grade = { selecionada: vitrine, vitrines: [{ chave: vitrine, nome: 'Loja <A>' }],
  cobertura: 'itens', observadoEm: '2026-12-31T00:18:00Z', linhas: [
    { chave: 'p', categoriaId: 'a', categoria: 'Categoria', nome: '<img src=x>', grupo: 'Grupo',
      contexto: 'Padrão', principal: null, pausas: ['grupo'], pendente: false,
      ficha: null, descricao: 'Dado interno', financeiro: null },
  ] };
describe('Prévia de disponibilidade de uma vitrine', () => {
  it.each([null, 'empresa'])('só expõe a vitrine selecionada e conserva o recorte %s', slug => {
    const p = previaDaVitrine(grade, 'usuario', slug)!;
    const prefixo = slug ? '/rodolfo/erp/empresa' : '/erp';
    expect(p.html).toContain('href="' + prefixo + '/fichas/disponibilidade?vitrine=' + vitrine + '&amp;estado=pausado"');
    expect(p.html).toContain('30/12/2026');
    expect(p.html).toContain('Duração não confirmada');
    expect(p.html).toContain('Complemento');
    expect(p.html).toContain('Parcial');
    expect(p.html).not.toContain('0 de 1');
    expect(p.html).toContain('Retorno a confirmar');
    expect(p.html).toContain('Por enquanto, o desbloqueio ainda é feito no iFood.');
    expect(p.html).toContain('Histórico incompleto');
    expect(p.html).toContain('&lt;img src=x&gt;');
    expect(p.html).not.toMatch(/<img|erp.invalid|usuario|Dado interno|Dados ilustrativos|Sem previsão/);
    expect(previaDaVitrine(grade, 'outro', slug)?.chave).not.toBe(p.chave);
    const h = renderToStaticMarkup(createElement(ResumoDiario, { previa: p, nome: 'Ana' }));
    expect(h).toContain('Horário de Brasília');
    expect(h).toContain('Ver prévia');
    expect(h).not.toMatch(/Enviar|@/);
  });
  it('recusa seleção e data inválidas, sem transformar cobertura parcial em zero', () => {
    expect(previaDaVitrine({ ...grade, selecionada: 'f'.repeat(64) }, 'u', null)).toBeNull();
    expect(previaDaVitrine({ ...grade, observadoEm: null }, 'u', null)).toBeNull();
    expect(previaDaVitrine({ ...grade, linhas: [...grade.linhas, ...grade.linhas] }, 'u', null)).toBeNull();
    expect(previaDaVitrine(grade, 'u', '../outra')).toBeNull();
    expect(previaDaVitrine({ ...grade, linhas: [] }, 'u', null)?.html).not.toMatch(/Parabéns|>0<|Nenhuma pausa ativa/);
  });
});
