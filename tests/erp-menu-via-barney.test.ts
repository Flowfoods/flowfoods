/**
 * B0.1 · o menu da operação aberta pelo Barney, renderizado (revisão do PR 165, achado 4): o que o leitor de tela e quem
 * enxerga recebem no menu lateral aberto e recolhido, na janela de Módulos e no card do hub. A montagem da navegação é
 * testada em erp-shell e erp-busca-sinonimos; aqui só o que chega à tela. Sem banco, sem rede.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { resolverAlcance } from '@/lib/erp/permissoes';
import { navegacaoDoParceiro } from '@/lib/erp/modulos';
import { TODOS_OS_MODULOS_COM_LIBERACAO } from '@/lib/erp/liberacao';
import { comParceiroAtual, navegacaoDoNivel1 } from '@/lib/rodolfo/modulos';
import { NavLateral } from '@/components/erp/shell/NavLateral';
import { JanelaDeModulos } from '@/components/erp/shell/JanelaDeModulos';
import { CartaoModulo } from '@/components/erp/ui/hub';
import { HubDoParceiro } from '@/components/erp/telas/hub-do-parceiro';

vi.mock('next/navigation', () => ({ useSelectedLayoutSegments: () => [], usePathname: () => '/rodolfo/erp/alfa', useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

const PARCEIROS = [{ slug: 'alfa', nome: 'Casa Alfa', naoLiberados: ['pedidos-na-cozinha'] }];
const VOLTAR = '/rodolfo/erp?parceiro=alfa#parceiro-alfa';
const NAV = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/alfa', PARCEIROS);
const NO_HUB = { modulo: null, hrefAtivo: '/rodolfo/erp/alfa' };

const menu = (recolhido: boolean, voltar: string | undefined = VOLTAR, nav = NAV) =>
  renderToStaticMarkup(createElement(NavLateral, { nav, estado: NO_HUB, contexto: 'Casa Alfa · Acesso via Barney', voltar, versao: 'v', recolhido }));

/** O elemento `<a …>…</a>` cujo href é este (o primeiro). */
function link(html: string, href: string): string {
  const i = html.indexOf(`href="${href}"`);
  if (i < 0) throw new Error(`link não encontrado: ${href}`);
  const inicio = html.lastIndexOf('<a', i);
  return html.slice(inicio, html.indexOf('</a>', i) + 4);
}

describe('B0.1 · menu lateral da operação aberta pelo Barney', () => {
  it('aberto: o contexto em texto, "Voltar ao Barney" visível e a área não liberada com a marca em texto', () => {
    const html = menu(false);
    expect(html).toContain('Casa Alfa · Acesso via Barney');
    expect(link(html, VOLTAR)).toMatch(/>Voltar ao Barney<\/a>$/);
    expect(link(html, VOLTAR)).toMatch(/min-h-11/); // 44 px de alvo
    const kds = link(html, '/rodolfo/erp/alfa/pedidos-na-cozinha');
    expect(kds).toContain('Pedidos na Cozinha (KDS)');
    expect(kds).toContain('Não liberado<span class="sr-only"> para este parceiro</span>');
    // A Consultoria está liberada neste parceiro: sem marca.
    expect(link(html, '/rodolfo/erp/alfa/consultoria-delivery')).not.toContain('Não liberado');
  });

  it('recolhido: a volta só com o ícone, mas com nome acessível e dica; a marca vai no título e no texto lido', () => {
    const html = menu(true);
    expect(link(html, VOLTAR)).toMatch(/aria-label="Voltar ao Barney"/);
    expect(link(html, VOLTAR)).toMatch(/title="Voltar ao Barney"/);
    const kds = link(html, '/rodolfo/erp/alfa/pedidos-na-cozinha');
    expect(kds).toContain('title="Pedidos na Cozinha (KDS) · não liberado para este parceiro"');
    expect(kds).toMatch(/class="sr-only">Pedidos na Cozinha \(KDS\)<span class="block[^"]*">Não liberado/);
  });

  it('pelo login do parceiro: sem volta, sem selo do Barney e sem marca, com o mesmo componente', () => {
    const dono = navegacaoDoParceiro(resolverAlcance({ perfilBase: 'DONO', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [], redeInteira: true, lojaIds: [] }), TODOS_OS_MODULOS_COM_LIBERACAO);
    const html = renderToStaticMarkup(createElement(NavLateral, { nav: dono, estado: { modulo: null, hrefAtivo: '/erp' }, contexto: 'Casa Alfa · Rede completa', versao: 'v' }));
    expect(html).not.toMatch(/Voltar ao Barney|Acesso via Barney|Não liberado|\/rodolfo/);
  });
});

describe('B0.1 · janela de Módulos, card do hub e barra na operação aberta pelo Barney', () => {
  it('janela de Módulos: o estado vai no nome acessível, depois do nome (o texto visível continua no começo)', () => {
    const html = renderToStaticMarkup(createElement(JanelaDeModulos, { id: 'j', nav: NAV, atual: null, botao: { current: null }, aoFechar: () => {} }));
    const kds = link(html, '/rodolfo/erp/alfa/pedidos-na-cozinha');
    expect(kds).toMatch(/aria-label="Pedidos na Cozinha \(KDS\) · não liberado para este parceiro"/);
    expect(kds).toContain('Não liberado');
    // Sem "Editar barra" no Barney: a janela só oferece edição com `edicao`, que o /rodolfo não passa.
    expect(html).not.toMatch(/Editar barra/);
  });

  it('card do hub (o real, com abas): o selo "Não liberado" com cadeado, e o link do título o lê como descrição', () => {
    const abas = [{ rotulo: 'Fila da cozinha', href: '/rodolfo/erp/alfa/pedidos-na-cozinha' }];
    const html = renderToStaticMarkup(createElement(CartaoModulo, { c: { chave: 'pedidos-na-cozinha', nome: 'Pedidos na Cozinha (KDS)', subtitulo: 'Fila', icone: 'cozinha', cor: '#000', href: '/rodolfo/erp/alfa/pedidos-na-cozinha', abas, naoLiberado: true } }));
    expect(html).toContain('<span id="nao-liberado-pedidos-na-cozinha"');
    expect(html).toContain('Não liberado<span class="sr-only"> para este parceiro</span>');
    // Revisão do PR 168: o selo fica fora do link do título; quem chega ao link por Tab ouve o estado como descrição.
    expect(link(html, '/rodolfo/erp/alfa/pedidos-na-cozinha')).toMatch(/aria-describedby="nao-liberado-pedidos-na-cozinha"/);
    expect(html).not.toContain('Em breve');
    const semMarca = renderToStaticMarkup(createElement(CartaoModulo, { c: { chave: 'x', nome: 'X', subtitulo: 'Y', icone: 'cozinha', cor: '#000', href: '/x', abas: [{ rotulo: 'X', href: '/x' }] } }));
    expect(semMarca).not.toMatch(/Não liberado|aria-describedby/);
  });

  it('hub: as áreas não liberadas ficam numa seção própria, fora do "Em uso"; para o parceiro a seção não existe', () => {
    const hub = (modulos: typeof NAV.modulos) =>
      renderToStaticMarkup(createElement(HubDoParceiro, { titulo: 'Casa Alfa', subtitulo: 's', modulos, semAcesso: false }));
    const html = hub(NAV.modulos);
    const emUso = html.slice(html.indexOf('aria-label="Em uso"'), html.indexOf('aria-label="Não liberados para este parceiro"'));
    const naoLib = html.slice(html.indexOf('aria-label="Não liberados para este parceiro"'), html.indexOf('aria-label="Em breve"'));
    expect(emUso).toContain('Consultoria de Delivery');
    expect(emUso).not.toMatch(/Pedidos na Cozinha|Não liberado/);
    expect(naoLib).toContain('Pedidos na Cozinha (KDS)');
    expect(naoLib).toContain('Abra um deles para liberar.');
    const dono = navegacaoDoParceiro(resolverAlcance({ perfilBase: 'DONO', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [], redeInteira: true, lojaIds: [] }), TODOS_OS_MODULOS_COM_LIBERACAO);
    expect(hub(dono.modulos)).not.toMatch(/Não liberad/);
  });

  it('o layout do Barney não passa a barra da pessoa: a barra de Módulos do nível 1 é a padrão, sem editar nem gravar', () => {
    const layout = readFileSync(join('src', 'app', 'rodolfo', '(painel)', 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/<AppShell/);
    expect(layout).not.toMatch(/\bbarra=/);
  });
});
