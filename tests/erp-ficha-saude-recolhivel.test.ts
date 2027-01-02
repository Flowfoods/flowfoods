/**
 * Saúde do cardápio recolhível (11/12/2026, decisão de Rodolfo; DECISOES 548): fechada, uma linha com pratos prontos e o
 * resumo de CADA canal com as mesmas três contas das barras (na meta, acima, sem dados), em qualquer largura; os detalhes
 * (barras, "o que falta" e os atalhos) continuam iguais; o aparelho lembra a escolha de cada pessoa num cookie que o
 * servidor lê, e ERP e Barney são pessoas distintas. Quem grava é uma rota simples (`POST .../fichas/saude`), com a
 * pessoa tirada da sessão, nunca do pedido.
 */

import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FILTROS_DE_FICHA_PADRAO, queryDosFiltrosDeFicha } from '@/lib/erp/ficha-campos';
import type { SaudeDoCanal, SaudeDoCardapio } from '@/lib/erp/saude-do-cardapio';
import { readFileSync } from 'node:fs';
import {
  COOKIE_SAUDE,
  PESSOAS_LEMBRADAS,
  chaveDaPessoaNaSaude,
  lembrarSaude,
  pessoasComSaudeAberta,
  saudeAbertaPara,
} from '@/lib/erp/saude-preferencia';

const estado = vi.hoisted(() => ({
  guardados: [] as { nome: string; valor: string; opcoes: Record<string, unknown> }[],
  cookieAtual: undefined as string | undefined,
  erp: null as null | { sessao: { userId: string }; alcance: import('@/lib/erp/permissoes').Alcance },
  barney: null as null | { id: string; email: string },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (nome: string) => (nome === 'ff_saude' && estado.cookieAtual !== undefined ? { name: nome, value: estado.cookieAtual } : undefined),
    set: (nome: string, valor: string, opcoes: Record<string, unknown>) => {
      estado.guardados.push({ nome, valor, opcoes });
    },
  }),
}));
vi.mock('@/lib/erp/contexto', async () => {
  const { pode } = await import('@/lib/erp/permissoes');
  return { parceiroDaSessaoOuNada: async () => estado.erp, pode };
});
vi.mock('@/lib/rodolfo/sessao', () => ({ sessaoAdministrativaDaRequisicao: async () => estado.barney }));

const { PainelDeSaude, novaGeracao, resumoDoCanal } = await import('@/components/erp/telas/fichas/saude');
const { criarMemoriaDaAba, entradaDaRota } = await import('@/components/erp/telas/fichas/saude-recolhivel');
const { guardarSaudeDaPessoa } = await import('@/lib/erp/saude-preferencia-rota');
const rotaDoErp = await import('@/app/erp/fichas/saude/route');
const rotaDoBarney = await import('@/app/rodolfo/(painel)/erp/[slug]/fichas/saude/route');

const BASE = '/erp/fichas';
const ROTA = `${BASE}/saude`;
const saude: SaudeDoCardapio = {
  pratos: 13,
  pratosSemPreco: 6,
  prontos: 3,
  custoIncompleto: 4,
  canais: [
    { canal: 'LOJA', ofertados: 13, dentro: 2, acima: 1, semCusto: 4, semMeta: 0, semPreco: 6 },
    { canal: 'DELIVERY_PROPRIO', ofertados: 0, dentro: 0, acima: 0, semCusto: 0, semMeta: 0, semPreco: 0 },
    { canal: 'IFOOD', ofertados: 5, dentro: 0, acima: 0, semCusto: 1, semMeta: 4, semPreco: 0 },
  ],
};
const html = (s: SaudeDoCardapio = saude, abertaInicial = false) =>
  renderToStaticMarkup(createElement(PainelDeSaude, { saude: s, base: BASE, configuracaoHref: `${BASE}/canais`, rota: ROTA, abertaInicial }));
const amp = (u: string) => u.replace(/&/g, '&amp;');
const summaryDe = (h: string) => h.slice(h.indexOf('<summary'), h.indexOf('</summary>') + '</summary>'.length);
/** Texto como o leitor de tela junta: as tags somem SEM pôr espaço (espaço só o que está no próprio texto). */
const texto = (h: string) => h.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const canal = (c: Partial<SaudeDoCanal>): SaudeDoCanal => ({ canal: 'LOJA', ofertados: 0, dentro: 0, acima: 0, semCusto: 0, semMeta: 0, semPreco: 0, ...c });

describe('Saúde do cardápio recolhível', () => {
  it('mostra uma ficha para os três canais e leva à lista de preços pendentes, não a todos os sem dados', () => {
    const canais = saude.canais.map(({ canal: c }) => canal({ canal: c, ofertados: 4, dentro: 3, semPreco: 1 }));
    const h = html({ pratos: 4, prontos: 3, pratosSemPreco: 1, custoIncompleto: 0, canais });
    expect(texto(h)).toContain('Definir o preço de 1 prato');
    expect(texto(h)).not.toContain('Escolher o preço que falta (3)');
    expect(h).toMatch(/href="\/erp\/fichas\?preco=pendente"[^>]*>Ver os sem preço<\/a>/);
  });

  it('abre fechada: a linha tem pratos prontos e cada canal com as três contas das barras', () => {
    const h = html();
    // Um <details> com o <summary> como primeiro filho: abre e fecha sem JavaScript.
    expect(h).toMatch(/<details\b[^>]*><summary\b/);
    expect(h).not.toMatch(/<details[^>]*\sopen/);
    const linha = texto(summaryDe(h));
    expect(linha).toBe(
      'Saúde do cardápio3 de 13 pratos prontos · Loja: 2 na meta, 1 acima, 10 sem dados · Delivery: nenhum prato oferecido · iFood: 5 sem dados' +
        'Ver detalhesOcultar detalhes',
    );
    // Sem dado não é zero: nenhuma conta zerada aparece, e os sem dados aparecem mesmo quando há prato na meta.
    expect(linha).not.toMatch(/(?<![\d.])0 (na meta|acima|sem dados)/);
  });

  it('o summary só tem título e texto; o estado é o do próprio <details> e o alvo fica para o leitor de tela', () => {
    const h = html();
    const summary = summaryDe(h);
    expect(summary).not.toMatch(/<(div|p|ul|ol|li|section)\b/);
    // Sem aria-expanded: o navegador anuncia aberto/fechado do <details> (um atributo nosso ficaria velho antes de a
    // página carregar).
    expect(h).not.toMatch(/aria-expanded/);
    const alvo = summary.match(/aria-controls="([^"]+)"/)?.[1];
    expect(alvo).toBeTruthy();
    expect(h).toContain(`id="${alvo}"`);
    // O título nomeia a região.
    const titulo = h.match(/<section aria-labelledby="([^"]+)"/)?.[1];
    expect(summary).toMatch(new RegExp(`<h2 id="${titulo}"[^>]*>Saúde do cardápio</h2>`));
    // Nenhum nó só de espaço entre o número e a frase (o Chromium o descarta do nome: "13pratos"). O HTML hidratável
    // separa nós de texto vizinhos com <!-- -->: o espaço tem de estar DENTRO do texto da frase.
    const hidratavel = summaryDe(renderToString(createElement(PainelDeSaude, { saude, base: BASE, configuracaoHref: `${BASE}/canais`, rota: ROTA })));
    expect(hidratavel).toMatch(/>3 de 13<\/span> pratos prontos</);
    expect(hidratavel).not.toMatch(/>\s+<!-- -->/);
  });

  it('chega aberta quando a pessoa deixou aberta neste aparelho', () => {
    const h = html(saude, true);
    expect(h).toMatch(/<details[^>]*\sopen=""[^>]*><summary\b/);
    expect(h).not.toMatch(/aria-expanded/);
  });

  it('o resumo do canal usa as três contas da barra, sem zeros, com milhar', () => {
    // Dentro de cada conta, espaço sem quebra (\u00a0): no celular, o número não fica numa linha e o rótulo na outra.
    const nb = (t: string) => t.replace(/(\d) (na meta|acima|sem dados)/g, (_, n: string, r: string) => `${n}\u00a0${r.replace(' ', '\u00a0')}`);
    expect(resumoDoCanal(canal({ ofertados: 13, acima: 3, semPreco: 10 }))).toBe(nb('Loja: 3 acima, 10 sem dados'));
    expect(resumoDoCanal(canal({ ofertados: 13, dentro: 2, semCusto: 5, semMeta: 6 }))).toBe(nb('Loja: 2 na meta, 11 sem dados'));
    expect(resumoDoCanal(canal({ canal: 'DELIVERY_PROPRIO' }))).toBe('Delivery: nenhum prato oferecido');
    expect(resumoDoCanal(canal({ canal: 'IFOOD', ofertados: 1500, dentro: 1500 }))).toBe(nb('iFood: 1.500 na meta'));
    expect(nb('Loja: 2 na meta, 1 acima, 10 sem dados')).toBe('Loja: 2\u00a0na\u00a0meta, 1\u00a0acima, 10\u00a0sem\u00a0dados');
    // Entre uma conta e outra, e depois do nome do canal, a linha pode quebrar.
    expect(resumoDoCanal(canal({ ofertados: 13, dentro: 2, acima: 1, semPreco: 10 }))).toMatch(/^Loja: 2[^ ,]+, 1[^ ,]+, 10[^ ,]+$/);
    // As contas citadas somam os pratos oferecidos do canal: nada some do resumo.
    for (const [dentro, acima, semCusto, semMeta, semPreco] of [[0, 0, 1, 0, 0], [1, 0, 0, 0, 0], [0, 2, 0, 3, 4], [5, 6, 7, 8, 9]]) {
      const c = canal({ ofertados: dentro + acima + semCusto + semMeta + semPreco, dentro, acima, semCusto, semMeta, semPreco });
      const soma = [...resumoDoCanal(c).matchAll(/([\d.]+)\s(?:na\smeta|acima|sem\sdados)/g)].reduce((t, m) => t + Number(m[1].replace(/\./g, '')), 0);
      expect(soma).toBe(c.ofertados);
    }
  });

  it('cada montagem da Saúde no servidor tem uma geração própria, sem pessoa, loja ou dado', () => {
    const geracoes = new Set(Array.from({ length: 50 }, () => novaGeracao()));
    expect(geracoes.size).toBe(50);
    for (const g of geracoes) expect(g).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('a memória da aba separa as entradas como o cookie: o Barney (/rodolfo) e o ERP são pessoas distintas', () => {
    expect(entradaDaRota(ROTA)).toBe('erp');
    expect(entradaDaRota('/rodolfo/erp/parceiro-x/fichas/saude')).toBe('barney');
    // Os mesmos caminhos das duas rotas que gravam (a do ERP usa a sessão do parceiro; a do Barney, a da administração).
    expect(entradaDaRota('/erp/fichas/saude')).toBe('erp');
  });

  it('os detalhes continuam iguais: barras, "o que falta" e os mesmos atalhos', () => {
    const h = html();
    const corpo = h.slice(h.indexOf('</summary>'));
    expect(texto(corpo)).toContain('13 pratos ativos · comparação do CMV com a meta, canal a canal');
    expect(corpo).toContain('role="img"');
    expect(texto(corpo)).toContain('Pratos prontos para decidir o preço');
    expect(texto(corpo)).toContain('Completar o custo de 4 pratos');
    expect(corpo).toContain(`href="${amp(`${BASE}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, tipo: 'PRATO', incompleto: true })}`)}"`);
    expect(corpo).toContain(`href="${BASE}/canais"`);
    expect(corpo).toContain(`href="${amp(`${BASE}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, cmv: [{ canal: 'LOJA', status: 'semDados' }] })}`)}"`);
    expect(texto(corpo)).toContain('Ver os sem dados na Loja');
    expect(texto(corpo)).toContain('Ver os sem dados no iFood');
  });

  it('singular, milhar e cardápio vazio, na linha e nos detalhes', () => {
    const um = { ...saude, pratos: 1, prontos: 0, custoIncompleto: 1, canais: [canal({ ofertados: 1, semCusto: 1 })] };
    expect(texto(summaryDe(html(um)))).toContain('0 de 1 prato pronto · Loja: 1 sem dados');
    const grande = { ...saude, pratos: 1234, prontos: 1200, custoIncompleto: 0, canais: [canal({ ofertados: 1234, dentro: 1200, acima: 1000, semPreco: 34 })] };
    const h = html(grande);
    expect(texto(summaryDe(h))).toContain('1.200 de 1.234 pratos prontos · Loja: 1.200 na meta, 1.000 acima, 34 sem dados');
    const corpo = h.slice(h.indexOf('</summary>'));
    expect(texto(corpo)).toContain('1.200 dentro da meta · 1.000 acima · 34 sem dados');
    expect(texto(corpo)).toContain('Pratos prontos para decidir o preço1.200de 1.234');
    expect(corpo).toContain('aria-label="Loja: 1.200 dentro da meta, 1.000 acima da meta, 34 sem dados"');
    expect(corpo).toContain('1.200 de 1.234 pratos com CMV calculado em todos os canais que oferecem');
    expect(html({ ...saude, pratos: 0, prontos: 0 })).toBe('');
  });
});

describe('Memória da aba: a escolha só vale para página que apareceu antes dela', () => {
  it('página nova vale como veio do servidor: a primeira vez de uma geração não muda nada', () => {
    const aba = criarMemoriaDaAba();
    aba.escolheu('erp', true);
    expect(aba.aoMostrar('g1', 'erp', false, false)).toBeNull();
  });

  it('voltar pelo histórico: a página vista antes da escolha mostra a escolha, a última que vale', () => {
    const aba = criarMemoriaDaAba();
    expect(aba.aoMostrar('g1', 'erp', false, false)).toBeNull();
    aba.escolheu('erp', true);
    expect(aba.aoMostrar('g1', 'erp', false, false)).toBe(true);
    aba.escolheu('erp', false);
    expect(aba.aoMostrar('g1', 'erp', false, false)).toBe(false);
  });

  it('outra pessoa entra na mesma aba (sair e entrar não recarregam): a escolha da anterior não passa para ela', () => {
    const aba = criarMemoriaDaAba();
    aba.aoMostrar('do-dono', 'erp', false, false);
    aba.escolheu('erp', true); // o dono abriu
    // A lista do gerente veio do servidor depois da escolha do dono: fica como veio, também ao voltar até ela.
    expect(aba.aoMostrar('do-gerente', 'erp', false, false)).toBeNull();
    expect(aba.aoMostrar('do-gerente', 'erp', false, false)).toBeNull();
    // Só uma escolha do gerente, feita depois, vale para a página dele.
    aba.escolheu('erp', false);
    expect(aba.aoMostrar('do-gerente', 'erp', false, false)).toBe(false);
  });

  it('ERP e Barney não se misturam: cada entrada tem a sua pessoa', () => {
    const aba = criarMemoriaDaAba();
    aba.aoMostrar('g-barney', 'barney', false, false);
    aba.aoMostrar('g-erp', 'erp', false, false);
    aba.escolheu('erp', true);
    expect(aba.aoMostrar('g-barney', 'barney', false, false)).toBeNull();
    expect(aba.aoMostrar('g-erp', 'erp', false, false)).toBe(true);
  });

  it('uma aba aberta o dia todo esquece as gerações mais antigas: voltar até elas mostra como vieram', () => {
    const aba = criarMemoriaDaAba(2);
    aba.aoMostrar('g1', 'erp', false, false);
    aba.aoMostrar('g2', 'erp', false, false);
    aba.aoMostrar('g3', 'erp', false, false); // g1 sai da memória
    aba.escolheu('erp', true);
    expect(aba.aoMostrar('g3', 'erp', false, false)).toBe(true);
    expect(aba.aoMostrar('g1', 'erp', false, false)).toBeNull(); // volta como nova
  });

  it('a mesma página montada de novo com um toque a caminho: vale a tela, também ao voltar até ela pelo histórico', () => {
    const aba = criarMemoriaDaAba();
    aba.aoMostrar('g1', 'erp', false, false);
    aba.escolheu('erp', true); // abriu (o cookie já tem)
    aba.escolheu('erp', false); // fechou; o pedido ainda está a caminho
    // O servidor montou a mesma página com o cookie de antes do fechar (aberta); a tela continua fechada: fica.
    expect(aba.aoMostrar('g2', 'erp', false, true)).toBeNull();
    // Ir a uma ficha e voltar: o Next remonta g2 como veio do servidor (aberta), e a Saúde mostra o que estava na tela.
    expect(aba.aoMostrar('g2', 'erp', true, true)).toBe(false);
  });

  it('página nova igual ao servidor não vira escolha: nada muda numa página vista antes dela', () => {
    const aba = criarMemoriaDaAba();
    aba.aoMostrar('g1', 'erp', true, true);
    aba.aoMostrar('g2', 'erp', false, false);
    expect(aba.aoMostrar('g1', 'erp', true, true)).toBeNull();
    // Diferente do servidor (toque antes de a página carregar): a tela vira a escolha, depois de g2.
    aba.aoMostrar('g3', 'erp', true, false);
    expect(aba.aoMostrar('g1', 'erp', false, false)).toBe(true);
    expect(aba.aoMostrar('g3', 'erp', false, false)).toBe(true);
    expect(aba.aoMostrar('g3', 'barney', false, false)).toBeNull();
  });

  it('página nova do Barney diferente do servidor vira escolha só do Barney: a página do ERP vista antes não muda', () => {
    const aba = criarMemoriaDaAba();
    aba.aoMostrar('g-erp', 'erp', false, false);
    aba.aoMostrar('g-barney', 'barney', true, false); // toque antes de a página carregar, pelo Barney
    expect(aba.aoMostrar('g-erp', 'erp', false, false)).toBeNull();
    expect(aba.aoMostrar('g-barney', 'barney', false, false)).toBe(true);
  });
});

describe('Memória da Saúde no aparelho, por pessoa', () => {
  beforeEach(() => {
    estado.guardados.length = 0;
    estado.cookieAtual = undefined;
    estado.erp = null;
    estado.barney = null;
  });

  it('lê só quem deixou aberta, ignorando o que não é pessoa', () => {
    expect(pessoasComSaudeAberta(undefined)).toEqual([]);
    expect(pessoasComSaudeAberta('erp:a|lixo|barney:b|erp:a|erp:|x:y|erp:c;d')).toEqual(['erp:a', 'barney:b']);
    expect(saudeAbertaPara('erp:a|barney:b', 'erp:a')).toBe(true);
    // Mesmo id, outra entrada: outra pessoa.
    expect(saudeAbertaPara('erp:a', 'barney:a')).toBe(false);
    expect(saudeAbertaPara('erp:a', 'erp:b')).toBe(false);
  });

  it('abrir põe a pessoa na frente; fechar tira só ela; o aparelho lembra no máximo oito', () => {
    expect(lembrarSaude('erp:a|erp:b', 'erp:c', true)).toBe('erp:c|erp:a|erp:b');
    expect(lembrarSaude('erp:a|erp:b', 'erp:b', true)).toBe('erp:b|erp:a');
    expect(lembrarSaude('erp:a|erp:b', 'erp:a', false)).toBe('erp:b');
    expect(lembrarSaude('erp:a', 'erp:a', false)).toBe('');
    expect(lembrarSaude('erp:a', 'invalida', true)).toBe('erp:a');
    const cheio = Array.from({ length: PESSOAS_LEMBRADAS }, (_, i) => `erp:p${i}`).join('|');
    const depois = pessoasComSaudeAberta(lembrarSaude(cheio, 'barney:novo', true));
    expect(depois).toHaveLength(PESSOAS_LEMBRADAS);
    expect(depois[0]).toBe('barney:novo');
    expect(depois).not.toContain(`erp:p${PESSOAS_LEMBRADAS - 1}`);
  });

  it('a Saúde na tela tem uma chave por pessoa, curta e de mão única (outra pessoa troca o componente)', () => {
    const chaves = ['erp:abc123', 'erp:abd123', 'barney:abc123'].map(chaveDaPessoaNaSaude);
    for (const chave of chaves) expect(chave).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(new Set(chaves).size).toBe(3);
    expect(chaveDaPessoaNaSaude('erp:abc123')).toBe(chaves[0]);
    // As duas páginas que montam a Saúde dão a ela a chave de quem está vendo (a mesma pessoa do cookie). O e2e "outra
    // pessoa entra por outra aba" cobre o ERP; esta conferência no código também cobre o Barney. Ela aceita quebra de
    // linha e espaços, mas não outro nome.
    for (const pagina of ['src/app/erp/fichas/page.tsx', 'src/app/rodolfo/(painel)/erp/[slug]/fichas/page.tsx']) {
      expect(readFileSync(pagina, 'utf8'), pagina).toMatch(/chavePessoa=\{\s*chaveDaPessoaNaSaude\(\s*pessoa\s*\)\s*\}/);
    }
    expect(readFileSync('src/components/erp/telas/fichas/saude.tsx', 'utf8')).toMatch(/<SaudeRecolhivel\s[^>]*\bkey=\{\s*chavePessoa\s*\}/);
  });
});

describe('Rota que guarda a Saúde (POST .../fichas/saude)', () => {
  const HOST = 'erp.exemplo';
  const pedido = (corpo: BodyInit | null, cabecalhos: Record<string, string> = {}, url = `https://${HOST}${ROTA}`) =>
    new Request(url, {
      method: 'POST',
      headers: { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', ...cabecalhos },
      body: corpo,
    });
  const json = (corpo: unknown) => JSON.stringify(corpo);

  beforeEach(() => {
    estado.guardados.length = 0;
    estado.cookieAtual = undefined;
    estado.erp = null;
    estado.barney = null;
  });

  it('grava o cookie de preferência (um ano, só o servidor lê) e responde 204 sem corpo nem cache', async () => {
    estado.cookieAtual = 'barney:b';
    const r = await guardarSaudeDaPessoa(pedido(json({ aberta: true })), 'erp:a');
    expect(r.status).toBe(204);
    expect(await r.text()).toBe('');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(estado.guardados).toHaveLength(1);
    expect(estado.guardados[0]).toMatchObject({ nome: COOKIE_SAUDE, valor: 'erp:a|barney:b' });
    expect(estado.guardados[0].opcoes).toMatchObject({ path: '/', sameSite: 'lax', httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
  });

  it('fechar tira só a pessoa; ninguém mais com a Saúde aberta apaga o cookie', async () => {
    estado.cookieAtual = 'erp:a|barney:b';
    expect((await guardarSaudeDaPessoa(pedido(json({ aberta: false })), 'erp:a')).status).toBe(204);
    expect(estado.guardados[0]).toMatchObject({ nome: COOKIE_SAUDE, valor: 'barney:b' });
    estado.cookieAtual = 'erp:a';
    expect((await guardarSaudeDaPessoa(pedido(json({ aberta: false })), 'erp:a')).status).toBe(204);
    expect(estado.guardados[1]).toMatchObject({ nome: COOKIE_SAUDE, valor: '' });
    expect(estado.guardados[1].opcoes).toMatchObject({ maxAge: 0 });
  });

  it('sem pessoa da sessão: 401; sem acesso ou de outra origem: 403; o cookie não muda', async () => {
    for (const pessoa of [null, '', 'qualquer coisa', 'erp:', 'x:y']) {
      const r = await guardarSaudeDaPessoa(pedido(json({ aberta: true })), pessoa);
      expect(r.status).toBe(401);
    }
    expect((await guardarSaudeDaPessoa(pedido(json({ aberta: true })), 'erp:a', false)).status).toBe(403);
    const outra = await guardarSaudeDaPessoa(pedido(json({ aberta: true }), { origin: 'https://outro.exemplo' }), 'erp:a');
    expect(outra.status).toBe(403);
    expect(outra.headers.get('cache-control')).toBe('no-store');
    const invalida = await guardarSaudeDaPessoa(pedido(json({ aberta: true }), { origin: 'sem-esquema' }), 'erp:a');
    expect(invalida.status).toBe(403);
    expect(estado.guardados).toHaveLength(0);
  });

  it('atrás do proxy vale o host repassado; sem Origin (cliente que não é navegador) também passa', async () => {
    const proxy = pedido(json({ aberta: true }), { host: 'interno:3000', 'x-forwarded-host': HOST });
    expect((await guardarSaudeDaPessoa(proxy, 'erp:a')).status).toBe(204);
    const semOrigem = new Request(`https://${HOST}${ROTA}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: json({ aberta: true }) });
    expect((await guardarSaudeDaPessoa(semOrigem, 'erp:a')).status).toBe(204);
    expect(estado.guardados).toHaveLength(2);
  });

  it('pedido fora do formato: 400 e nada gravado', async () => {
    const ruins: Request[] = [
      pedido(json({ aberta: true }), { 'content-type': 'text/plain' }),
      pedido(json({ aberta: true }), { 'content-type': 'application/x-www-form-urlencoded' }),
      pedido(json({ aberta: 'sim' })),
      pedido(json({ aberta: 1 })),
      pedido(json({})),
      pedido(json(null)),
      pedido(json([true])),
      pedido('{"aberta":'),
      pedido(null),
      // Acima do teto (64 bytes) nem chega a ser lido inteiro.
      pedido(json({ aberta: true, sobra: 'x'.repeat(80) })),
    ];
    for (const r of ruins) expect((await guardarSaudeDaPessoa(r, 'erp:a')).status).toBe(400);
    expect(estado.guardados).toHaveLength(0);
  });

  it('ERP: a pessoa vem da sessão do parceiro, nunca do pedido; sem sessão, 401; quem não vê a Saúde, 403', async () => {
    let r = await rotaDoErp.POST(pedido(json({ aberta: true, pessoa: 'erp:outra' })));
    expect(r.status).toBe(401);

    // Quem opera sem ver preços não vê a Saúde: não guarda nada, nem com a própria sessão.
    const alcance = (permissoes: string[]) => ({ nivel: 'REDE', lojas: 'todas', permissoes: new Set(permissoes) }) as import('@/lib/erp/permissoes').Alcance;
    for (const permissoes of [['fichas.ver'], ['precos.ver'], []]) {
      estado.erp = { sessao: { userId: 'usuario-1' }, alcance: alcance(permissoes) };
      r = await rotaDoErp.POST(pedido(json({ aberta: true })));
      expect(r.status, permissoes.join(',')).toBe(403);
    }
    expect(estado.guardados).toHaveLength(0);

    estado.erp = { sessao: { userId: 'usuario-1' }, alcance: alcance(['fichas.ver', 'precos.ver']) };
    r = await rotaDoErp.POST(pedido(json({ aberta: true, pessoa: 'erp:outra' })));
    expect(r.status).toBe(204);
    expect(estado.guardados[0]).toMatchObject({ nome: COOKIE_SAUDE, valor: 'erp:usuario-1' });
  });

  it('Barney: a pessoa é a conta da administração (outra pessoa que a do ERP, mesmo id); sem sessão, 401', async () => {
    const url = `https://${HOST}/rodolfo/erp/parceiro-x/fichas/saude`;
    let r = await rotaDoBarney.POST(pedido(json({ aberta: true }), {}, url));
    expect(r.status).toBe(401);

    estado.cookieAtual = 'erp:usuario-1';
    estado.barney = { id: 'usuario-1', email: 'admin@teste.flow' };
    r = await rotaDoBarney.POST(pedido(json({ aberta: true, pessoa: 'erp:usuario-1' }), {}, url));
    expect(r.status).toBe(204);
    expect(estado.guardados[0]).toMatchObject({ nome: COOKIE_SAUDE, valor: 'barney:usuario-1|erp:usuario-1' });
  });
});
