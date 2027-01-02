import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { filtrosDaFichaPermitidos, lerFiltrosDeFicha, queryDosFiltrosDeFicha } from '@/lib/erp/ficha-campos';
import { assinaturaDaSelecao, resumirFiltrosAplicados } from '@/components/erp/telas/fichas/filtros-resumo';
import { FiltrosDasFichas, FormularioDeFiltrosDaFicha, type ClassificacaoDosFiltros } from '@/components/erp/telas/fichas/filtros';

vi.mock('next/navigation', () => ({ usePathname: () => '/erp/fichas', useSearchParams: () => new URLSearchParams() }));
const classificacao: ClassificacaoDosFiltros = {
  secoesIniciais: { itens: [], selecionados: [{ nivel: 'secao', registro: { id: 'secao-a', nome: 'Pratos da estação', ativa: false, versao: 'v1' } }], proximoCursor: null },
  subsecoesIniciais: { itens: [], selecionados: [{ nivel: 'subsecao', registro: { id: 'sub-a', secaoId: 'secao-a', nome: 'Assados', ativa: true, secaoAtiva: false, versao: 'v1' } }], proximoCursor: null },
  buscar: async () => ({ ok: true, pagina: { itens: [], selecionados: [], proximoCursor: null } }),
  gerir: async () => null,
};
const todos = lerFiltrosDeFicha({ q: 'Prato', tipo: 'PRATO', situacao: 'todas', secao: 'secao-a', subsecao: 'sub-a', custo: 'incompleto', cmv: ['LOJA-acima', 'IFOOD-semDados'], faixaCmv: ['DELIVERY_PROPRIO-critico', 'IFOOD-naoOfertado'], pagina: '3' });

describe('FT-FILTROS-UX: resumo da URL aplicada e remoção', () => {
  it.each(['/erp/fichas', '/rodolfo/erp/casa-ficticia/fichas'])('preço pendente em %s é removível e restrito a quem vê preços', base => {
    const f = lerFiltrosDeFicha({ preco: 'pendente', q: 'Sopa', pagina: '2' });
    expect(f.precoPendente).toBe(true);
    expect(queryDosFiltrosDeFicha(f)).toBe('q=Sopa&preco=pendente&pagina=2');
    expect(resumirFiltrosAplicados(base, f)).toContainEqual({
      chave: 'preco', rotulo: 'Preço de venda a definir', removerHref: base + '?q=Sopa',
    });
    expect(queryDosFiltrosDeFicha(filtrosDaFichaPermitidos(f, false))).toBe('q=Sopa&pagina=2');
    expect(lerFiltrosDeFicha({ preco: 'qualquer' }).precoPendente).toBeUndefined();
  });
  it('representa todos os critérios e nomes arquivados; paginação não entra na contagem', () => {
    const resumo = resumirFiltrosAplicados('/erp/fichas', todos, classificacao);
    expect(resumo).toHaveLength(10);
    expect(resumo.map(x => x.chave)).toEqual(['q', 'secao', 'subsecao', 'tipo', 'situacao', 'custo', 'cmv-LOJA-acima', 'cmv-IFOOD-semDados', 'faixa-DELIVERY_PROPRIO-critico', 'faixa-IFOOD-naoOfertado']);
    expect(resumo.find(x => x.chave === 'secao')?.rotulo).toBe('Seção: Pratos da estação (arquivada)');
    expect(resumo.find(x => x.chave === 'subsecao')?.rotulo).toBe('Subseção: Assados (arquivada)');
    expect(resumo.find(x => x.chave === 'cmv-LOJA-acima')?.rotulo).toContain('Meta: Loja');
    expect(resumo.find(x => x.chave === 'faixa-DELIVERY_PROPRIO-critico')?.rotulo).toContain('Faixa: Delivery');
  });
  it.each(['/erp/fichas', '/rodolfo/erp/casa-ficticia/fichas'])('remoção em %s preserva os demais critérios e reinicia a página', base => {
    const inicial = queryDosFiltrosDeFicha(todos);
    const resumo = resumirFiltrosAplicados(base, todos, classificacao);
    for (const item of resumo) {
      const url = new URL(item.removerHref, 'http://local');
      expect(url.pathname).toBe(base);
      expect(url.searchParams.has('pagina')).toBe(false);
      const depois = lerFiltrosDeFicha(url.searchParams);
      expect(resumirFiltrosAplicados(base, depois, classificacao).map(x => x.chave)).toEqual(resumo.filter(x => x.chave !== item.chave && !(item.chave === 'secao' && x.chave === 'subsecao')).map(x => x.chave));
    }
    expect(queryDosFiltrosDeFicha(todos)).toBe(inicial);
  });
  it('sem seção/filho, nomes indisponíveis e seleção vazia continuam explícitos', () => {
    expect(resumirFiltrosAplicados('/erp/fichas', lerFiltrosDeFicha({}))).toEqual([]);
    expect(resumirFiltrosAplicados('/erp/fichas', lerFiltrosDeFicha({ secao: 'sem' }))[0].rotulo).toBe('Sem seção');
    const sem = resumirFiltrosAplicados('/erp/fichas', lerFiltrosDeFicha({ secao: 'ausente', subsecao: 'sem' }));
    expect(sem.map(x => x.rotulo)).toEqual(['Seção: Indisponível', 'Sem subseção']);
  });
  it('comparação de seleção usa o parser canônico, ignora página e distingue remoções', () => {
    expect(assinaturaDaSelecao({ ...todos, pagina: 1, q: ' Prato ', cmv: [...todos.cmv].reverse() })).toBe(assinaturaDaSelecao(todos));
    for (const alteracao of [{ q: 'Outra' }, { secao: null, subsecao: null }, { subsecao: null }, { tipo: null }, { situacao: 'ativas' as const }, { incompleto: false }, { cmv: [] }, { faixasCmv: [] }]) {
      expect(assinaturaDaSelecao({ ...todos, ...alteracao })).not.toBe(assinaturaDaSelecao(todos));
    }
  });
});

describe('FT-FILTROS-UX: composição e permissões', () => {
  const barra = (filtros = todos, verCustos = true, base = '/erp/fichas') => renderToStaticMarkup(createElement(FiltrosDasFichas, { base, filtros, verCustos, classificacao }));
  const painel = (filtros = todos, verCustos = true, base = '/erp/fichas') => renderToStaticMarkup(createElement(FormularioDeFiltrosDaFicha, { base, filtros, verCustos, classificacao }));

  function ocultos(html: string) {
    const params = new URLSearchParams();
    for (const [campo] of html.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
      const nome = campo.match(/\bname="([^"]+)"/)?.[1];
      if (nome) params.append(nome, campo.match(/\bvalue="([^"]*)"/)?.[1] ?? '');
    }
    return params;
  }

  it.each(['/erp/fichas', '/rodolfo/erp/casa-ficticia/fichas'])('busca em %s preserva os pares repetidos sem duplicar q nem enviar a página', base => {
    const h = barra(todos, true, base);
    expect(h.match(/<form\b/g)).toHaveLength(1);
    const busca = h.match(/<form\b[^>]*role="search"[^>]*>[\s\S]*?<\/form>/)?.[0] ?? '';
    expect(busca).toContain('action="' + base + '"');
    expect(busca).not.toMatch(/method="post"/i);
    expect(busca).toMatch(/<label\b[^>]*for="fichas-q"[^>]*>Buscar ficha pelo nome<\/label>/);
    expect(busca.match(/name="q"/g)).toHaveLength(1);
    expect(busca).toMatch(/<input\b(?=[^>]*type="search")(?=[^>]*id="fichas-q")(?=[^>]*name="q")[^>]*value="Prato"/);
    expect(busca).toMatch(/<button\b[^>]*type="submit"[^>]*>Buscar<\/button>/);
    const params = ocultos(busca);
    expect(params.has('q')).toBe(false);
    expect(busca).not.toContain('name="pagina"');
    expect(params.getAll('cmv')).toEqual(['LOJA-acima', 'IFOOD-semDados']);
    expect(params.getAll('faixaCmv')).toEqual(['DELIVERY_PROPRIO-critico', 'IFOOD-naoOfertado']);
    expect(lerFiltrosDeFicha(params)).toEqual({ ...todos, q: '', pagina: 1 });
  });

  it('fechado mostra o botão contornado Filtro sem contador e o resumo junto da lista, sem os seletores do diálogo', () => {
    const h = barra();
    const botao = h.match(/<button\b[^>]*aria-controls="fichas-filtro"[^>]*>Filtro<\/button>/)?.[0] ?? '';
    expect(botao).toContain('type="button"');
    expect(botao).toContain('aria-haspopup="dialog"');
    expect(botao).toContain('aria-expanded="false"');
    expect(botao).toContain('bg-painel ');
    expect(botao).toContain('border-linha-forte');
    expect(botao).not.toContain('bg-acao ');
    expect(h).toMatch(/<dialog\b(?![^>]*\bopen\b)[^>]*id="fichas-filtro"[^>]*><\/dialog>/);
    expect(h).not.toMatch(/fichas-filtros-painel|fichas-mais-filtros|fichas-gestao|filtros-subsecao|filtros-secao|<select\b|type="checkbox"|Nova seção|Aplicar filtros|Há alterações não aplicadas/);
    expect(h).toContain('Filtros aplicados (10)');
    expect(h.indexOf('fichas-aplicados-titulo')).toBeGreaterThan(h.indexOf('</form>'));
    expect(h.match(/aria-label="Remover /g)).toHaveLength(10);
  });

  it('no diálogo os seletores e a gestão vêm antes de Mais filtros e do rodapé de aplicação', () => {
    const h = painel();
    expect(h.match(/<form\b/g)).toHaveLength(1);
    expect(h).not.toMatch(/method="post"|name="pagina"|type="search"|fichas-aplicados-titulo|Há alterações não aplicadas/i);
    expect(h.match(/name="q"/g)).toHaveLength(1);
    expect(ocultos(h).getAll('q')).toEqual(['Prato']);
    const avancados = h.indexOf('id="fichas-mais-filtros-alternar"');
    for (const id of ['filtros-secao', 'filtros-subsecao', 'fichas-tipo', 'fichas-situacao']) {
      const posicao = h.indexOf('id="' + id + '"');
      expect(posicao, id).toBeGreaterThan(-1);
      expect(posicao, id).toBeLessThan(avancados);
    }
    expect(h.indexOf('Nova seção')).toBeGreaterThan(h.indexOf('id="fichas-situacao"'));
    expect(h.indexOf('Nova seção')).toBeLessThan(avancados);
    expect(h).toMatch(/<button id="fichas-mais-filtros-alternar" type="button" aria-expanded="false" aria-controls="fichas-mais-filtros"[^>]*>/);
    expect(h).toMatch(/<div id="fichas-mais-filtros" hidden=""/);
    expect(h).toContain('Mais filtros');
    expect(h).toContain('Custo e CMV (5 selecionados)');
    expect(h).toContain('Comparação com a meta (2)');
    expect(h).toContain('Faixa do farol (2)');
    expect(h).toMatch(/<div\b[^>]*data-rodape-do-dialogo[^>]*sticky bottom-0/);
    const rodape = h.search(/<div\b[^>]*\sdata-rodape-do-dialogo=/);
    expect(rodape).toBeGreaterThan(h.indexOf('id="fichas-mais-filtros"'));
    expect(h.indexOf('type="submit"')).toBeGreaterThan(rodape);
    expect(h).toMatch(/<button\b[^>]*type="submit"[^>]*>Aplicar filtros<\/button>/);
  });
  it('avançados fechados mantêm todos os nomes e pares exatos no HTML do GET', () => {
    const h = painel();
    expect(h.match(/<details\b[^>]*\bopen(?:=|\s|>)/g)).toBeNull();
    const marcados = (nome: string) => [...h.matchAll(new RegExp(`<input\\b[^>]*name="${nome}"[^>]*>`, 'g'))].filter(([s]) => s.includes('checked=""')).map(([s]) => s.match(/value="([^"]+)"/)?.[1]);
    expect(marcados('cmv')).toEqual(['LOJA-acima', 'IFOOD-semDados']);
    expect(marcados('faixaCmv')).toEqual(['DELIVERY_PROPRIO-critico', 'IFOOD-naoOfertado']);
    expect(marcados('custo')).toEqual(['incompleto']);
  });
  it('acesso operacional não expõe controles, resumo, links nem campos ocultos financeiros de uma URL forjada', () => {
    const h = barra(todos, false);
    for (const html of [h, painel(todos, false)]) {
      expect(html).not.toMatch(/name="cmv"|name="faixaCmv"|name="custo"|Meta:|Faixa:|Custo e CMV|Mais filtros|fichas-mais-filtros|custo=incompleto|cmv=|faixaCmv=/);
    }
    expect(h).toContain('Filtros aplicados (5)');
    expect(lerFiltrosDeFicha(ocultos(h))).toEqual({ ...filtrosDaFichaPermitidos(todos, false), q: '', pagina: 1 });
    expect(resumirFiltrosAplicados('/erp/fichas', filtrosDaFichaPermitidos(todos, false), classificacao)).toHaveLength(5);
    const soCustos = lerFiltrosDeFicha({ custo: 'incompleto', cmv: ['IFOOD-acima'], faixaCmv: ['LOJA-critico'] });
    expect(barra(soCustos, false)).not.toContain('Filtros aplicados');
    expect(painel(soCustos, false)).not.toContain('<a ');
  });
  it.each([['sem filtro', lerFiltrosDeFicha({})], ['todos os filtros', todos], ['sem seção', lerFiltrosDeFicha({ secao: 'sem' })]])('nenhum campo com nome fica desativado (%s): o GET envia tudo', (_, filtros) => {
    const h = barra(filtros) + painel(filtros);
    const comNome = [...h.matchAll(/<(input|select)\b[^>]*\bname="[^"]+"[^>]*>/g)].map(([s]) => s);
    expect(comNome.length).toBeGreaterThan(4);
    for (const campo of comNome) expect(campo).not.toMatch(/\sdisabled(=|\s|>)/);
  });
  it('com "Sem seção" escolhida, a Subseção diz que não há subseção, em vez de pedir uma seção', () => {
    const h = painel(lerFiltrosDeFicha({ secao: 'sem' }));
    expect(h).toMatch(/<input id="filtros-subsecao"[^>]*disabled=""[^>]*placeholder="Sem subseção"/);
    expect(h).toContain('<p id="filtros-subsecao-orientacao" class="sr-only">Fichas sem seção não têm subseção. Escolha uma seção para filtrar ou criar uma subseção.</p>');
    expect(painel(lerFiltrosDeFicha({}))).toMatch(/<input id="filtros-subsecao"[^>]*placeholder="Escolha uma seção"/);
  });
  it('estado inicial sem filtro não reserva área para o resumo e conserva a seleção de ativas', () => {
    const inicial = lerFiltrosDeFicha({});
    expect(barra(inicial)).not.toMatch(/Filtros aplicados|fichas-aplicados-titulo/);
    const h = painel(inicial);
    expect(h).toContain('Custo e CMV</span>');
    expect(h).toContain('value="ativas" selected=""');
    expect(h).toContain('Aplicar filtros');
    expect(h).not.toContain('<a ');
    expect(painel(lerFiltrosDeFicha({ q: 'Prato', pagina: '2' }))).not.toContain('<a ');
  });

  it.each(['/erp/fichas', '/rodolfo/erp/casa-ficticia/fichas'])('em %s Limpar os filtros mantém só a busca e reinicia a página', base => {
    const q = 'Pão & café';
    const h = painel({ ...todos, q }, true, base);
    expect(h).toContain('action="' + base + '"');
    const limpar = h.match(/<a\b[^>]*href="([^"]+)"[^>]*>Limpar<span class="sr-only"> os filtros<\/span><\/a>/)?.[1];
    expect(limpar).toBeDefined();
    const url = new URL(limpar!, 'http://local');
    expect(url.pathname).toBe(base);
    expect([...url.searchParams]).toEqual([['q', q]]);
    expect(painel({ ...todos, q: '' }, true, base)).toContain('href="' + base + '"');
  });
});
