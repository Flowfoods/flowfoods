/**
 * ERP 1.1 — shell único (/erp e /rodolfo), sem banco:
 *
 * - menu e hub mostram só os módulos que o alcance libera (Dono, Gerente,
 *   Operador, N3, perfil sem insumos); o catálogo "Em breve" (10/11/2026) é
 *   apresentação sem link, aba, ação, busca nem rota, e só o público
 *   autorizado o enxerga (hoje, o nível 1);
 * - o nível 1 ganha o Barney antigo como módulos e o ERP do parceiro dentro
 *   do parceiro;
 * - visão (Rede Completa ↔ loja): cookie forjado/velho cai na primeira opção
 *   permitida e a ACTION recusa loja fora do alcance (sem gravar cookie);
 * - tema: cookie lido só pelos layouts do shell, nunca pelo layout raiz (o
 *   site institucional segue estático);
 * - rotas fora do shell (login, setup, /entrar, /portal);
 * - guarda: toda tela do shell confere sessão/permissão, sem cor fixa em
 *   classe, sem import de rota para rota, kits antigos removidos.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALCANCE_FLOWFOODS, resolverAlcance, type Alcance, type VinculoDePermissao } from '@/lib/erp/permissoes';
import {
  acoesDaNavegacao,
  iniciais,
  itemAtivo,
  modulosDoParceiro,
  MODULOS_FUTUROS,
  navegacaoDoParceiro,
  telasDaNavegacao,
  veCatalogoEmBreve,
} from '@/lib/erp/modulos';
import { MODULOS_COM_LIBERACAO, NENHUM_MODULO_LIBERADO, TODOS_OS_MODULOS_COM_LIBERACAO, modulosNaoLiberados, type ModuloComLiberacao } from '@/lib/erp/liberacao';
import { ancoraDoParceiro, comParceiroAtual, fichaDoParceiroNoBarney, modulosDoNivel1, navegacaoDoNivel1, slugNoCaminho } from '@/lib/rodolfo/modulos';
import {
  escolhaDoCookie,
  escolhaPermitida,
  opcoesDeVisao,
  resolverVisao,
  rotuloDaVisao,
  valorDoCookieDeVisao,
} from '@/lib/erp/visao';
import { lerMenuRecolhido, lerTema } from '@/lib/erp/tema';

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

// As abas (os itens do menu); as ações das áreas ficam em `acoes`, fora do menu e do hub (UX.9).
const hrefs = (a: Alcance, base?: string, liberados: ReadonlySet<ModuloComLiberacao> = NENHUM_MODULO_LIBERADO) =>
  modulosDoParceiro(a, base ?? '/erp', liberados).flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.href)));
const hrefsDasAcoes = (a: Alcance, base?: string) => modulosDoParceiro(a, base ?? '/erp', NENHUM_MODULO_LIBERADO).flatMap((m) => m.acoes.map((i) => i.href));
const futuros = (a: Alcance) =>
  modulosDoParceiro(a, '/erp', NENHUM_MODULO_LIBERADO)
    .filter((m) => !m.href)
    .map((m) => m.chave);
// O catálogo "Em breve" é apresentação: sempre depois das áreas em uso, e só para quem `veCatalogoEmBreve` autoriza.
const CATALOGO_EM_BREVE = MODULOS_FUTUROS.map((f) => f.chave);
// Nomes dos módulos ainda sem tela, na ordem do catálogo.
const NOMES_EM_BREVE = [
  'CRM Time',
  'CRM Clube',
  'Divulgação em TVs',
  'Atendimento com IA',
  'Pedidos Próprios',
  'Equipe e RH',
  'Freelancers',
  'Entregas',
  'Monitoramento por Câmeras',
  'Patrimônio e Dispositivos',
  'Agência de Marketing',
  'Contratos e Royalties',
  'Implantação',
  'Rotinas e Inspeções',
  'Supervisão da Rede',
  'Página da Unidade',
];

describe('ERP 1.1 · menu e hub do parceiro só com o que o alcance libera', () => {
  it('Dono: as abas de cada área (UX.9), as ações fora do menu; nenhum módulo futuro para o parceiro (Etiquetas é área desde a 3.4)', () => {
    const a = alcance({ perfilBase: 'DONO' });
    // A P-03 inclui a Central informativa de Integrações no menu do Dono.
    expect(modulosDoParceiro(a, '/erp', NENHUM_MODULO_LIBERADO).filter((m) => m.href).map((m) => m.nome)).toEqual([
      'Cardápio',
      'Compras e Fornecedores',
      'Estoque e Movimentações',
      'Produção',
      'Etiquetas',
      'Faturamento e DRE',
      'Integração',
      'Rede e Equipe',
    ]);
    expect(hrefs(a)).toEqual([
      '/erp/fichas',
      '/erp/fichas/canais',
      '/erp/compras',
      '/erp/compras/recebidas',
      '/erp/compras/orcamento',
      '/erp/compras/fornecedores',
      '/erp/compras/relatorios/insumo',
      '/erp/compras/relatorios/periodo',
      '/erp/compras/relatorios/comparar-fornecedores',
      '/erp/compras/relatorios/comparar-periodos',
      '/erp/estoque',
      '/erp/estoque/contagens',
      '/erp/estoque/requisicoes',
      '/erp/estoque/divergencias',
      // I.1a: as categorias e a classificação dos que já existiam moram ao lado dos insumos (decisão 539: no Estoque).
      '/erp/insumos',
      '/erp/estoque/relatorios/consumo',
      '/erp/producao/lista',
      '/erp/producao/tarefas',
      '/erp/producao',
      '/erp/producao/historico',
      '/erp/producao/indicadores',
      '/erp/etiquetas',
      '/erp/etiquetas/abrir',
      '/erp/etiquetas/historico',
      '/erp/etiquetas/impressora',
      '/erp/faturamento',
      '/erp/dre/despesas',
      '/erp/dre',
      '/erp/dre/cmv-categorias',
      '/erp/dre/periodos',
      '/erp/dre/plano',
      '/erp/dre/metas-categorias',
      '/erp/integracoes',
      '/erp/lojas',
      '/erp/equipe',
      '/erp/historico',
      '/erp/acesso',
    ]);
    expect(hrefsDasAcoes(a)).toEqual([
      '/erp/fichas/nova',
      '/erp/fichas/importar',
      '/erp/compras/nova',
      '/erp/compras/recebidas/importar',
      '/erp/compras/fornecedores/novo',
      '/erp/insumos/novo',
      '/erp/producao/nova',
      '/erp/faturamento/lancar',
      '/erp/faturamento/importar',
      '/erp/dre/despesas/nova',
    ]);
    // 2.1: Faturamento e DRE saiu dos futuros e virou área com tela. 3.1: a Produção também. 3.4: e as Etiquetas.
    // 11/11: o catálogo "Em breve" só aparece para público autorizado; o do parceiro ainda não foi definido.
    expect(futuros(a)).toEqual([]);
    // Para o nível 1 ele vem inteiro e não acrescenta aba nem ação a nenhuma área.
    expect(futuros(ALCANCE_FLOWFOODS)).toEqual(CATALOGO_EM_BREVE);
    for (const chave of ['cadastros', 'compras', 'estoque', 'producao', 'etiquetas', 'dre', 'integracao', 'rede']) expect(futuros(ALCANCE_FLOWFOODS)).not.toContain(chave);
  });

  it('Gerente: sem Equipe (não cuida da equipe); com Histórico (rede inteira)', () => {
    const h = hrefs(alcance({ perfilBase: 'GERENTE' }));
    expect(h).toContain('/erp/insumos');
    expect(h).toContain('/erp/historico');
    expect(h).not.toContain('/erp/equipe');
    // 1.9: vê os canais de venda (ver preços); mudar a taxa é da dona (a tela esconde o formulário).
    expect(h).toContain('/erp/fichas/canais');
  });

  it('Operador: insumos, fichas, estoque (1.6: ele conta), produção, etiquetas, lojas e Seu acesso; sem Equipe e Histórico', () => {
    const a = alcance({ perfilBase: 'OPERADOR' });
    // Operador VÊ fichas (bate o olho na foto e no preparo), sem criar nem importar.
    // 1.8: ele pede requisição (o quadro aparece); divergências são de quem confere contagem. UX.9: vê as contagens (estoque.ver), sem Precificação e sem ação nenhuma.
    // 3.3: as tarefas da cozinha e o histórico da produção; os indicadores por pessoa são da gerência.
    // 3.4: ele imprime a etiqueta do lote e registra a embalagem aberta (etiquetas.imprimir).
    expect(hrefs(a)).toEqual([
      '/erp/fichas', '/erp/estoque', '/erp/estoque/contagens', '/erp/estoque/requisicoes', '/erp/insumos', '/erp/estoque/relatorios/consumo',
      '/erp/producao/lista', '/erp/producao/tarefas', '/erp/producao', '/erp/producao/historico',
      '/erp/etiquetas', '/erp/etiquetas/abrir', '/erp/etiquetas/historico', '/erp/etiquetas/impressora',
      '/erp/lojas', '/erp/acesso',
    ]);
    // 3.1: o cozinheiro produz, então planejar a produção é a única ação dele.
    expect(hrefsDasAcoes(a)).toEqual(['/erp/producao/nova']);
    expect(futuros(a)).toEqual([]);
  });

  it('Gerente de uma loja só (N3): Histórico some (exige a rede inteira)', () => {
    const h = hrefs(alcance({ perfilBase: 'GERENTE', redeInteira: false, lojaIds: ['l1'] }));
    expect(h).not.toContain('/erp/historico');
    expect(h).toContain('/erp/lojas');
  });

  it('1.8: requisições aparecem para quem pede OU atende; divergências só para quem ajusta saldo', () => {
    expect(hrefs(alcance({ perfilBase: null, perfilProprio: ['requisicao.atender'] }))).toEqual(['/erp/estoque/requisicoes', '/erp/acesso']);
    expect(hrefs(alcance({ perfilBase: null, perfilProprio: ['requisicao.pedir'] }))).toEqual(['/erp/estoque/requisicoes', '/erp/acesso']);
    expect(hrefs(alcance({ perfilBase: null, perfilProprio: ['estoque.ajustar'] }))).toEqual(['/erp/estoque/divergencias', '/erp/acesso']);
  });

  it('1.8: o quadro e as divergências de uma loja acendem a aba deles, não a "Visão geral"', () => {
    const nav = navegacaoDoParceiro(alcance({ perfilBase: 'DONO' }), NENHUM_MODULO_LIBERADO);
    expect(itemAtivo(nav, '/erp/estoque/l1/requisicoes')?.item.rotulo).toBe('Requisições');
    expect(itemAtivo(nav, '/erp/estoque/l1/requisicoes/r9/atender')?.item.rotulo).toBe('Requisições');
    expect(itemAtivo(nav, '/erp/estoque/l1/divergencias')?.item.rotulo).toBe('Divergências');
    expect(itemAtivo(nav, '/erp/estoque/l1')?.item.rotulo).toBe('Visão geral');
  });

  it('perfil sem "ver insumos" nem "ver fichas": a área Ficha Técnica nem aparece; Seu acesso sempre aparece', () => {
    const a = alcance({ perfilBase: null, perfilProprio: ['lojas.ver'] });
    const mods = modulosDoParceiro(a, '/erp', NENHUM_MODULO_LIBERADO);
    expect(mods.map((m) => m.chave)).not.toContain('cadastros');
    expect(hrefs(a)).toEqual(['/erp/lojas', '/erp/acesso']);
    expect(futuros(a)).toEqual([]);
  });

  it('quem enxerga o catálogo "Em breve": só o nível 1; nenhum perfil nem permissão do parceiro o faz aparecer', () => {
    expect(veCatalogoEmBreve(ALCANCE_FLOWFOODS)).toBe(true);
    const doParceiro = [
      alcance({ perfilBase: 'DONO' }),
      alcance({ perfilBase: 'GERENTE' }),
      alcance({ perfilBase: 'GERENTE', redeInteira: false, lojaIds: ['l1'] }),
      alcance({ perfilBase: 'OPERADOR' }),
      alcance({ perfilBase: null, perfilProprio: [] }),
      // Nem o dono com todas as permissões extras que existem hoje.
      alcance({ perfilBase: 'DONO', permissoesExtras: ['integracao.ver', 'acessos.gerir', 'historico.ver', 'metas.editar'] as never }),
    ];
    for (const a of doParceiro) {
      expect(veCatalogoEmBreve(a)).toBe(false);
      for (const liberados of [NENHUM_MODULO_LIBERADO, TODOS_OS_MODULOS_COM_LIBERACAO]) {
        const mods = modulosDoParceiro(a, '/erp', liberados);
        // Sem catálogo, sobram só áreas com tela: nenhum módulo sem destino chega ao hub, ao menu ou ao seletor.
        expect(mods.every((m) => m.href)).toBe(true);
        for (const nome of NOMES_EM_BREVE) expect(mods.map((m) => m.nome), nome).not.toContain(nome);
      }
    }
    // A regra mora num lugar só e não olha permissão: liberar um módulo com liberação não muda quem vê o catálogo.
    expect(modulosDoParceiro(ALCANCE_FLOWFOODS, '/erp', NENHUM_MODULO_LIBERADO).filter((m) => !m.href)).toHaveLength(NOMES_EM_BREVE.length);
  });

  it('catálogo "Em breve": os módulos na ordem do catálogo, só com nome, finalidade, ícone e cadeado', () => {
    expect(MODULOS_FUTUROS.map((f) => f.nome)).toEqual(NOMES_EM_BREVE);
    expect(new Set(CATALOGO_EM_BREVE).size).toBe(NOMES_EM_BREVE.length);
    for (const f of MODULOS_FUTUROS) {
      // Nada de rota, permissão, cor de área, fase ou data: só o que a apresentação mostra.
      expect(Object.keys(f).filter((k) => k !== 'cadeado').sort(), f.nome).toEqual(['chave', 'icone', 'nome', 'subtitulo']);
      expect(f.chave, f.nome).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(f.subtitulo.length, f.nome).toBeGreaterThan(10);
      expect(f.subtitulo.length, f.nome).toBeLessThanOrEqual(70);
      // Sem promessa de data ou fase, sem número, dinheiro nem percentual.
      expect(`${f.nome} ${f.subtitulo}`, f.nome).not.toMatch(/\d|R\$|%|fase|trimestre|semestre|em 20|previs|lança|chega/i);
    }
    // O cadeado previsto só em CRM Time e CRM Clube.
    expect(MODULOS_FUTUROS.filter((f) => f.cadeado).map((f) => f.nome)).toEqual(['CRM Time', 'CRM Clube']);
  });

  it('módulo "Em breve" nunca tem link, abas, ações nem fase, em qualquer base e com qualquer liberação', () => {
    for (const a of [ALCANCE_FLOWFOODS]) {
      for (const base of ['/erp', '/rodolfo/erp/valentins']) {
        for (const liberados of [NENHUM_MODULO_LIBERADO, TODOS_OS_MODULOS_COM_LIBERACAO]) {
          const mods = modulosDoParceiro(a, base, liberados);
          const emBreve = mods.filter((x) => !x.href);
          expect(emBreve.map((m) => m.nome)).toEqual(NOMES_EM_BREVE);
          // Sempre depois das áreas em uso (não se misturam com elas).
          expect(mods.slice(-NOMES_EM_BREVE.length)).toEqual(emBreve);
          for (const m of emBreve) {
            expect(m.href).toBeNull();
            expect(m.grupos).toEqual([]);
            expect(m.acoes).toEqual([]);
            expect(m).not.toHaveProperty('fase');
            expect(JSON.stringify(m), m.nome).not.toMatch(/\/erp|\/rodolfo|https?:/);
          }
        }
      }
    }
  });

  it('Integração é área própria no menu e o catálogo "Em breve" preserva as áreas em uso', () => {
    const dono = alcance({ perfilBase: 'DONO' });
    const emUso = modulosDoParceiro(dono, '/erp', TODOS_OS_MODULOS_COM_LIBERACAO).filter((m) => m.href);
    const nomesEmUso = [...emUso.map((m) => m.nome), ...emUso.flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.rotulo)))];
    for (const nome of NOMES_EM_BREVE) expect(nomesEmUso, nome).not.toContain(nome);
    expect(emUso.map((m) => m.chave).filter((c) => CATALOGO_EM_BREVE.includes(c))).toEqual([]);
    // "Equipe e RH" (futuro) não substitui a aba Equipe; "CRM Time" não é a gestão de acessos.
    expect(hrefs(dono)).toContain('/erp/equipe');
    expect(hrefs(dono)).toContain('/erp/acesso');
    // O Dono acessa a Central informativa pela área de Integração.
    expect(NOMES_EM_BREVE.some((n) => /integra/i.test(n))).toBe(false);
    expect(hrefs(dono)).toContain('/erp/integracoes');
    expect(hrefs(dono, '/erp', TODOS_OS_MODULOS_COM_LIBERACAO)).toContain('/erp/integracoes');
  });

  it('"Em breve" permanece fora da busca e do menu; só Voz do Cliente tem uma rota de homologação no nível 1', () => {
    // O nível 1 enxerga o catálogo.
    const nav = navegacaoDoParceiro(ALCANCE_FLOWFOODS, TODOS_OS_MODULOS_COM_LIBERACAO);
    expect(nav.modulos.filter((m) => !m.href)).toHaveLength(NOMES_EM_BREVE.length);
    const naBusca = [...telasDaNavegacao(nav), ...acoesDaNavegacao(nav)];
    for (const nome of NOMES_EM_BREVE) {
      expect(naBusca.some((t) => t.rotulo === nome || t.modulo === nome), nome).toBe(false);
    }
    // Endereço adivinhado não acende nada: não há item de menu para um módulo sem tela.
    const nivel1 = join('src', 'app', 'rodolfo', '(painel)', 'erp', '[slug]');
    for (const chave of CATALOGO_EM_BREVE) {
      expect(itemAtivo(nav, `/erp/${chave}`), chave).toBeNull();
      for (const raiz of [join('src', 'app', 'erp'), nivel1, join('src', 'app', 'api')]) {
        const pasta = join(raiz, chave);
        if (raiz === nivel1 && chave === 'crm-clube') {
          expect(readdirSync(pasta)).toEqual(['voz-do-cliente']);
          const arquivosDoRecorte = readdirSync(join(pasta, 'voz-do-cliente'), { withFileTypes: true });
          expect(arquivosDoRecorte.filter(a => a.isDirectory() || /^(?:page|route)\.[jt]sx?$/.test(a.name)).map(a => a.name)).toEqual(['page.tsx']);
        } else {
          expect(existsSync(pasta), pasta).toBe(false);
        }
      }
    }
  });

  it('3.4: a abertura de uma loja acende "Abrir embalagem"; a emissão e o papel acendem "Imprimir"', () => {
    const nav = navegacaoDoParceiro(alcance({ perfilBase: 'OPERADOR' }), NENHUM_MODULO_LIBERADO);
    expect(itemAtivo(nav, '/erp/etiquetas/l1/abrir')?.item.rotulo).toBe('Abrir embalagem');
    expect(itemAtivo(nav, '/erp/etiquetas/l1/aberta/a9')?.item.rotulo).toBe('Abrir embalagem');
    expect(itemAtivo(nav, '/erp/etiquetas/l1')?.item.rotulo).toBe('Imprimir');
    expect(itemAtivo(nav, '/erp/etiquetas/l1/lote/o1')?.item.rotulo).toBe('Imprimir');
    expect(itemAtivo(nav, '/erp/etiquetas/l1/e1/papel')?.item.rotulo).toBe('Imprimir');
    expect(itemAtivo(nav, '/erp/etiquetas/historico/l1')?.item.rotulo).toBe('Histórico');
    expect(itemAtivo(nav, '/erp/etiquetas/impressora')?.item.rotulo).toBe('Impressora');
  });

  it('nível 1 dentro do parceiro: mesmas telas sob a base dele, com Cadastro e sem "Seu acesso"', () => {
    // O nível 1 vê as abas de módulo com liberação em todo parceiro (INT-1.8: Integrações leva à Central dele).
    const h = hrefs(ALCANCE_FLOWFOODS, '/rodolfo/erp/valentins', TODOS_OS_MODULOS_COM_LIBERACAO);
    expect(h).toEqual([
      '/rodolfo/erp/valentins/fichas',
      '/rodolfo/erp/valentins/fichas/integrado',
      '/rodolfo/erp/valentins/fichas/disponibilidade',
      '/rodolfo/erp/valentins/fichas/engenharia',
      '/rodolfo/erp/valentins/fichas/canais',
      '/rodolfo/erp/valentins/compras',
      '/rodolfo/erp/valentins/compras/recebidas',
      '/rodolfo/erp/valentins/compras/orcamento',
      '/rodolfo/erp/valentins/compras/fornecedores',
      '/rodolfo/erp/valentins/compras/relatorios/insumo',
      '/rodolfo/erp/valentins/compras/relatorios/periodo',
      '/rodolfo/erp/valentins/compras/relatorios/comparar-fornecedores',
      '/rodolfo/erp/valentins/compras/relatorios/comparar-periodos',
      '/rodolfo/erp/valentins/estoque',
      '/rodolfo/erp/valentins/estoque/contagens',
      '/rodolfo/erp/valentins/estoque/requisicoes',
      '/rodolfo/erp/valentins/estoque/divergencias',
      '/rodolfo/erp/valentins/insumos',
      '/rodolfo/erp/valentins/estoque/relatorios/consumo',
      '/rodolfo/erp/valentins/producao/lista',
      '/rodolfo/erp/valentins/producao/tarefas',
      '/rodolfo/erp/valentins/producao',
      '/rodolfo/erp/valentins/producao/historico',
      '/rodolfo/erp/valentins/producao/indicadores',
      '/rodolfo/erp/valentins/etiquetas',
      '/rodolfo/erp/valentins/etiquetas/abrir',
      '/rodolfo/erp/valentins/etiquetas/historico',
      '/rodolfo/erp/valentins/etiquetas/impressora',
      '/rodolfo/erp/valentins/faturamento',
      '/rodolfo/erp/valentins/dre/despesas',
      '/rodolfo/erp/valentins/dre',
      '/rodolfo/erp/valentins/dre/cmv-categorias',
      '/rodolfo/erp/valentins/dre/periodos',
      '/rodolfo/erp/valentins/dre/plano',
      '/rodolfo/erp/valentins/dre/metas-categorias',
      '/rodolfo/erp/valentins/integracoes',
      '/rodolfo/erp/valentins/consultoria-delivery',
      '/rodolfo/erp/valentins/pedidos-na-cozinha',
      '/rodolfo/erp/valentins/lojas',
      '/rodolfo/erp/valentins/equipe',
      '/rodolfo/erp/valentins/historico',
      '/rodolfo/erp/valentins/cadastro',
      '/rodolfo/erp/valentins/custo-medio',
    ]);
  });

  it('cada aba e cada ação do /erp existe no disco (nenhum destino para tela que não existe)', () => {
    const dono = alcance({ perfilBase: 'DONO' });
    for (const h of [...hrefs(dono), ...hrefsDasAcoes(dono)]) {
      expect(existsSync(join('src', 'app', ...h.split('/').filter(Boolean), 'page.tsx')), h).toBe(true);
    }
    expect(existsSync(join('src', 'app', 'erp', 'page.tsx'))).toBe(true);
  });
});

describe('ERP 1.1 · nível 1: o Barney antigo vira módulo do mesmo shell', () => {
  it('Hoje, Leads, Cadência, Regras de envio, Inbox, Visitas, Métricas, Portal, Parceiros e Aguardando liberação (0.5), todas com tela', () => {
    const h = modulosDoNivel1().flatMap((m) => m.grupos.flatMap((g) => g.itens.map((i) => i.href)));
    // E5.1 (decisão 469): "Regras de envio" (a antiga Config) mora em Comercial › Prospecção; o módulo Sistema saiu.
    expect(modulosDoNivel1().map((m) => m.chave)).toEqual(['comercial', 'clientes', 'parceiros']);
    expect(h).toEqual([
      '/rodolfo/hoje',
      '/rodolfo/leads',
      '/rodolfo/barney',
      '/rodolfo/config',
      '/rodolfo/inbox',
      '/rodolfo/visitas',
      '/rodolfo/metricas',
      '/rodolfo/portal',
      '/rodolfo/erp',
      '/rodolfo/onboarding',
      '/rodolfo/integracoes',
    ]);
    // Os atalhos do Ctrl+K levam a telas que existem.
    for (const a of modulosDoNivel1().flatMap((m) => m.acoes))
      expect(existsSync(join('src', 'app', 'rodolfo', '(painel)', ...a.href.split('/').slice(2), 'page.tsx')), a.href).toBe(true);
    for (const x of h)
      expect(existsSync(join('src', 'app', 'rodolfo', '(painel)', ...x.split('/').slice(2), 'page.tsx')), x).toBe(true);
    expect(navegacaoDoNivel1().inicio.href).toBe('/rodolfo');
  });

  it('B0.1 · dentro de um parceiro conhecido, o menu é o do ERP dele (o mesmo catálogo do /erp); slug estranho não muda nada', () => {
    const nav = navegacaoDoNivel1();
    const parceiros = [{ slug: 'valentins', nome: "Grupo Valentin's" }];
    const dentro = comParceiroAtual(nav, '/rodolfo/erp/valentins/insumos', parceiros);
    const base = '/rodolfo/erp/valentins';
    // As mesmas áreas do ERP do parceiro, na mesma ordem, com os mesmos nomes, ícones, cores, grupos, abas e ações, sob a base
    // do parceiro: a montagem muda, o catálogo não. O alcance é o do nível 1 (todas as liberações; é quem libera).
    expect(dentro.modulos).toEqual(modulosDoParceiro(ALCANCE_FLOWFOODS, base, TODOS_OS_MODULOS_COM_LIBERACAO));
    expect(dentro.rotuloDaArea).toBe('ERP');
    expect(dentro.inicio).toMatchObject({ href: base, titulo: 'Áreas da Rede', termos: ['Analytics'] });
    const comTela = dentro.modulos.filter((m) => m.href);
    expect(comTela.map((m) => m.nome)).toEqual([
      'Cardápio',
      'Compras e Fornecedores',
      'Estoque e Movimentações',
      'Produção',
      'Etiquetas',
      'Faturamento e DRE',
      'Integração',
      'Consultoria de Delivery',
      'Pedidos na Cozinha (KDS)',
      'Rede e Equipe',
    ]);
    // A ordem e os nomes das áreas em comum são os do /erp (o nível 1 só tem a mais as abas de módulo com liberação).
    const doErp = navegacaoDoParceiro(ALCANCE_FLOWFOODS, TODOS_OS_MODULOS_COM_LIBERACAO).modulos.filter((m) => m.href);
    expect(comTela.map((m) => [m.chave, m.nome, m.icone, m.cor])).toEqual(doErp.map((m) => [m.chave, m.nome, m.icone, m.cor]));
    // A gestão sai do menu da operação: Comercial, Clientes e Parceiros Flow só na busca (viaBarney.gestao).
    for (const chave of ['comercial', 'clientes', 'parceiros']) expect(dentro.modulos.some((m) => m.chave === chave), chave).toBe(false);
    expect(dentro.viaBarney).toEqual({
      parceiro: "Grupo Valentin's",
      voltar: '/rodolfo/erp?parceiro=valentins#parceiro-valentins',
      gestao: nav.modulos,
      inicioDaGestao: nav.inicio,
    });
    // Decisão 539: no nível 1, a área Integração leva à Central do parceiro (a rota do espelho redireciona para ela).
    const area = (chave: string) => dentro.modulos.find((m) => m.chave === chave)!;
    expect(area('integracao').grupos.flatMap((g) => g.itens).map((i) => i.href)).toEqual([`${base}/integracoes`]);
    expect(area('consultoria-de-delivery').href).toBe(`${base}/consultoria-delivery`);
    expect(area('pedidos-na-cozinha').href).toBe(`${base}/pedidos-na-cozinha`);
    expect(area('rede').grupos.flatMap((g) => g.itens).map((i) => i.href)).toContain(`${base}/cadastro`);
    // As ações das áreas vêm junto (o ⌘K do nível 1 as acha), sob a base do parceiro.
    expect(acoesDaNavegacao(dentro).map((a) => a.href)).toContain(`${base}/compras/nova`);
    expect(comParceiroAtual(nav, '/rodolfo/erp/outro/insumos', parceiros)).toBe(nav);
    expect(comParceiroAtual(nav, '/rodolfo/leads', parceiros)).toBe(nav);
    expect(comParceiroAtual(nav, '/rodolfo/erp', parceiros)).toBe(nav);
    expect(slugNoCaminho('/rodolfo/erp/valentins')).toBe('valentins');
    expect(slugNoCaminho('/rodolfo/erp')).toBeNull();
  });

  it('B0.1 · "Voltar ao Barney" leva à linha do mesmo parceiro na lista, e a lista tem a âncora de cada um', () => {
    expect(fichaDoParceiroNoBarney('valentins')).toBe('/rodolfo/erp?parceiro=valentins#parceiro-valentins');
    // O slug só tem minúsculas, números e hífen (SLUG_VALIDO): endereço e âncora usam o slug como ele é. (O Next decodifica o
    // fragmento antes de procurar o id, então um slug com caractere especial não acharia a linha; por isso não se promete.)
    expect(fichaDoParceiroNoBarney('casa-alfa-2')).toBe('/rodolfo/erp?parceiro=casa-alfa-2#parceiro-casa-alfa-2');
    expect(ancoraDoParceiro('casa-alfa-2')).toBe('parceiro-casa-alfa-2');
    const lista = readFileSync(join('src', 'app', 'rodolfo', '(painel)', 'erp', 'page.tsx'), 'utf8');
    expect(lista).toMatch(/id=\{ancoraDoParceiro\(p\.slug\)\}/);
    expect(lista).toMatch(/scroll-mt-24/);
    // A linha de quem voltou fica marcada pelo endereço (?parceiro=), comparado ao slug da própria linha.
    expect(lista).toMatch(/deOndeVeio === p\.slug \? 'bg-destaque'/);
    // Além do fundo: o texto "Você estava aqui" e o link marcado como atual (revisão do PR 165: não só a cor).
    expect(lista).toMatch(/<span aria-hidden>· <\/span>Você estava aqui/);
    expect(lista).toMatch(/aria-current=\{deOndeVeio === p\.slug \? 'true' : undefined\}/);
  });

  it('B0.1 parte 2 · no Barney, a aba de módulo não liberado para o parceiro fica no menu com a marca; sem a lista, nada é marcado', () => {
    const base = '/rodolfo/erp/valentins/pedidos-na-cozinha';
    const marcadas = (nav: ReturnType<typeof navegacaoDoNivel1>) =>
      nav.modulos.flatMap((m) => m.grupos.flatMap((g) => g.itens.filter((i) => i.naoLiberado).map((i) => i.href)));
    const areasMarcadas = (nav: ReturnType<typeof navegacaoDoNivel1>) => nav.modulos.filter((m) => m.naoLiberado).map((m) => m.chave);

    // Só a cozinha fora: só a aba e a área dela levam a marca; a Consultoria (liberada) segue sem marca e com a mesma aba.
    const soCozinha = comParceiroAtual(navegacaoDoNivel1(), base, [{ slug: 'valentins', nome: 'Valentins', naoLiberados: ['pedidos-na-cozinha'] }]);
    expect(marcadas(soCozinha)).toEqual(['/rodolfo/erp/valentins/pedidos-na-cozinha']);
    expect(areasMarcadas(soCozinha)).toEqual(['pedidos-na-cozinha']);
    // A marca não tira nem muda nada: as mesmas áreas, abas e destinos de quando tudo está liberado.
    const tudo = comParceiroAtual(navegacaoDoNivel1(), base, [{ slug: 'valentins', nome: 'Valentins', naoLiberados: [] }]);
    const semMarca = (nav: ReturnType<typeof navegacaoDoNivel1>) =>
      nav.modulos.map((m) => [m.chave, m.href, m.grupos.flatMap((g) => g.itens.map((i) => i.href))]);
    expect(semMarca(soCozinha)).toEqual(semMarca(tudo));
    expect(marcadas(tudo)).toEqual([]);

    // Nada liberado: Consultoria e cozinha marcadas; Integração NÃO (a Central é informativa e abre pela permissão, decisão 539).
    const nada = comParceiroAtual(navegacaoDoNivel1(), base, [{ slug: 'valentins', nome: 'Valentins', naoLiberados: [...MODULOS_COM_LIBERACAO] }]);
    expect(areasMarcadas(nada)).toEqual(['consultoria-de-delivery', 'pedidos-na-cozinha']);
    expect(nada.modulos.find((m) => m.chave === 'integracao')?.naoLiberado).toBeUndefined();

    // Falta de dado não vira estado: sem a lista (leitura que falhou), e com nome desconhecido na lista, nada é marcado.
    expect(marcadas(comParceiroAtual(navegacaoDoNivel1(), base, [{ slug: 'valentins', nome: 'Valentins' }]))).toEqual([]);
    expect(marcadas(comParceiroAtual(navegacaoDoNivel1(), base, [{ slug: 'valentins', nome: 'Valentins', naoLiberados: ['kds', 'x'] }]))).toEqual([]);
    // A lista de um parceiro não marca o menu de outro.
    const outro = comParceiroAtual(navegacaoDoNivel1(), '/rodolfo/erp/beta', [
      { slug: 'valentins', nome: 'Valentins', naoLiberados: [...MODULOS_COM_LIBERACAO] },
      { slug: 'beta', nome: 'Beta', naoLiberados: [] },
    ]);
    expect(marcadas(outro)).toEqual([]);

    expect(modulosNaoLiberados(new Set(['integracao']))).toEqual(['consultoria-de-delivery', 'pedidos-na-cozinha']);
    expect(modulosNaoLiberados(TODOS_OS_MODULOS_COM_LIBERACAO)).toEqual([]);
  });

  it('B0.1 parte 2 · a pessoa do parceiro nunca vê a marca (a aba de módulo não liberado nem entra no /erp dela)', () => {
    for (const perfil of ['DONO', 'GERENTE', 'OPERADOR'] as const) {
      for (const liberados of [NENHUM_MODULO_LIBERADO, TODOS_OS_MODULOS_COM_LIBERACAO, new Set<ModuloComLiberacao>(['consultoria-de-delivery'])]) {
        const nav = navegacaoDoParceiro(alcance({ perfilBase: perfil }), liberados);
        expect(nav.modulos.some((m) => m.naoLiberado)).toBe(false);
        expect(nav.modulos.flatMap((m) => [...m.grupos.flatMap((g) => g.itens), ...m.acoes]).some((i) => i.naoLiberado)).toBe(false);
      }
    }
    // O /erp não passa a lista: nenhuma chamada de `navegacaoDoParceiro` ou do hub do /erp marca módulo.
    const navDoErp = readFileSync(join('src', 'lib', 'erp', 'modulos.ts'), 'utf8');
    expect(navDoErp).toMatch(/modulos: modulosDoParceiro\(alcance, '\/erp', liberados\),/);
  });

  it('B0.1 parte 2 · o layout do Barney lê a liberação só para leitura, e liberar ou bloquear faz o menu ler de novo', () => {
    const layout = readFileSync(join('src', 'app', 'rodolfo', '(painel)', 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/exigirNivel1\(\)/);
    expect(layout).toMatch(/modulosLiberados\(leituraDoParceiro\(id\)\)/);
    expect(layout).not.toMatch(/doParceiro\(/);
    const hub = readFileSync(join('src', 'app', 'rodolfo', '(painel)', 'erp', '[slug]', 'page.tsx'), 'utf8');
    expect(hub).toMatch(/liberados \? new Set\(modulosNaoLiberados\(liberados\)\) : undefined/);
    // Revisão do PR 168: a falha da leitura não derruba o hub (abre sem a marca, como o menu) e fica no log,
    // só com o tipo do erro (nada do parceiro nem a mensagem).
    expect(hub).toMatch(/modulosLiberados\(cliente\)\.catch\(\(erro: unknown\) => \{/);
    expect(hub).toMatch(/console\.warn\('B0\.1 · início do parceiro no Barney sem a marca de liberação:', erro instanceof Error \? erro\.name : 'erro'\);\s*return null;/);
    // A leitura do layout corre junto com as outras (não depois), e a falha fica no log, sem dado do parceiro.
    expect(layout).toMatch(/parceirosDoShell\(\)\.then\(async \(ps\) => \[ps, await naoLiberadosDe\(/);
    expect(layout).toMatch(/console\.warn\('B0\.1 · menu do Barney sem a marca de liberação de um parceiro:'/);
    for (const acoes of [
      join('src', 'app', 'rodolfo', '(painel)', 'erp', '[slug]', 'pedidos-na-cozinha', 'actions.ts'),
      join('src', 'app', 'rodolfo', '(painel)', 'erp', '[slug]', 'consultoria-delivery', 'actions.ts'),
    ]) {
      expect(readFileSync(acoes, 'utf8')).toMatch(/revalidatePath\('\/rodolfo', 'layout'\)/);
    }
  });

  it('dentro de um parceiro, o catálogo "Em breve" do ERP dele vem depois das áreas (a mesma fonte do hub); fora, não', () => {
    const nav = navegacaoDoNivel1();
    const parceiros = [{ slug: 'valentins', nome: "Grupo Valentin's" }];
    // Fora de um parceiro: só Comercial, Clientes e Parceiros Flow, todos com tela.
    expect(nav.modulos.every((m) => m.href)).toBe(true);
    expect(comParceiroAtual(nav, '/rodolfo/leads', parceiros).modulos.filter((m) => !m.href)).toEqual([]);
    for (const caminho of ['/rodolfo/erp/valentins', '/rodolfo/erp/valentins/insumos']) {
      const dentro = comParceiroAtual(nav, caminho, parceiros);
      const emBreve = dentro.modulos.filter((m) => !m.href);
      // O mesmo catálogo do hub do parceiro, na mesma ordem, sempre depois dos módulos com tela.
      expect(emBreve).toEqual(modulosDoParceiro(ALCANCE_FLOWFOODS, '/rodolfo/erp/valentins', TODOS_OS_MODULOS_COM_LIBERACAO).filter((m) => !m.href));
      expect(emBreve.map((m) => m.nome)).toEqual(NOMES_EM_BREVE);
      expect(dentro.modulos.slice(-NOMES_EM_BREVE.length)).toEqual(emBreve);
      // Continuam fora da busca, das abas e do item ativo.
      const naBusca = [...telasDaNavegacao(dentro), ...acoesDaNavegacao(dentro)];
      for (const nome of NOMES_EM_BREVE) expect(naBusca.some((t) => t.rotulo === nome || t.modulo === nome), nome).toBe(false);
      expect(itemAtivo(dentro, '/rodolfo/erp/valentins/crm-clube')).toBeNull();
    }
  });

  it('item ativo é o de maior prefixo (detalhe acende a lista; tela do parceiro acende a do parceiro)', () => {
    const nav = navegacaoDoNivel1();
    expect(itemAtivo(nav, '/rodolfo/leads/abc')?.item.rotulo).toBe('Leads');
    expect(itemAtivo(nav, '/rodolfo')).toBeNull();
    const dentro = comParceiroAtual(nav, '/rodolfo/erp/v/lojas', [{ slug: 'v', nome: 'V' }]);
    expect(itemAtivo(dentro, '/rodolfo/erp/v/lojas')?.item.href).toBe('/rodolfo/erp/v/lojas');
    // O hub do parceiro é o Início da operação (como o /erp): não acende aba.
    expect(itemAtivo(dentro, '/rodolfo/erp/v')).toBeNull();
    expect(dentro.inicio.href).toBe('/rodolfo/erp/v');
  });

  it('busca ⌘K do parceiro só lista telas permitidas', () => {
    const operador = telasDaNavegacao(navegacaoDoParceiro(alcance({ perfilBase: 'OPERADOR' }), NENHUM_MODULO_LIBERADO)).map((t) => t.href);
    expect(operador).not.toContain('/erp/equipe');
    expect(operador).not.toContain('/erp/historico');
  });

  it('iniciais do avatar', () => {
    expect(iniciais('Rodolfo Cavalcante')).toBe('RC');
    expect(iniciais('ana')).toBe('AN');
    expect(iniciais('  ')).toBe('?');
  });
});

describe('ERP 1.1 · visão (Rede Completa ↔ loja) nunca concede', () => {
  const lojas = [
    { id: 'tij', nome: 'Tijuca', ativa: true },
    { id: 'pen', nome: 'Penha', ativa: true },
  ];
  const rede = alcance({ perfilBase: 'GERENTE' });
  const n3 = alcance({ perfilBase: 'GERENTE', redeInteira: false, lojaIds: ['pen'] });

  it('rede inteira: Rede Completa + lojas; padrão é a rede', () => {
    expect(opcoesDeVisao(rede, lojas).map((o) => o.valor)).toEqual(['rede', 'tij', 'pen']);
    expect(resolverVisao('p1', rede, lojas, undefined).visao).toEqual({ tipo: 'rede' });
    expect(resolverVisao('p1', rede, lojas, 'p1:tij').visao).toEqual({ tipo: 'loja', lojaId: 'tij', nome: 'Tijuca' });
  });

  it('N3: sem Rede Completa, só as lojas do vínculo (mesmo que a lista traga outra)', () => {
    expect(opcoesDeVisao(n3, lojas).map((o) => o.valor)).toEqual(['pen']);
    expect(resolverVisao('p1', n3, lojas, 'p1:rede').valor).toBe('pen');
  });

  it('cookie forjado (loja fora do alcance), de outro parceiro ou lixo cai na primeira opção permitida', () => {
    expect(resolverVisao('p1', n3, lojas, 'p1:tij').valor).toBe('pen');
    expect(resolverVisao('p1', rede, lojas, 'p2:tij').valor).toBe('rede');
    expect(resolverVisao('p1', rede, lojas, 'lixo').valor).toBe('rede');
    expect(resolverVisao('p1', rede, lojas, 'p1:').valor).toBe('rede');
    expect(escolhaDoCookie('p1', valorDoCookieDeVisao('p1', 'tij'))).toBe('tij');
  });

  it('N3 sem loja nenhuma: visão "nenhuma", sem inventar', () => {
    const vazio = alcance({ perfilBase: 'OPERADOR', redeInteira: false, lojaIds: [] });
    const r = resolverVisao('p1', vazio, lojas, 'p1:tij');
    expect(r.visao).toEqual({ tipo: 'nenhuma' });
    expect(rotuloDaVisao(r.visao)).toBe('Sem loja no seu acesso');
  });

  it('escolhaPermitida recusa loja fora do alcance, "rede" sem a rede e valor que não é texto', () => {
    expect(escolhaPermitida(n3, lojas, 'tij')).toBe(false);
    expect(escolhaPermitida(n3, lojas, 'rede')).toBe(false);
    expect(escolhaPermitida(n3, lojas, 'pen')).toBe(true);
    expect(escolhaPermitida(rede, lojas, { valor: 'rede' })).toBe(false);
  });
});

// A action de verdade (src/app/erp/actions.ts), com o contexto e o cookie
// trocados: o que ela decide é o que vale, venha a chamada de onde vier.
const estado = vi.hoisted(() => ({
  ctx: null as unknown,
  lojas: [] as { id: string; nome: string; ativa: boolean }[],
  gravados: [] as [string, string][],
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/headers', () => ({
  cookies: () => ({ set: (n: string, v: string) => estado.gravados.push([n, v]), get: () => undefined }),
  headers: () => new Headers(),
}));
vi.mock('@/lib/erp/sessao', () => ({ aparelhoAtual: () => 'Teste' }));
vi.mock('@/lib/erp/contexto', async () => {
  const { recusaDaAcao, exigirPermissao, pode } = await import('@/lib/erp/permissoes');
  return {
    exigirParceiroDaSessao: async () => estado.ctx,
    exigirPessoa: async () => ({}),
    visaoDaRequisicao: async () => ({ lojas: estado.lojas }),
    recusaDaAcao,
    exigirPermissao,
    pode,
  };
});

describe('ERP 1.1 · actions do shell no servidor', () => {
  beforeEach(() => {
    estado.gravados = [];
    estado.lojas = [{ id: 'pen', nome: 'Penha', ativa: true }];
  });

  it('acaoEscolherVisao recusa loja fora do alcance e NÃO grava o cookie; aceita a do alcance', async () => {
    const { acaoEscolherVisao } = await import('@/app/erp/actions');
    estado.ctx = {
      parceiro: { id: 'p1' },
      alcance: alcance({ perfilBase: 'GERENTE', redeInteira: false, lojaIds: ['pen'] }),
    };
    expect(await acaoEscolherVisao('tij')).toEqual({ ok: false, mensagem: 'Essa loja não está no seu acesso.' });
    expect(await acaoEscolherVisao('rede')).toMatchObject({ ok: false });
    expect(estado.gravados).toEqual([]);
    expect(await acaoEscolherVisao('pen')).toEqual({ ok: true });
    expect(estado.gravados).toEqual([['ff_visao', 'p1:pen']]);
  });

  it('acaoBuscarNoErp: quem não tem "ver insumos"/"ver fichas" recebe lista vazia sem consulta', async () => {
    const { acaoBuscarNoErp } = await import('@/app/erp/actions');
    const consultas: unknown[] = [];
    const registra = (q: unknown) => (consultas.push(q), []);
    estado.ctx = {
      parceiro: { id: 'p1' },
      alcance: alcance({ perfilBase: null, perfilProprio: ['lojas.ver'] }),
      cliente: { insumo: { findMany: registra }, fichaTecnica: { findMany: registra } },
    };
    expect(await acaoBuscarNoErp('arroz')).toEqual([]);
    expect(consultas).toEqual([]);
    estado.ctx = {
      parceiro: { id: 'p1' },
      alcance: alcance({ perfilBase: 'OPERADOR' }),
      cliente: {
        insumo: {
          findMany: async (q: unknown) => (
            consultas.push(q),
            [{ id: 'i1', nome: 'Arroz', unidade: 'KG', ativo: false }]
          ),
        },
        fichaTecnica: {
          findMany: async (q: unknown) => (
            consultas.push(q),
            [{ id: 'f1', nome: 'Arroz da casa', tipo: 'PRE_PREPARO', ativa: true }]
          ),
        },
      },
    };
    // L.2: a busca de insumo acha pelos ids de uma consulta SQL (sem acento) e lê o cadastro por eles.
    const cl = (estado.ctx as unknown as { cliente: Record<string, unknown> }).cliente;
    cl.sql = async () => [{ id: 'i1' }];
    cl.transacao = async (fn: (c: unknown) => unknown) => fn(cl);
    expect(await acaoBuscarNoErp('arroz')).toEqual([
      { tipo: 'insumo', rotulo: 'Arroz', detalhe: 'Insumo · Quilo', href: '/erp/insumos/i1', desativado: true },
      { tipo: 'ficha', rotulo: 'Arroz da casa', detalhe: 'Ficha técnica · Pré-preparo', href: '/erp/fichas/f1', desativado: false },
    ]);
    expect(consultas).toHaveLength(2);
    // UX.9: achar não mostra dinheiro: nenhum resultado traz R$, custo, preço nem margem.
    expect(JSON.stringify(await acaoBuscarNoErp('arroz'))).not.toMatch(/R\$|custo|pre[cç]o|margem/i);
  });
});

describe('ERP 1.1 · tema por cookie, sem tocar no site', () => {
  it('lerTema e lerMenuRecolhido', () => {
    expect(lerTema('claro')).toBe('claro');
    expect(lerTema('escuro')).toBe('escuro');
    expect(lerTema('sistema')).toBe('sistema');
    expect(lerTema('roxo')).toBe('sistema');
    expect(lerTema(undefined)).toBe('sistema');
    expect(lerMenuRecolhido('recolhido')).toBe(true);
    expect(lerMenuRecolhido('aberto')).toBe(false);
  });

  it('o layout raiz e a home não leem cookie nem carregam os tokens do shell (o / continua estático)', () => {
    for (const f of [join('src', 'app', 'layout.tsx'), join('src', 'app', 'page.tsx')]) {
      const txt = readFileSync(f, 'utf8');
      expect(txt, f).not.toMatch(/cookies\(|ff_tema|tokens\.css|AppShell|force-dynamic/);
    }
  });

  it('os tokens (e o tema) só entram pelos layouts do shell, do login do nível 1 e do /entrar', () => {
    const quem = arquivos('src').filter((f) => /import ['"][^'"]*tokens\.css['"]/.test(readFileSync(f, 'utf8')));
    expect(quem.sort()).toEqual(
      [
        join('src', 'app', 'entrar', 'layout.tsx'),
        join('src', 'app', 'rodolfo', '(acesso)', 'layout.tsx'),
        join('src', 'components', 'erp', 'shell', 'AppShell.tsx'),
      ].sort(),
    );
  });
});

function arquivos(dir: string): string[] {
  let out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out = out.concat(arquivos(p));
    else if (/\.(ts|tsx|css)$/.test(n)) out.push(p);
  }
  return out;
}

describe('ERP 1.1 · rotas dentro e fora do shell', () => {
  const RODOLFO = join('src', 'app', 'rodolfo');

  it('login e definição de senha ficam FORA do shell (grupo próprio, sem AppShell)', () => {
    for (const p of ['login', 'setup']) {
      expect(existsSync(join(RODOLFO, '(acesso)', p, 'page.tsx'))).toBe(true);
      expect(existsSync(join(RODOLFO, '(painel)', p))).toBe(false);
      expect(existsSync(join(RODOLFO, p))).toBe(false);
    }
    expect(readFileSync(join(RODOLFO, '(acesso)', 'layout.tsx'), 'utf8')).not.toMatch(/AppShell/);
    expect(readFileSync(join(RODOLFO, 'layout.tsx'), 'utf8')).not.toMatch(/AppShell|exigirNivel1/);
  });

  it('o shell está no /erp e no /rodolfo/(painel); /entrar e /portal não usam', () => {
    expect(readFileSync(join('src', 'app', 'erp', 'layout.tsx'), 'utf8')).toMatch(/<AppShell/);
    expect(readFileSync(join(RODOLFO, '(painel)', 'layout.tsx'), 'utf8')).toMatch(/<AppShell/);
    for (const d of [join('src', 'app', 'entrar'), join('src', 'app', 'portal')]) {
      for (const f of arquivos(d)) expect(readFileSync(f, 'utf8'), f).not.toMatch(/AppShell|components\/erp\/shell/);
    }
  });

  it('o middleware continua liberando o login e a definição de senha sem sessão', () => {
    const mw = readFileSync(join('src', 'middleware.ts'), 'utf8');
    expect(mw).toMatch(/new Set\(\['\/rodolfo\/login', '\/rodolfo\/setup'\]\)/);
  });

  it('toda página do shell do nível 1 confere a sessão (exigirNivel1 ou exigirParceiro)', () => {
    const confere = (t: string) => /exigirNivel1\(|exigirParceiro\(/.test(t);
    const semComentario = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').trim();
    const faltam = arquivos(join(RODOLFO, '(painel)'))
      .filter((f) => f.endsWith('page.tsx'))
      .filter((f) => {
        const t = readFileSync(f, 'utf8');
        if (confere(t)) return false;
        // Janela de módulo (decisão 526): a página interceptada só reexporta a página da rota, que tem de conferir a sessão...
        const alvo = /^export \{ default \} from '@\/(app\/rodolfo\/[^']+\/page)';$/m.exec(t);
        if (alvo && f.replace(/\\/g, '/').includes('/@janela/')) return !confere(readFileSync(join('src', `${alvo[1]}.tsx`), 'utf8'));
        // ...e a rota vazia do espaço da janela não desenha nem consulta nada.
        const vazia = /^export default function \w+\(\) \{\s*return null;\s*\}$/.test(semComentario(t));
        return !(vazia && f.replace(/\\/g, '/').includes('/@janela/'));
      });
    expect(faltam).toEqual([]);
  });
});

describe('ERP 1.1 · Regra Nº 2: um design system só, sem kit velho', () => {
  const telas = [
    ...arquivos(join('src', 'app', 'rodolfo')),
    ...arquivos(join('src', 'app', 'erp')),
    ...arquivos(join('src', 'components', 'erp')),
  ].filter((f) => f.endsWith('.tsx'));

  it('nenhuma cor fixa em classe nas telas do shell (só tokens: claro e escuro)', () => {
    const furos = telas.filter((f) =>
      /bg-\[#|text-\[#|border-\[#|text-surface|bg-surface|white\/\[|bg-white\/|border-white\/|bg-footer|text-bright|bg-black\//.test(
        readFileSync(f, 'utf8'),
      ),
    );
    expect(furos).toEqual([]);
  });

  it('nenhuma rota importa de outra rota (telas compartilhadas moram em src/components/erp)', () => {
    const furos = arquivos('src')
      .filter((f) => !f.startsWith(join('src', 'app', 'rodolfo')))
      .filter((f) => /@\/app\/rodolfo\//.test(readFileSync(f, 'utf8')));
    expect(furos).toEqual([]);
  });

  it('os kits visuais antigos não existem mais (sem shim, sem re-export)', () => {
    for (const f of [
      'src/app/rodolfo/ui.tsx',
      'src/app/rodolfo/botoes.tsx',
      'src/app/rodolfo/logout-button.tsx',
      'src/app/rodolfo/erp/ui.tsx',
      'src/app/rodolfo/erp/campos.tsx',
      'src/app/rodolfo/erp/abas.tsx',
      'src/app/erp/abas.tsx',
      'src/app/entrar/marca.tsx',
    ]) {
      expect(existsSync(f), f).toBe(false);
    }
  });
});

describe('decisão 475 · o painel do "…" da trilha abre em posição fixa, dentro da tela', () => {
  it('8 px abaixo do botão, alinhado à esquerda dele, sem passar das bordas', async () => {
    const { posicaoDoPainelFixo } = await import('@/components/erp/shell/Popover');
    expect(posicaoDoPainelFixo({ left: 126, bottom: 52 }, 256, 820)).toEqual({ top: 60, left: 126 });
    // Perto da borda direita: encosta a 12 px dela.
    expect(posicaoDoPainelFixo({ left: 700, bottom: 52 }, 256, 820)).toEqual({ top: 60, left: 552 });
    // Perto da esquerda: 12 px de folga.
    expect(posicaoDoPainelFixo({ left: 2, bottom: 52 }, 256, 820)).toEqual({ top: 60, left: 12 });
    // Tela mais estreita que o painel: fica na folga da esquerda.
    expect(posicaoDoPainelFixo({ left: 100, bottom: 52 }, 256, 200)).toEqual({ top: 60, left: 12 });
  });
});
