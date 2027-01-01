/**
 * UX.9 — navegação por ÁREAS, sem banco:
 *
 * - hub: um card por área (nome, descrição, abas em texto), nunca uma ação;
 *   o catálogo "Em breve" numa seção separada, desabilitado e sem link (10/11);
 *   área sem aba permitida some do hub, do menu, do seletor e do ⌘K;
 * - papéis (dono, gerente, gerente de loja, operador, perfil próprio) × áreas,
 *   abas e ações; o ⌘K só lista ação de área visível E permitida;
 * - itemAtivo acende a aba certa em TODA rota profunda, no /erp e no nível 1;
 * - abas: nav com nome acessível e aria-current; trilha Início › Área › Aba;
 * - URLs antigas e a única rota nova (/estoque/contagens) existem no /erp e no
 *   espelho do nível 1, cada uma com a sua porta de permissão;
 * - guardas estáticas: um botão primário por cabeçalho, busca sem custo/margem,
 *   abas em src/components/erp/ui, sem rota de "visão geral de área".
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALCANCE_FLOWFOODS, resolverAlcance, type Alcance, type VinculoDePermissao } from '@/lib/erp/permissoes';
import {
  abasDaArea,
  acoesDaNavegacao,
  itemAtivo,
  modulosDoParceiro,
  montarTrilha,
  navegacaoDoParceiro,
  telasDaNavegacao,
  type Navegacao,
} from '@/lib/erp/modulos';
import { comParceiroAtual, navegacaoDoNivel1 } from '@/lib/rodolfo/modulos';
import { MODULOS_COM_LIBERACAO, NENHUM_MODULO_LIBERADO, TODOS_OS_MODULOS_COM_LIBERACAO, type ModuloComLiberacao } from '@/lib/erp/liberacao';
import { HubDoParceiro } from '@/components/erp/telas/hub-do-parceiro';
import { Abas } from '@/components/erp/ui/abas';

const vinculo = (v: Partial<VinculoDePermissao>): VinculoDePermissao => ({
  perfilBase: 'OPERADOR',
  perfilProprio: null,
  permissoesExtras: [],
  permissoesRemovidas: [],
  redeInteira: true,
  lojaIds: [],
  ...v,
});
const alcance = (v: Partial<VinculoDePermissao>) => resolverAlcance(vinculo(v));
const DONO = alcance({ perfilBase: 'DONO' });
const GERENTE = alcance({ perfilBase: 'GERENTE' });
const GERENTE_N3 = alcance({ perfilBase: 'GERENTE', redeInteira: false, lojaIds: ['l1'] });
const OPERADOR = alcance({ perfilBase: 'OPERADOR' });
const proprio = (permissoes: string[]) => alcance({ perfilBase: null, perfilProprio: permissoes as never });

// 3.1: Produção virou área. 3.4: Etiquetas também. Decisão 539 (25/11/2026): "Cadastros e Cardápio" virou Ficha Técnica, os
// Insumos foram para Estoque e Integração virou área própria. A P-03 abre sua Central para quem tem a permissão de leitura.
const AREAS = ['Cardápio', 'Compras e Fornecedores', 'Estoque e Movimentações', 'Produção', 'Etiquetas', 'Faturamento e DRE', 'Integração', 'Rede e Equipe'];
// O catálogo "Em breve" fica depois das áreas em uso. Só o público autorizado
// o enxerga (hoje, o nível 1); para as pessoas do parceiro não há módulo futuro na navegação.
const FUTUROS: string[] = [
  'CRM Time', 'CRM Clube', 'Divulgação em TVs', 'Atendimento com IA', 'Pedidos Próprios', 'Equipe e RH', 'Freelancers',
  'Entregas', 'Monitoramento por Câmeras', 'Patrimônio e Dispositivos', 'Agência de Marketing', 'Contratos e Royalties', 'Implantação',
  'Rotinas e Inspeções', 'Supervisão da Rede', 'Página da Unidade',
];
const ACOES = ['Nova ficha', 'Importar planilha', 'Lançar nota', 'Importar XML', 'Novo fornecedor', 'Novo insumo', 'Nova produção', 'Lançar o dia', 'Importar faturamento', 'Lançar despesa'];
// O operador produz (planeja o lote), então "Nova produção" é a única ação que ele tem.
const ACOES_SEM_O_OPERADOR = ACOES.filter((a) => a !== 'Nova produção');

const emUso = (a: Alcance) => modulosDoParceiro(a, '/erp', NENHUM_MODULO_LIBERADO).filter((m) => m.href);
const abasPorArea = (a: Alcance) => Object.fromEntries(emUso(a).map((m) => [m.nome, m.grupos.flatMap((g) => g.itens.map((i) => i.rotulo))]));
const acoesPorArea = (a: Alcance) => Object.fromEntries(emUso(a).map((m) => [m.nome, m.acoes.map((x) => x.rotulo)]));

// ---------------------------------------------------------------- papéis × áreas
describe('UX.9 · papéis × áreas, abas e ações', () => {
  it('Dono vê oito áreas, as abas permitidas e as dez ações', () => {
    expect(emUso(DONO).map((m) => m.nome)).toEqual(AREAS);
    expect(abasPorArea(DONO)).toEqual({
      'Cardápio': ['Fichas técnicas', 'Precificação'],
      'Compras e Fornecedores': ['Compras', 'Notas recebidas', 'Orçamento', 'Fornecedores', 'Histórico do insumo', 'Compras do período', 'Comparar fornecedores', 'Comparar períodos'],
      'Estoque e Movimentações': ['Visão geral', 'Contagens', 'Requisições', 'Divergências', 'Insumos', 'Consumo e conciliação'],
      Produção: ['Lista do dia', 'Tarefas', 'Lotes', 'Histórico', 'Indicadores'],
      Etiquetas: ['Imprimir', 'Abrir embalagem', 'Histórico', 'Impressora'],
      'Faturamento e DRE': ['Faturamento', 'Despesas', 'DRE', 'CMV por categoria', 'Períodos', 'Plano e metas', 'Metas por categoria'],
      Integração: ['Integrações'],
      'Rede e Equipe': ['Lojas e marcas', 'Equipe', 'Histórico', 'Seu acesso'],
    });
    expect(acoesPorArea(DONO)).toEqual({
      'Cardápio': ['Nova ficha', 'Importar planilha'],
      'Compras e Fornecedores': ['Lançar nota', 'Importar XML', 'Novo fornecedor'],
      'Estoque e Movimentações': ['Novo insumo'],
      Produção: ['Nova produção'],
      Etiquetas: [],
      'Faturamento e DRE': ['Lançar o dia', 'Importar faturamento', 'Lançar despesa'],
      Integração: [],
      'Rede e Equipe': [],
    });
    expect(modulosDoParceiro(DONO, '/erp', NENHUM_MODULO_LIBERADO).filter((m) => !m.href).map((m) => m.nome)).toEqual([]);
    // O nível 1 vê as mesmas áreas e, depois delas, o catálogo inteiro.
    expect(modulosDoParceiro(ALCANCE_FLOWFOODS, '/erp', NENHUM_MODULO_LIBERADO).map((m) => m.nome)).toEqual([...AREAS, ...FUTUROS]);
  });

  it('Gerente (rede): Precificação visível (ver preços), sem Equipe; ações de cadastro e de compra', () => {
    expect(abasPorArea(GERENTE)).toEqual({
      'Cardápio': ['Fichas técnicas', 'Precificação'],
      'Compras e Fornecedores': ['Compras', 'Notas recebidas', 'Orçamento', 'Fornecedores', 'Histórico do insumo', 'Compras do período', 'Comparar fornecedores', 'Comparar períodos'],
      'Estoque e Movimentações': ['Visão geral', 'Contagens', 'Requisições', 'Divergências', 'Insumos', 'Consumo e conciliação'],
      Produção: ['Lista do dia', 'Tarefas', 'Lotes', 'Histórico', 'Indicadores'],
      Etiquetas: ['Imprimir', 'Abrir embalagem', 'Histórico', 'Impressora'],
      // 2.2a: o gerente vê e lança despesa, vê o DRE e o período; plano de contas e período são do dono (rede inteira).
      'Faturamento e DRE': ['Faturamento', 'Despesas', 'DRE', 'CMV por categoria', 'Períodos'],
      'Rede e Equipe': ['Lojas e marcas', 'Histórico', 'Seu acesso'],
    });
    expect(emUso(GERENTE).flatMap((m) => m.acoes.map((a) => a.rotulo))).toEqual(ACOES);
    expect(modulosDoParceiro(GERENTE, '/erp', NENHUM_MODULO_LIBERADO).filter((m) => !m.href)).toHaveLength(0);
  });

  it('Gerente de loja (N3): igual ao gerente, sem Histórico (exige a rede inteira)', () => {
    const r = abasPorArea(GERENTE_N3);
    expect(r['Rede e Equipe']).toEqual(['Lojas e marcas', 'Seu acesso']);
    expect(r['Estoque e Movimentações']).toEqual(['Visão geral', 'Contagens', 'Requisições', 'Divergências', 'Insumos', 'Consumo e conciliação']);
  });

  it('Operador: sem a área Compras, sem Precificação, sem Divergências, e a única ação dele é planejar a produção', () => {
    expect(emUso(OPERADOR).map((m) => m.nome)).toEqual(['Cardápio', 'Estoque e Movimentações', 'Produção', 'Etiquetas', 'Rede e Equipe']);
    expect(abasPorArea(OPERADOR)).toEqual({
      'Cardápio': ['Fichas técnicas'],
      'Estoque e Movimentações': ['Visão geral', 'Contagens', 'Requisições', 'Insumos', 'Consumo e conciliação'],
      // 3.3: a cozinha pega as tarefas e lê o histórico; os indicadores por pessoa são da gerência.
      Produção: ['Lista do dia', 'Tarefas', 'Lotes', 'Histórico'],
      // 3.4: a cozinha imprime a etiqueta e registra a embalagem aberta (etiquetas.imprimir, por loja).
      Etiquetas: ['Imprimir', 'Abrir embalagem', 'Histórico', 'Impressora'],
      'Rede e Equipe': ['Lojas e marcas', 'Seu acesso'],
    });
    expect(acoesDaNavegacao(navegacaoDoParceiro(OPERADOR, NENHUM_MODULO_LIBERADO)).map((a) => a.rotulo)).toEqual(['Nova produção']);
    // 3.3: a cozinha entra na Produção pelas Tarefas; a gerência continua entrando pela Lista do dia (decisão 225).
    expect(modulosDoParceiro(OPERADOR, '/erp', NENHUM_MODULO_LIBERADO).find((m) => m.chave === 'producao')!.href).toBe('/erp/producao/tarefas');
    expect(modulosDoParceiro(GERENTE, '/erp', NENHUM_MODULO_LIBERADO).find((m) => m.chave === 'producao')!.href).toBe('/erp/producao/lista');
    // Um chefe (operador + "definir a lista do dia") entra pela lista, como a gerência.
    expect(modulosDoParceiro(proprio(['producao.ver', 'producao.registrar', 'producao.planejar']), '/erp', NENHUM_MODULO_LIBERADO).find((m) => m.chave === 'producao')!.href).toBe('/erp/producao/lista');
    expect(modulosDoParceiro(OPERADOR, '/erp', NENHUM_MODULO_LIBERADO).filter((m) => !m.href).map((m) => m.nome)).toEqual([]);
  });

  it('Rede e Equipe sempre aparece (Seu acesso é livre), mesmo num perfil sem nada', () => {
    const vazio = proprio([]);
    expect(emUso(vazio).map((m) => m.nome)).toEqual(['Rede e Equipe']);
    expect(abasPorArea(vazio)).toEqual({ 'Rede e Equipe': ['Seu acesso'] });
  });

  it('perfil sem nenhuma aba de uma área: a área some do hub, do seletor, do menu e do ⌘K, e a ação some com ela', () => {
    // "Lançar nota" e "cadastrar fornecedor" sem "ver compras": nenhuma aba de Compras e Fornecedores é permitida.
    const a = proprio(['compras.lancar', 'fornecedores.editar', 'lojas.ver']);
    const nav = navegacaoDoParceiro(a, NENHUM_MODULO_LIBERADO);
    expect(nav.modulos.map((m) => m.nome)).not.toContain('Compras e Fornecedores');
    // Área em uso fora do acesso NÃO vira "Em breve": some.
    expect(nav.modulos.filter((m) => !m.href)).toEqual([]);
    expect(telasDaNavegacao(nav).map((t) => t.href)).not.toContain('/erp/compras');
    expect(acoesDaNavegacao(nav).map((x) => x.rotulo)).toEqual([]);
    expect(nav.modulos.flatMap((m) => m.grupos.map((g) => g.rotulo))).not.toContain('Compras');
    // Idem para "Novo insumo" sem "ver insumos" nem "ver fichas".
    const b = navegacaoDoParceiro(proprio(['insumos.editar', 'lojas.ver']), NENHUM_MODULO_LIBERADO);
    expect(b.modulos.map((m) => m.nome)).toEqual(['Rede e Equipe']);
    expect(acoesDaNavegacao(b)).toEqual([]);
  });

  it('"Lançar o dia" e "Importar faturamento" só com ver E lançar: lançar sozinho não abre a área nem a ação', () => {
    const lancaSo = navegacaoDoParceiro(proprio(['faturamento.lancar', 'lojas.ver']), NENHUM_MODULO_LIBERADO);
    expect(lancaSo.modulos.map((m) => m.nome)).not.toContain('Faturamento e DRE');
    expect(acoesDaNavegacao(lancaSo).map((x) => x.rotulo)).toEqual([]);
    const ve = navegacaoDoParceiro(proprio(['faturamento.ver']), NENHUM_MODULO_LIBERADO);
    expect(telasDaNavegacao(ve).map((t) => t.href)).toContain('/erp/faturamento');
    expect(acoesDaNavegacao(ve).map((x) => x.rotulo)).toEqual([]);
    const ambos = navegacaoDoParceiro(proprio(['faturamento.ver', 'faturamento.lancar']), NENHUM_MODULO_LIBERADO);
    expect(acoesDaNavegacao(ambos).map((x) => x.rotulo)).toEqual(['Lançar o dia', 'Importar faturamento']);
  });

  it('ação só com a área visível E a permissão dela: ver sem editar não traz ação', () => {
    const verSo = navegacaoDoParceiro(proprio(['insumos.ver', 'fichas.ver']), NENHUM_MODULO_LIBERADO);
    expect(acoesDaNavegacao(verSo)).toEqual([]);
    const lanca = navegacaoDoParceiro(proprio(['compras.ver', 'compras.lancar']), NENHUM_MODULO_LIBERADO);
    expect(acoesDaNavegacao(lanca).map((x) => x.rotulo)).toEqual(['Lançar nota', 'Importar XML']);
  });

  it('⌘K: o Dono acha "Novo fornecedor", "Lançar nota" e "Lançar o dia"; o Operador só acha "Nova produção"; cada ação diz a área', () => {
    const dono = acoesDaNavegacao(navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO));
    expect(dono.map((x) => x.rotulo)).toEqual(ACOES);
    expect(dono.find((x) => x.rotulo === 'Lançar nota')).toMatchObject({ href: '/erp/compras/nova', modulo: 'Compras e Fornecedores' });
    expect(dono.find((x) => x.rotulo === 'Novo fornecedor')?.href).toBe('/erp/compras/fornecedores/novo');
    expect(dono.find((x) => x.rotulo === 'Lançar o dia')).toMatchObject({ href: '/erp/faturamento/lancar', modulo: 'Faturamento e DRE' });
    const operador = acoesDaNavegacao(navegacaoDoParceiro(OPERADOR, NENHUM_MODULO_LIBERADO)).map((x) => x.rotulo);
    for (const r of ACOES_SEM_O_OPERADOR) expect(operador).not.toContain(r);
    expect(dono.find((x) => x.rotulo === 'Nova produção')).toMatchObject({ href: '/erp/producao/nova', modulo: 'Produção' });
    // O detalhe de uma aba é "Área · subtítulo".
    const t = telasDaNavegacao(navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO)).find((x) => x.href === '/erp/estoque/contagens')!;
    expect(t.modulo).toBe('Estoque e Movimentações');
  });

  it('nenhum texto do menu, do hub e do ⌘K carrega dinheiro, custo ou margem', () => {
    const nav = navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO);
    const textos = [
      ...nav.modulos.flatMap((m) => [m.nome, m.subtitulo, ...m.grupos.flatMap((g) => g.itens.flatMap((i) => [i.rotulo, i.subtitulo])), ...m.acoes.flatMap((a) => [a.rotulo, a.subtitulo])]),
    ];
    for (const t of textos) expect(t, t).not.toMatch(/R\$|%|margem de \d|\d/);
  });

  it('Rede ↔ loja nunca muda quais áreas e abas aparecem (só o que as telas leem)', () => {
    // A navegação nasce SÓ do alcance e da base: `modulosDoParceiro(alcance, base)` não recebe a visão.
    // (alcance, base, liberados, naoLiberados): a visão não entra. O 4º (B0.1) só marca, no nível 1, abas que já estão lá.
    expect(modulosDoParceiro.length).toBe(4);
    expect(String(modulosDoParceiro)).not.toMatch(/visao|Visao/);
    expect(modulosDoParceiro(GERENTE_N3, '/erp', NENHUM_MODULO_LIBERADO).map((m) => m.nome)).toEqual(AREAS.filter(nome => nome !== 'Integração'));
  });
});

// ---------------------------------------------------------------- hub
const html = (a: Alcance, base?: string) =>
  renderToStaticMarkup(
    createElement(HubDoParceiro, { titulo: 'Áreas da Rede', subtitulo: 'Casa', modulos: modulosDoParceiro(a, base ?? '/erp', NENHUM_MODULO_LIBERADO), semAcesso: false }),
  );
const secao = (h: string, rotulo: string) => {
  const m = new RegExp(`<section aria-label="${rotulo}">([\\s\\S]*?)</section>`).exec(h);
  return m ? m[1] : '';
};
// Cada card é um <li class="min-w-0"> da grade (as abas dentro do card também são <li>, com outra classe).
const cartoes = (s: string) => s.split('<li class="min-w-0">').slice(1);
const nomeDoCartao = (c: string) => /ff-cartao-titulo[^"]*"[^>]*>([^<]+)</.exec(c)![1];
const abasDoCartao = (c: string) =>
  [...(/<ul aria-label="Abas de [^"]*"[^>]*>([\s\S]*?)<\/ul>/.exec(c)?.[1] ?? '').matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => ({ rotulo: m[2], href: m[1] }));
const texto = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('UX.9 · hub: um card por área, nunca uma ação', () => {
  it('Dono vê oito cards em uso e o catálogo "Em breve" fica reservado ao nível 1', () => {
    const h = html(DONO);
    const uso = cartoes(secao(h, 'Em uso'));
    expect(uso).toHaveLength(8);
    uso.forEach((c, n) => {
      expect(texto(c)).toContain(AREAS[n]);
      expect(c).toMatch(/<a [^>]*href="\/erp\//);
    });
    expect(h).not.toContain('Chegam nas próximas fases');
    expect(h).not.toContain('aria-label="Em breve"');
    expect(h).not.toContain('Em breve');
    for (const nome of FUTUROS) expect(texto(h), nome).not.toContain(nome);
  });

  it('nível 1 no parceiro: "Em breve" vem depois de "Em uso", sem link, botão nem promessa', () => {
    const h = html(ALCANCE_FLOWFOODS, '/rodolfo/erp/valentins');
    const uso = cartoes(secao(h, 'Em uso'));
    expect(uso).toHaveLength(8);
    // O rótulo antigo prometia fase; a seção agora só diz "Em breve".
    expect(h).not.toContain('Chegam nas próximas fases');
    expect(h.indexOf('<section aria-label="Em uso">')).toBeLessThan(h.indexOf('<section aria-label="Em breve">'));
    const emBreve = secao(h, 'Em breve');
    const futuros = cartoes(emBreve);
    expect(futuros).toHaveLength(FUTUROS.length);
    futuros.forEach((c, n) => {
      expect(texto(c)).toContain(FUTUROS[n]);
      // Nenhum controle: nem link, nem botão, nem formulário, nem algo que receba foco.
      expect(c).not.toMatch(/href=|<a[ >]|<button|<form|<input|tabindex|onclick/i);
      expect(c).toContain('aria-disabled="true"');
      expect(texto(c)).toContain('Em breve');
      expect(texto(c)).not.toMatch(/\d|R\$|%|fase/i);
      // Nome e finalidade inteiros em qualquer largura: sem reticências nem corte de linhas.
      expect(c).not.toMatch(/truncate|line-clamp/);
    });
    // O cadeado previsto acompanha o selo só em CRM Time e CRM Clube, com texto para leitor de tela.
    expect(futuros.map((c) => c.includes('Com cadeado.'))).toEqual(FUTUROS.map((nome) => nome === 'CRM Time' || nome === 'CRM Clube'));
    // A seção diz que não é falta de acesso nem de liberação (três situações, três textos).
    expect(texto(emBreve)).toContain('Não é falta de acesso nem de liberação.');
    // Nenhum futuro aparece entre as áreas em uso.
    for (const nome of FUTUROS) expect(texto(secao(h, 'Em uso'))).not.toContain(nome);
  });

  it('o card é a entrada da área: leva à primeira aba permitida', () => {
    const uso = cartoes(secao(html(DONO), 'Em uso')).map((c) => /href="([^"]+)"/.exec(c)![1]);
    expect(uso).toEqual(['/erp/fichas', '/erp/compras', '/erp/estoque', '/erp/producao/lista', '/erp/etiquetas', '/erp/faturamento', '/erp/integracoes', '/erp/lojas']);
    // Decisão 539: quem vê o Estoque continua entrando pela Visão geral; quem só vê insumos entra no Estoque pelos Insumos.
    const soInsumos = cartoes(secao(html(proprio(['insumos.ver'])), 'Em uso')).map((c) => /href="([^"]+)"/.exec(c)![1]);
    expect(soInsumos[0]).toBe('/erp/insumos');
    expect(texto(cartoes(secao(html(proprio(['insumos.ver'])), 'Em uso'))[0])).toContain('Estoque e Movimentações');
  });

  it('decisão 539: a entrada do Estoque não muda para nenhum perfil que já o via; os Insumos só são entrada de quem não via nada dele', () => {
    const entrada = (p: string[]) => modulosDoParceiro(proprio(p), '/erp', NENHUM_MODULO_LIBERADO).find((m) => m.chave === 'estoque')?.href;
    expect(entrada(['insumos.ver', 'estoque.ver'])).toBe('/erp/estoque');
    expect(entrada(['insumos.ver', 'requisicao.pedir'])).toBe('/erp/estoque/requisicoes');
    expect(entrada(['insumos.ver', 'requisicao.atender'])).toBe('/erp/estoque/requisicoes');
    expect(entrada(['insumos.ver', 'estoque.ajustar'])).toBe('/erp/estoque/divergencias');
    expect(entrada(['insumos.ver'])).toBe('/erp/insumos');
    for (const a of [DONO, GERENTE, GERENTE_N3, OPERADOR]) {
      expect(modulosDoParceiro(a, '/erp', NENHUM_MODULO_LIBERADO).find((m) => m.chave === 'estoque')!.href).toBe('/erp/estoque');
    }
  });

  it('o hub do nível 1 inclui Integração e Consultoria antes de Rede e Equipe', () => {
    const base = '/rodolfo/erp/valentins';
    const areas = modulosDoParceiro(ALCANCE_FLOWFOODS, base, TODOS_OS_MODULOS_COM_LIBERACAO).filter((m) => m.href);
    expect(areas.map((m) => m.nome)).toEqual([...AREAS.slice(0, -1), 'Consultoria de Delivery', 'Pedidos na Cozinha (KDS)', 'Rede e Equipe']);
    // No nível 1, a área leva à rota do espelho, que redireciona para a Central de Integrações do parceiro.
    expect(areas.find((m) => m.chave === 'integracao')!.href).toBe(`${base}/integracoes`);
  });

  it('nenhum card, em nenhum papel, tem rótulo de ação ou de aba solta como NOME', () => {
    const proibidos = [...ACOES, 'Fornecedores', 'Contagens', 'Requisições'];
    for (const a of [DONO, GERENTE, GERENTE_N3, OPERADOR]) {
      for (const c of cartoes(secao(html(a), 'Em uso'))) {
        // O nome do card (o título, link principal) nunca é uma ação nem uma aba: é uma das áreas.
        const nome = nomeDoCartao(c);
        expect(AREAS, nome).toContain(nome);
        expect(proibidos, nome).not.toContain(nome);
      }
    }
  });

  it('o card mostra nome, descrição e as abas permitidas, cada uma um link próprio; sem número, R$ nem %', () => {
    const uso = cartoes(secao(html(OPERADOR), 'Em uso'));
    expect(uso).toHaveLength(5);
    const t = uso.map(texto);
    expect(t[0]).toContain('Cardápio');
    expect(t[0]).toContain('Receita, custo por porção e preço de venda');
    expect(abasDoCartao(uso[0]).map((a) => a.rotulo)).toEqual(['Fichas técnicas']);
    expect(abasDoCartao(uso[1]).map((a) => a.rotulo)).toEqual(['Visão geral', 'Contagens', 'Requisições', 'Insumos', 'Consumo e conciliação']);
    expect(t[0]).not.toContain('Precificação');
    expect(t[1]).not.toContain('Divergências');
    for (const x of cartoes(secao(html(DONO), 'Em uso')).map(texto)) expect(x).not.toMatch(/R\$|%|\d/);
  });

  it('as abas do card levam direto à aba (Contagens → /estoque/contagens) e o título leva à primeira; nunca link dentro de link', () => {
    const uso = cartoes(secao(html(DONO), 'Em uso'));
    const estoque = uso[2];
    expect(abasDoCartao(estoque)).toEqual([
      { rotulo: 'Visão geral', href: '/erp/estoque' },
      { rotulo: 'Contagens', href: '/erp/estoque/contagens' },
      { rotulo: 'Requisições', href: '/erp/estoque/requisicoes' },
      { rotulo: 'Divergências', href: '/erp/estoque/divergencias' },
      { rotulo: 'Insumos', href: '/erp/insumos' },
      { rotulo: 'Consumo e conciliação', href: '/erp/estoque/relatorios/consumo' },
    ]);
    expect(/href="([^"]+)"/.exec(estoque)![1]).toBe('/erp/estoque');
    for (const c of uso) {
      // Abre e fecha de um em um: o título fecha antes de a primeira aba abrir.
      expect(c.indexOf('</a>')).toBeLessThan(c.indexOf('<a ', c.indexOf('<a ') + 1));
      let fundo = 0;
      for (const m of c.matchAll(/<(\/?)a[ >]/g)) {
        fundo += m[1] ? -1 : 1;
        expect(fundo).toBeLessThanOrEqual(1);
      }
      expect(c).toContain('aria-label="Abas de ');
    }
  });

  it('o resumo do seletor de área é curto (não corta no menu de 232 px) e existe em toda área', () => {
    for (const m of modulosDoParceiro(DONO, '/erp', NENHUM_MODULO_LIBERADO).filter((x) => x.href)) {
      expect(m.resumo, m.nome).toBeTruthy();
      expect(m.resumo!.length, m.resumo).toBeLessThanOrEqual(20);
    }
    for (const m of navegacaoDoNivel1().modulos) expect(m.resumo!.length, m.nome).toBeLessThanOrEqual(20);
  });

  it('Operador não vê a área Compras no hub; perfil sem aba de uma área não a vê', () => {
    expect(texto(secao(html(OPERADOR), 'Em uso'))).not.toContain('Compras e Fornecedores');
    expect(texto(secao(html(proprio(['lojas.ver'])), 'Em uso'))).not.toContain('Cardápio');
    // Perfil mínimo: nenhuma seção de futuros, e área que a pessoa não pode ver não aparece disfarçada de "Em breve".
    expect(secao(html(proprio(['lojas.ver'])), 'Em breve')).toBe('');
    expect(secao(html(OPERADOR), 'Em breve')).toBe('');
    expect(texto(html(proprio(['lojas.ver'])))).not.toMatch(/Em breve|Compras e Fornecedores|Cardápio|Faturamento e DRE|Integração/);
  });

  it('nível 1 vê oito cards sob a base do parceiro com Cadastro em Rede e Equipe', () => {
    const h = html(ALCANCE_FLOWFOODS, '/rodolfo/erp/valentins');
    const uso = cartoes(secao(h, 'Em uso'));
    expect(uso).toHaveLength(8);
    expect(uso.map((c) => /href="([^"]+)"/.exec(c)![1])).toEqual([
      '/rodolfo/erp/valentins/fichas',
      '/rodolfo/erp/valentins/compras',
      '/rodolfo/erp/valentins/estoque',
      '/rodolfo/erp/valentins/producao/lista',
      '/rodolfo/erp/valentins/etiquetas',
      '/rodolfo/erp/valentins/faturamento',
      '/rodolfo/erp/valentins/integracoes',
      '/rodolfo/erp/valentins/lojas',
    ]);
    expect(texto(uso[7])).toContain('Cadastro do parceiro');
    expect(texto(uso[7])).not.toContain('Seu acesso');
  });
});

// ---------------------------------------------------------------- itemAtivo em rota profunda
const LOJA = 'cl0ja';
const ROTAS_ATIVAS: [string, string][] = [
  ['/insumos', 'Insumos'],
  ['/insumos/novo', 'Insumos'],
  ['/insumos/i1', 'Insumos'],
  ['/insumos/i1/editar', 'Insumos'],
  ['/insumos/i1/embalagens/nova', 'Insumos'],
  ['/insumos/i1/embalagens/v1', 'Insumos'],
  ['/fichas', 'Fichas técnicas'],
  ['/fichas/nova', 'Fichas técnicas'],
  ['/fichas/importar', 'Fichas técnicas'],
  ['/fichas/f1', 'Fichas técnicas'],
  ['/fichas/f1/editar', 'Fichas técnicas'],
  ['/fichas/f1/canais', 'Fichas técnicas'],
  ['/fichas/canais', 'Precificação'],
  ['/compras', 'Compras'],
  ['/compras/nova', 'Compras'],
  ['/compras/n1', 'Compras'],
  ['/compras/n1/editar', 'Compras'],
  ['/compras/fornecedores', 'Fornecedores'],
  ['/compras/fornecedores/novo', 'Fornecedores'],
  ['/compras/fornecedores/f1', 'Fornecedores'],
  ['/compras/fornecedores/f1/editar', 'Fornecedores'],
  ['/estoque', 'Visão geral'],
  [`/estoque/${LOJA}`, 'Visão geral'],
  [`/estoque/${LOJA}/abertura`, 'Visão geral'],
  [`/estoque/${LOJA}/abertura/conferir`, 'Visão geral'],
  ['/estoque/contagens', 'Contagens'],
  [`/estoque/${LOJA}/periodo`, 'Contagens'],
  [`/estoque/${LOJA}/contagens/nova`, 'Contagens'],
  [`/estoque/${LOJA}/contagens/c1`, 'Contagens'],
  [`/estoque/${LOJA}/contagens/c1/conferir`, 'Contagens'],
  ['/estoque/requisicoes', 'Requisições'],
  [`/estoque/${LOJA}/requisicoes`, 'Requisições'],
  [`/estoque/${LOJA}/requisicoes/nova`, 'Requisições'],
  [`/estoque/${LOJA}/requisicoes/r1`, 'Requisições'],
  [`/estoque/${LOJA}/requisicoes/r1/atender`, 'Requisições'],
  ['/estoque/divergencias', 'Divergências'],
  [`/estoque/${LOJA}/divergencias`, 'Divergências'],
  ['/lojas', 'Lojas e marcas'],
  ['/equipe', 'Equipe'],
  ['/historico', 'Histórico'],
  ['/faturamento', 'Faturamento'],
  ['/faturamento/lancar', 'Faturamento'],
  ['/faturamento/importar', 'Faturamento'],
  [`/faturamento/${LOJA}/2026-10-14`, 'Faturamento'],
  // 2.2a: a área ganhou Despesas, DRE, Períodos e Plano de contas (2.2b: Plano e metas); rota funda acende a aba mais específica.
  ['/dre', 'DRE'],
  ['/dre/despesas', 'Despesas'],
  ['/dre/despesas/nova', 'Despesas'],
  ['/dre/despesas/d1', 'Despesas'],
  ['/dre/despesas/d1/editar', 'Despesas'],
  ['/dre/periodos', 'Períodos'],
  ['/dre/plano', 'Plano e metas'],
  // I.2a: o CMV por categoria e as metas por categoria têm aba própria.
  ['/dre/cmv-categorias', 'CMV por categoria'],
  ['/dre/metas-categorias', 'Metas por categoria'],
  // 2.2b: o período e o fechamento dele acendem a aba Períodos.
  ['/dre/periodos/2026-10-01', 'Períodos'],
  // 3.1: a produção — o quadro da loja, o planejamento, o lote e a conclusão acendem a aba Lotes (a trilha não repete "Produção › Produção").
  ['/producao', 'Lotes'],
  ['/producao/nova', 'Lotes'],
  [`/producao/${LOJA}`, 'Lotes'],
  [`/producao/${LOJA}/nova`, 'Lotes'],
  [`/producao/${LOJA}/o1`, 'Lotes'],
  [`/producao/${LOJA}/o1/concluir`, 'Lotes'],
  // 3.2: a lista do dia (a entrada e a de uma loja) acende a aba dela, não a de Lotes.
  ['/producao/lista', 'Lista do dia'],
  [`/producao/lista/${LOJA}`, 'Lista do dia'],
  // 3.3: as tarefas da cozinha, o histórico e os indicadores da produção acendem as abas deles (não a de Lotes).
  ['/producao/tarefas', 'Tarefas'],
  [`/producao/tarefas/${LOJA}`, 'Tarefas'],
  // Polimento da 3.3: quem chega ao Concluir pelas Tarefas continua na aba Tarefas.
  [`/producao/tarefas/${LOJA}/o1/concluir`, 'Tarefas'],
  ['/producao/historico', 'Histórico'],
  [`/producao/historico/${LOJA}`, 'Histórico'],
  ['/producao/indicadores', 'Indicadores'],
  [`/producao/indicadores/${LOJA}`, 'Indicadores'],
  // 3.4: Etiquetas. A loja, o lote, a emissão e o papel acendem Imprimir; a abertura acende Abrir embalagem.
  ['/etiquetas', 'Imprimir'],
  [`/etiquetas/${LOJA}`, 'Imprimir'],
  [`/etiquetas/${LOJA}/lote/o1`, 'Imprimir'],
  [`/etiquetas/${LOJA}/e1`, 'Imprimir'],
  [`/etiquetas/${LOJA}/e1/papel`, 'Imprimir'],
  ['/etiquetas/abrir', 'Abrir embalagem'],
  [`/etiquetas/${LOJA}/abrir`, 'Abrir embalagem'],
  [`/etiquetas/${LOJA}/aberta/a1`, 'Abrir embalagem'],
  ['/etiquetas/historico', 'Histórico'],
  [`/etiquetas/historico/${LOJA}`, 'Histórico'],
  ['/etiquetas/impressora', 'Impressora'],
  // O lote do fornecedor mora na nota (Compras).
  ['/compras/n1/lotes', 'Compras'],
];

describe('UX.9 · itemAtivo acende a aba certa em cada rota profunda', () => {
  const nav = navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO);
  it.each(ROTAS_ATIVAS)('/erp%s → %s', (rota, aba) => {
    expect(itemAtivo(nav, `/erp${rota}`)?.item.rotulo).toBe(aba);
  });

  it('o mesmo vale sob /rodolfo/erp/<slug> (nível 1, B0.1): a mesma aba, na mesma área do /erp', () => {
    const n1 = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/insumos', [{ slug: 'v', nome: 'V' }]);
    for (const [rota, aba] of ROTAS_ATIVAS) {
      const a = itemAtivo(n1, `/rodolfo/erp/v${rota}`);
      expect(a?.item.rotulo, rota).toBe(aba);
      expect(a?.modulo.chave, rota).toBe(itemAtivo(nav, `/erp${rota}`)?.modulo.chave);
    }
    expect(itemAtivo(n1, '/rodolfo/erp/v/cadastro')?.item.rotulo).toBe('Cadastro do parceiro');
    // O hub é o Início da operação, como o /erp: não acende aba.
    expect(itemAtivo(n1, '/rodolfo/erp/v')).toBeNull();
    expect(n1.inicio).toMatchObject({ href: '/rodolfo/erp/v', titulo: 'Áreas da Rede' });
    // A demonstração da Voz do cliente (só do nível 1, do CRM Clube "Em breve") mora no Início, como diz a ajuda dela: não
    // acende aba, como o hub.
    expect(itemAtivo(n1, '/rodolfo/erp/v/crm-clube/voz-do-cliente')).toBeNull();
  });

  it('o hub e a página de "Seu acesso": hub não acende aba; Seu acesso acende a dele', () => {
    expect(itemAtivo(nav, '/erp')).toBeNull();
    expect(itemAtivo(nav, '/erp/acesso')?.item.rotulo).toBe('Seu acesso');
    expect(itemAtivo(nav, '/erp/perfil')?.item.rotulo).toBe('Seu acesso');
  });

  it('TODA página do /erp e do espelho do nível 1 acende uma aba (nenhuma rota fica sem lugar no menu)', () => {
    const paginas = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? paginas(p) : n === 'page.tsx' ? [p] : [];
      });
    const rota = (arquivo: string, raiz: string) =>
      '/' + arquivo.slice(raiz.length + 1).split('/').slice(0, -1).map((s) => (s.startsWith('[') ? 'x' : s)).join('/');
    const nivel1 = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/insumos', [{ slug: 'v', nome: 'V' }]);
    const parceiro = join('src', 'app', 'erp');
    // Com os módulos de liberação liberados (INT-1.8: Integrações só aparece com o módulo liberado para o parceiro).
    const navComTudo = navegacaoDoParceiro(DONO, new Set(MODULOS_COM_LIBERACAO));
    for (const f of paginas(parceiro)) {
      const r = `/erp${rota(f, parceiro) === '/' ? '' : rota(f, parceiro)}`;
      if (r === '/erp') continue; // o hub
      expect(itemAtivo(navComTudo, r), r).not.toBeNull();
    }
    const espelho = join('src', 'app', 'rodolfo', '(painel)', 'erp', '[slug]');
    // `@janela` é o espaço da janela de módulo (rotas interceptadas): não é endereço; o endereço dela é a tela de baixo.
    for (const f of paginas(espelho).filter((f) => !f.includes(`${join('[slug]', '@janela')}`))) {
      const r = rota(f, espelho);
      // O hub do parceiro e a demonstração da Voz do cliente, que mora nele (área "Início" na ajuda, só do nível 1). Antes da
      // B0.1, o item do hub no menu do Barney a cobria pelo prefixo; no menu do ERP, o Início não é aba.
      if (r === '/' || r === '/crm-clube/voz-do-cliente') continue;
      expect(itemAtivo(nivel1, `/rodolfo/erp/v${r}`), r).not.toBeNull();
    }
  });
});

// ---------------------------------------------------------------- URLs: nenhuma antiga some; a nova existe nos dois níveis
describe('UX.9 · URLs antigas continuam, e a única rota nova existe no /erp e no espelho do nível 1', () => {
  const ANTIGAS = [
    '/insumos', '/insumos/novo', '/fichas', '/fichas/nova', '/fichas/importar', '/fichas/canais',
    '/compras', '/compras/nova', '/compras/fornecedores', '/compras/fornecedores/novo',
    '/estoque', '/estoque/requisicoes', '/estoque/divergencias',
    '/lojas', '/equipe', '/historico',
  ];
  const profundas = [
    '/insumos/[id]', '/insumos/[id]/editar', '/fichas/[id]', '/fichas/[id]/canais', '/compras/[id]', '/compras/[id]/editar',
    '/compras/fornecedores/[id]', '/estoque/[lojaId]', '/estoque/[lojaId]/periodo', '/estoque/[lojaId]/abertura',
    '/estoque/[lojaId]/contagens/nova', '/estoque/[lojaId]/requisicoes', '/estoque/[lojaId]/divergencias',
  ];
  const parceiro = (r: string) => join('src', 'app', 'erp', ...r.split('/').filter(Boolean), 'page.tsx');
  const espelho = (r: string) => join('src', 'app', 'rodolfo', '(painel)', 'erp', '[slug]', ...r.split('/').filter(Boolean), 'page.tsx');

  it.each([...ANTIGAS, ...profundas, '/estoque/contagens', '/estoque/relatorios/consumo', '/compras/orcamento', '/compras/recebidas', '/compras/recebidas/importar', '/compras/relatorios/insumo', '/compras/relatorios/periodo', '/compras/relatorios/comparar-fornecedores', '/compras/relatorios/comparar-periodos', '/insumos/categorias', '/insumos/classificar',
    // 3.4: Etiquetas e o lote do fornecedor na nota.
    '/etiquetas', '/etiquetas/abrir', '/etiquetas/historico', '/etiquetas/impressora', '/etiquetas/[lojaId]', '/etiquetas/[lojaId]/lote/[ordemId]',
    '/etiquetas/[lojaId]/abrir', '/etiquetas/[lojaId]/aberta/[aberturaId]', '/etiquetas/[lojaId]/[etiquetaId]', '/etiquetas/[lojaId]/[etiquetaId]/papel',
    '/etiquetas/historico/[lojaId]', '/compras/[id]/lotes',
    // INT-1.8: Integrações (no nível 1, leva à Central do parceiro).
    '/integracoes'])('%s existe no /erp e no nível 1', (r) => {
    expect(existsSync(parceiro(r)), `/erp${r}`).toBe(true);
    expect(existsSync(espelho(r)), `/rodolfo/erp/<slug>${r}`).toBe(true);
  });

  it('/estoque/contagens exige "ver o estoque" no servidor, nos dois níveis (e o nível 1 pela mesma porta do parceiro)', () => {
    const a = readFileSync(parceiro('/estoque/contagens'), 'utf8');
    expect(a).toMatch(/exigirPermissaoNaPagina\(ctx, 'estoque\.ver'\)/);
    const b = readFileSync(espelho('/estoque/contagens'), 'utf8');
    expect(b).toMatch(/exigirParceiro\(params\.slug\)/);
    expect(b).toMatch(/exigirPermissao\(ctx, 'estoque\.ver'\)/);
  });

  it('não há rota de "visão geral de área" (/erp/cadastros, /erp/rede...): a entrada da área é a primeira aba', () => {
    for (const nome of ['cadastros', 'cardapio', 'areas', 'rede', 'movimentacoes', 'fornecedores']) {
      expect(existsSync(join('src', 'app', 'erp', nome)), nome).toBe(false);
    }
  });

  it('as abas e ações do Dono usam as rotas previstas no catálogo, incluindo a Central informativa', () => {
    const todas = [...emUso(DONO)].flatMap((m) => [...m.grupos.flatMap((g) => g.itens), ...m.acoes]).map((i) => i.href.replace('/erp', ''));
    const novas = todas.filter((r) => !ANTIGAS.includes(r) && r !== '/acesso');
    // 2.5: o orçamento de compra é aba da área Compras.
    // F4: Categorias e Classificar saíram do menu (painel ao lado da lista); as páginas continuam (teste acima).
    expect(novas).toEqual(['/compras/recebidas', '/compras/orcamento', '/compras/relatorios/insumo', '/compras/relatorios/periodo', '/compras/relatorios/comparar-fornecedores', '/compras/relatorios/comparar-periodos', '/compras/recebidas/importar', '/estoque/contagens', '/estoque/relatorios/consumo', '/producao/lista', '/producao/tarefas', '/producao', '/producao/historico', '/producao/indicadores', '/producao/nova', '/etiquetas', '/etiquetas/abrir', '/etiquetas/historico', '/etiquetas/impressora', '/faturamento', '/dre/despesas', '/dre', '/dre/cmv-categorias', '/dre/periodos', '/dre/plano', '/dre/metas-categorias', '/faturamento/lancar', '/faturamento/importar', '/dre/despesas/nova', '/integracoes']);
  });
});

// ---------------------------------------------------------------- abas e trilha
describe('UX.9 · abas (nav com nome acessível, aria-current) e trilha', () => {
  const nav = navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO);
  const marcado = (rota: string) => {
    const ativo = itemAtivo(nav, rota);
    const r = abasDaArea(nav, ativo)!;
    return renderToStaticMarkup(
      createElement(Abas, { rotulo: `Seções de ${r.area}`, abas: r.abas.map((a) => ({ href: a.href, rotulo: a.rotulo, ativa: a.href === ativo!.item.href })) }),
    );
  };

  it('a barra de abas é <nav aria-label="Seções de …"> e só a aba atual leva aria-current="page"', () => {
    const h = marcado('/erp/estoque/cl0ja/periodo');
    expect(h).toMatch(/^<nav aria-label="Seções de Estoque e Movimentações"/);
    expect((h.match(/aria-current="page"/g) ?? []).length).toBe(1);
    expect(h).toMatch(/<a [^>]*aria-current="page"[^>]*>Contagens<\/a>/);
    expect(h).not.toContain('role="tablist"');
    expect((h.match(/<a /g) ?? []).length).toBe(6);
  });

  it('as abas saem das mesmas abas do menu, na mesma ordem (nunca divergem)', () => {
    for (const m of emUso(DONO)) {
      const doMenu = m.grupos.flatMap((g) => g.itens.map((i) => i.href));
      const barra = abasDaArea(nav, { item: m.grupos[0].itens[0] });
      // Uma aba sozinha (Faturamento e DRE, 2.1) não vira barra: o menu e o hub levam a ela.
      if (doMenu.length < 2) expect(barra, m.nome).toBeNull();
      else expect(barra!.abas.map((a) => a.href), m.nome).toEqual(doMenu);
    }
  });

  it('uma aba sozinha não vira barra de abas; fora de área (Comercial, lista de parceiros) não há abas', () => {
    const so = navegacaoDoParceiro(proprio(['lojas.ver']), NENHUM_MODULO_LIBERADO);
    expect(abasDaArea(so, itemAtivo(so, '/erp/acesso'))).not.toBeNull(); // Lojas + Seu acesso
    const um = navegacaoDoParceiro(proprio([]), NENHUM_MODULO_LIBERADO);
    expect(abasDaArea(um, itemAtivo(um, '/erp/acesso'))).toBeNull();
    const n1 = navegacaoDoNivel1();
    expect(abasDaArea(n1, itemAtivo(n1, '/rodolfo/leads'))).toBeNull();
    expect(abasDaArea(n1, itemAtivo(n1, '/rodolfo/erp'))).toBeNull();
  });

  it('no nível 1 as abas da área saem do grupo do parceiro (Cadastro do parceiro entra em Rede e Equipe)', () => {
    const n1 = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/lojas', [{ slug: 'v', nome: 'V' }]);
    const r = abasDaArea(n1, itemAtivo(n1, '/rodolfo/erp/v/lojas'))!;
    expect(r.area).toBe('Rede e Equipe');
    // Decisão 539: Integrações saiu de Rede e Equipe (é área própria; no nível 1, leva à Central do parceiro).
    expect(r.abas.map((a) => a.rotulo)).toEqual(['Lojas e marcas', 'Equipe', 'Histórico', 'Cadastro do parceiro', 'Custo médio por loja']);
  });

  it('trilha: /erp/insumos/novo = Início › Estoque e Movimentações › Insumos › Novo insumo, com a área e a aba como links', () => {
    const ativo = itemAtivo(nav, '/erp/insumos/novo');
    expect(montarTrilha(ativo, [{ rotulo: 'Novo insumo' }])).toEqual([
      { rotulo: 'Estoque e Movimentações', href: '/erp/estoque' },
      { rotulo: 'Insumos', href: '/erp/insumos' },
      { rotulo: 'Novo insumo' },
    ]);
    // Sem passo extra, a aba é a página atual (não é link).
    expect(montarTrilha(itemAtivo(nav, '/erp/compras'), [])).toEqual([
      { rotulo: 'Compras e Fornecedores', href: '/erp/compras' },
      { rotulo: 'Compras', href: undefined },
    ]);
    expect(montarTrilha(null, [{ rotulo: 'x' }])).toEqual([{ rotulo: 'x' }]);
  });

  it('trilha do nível 1 no parceiro (B0.1) é a do /erp: área › aba, com a área levando à entrada dela no parceiro', () => {
    const n1 = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/insumos', [{ slug: 'v', nome: 'V' }]);
    expect(montarTrilha(itemAtivo(n1, '/rodolfo/erp/v/insumos'), [])).toEqual([
      { rotulo: 'Estoque e Movimentações', href: '/rodolfo/erp/v/estoque' },
      { rotulo: 'Insumos', href: undefined },
    ]);
    expect(montarTrilha(itemAtivo(n1, '/rodolfo/erp/v/insumos'), []).map((p) => p.rotulo))
      .toEqual(montarTrilha(itemAtivo(nav, '/erp/insumos'), []).map((p) => p.rotulo));
  });
});

// ---------------------------------------------------------------- guardas estáticas
function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('UX.9 · guardas estáticas', () => {
  const tsx = arquivos('src').filter((f) => f.endsWith('.tsx'));

  it('cada cabeçalho (PageHeader) tem no máximo 1 botão primário', () => {
    const excesso: string[] = [];
    for (const f of tsx) {
      const t = readFileSync(f, 'utf8');
      let i = 0;
      while ((i = t.indexOf('<PageHeader', i)) >= 0) {
        let d = 0;
        let fim = t.length;
        for (let j = i; j < t.length; j++) {
          const c = t[j];
          if (c === '{') d++;
          else if (c === '}') d--;
          else if (c === '>' && d === 0 && t[j - 1] !== '=') {
            fim = j;
            break;
          }
        }
        const primarios = (t.slice(i, fim).match(/primario/g) ?? []).length;
        if (primarios > 1) excesso.push(`${f}@${i}: ${primarios}`);
        i = fim;
      }
    }
    expect(excesso).toEqual([]);
  });

  it('o shell mantém as seções para a ajuda, sem repetir o menu lateral numa barra de abas', () => {
    expect(existsSync(join('src', 'components', 'erp', 'ui', 'abas.tsx'))).toBe(true);
    expect(existsSync(join('src', 'app', 'erp', 'abas.tsx'))).toBe(false);
    const shell = readFileSync(join('src', 'components', 'erp', 'shell', 'Shell.tsx'), 'utf8');
    expect(shell).not.toMatch(/<Abas\b/);
    expect(shell).toContain('abasDaArea(nav, ativo)');
    expect(shell).toContain('outras={outrasDaArea}');
  });

  it('a busca do ⌘K não seleciona custo, preço nem margem (achar não mostra dinheiro)', () => {
    for (const [arquivo, funcao] of [
      [join('src', 'lib', 'erp', 'insumos.ts'), 'buscarInsumos'],
      [join('src', 'lib', 'erp', 'fichas.ts'), 'buscarFichas'],
    ]) {
      const t = readFileSync(arquivo, 'utf8');
      const ini = t.indexOf(`export async function ${funcao}`);
      expect(ini, funcao).toBeGreaterThan(-1);
      const corpo = t.slice(ini, t.indexOf('\n}\n', ini));
      expect(corpo, funcao).not.toMatch(/custo|preco|preço|margem|frete|Centavos/i);
    }
  });

  it('a navegação por áreas não usa rótulo de ação como card nem como aba (Novo…, Lançar…, Importar…)', () => {
    for (const a of [DONO, GERENTE, OPERADOR]) {
      const abas = modulosDoParceiro(a, '/erp', NENHUM_MODULO_LIBERADO).flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.rotulo)));
      for (const r of ACOES) expect(abas).not.toContain(r);
    }
  });

  it('nenhuma tela declara na trilha o mesmo rótulo da aba em que já está (o "Fornecedores" repetido não volta)', () => {
    const abas = new Set(
      emUso(DONO)
        .flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.rotulo)))
        .concat(['Início']),
    );
    const repetidos: string[] = [];
    for (const f of tsx) {
      const t = readFileSync(f, 'utf8');
      for (const m of t.matchAll(/<TrilhaDaPagina itens=\{(.*)\} \/>/g)) {
        const primeiro = /rotulo: '([^']+)'/.exec(m[1]);
        if (primeiro && abas.has(primeiro[1])) repetidos.push(`${f}: ${primeiro[1]}`);
      }
    }
    expect(repetidos).toEqual([]);
  });

  it('o título da tela é o da aba (Compras, Visão geral, Precificação)', () => {
    const lista = readFileSync(join('src', 'components', 'erp', 'telas', 'compras', 'lista-notas.tsx'), 'utf8');
    expect(lista).toMatch(/titulo="Compras"/);
    const estoque = readFileSync(join('src', 'components', 'erp', 'telas', 'estoque', 'situacao.tsx'), 'utf8');
    expect(estoque).toMatch(/titulo="Visão geral"/);
    const canais = readFileSync(join('src', 'components', 'erp', 'telas', 'fichas', 'canais.tsx'), 'utf8');
    expect(canais).toMatch(/titulo="Precificação"/);
  });

  it('"Margem de cada prato" só aparece com "ver fichas" (o atalho leva à lista de fichas, que recusaria)', () => {
    const canais = readFileSync(join('src', 'components', 'erp', 'telas', 'fichas', 'canais.tsx'), 'utf8');
    expect(canais).toMatch(/podeVerFichas \? \(\s*<Link href=\{`\$\{base\}\?tipo=PRATO`\}/);
    expect(readFileSync(join('src', 'app', 'erp', 'fichas', 'canais', 'page.tsx'), 'utf8')).toMatch(/podeVerFichas=\{pode\(ctx\.alcance, 'fichas\.ver'\)\}/);
  });

  it('o texto do destino de quem abre tela fora do acesso diz "Áreas da Rede" (contexto.ts)', () => {
    expect(readFileSync(join('src', 'lib', 'erp', 'contexto.ts'), 'utf8')).not.toContain('Módulos da Rede');
  });

  it('as telas de ação declaram a própria trilha (eram itens do menu e perderam o rótulo)', () => {
    const exige: [string, RegExp][] = [
      [join('src', 'components', 'erp', 'telas', 'insumos', 'paginas.tsx'), /rotulo: 'Novo insumo'/],
      [join('src', 'components', 'erp', 'telas', 'fichas', 'paginas.tsx'), /rotulo: 'Nova ficha'/],
      [join('src', 'components', 'erp', 'telas', 'fichas', 'paginas.tsx'), /rotulo: 'Importar planilha'/],
      [join('src', 'components', 'erp', 'telas', 'compras', 'paginas.tsx'), /rotulo: 'Lançar nota'/],
      [join('src', 'components', 'erp', 'telas', 'compras', 'paginas.tsx'), /rotulo: 'Novo fornecedor'/],
    ];
    for (const [f, re] of exige) expect(readFileSync(f, 'utf8'), `${f} ${re}`).toMatch(re);
  });
});

// ---------------------------------------------------------------- P-03: Central informativa e permissões
describe('P-03 · acesso à Central de Integrações pelo menu', () => {
  const abasDe = (nav: ReturnType<typeof navegacaoDoParceiro>, chave: string) => nav.modulos.find((m) => m.chave === chave)?.grupos.flatMap((g) => g.itens.map((i) => i.href)) ?? [];
  const todas = (nav: ReturnType<typeof navegacaoDoParceiro>) => nav.modulos.flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.href)));
  const liberado = new Set(MODULOS_COM_LIBERACAO);

  it('Dono e Gerente com a permissão de Integração veem a Central antes da liberação', () => {
    expect(abasDe(navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO), 'integracao')).toEqual(['/erp/integracoes']);
    expect(abasDe(navegacaoDoParceiro(DONO, liberado), 'integracao')).toEqual(['/erp/integracoes']);
    const gerente = (extras: string[]) => resolverAlcance({ perfilBase: 'GERENTE', perfilProprio: null, permissoesExtras: extras, permissoesRemovidas: [], redeInteira: false, lojaIds: ['l1'] });
    expect(todas(navegacaoDoParceiro(gerente([]), liberado))).not.toContain('/erp/integracoes');
    expect(abasDe(navegacaoDoParceiro(gerente(['integracao.ver']), NENHUM_MODULO_LIBERADO), 'integracao')).toEqual(['/erp/integracoes']);
    expect(abasDe(navegacaoDoParceiro(gerente(['integracao.ver']), liberado), 'integracao')).toEqual(['/erp/integracoes']);
    const operador = resolverAlcance({ perfilBase: 'OPERADOR', perfilProprio: null, permissoesExtras: [], permissoesRemovidas: [], redeInteira: false, lojaIds: ['l1'] });
    expect(todas(navegacaoDoParceiro(operador, liberado))).not.toContain('/erp/integracoes');
  });

  it('decisão 539: Integração é área própria no menu principal, antes de Rede e Equipe, que não tem mais a entrada antiga', () => {
    const nav = navegacaoDoParceiro(DONO, liberado);
    expect(nav.modulos.map((m) => m.nome)).toEqual([...AREAS.slice(0, -1), 'Consultoria de Delivery', 'Pedidos na Cozinha (KDS)', 'Rede e Equipe']);
    expect(abasDe(nav, 'rede')).not.toContain('/erp/integracoes');
    const area = nav.modulos.find((m) => m.chave === 'integracao')!;
    // A área abre direto na Central (a mesma tela de antes) e não tem ação: nada se liga, autoriza ou ativa pelo menu.
    expect(area).toMatchObject({ nome: 'Integração', href: '/erp/integracoes', icone: 'canais', acoes: [] });
    expect(area.cor).not.toBe(nav.modulos.find((m) => m.chave === 'rede')!.cor);
    // ⌘K: "iFood" e "Integração" continuam achando a tela, agora com o nome da área nova.
    const tela = telasDaNavegacao(nav).find((t) => t.href === '/erp/integracoes')!;
    expect(tela).toMatchObject({ rotulo: 'Integrações', modulo: 'Integração' });
    expect(tela.termos).toEqual(expect.arrayContaining(['iFood', 'Integração']));
  });

  it('o layout (menu, busca, trilha) e o hub do /erp passam os módulos liberados do parceiro; o nível 1 vê a aba em todo parceiro', () => {
    const layout = readFileSync(join('src', 'app', 'erp', 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/modulosLiberados\(ctx\.cliente, ctx\.alcance\)/);
    expect(layout).toMatch(/navegacaoDoParceiro\(alcance, liberados\)/);
    const hub = readFileSync(join('src', 'app', 'erp', 'page.tsx'), 'utf8');
    expect(hub).toMatch(/modulosLiberados\(ctx\.cliente, ctx\.alcance\)/);
    expect(hub).toMatch(/modulosDoParceiro\(ctx\.alcance, '\/erp', liberados\)/);
    const nivel1 = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/insumos', [{ slug: 'v', nome: 'V' }]);
    expect(nivel1.modulos.flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.href)))).toContain('/rodolfo/erp/v/integracoes');
  });
});

describe('O hub diz quem libera o módulo', () => {
  const hub = (semModulo?: ModuloComLiberacao) =>
    renderToStaticMarkup(createElement(HubDoParceiro, { titulo: 'Áreas da Rede', subtitulo: 'Casa', modulos: [], semAcesso: false, semModulo }));
  it('com sem-modulo, o aviso diz que é a FlowFoods quem libera (não "quem cuida da equipe") e traz o WhatsApp; sem ele, nada', () => {
    const com = hub('integracao');
    expect(com).toContain('O módulo Integração não está liberado para a sua rede.');
    expect(com).toContain('fale com a FlowFoods');
    expect(com).toContain('https://wa.me/');
    expect(com).not.toContain('quem cuida da equipe');
    expect(hub()).not.toContain('não está liberado');
    expect(hub('consultoria-de-delivery')).toContain('O módulo Consultoria de Delivery não está liberado para a sua rede.');
  });
});

it('a Consultoria conserva sua chave e seu ícone e só aparece no ERP com liberação e permissão', () => {
  const href = '/erp/consultoria-delivery';
  expect(telasDaNavegacao(navegacaoDoParceiro(DONO, NENHUM_MODULO_LIBERADO)).some(tela => tela.href === href)).toBe(false);
  expect(telasDaNavegacao(navegacaoDoParceiro(GERENTE, TODOS_OS_MODULOS_COM_LIBERACAO)).some(tela => tela.href === href)).toBe(false);
  expect(navegacaoDoParceiro(DONO, TODOS_OS_MODULOS_COM_LIBERACAO).modulos).toContainEqual(expect.objectContaining({
    chave: 'consultoria-de-delivery', href, icone: 'consultoria',
  }));
  const nivel1 = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/consultoria-delivery', [{ slug: 'v', nome: 'V' }]);
  expect(telasDaNavegacao(nivel1)).toContainEqual(expect.objectContaining({ href: '/rodolfo/erp/v/consultoria-delivery' }));
});

const abasCardapio = [
  ['integrado', 'Cardápio integrado'],
  ['disponibilidade', 'Disponibilidade'],
  ['engenharia', 'Engenharia de cardápio'],
] as const;

describe('Cardápio · mesma área e guardas nos dois níveis', () => {
  const todos = TODOS_OS_MODULOS_COM_LIBERACAO;
  const nav = navegacaoDoParceiro(DONO, todos);
  const barney = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/v/fichas', [{ slug: 'v', nome: 'V' }]);
  const rotulos = (a: Alcance) => modulosDoParceiro(a, '/erp', todos)
    .find(m => m.chave === 'cadastros')?.grupos.flatMap(g => g.itens.map(i => i.rotulo)) ?? [];

  it('preserva a entrada, a chave salva e os nomes anteriores na busca', () => {
    expect(nav.modulos[0]).toMatchObject({ nome: 'Cardápio', chave: 'cadastros', href: '/erp/fichas' });
    const ordem = ['Fichas técnicas', ...abasCardapio.map(([, nome]) => nome), 'Precificação'];
    expect(rotulos(DONO)).toEqual(ordem);
    expect(barney.modulos.find(m => m.chave === 'cadastros')?.grupos.flatMap(g => g.itens.map(i => i.rotulo))).toEqual(ordem);
    expect(itemAtivo(nav, '/erp/fichas')?.item.termos).toEqual(expect.arrayContaining(['Cadastros', 'Ficha Técnica']));
  });

  it('exige fichas, integração liberada e acesso financeiro para a matriz', () => {
    expect(rotulos(proprio(['integracao.ver']))).toEqual([]);
    expect(rotulos(proprio(['fichas.ver']))).toEqual(['Fichas técnicas']);
    expect(rotulos(proprio(['integracao.ver', 'fichas.ver']))).toEqual(['Fichas técnicas', 'Cardápio integrado', 'Disponibilidade']);
    expect(abasPorArea(DONO)['Cardápio']).toEqual(['Fichas técnicas', 'Precificação']);
  });

  it.each(abasCardapio)('ativa e protege /fichas/%s nos dois níveis', (rota, nome) => {
    for (const [n, base] of [[nav, '/erp'], [barney, '/rodolfo/erp/v']] as const) {
      expect(itemAtivo(n, base + '/fichas/' + rota)?.item).toMatchObject({ area: 'Cardápio', rotulo: nome });
    }
    for (const pasta of ['erp', 'rodolfo/(painel)/erp/[slug]']) {
      const pagina = readFileSync(join('src/app', pasta, 'fichas', rota, 'page.tsx'), 'utf8');
      expect(pagina).toContain("'fichas.ver'");
      expect(pagina).toContain("'integracao.ver'");
      if (rota === 'engenharia') expect(pagina).toContain("'precos.ver'");
      if (pasta === 'erp') expect(pagina).toContain("moduloLiberado(ctx.cliente, 'integracao')");
    }
  });
});
