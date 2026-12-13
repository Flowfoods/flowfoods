import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lerFiltrosDeNota, queryDosFiltrosDeNota } from '@/lib/erp/compra-campos';
import { lerFiltrosDeDocumento, queryDosFiltrosDeDocumento } from '@/lib/erp/documento-fiscal-campos';
import { CabecalhoDasNotas, FiltrosDasNotas, subtituloDasNotas, TelaListaNotas } from '@/components/erp/telas/compras/lista-notas';
import { CabecalhoDosDocumentos, FiltrosDosDocumentos, subtituloDosDocumentos, TelaListaDocumentos } from '@/components/erp/telas/compras/lista-documentos';
import { TelaListaFornecedores } from '@/components/erp/telas/compras/fornecedores';

vi.mock('next/navigation', () => ({ usePathname: () => '/erp/compras', useSearchParams: () => new URLSearchParams() }));
// No HTML estático, força a montagem do conteúdo só nos testes do formulário aberto.
const estado = vi.hoisted(() => ({ aberto: false }));
vi.mock('@/components/erp/ui/Dialogo', async (original) => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) => createElement(Dialogo, { ...props, aberto: estado.aberto || props.aberto }) };
});
beforeEach(() => { estado.aberto = false; });

const lojas = [{ id: 'loja1', nome: 'Loja Norte' }, { id: 'loja2', nome: 'Loja Sul' }];
const fornecedores = [{ id: 'for1', nome: 'Distribuidora' }];
const criterios = { loja: 'loja2', fornecedor: 'for1', pagina: '3' };
const nota = lerFiltrosDeNota({ ...criterios, de: '2026-12-01', ate: '2026-12-10', situacao: 'canceladas' });
const documento = lerFiltrosDeDocumento({ ...criterios, situacao: 'conciliadas' });

function conferirFechado(html: string, id: string) {
  expect(html.match(/>Filtro<\/button>/g)).toHaveLength(1);
  const botao = html.match(/<button\b[^>]*>Filtro<\/button>/)?.[0] ?? '';
  expect(botao).toContain('bg-acao ');
  expect(botao).toContain('aria-haspopup="dialog"');
  expect(botao).toContain('aria-expanded="false"');
  expect(botao).toContain('aria-controls="' + id + '"');
  expect(html).toContain('<dialog id="' + id + '"');
  expect(html).not.toMatch(/<select\b|id="notas-(de|ate)"|Aplicar filtros|>Filtrar<\/button>/);
}

function formulario(html: string, base: string) {
  const painel = html.match(/<dialog\b[^>]*>([\s\S]*?)<\/dialog>/)?.[1] ?? '';
  expect(painel.match(/<form\b/g)).toHaveLength(1);
  expect(painel).toContain('action="' + base + '"');
  expect(painel).not.toMatch(/method="post"|name="pagina"|type="search"/i);
  expect(painel).toMatch(/data-rodape-do-dialogo[^>]*sticky bottom-0/);
  expect(painel).toMatch(/<button\b[^>]*type="submit"[^>]*>Aplicar filtros<\/button>/);
  return painel;
}

function selecao(painel: string, id: string, nome: string, valor: string) {
  expect(painel).toContain('for="' + id + '"');
  const campo = [...painel.matchAll(/<select\b[^>]*>[\s\S]*?<\/select>/g)].find(([s]) => s.includes('id="' + id + '"'))?.[0] ?? '';
  expect(campo).toContain('name="' + nome + '"');
  expect(campo).toContain('value="' + valor + '" selected=""');
}

describe.each(['/erp/compras', '/rodolfo/erp/casa-ficticia/compras'])('FILTRO-POPUP de listas em %s', raiz => {
  const recebidas = raiz + '/recebidas';
  const cadastro = raiz + '/fornecedores';
  const notas = () => createElement(FiltrosDasNotas, { base: raiz, filtros: nota, lojas, fornecedores });
  const documentos = () => createElement(FiltrosDosDocumentos, { base: recebidas, filtros: documento, lojas, fornecedores });
  const lista = (props: Partial<ComponentProps<typeof TelaListaFornecedores>> = {}) => renderToStaticMarkup(createElement(TelaListaFornecedores, {
    base: cadastro, notasBase: raiz, contexto: 'Rede', linhas: [], q: 'Café', situacao: 'desativados', cadastro: 'a-completar', bloqueio: null, ...props,
  }));

  it('mantém ações, contagens e critérios aplicados à vista com os três diálogos fechados', () => {
    const h = renderToStaticMarkup(createElement(CabecalhoDasNotas, { subtitulo: subtituloDasNotas('Rede', 5, 0, true), novaHref: raiz + '/nova', bloqueio: null }, notas()));
    conferirFechado(h, 'notas-filtro');
    expect(h).toContain('Lançar nota');
    expect(h).toContain('5 notas encontradas');
    expect(h).toContain('Loja Sul · Distribuidora · De 01/12/2026 · Até 10/12/2026 · Canceladas');
    const d = renderToStaticMarkup(createElement(CabecalhoDosDocumentos, { subtitulo: subtituloDosDocumentos('Rede', documento, 2, 1), importarHref: recebidas + '/importar', bloqueio: null }, documentos()));
    conferirFechado(d, 'docs-filtro');
    expect(d).toContain('Importar XML');
    expect(d).toContain('2 notas encontradas · 1 na fila');
    expect(d).toContain('Conciliadas · Loja Sul · Distribuidora');
    const f = lista({ novoHref: cadastro + '/novo' });
    conferirFechado(f, 'fornecedores-filtro');
    expect(f).toContain('Novo fornecedor');
    expect(f).toContain('0 fornecedores encontrados');
    expect(f).toContain('Desativados · A completar');
    expect(lista()).not.toContain('Novo fornecedor');
  });

  it('preserva loja, fornecedor, período e situação nas notas e os critérios da fila de recebidas', () => {
    estado.aberto = true;
    const n = formulario(renderToStaticMarkup(notas()), raiz);
    const d = formulario(renderToStaticMarkup(documentos()), recebidas);
    for (const [painel, prefixo, situacao, base] of [[n, 'notas', 'canceladas', raiz], [d, 'docs', 'conciliadas', recebidas]]) {
      selecao(painel, prefixo + '-loja', 'loja', 'loja2');
      selecao(painel, prefixo + '-fornecedor', 'fornecedor', 'for1');
      selecao(painel, prefixo + '-situacao', 'situacao', situacao);
      expect(painel).toContain('href="' + base + '"');
    }
    expect(n).toMatch(/<input\b[^>]*name="de"[^>]*value="01\/12\/2026"/);
    expect(n).toMatch(/<input\b[^>]*name="ate"[^>]*value="10\/12\/2026"/);
    expect(d).not.toMatch(/name="(de|ate)"/);
  });

  it.each(['', 'loja1'])('loja única, sem filtro ou com a visão do topo (%s), não tem seletor de loja nem Limpar', loja => {
    estado.aberto = true;
    const props = { lojas: [lojas[0]], fornecedores, filtrado: false };
    const n = renderToStaticMarkup(createElement(FiltrosDasNotas, { ...props, base: raiz, filtros: lerFiltrosDeNota({ loja }) }));
    const d = renderToStaticMarkup(createElement(FiltrosDosDocumentos, { ...props, base: recebidas, filtros: lerFiltrosDeDocumento({ loja }) }));
    for (const html of [n, d]) {
      expect(html).not.toMatch(/name="loja"|Todas as lojas|Loja Sul|Limpar|Filtros aplicados/);
      expect(html).toContain('name="fornecedor"');
      expect(html).toContain('name="situacao"');
    }
    selecao(n, 'notas-situacao', 'situacao', 'lancadas');
    selecao(d, 'docs-situacao', 'situacao', 'fila');
  });

  it.each([
    { acesso: 'rede', opcoes: lojas },
    { acesso: 'loja única', opcoes: [lojas[0]] },
    { acesso: 'nenhuma loja', opcoes: [] },
  ])('link antigo mantém loja e fornecedor indisponíveis ao reaplicar em $acesso', ({ opcoes }) => {
    estado.aberto = true;
    const antigos = { loja: 'antiga', fornecedor: 'antigo' };
    const props = { lojas: opcoes, fornecedores };
    const n = renderToStaticMarkup(createElement(FiltrosDasNotas, { ...props, base: raiz, filtros: lerFiltrosDeNota(antigos) }));
    const d = renderToStaticMarkup(createElement(FiltrosDosDocumentos, { ...props, base: recebidas, filtros: lerFiltrosDeDocumento(antigos) }));
    for (const [html, prefixo, base] of [[n, 'notas', raiz], [d, 'docs', recebidas]]) {
      const painel = formulario(html, base);
      expect(html).toContain('Loja indisponível · Fornecedor indisponível');
      expect(painel).toContain('href="' + base + '"');
      expect(painel.match(/name="loja"/g)).toHaveLength(1);
      if (opcoes.length > 1) {
        selecao(painel, prefixo + '-loja', 'loja', antigos.loja);
        expect(painel).toContain('value="antiga" selected="">Loja indisponível</option>');
        expect(painel).toContain('value="">Todas as lojas</option>');
      } else {
        expect(painel).not.toContain('id="' + prefixo + '-loja"');
        expect(painel).toContain('type="hidden" name="loja" value="antiga"');
      }
      selecao(painel, prefixo + '-fornecedor', 'fornecedor', antigos.fornecedor);
      expect(painel).toContain('value="antigo" selected="">Fornecedor indisponível</option>');
      expect(painel).toContain('value="">Todos os fornecedores</option>');
    }
  });

  it('a busca de fornecedores leva os dois filtros e o pop-up devolve a busca até ao limpar', () => {
    const busca = lista().match(/<form\b[^>]*role="search"[^>]*>[\s\S]*?<\/form>/)?.[0] ?? '';
    expect(busca).toContain('action="' + cadastro + '"');
    expect(busca).toContain('Buscar fornecedor pelo nome ou CNPJ');
    expect(busca).toContain('>Buscar</button>');
    expect(busca.match(/name="q"/g)).toHaveLength(1);
    expect(busca).toMatch(/<input\b[^>]*type="search"[^>]*value="Café"/);
    expect(busca).toContain('type="hidden" name="situacao" value="desativados"');
    expect(busca).toContain('type="hidden" name="cadastro" value="a-completar"');
    estado.aberto = true;
    const f = formulario(lista({ q: 'Café & chá' }), cadastro);
    selecao(f, 'fornecedores-situacao', 'situacao', 'desativados');
    selecao(f, 'fornecedores-cadastro', 'cadastro', 'a-completar');
    expect(f).toContain('type="hidden" name="q" value="Café &amp; chá"');
    expect(f).toContain('href="' + cadastro + '?q=Caf%C3%A9+%26+ch%C3%A1"');
    expect(formulario(lista({ q: '' }), cadastro)).toContain('href="' + cadastro + '"');
    expect(formulario(lista({ situacao: 'ativos', cadastro: 'todos' }), cadastro)).not.toContain('Limpar');
  });

  it('mantém os filtros na paginação e na volta do detalhe da nota', () => {
    const pagina = { total: 200, pagina: 3, paginas: 8 };
    const comum = { id: 'n1', totalCentavos: 1200, loja: 'Loja Sul', itens: 1 };
    const n = renderToStaticMarkup(createElement(TelaListaNotas, { ...pagina, base: raiz, filtros: nota, temFornecedor: true, fornecedoresHref: cadastro,
      linhas: [{ ...comum, numero: '55', serie: '1', entradaEm: '2026-12-02', freteCentavos: 0, cancelada: true, fornecedorId: 'for1', fornecedor: 'Distribuidora' }],
    }));
    expect(n).toContain(raiz + '/n1?de=' + encodeURIComponent(queryDosFiltrosDeNota(nota)));
    expect(n.replaceAll('&amp;', '&')).toContain(raiz + '?' + queryDosFiltrosDeNota(nota, 2));
    const d = renderToStaticMarkup(createElement(TelaListaDocumentos, { ...pagina, base: recebidas, filtros: documento, temAlguma: true,
      linhas: [{ ...comum, rotulo: 'Nota 55', emitidaEm: '2026-12-02', emitente: 'Distribuidora', situacao: 'CONCILIADO', vinculados: 1 }],
    }));
    expect(d.replaceAll('&amp;', '&')).toContain(recebidas + '?' + queryDosFiltrosDeDocumento(documento, 2));
  });
});
