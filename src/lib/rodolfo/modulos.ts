/**
 * Módulos do nível 1 (o Rodolfo, FlowFoods) no shell — puro, testável.
 *
 * O Barney antigo (Hoje, Leads, Cadência, Inbox, Visitas, Métricas, Portal,
 * Config) e o ERP dos parceiros viram módulos do MESMO shell do /erp. As
 * telas continuam onde estavam (`/rodolfo/leads`...); só "Hoje" saiu de
 * `/rodolfo`, que agora é o hub. O nível 1 vê tudo: aqui não há filtro de
 * permissão (a sessão do /rodolfo já é o nível 1 — `exigirNivel1`).
 */

import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { TODOS_OS_MODULOS_COM_LIBERACAO, ehModuloComLiberacao } from '@/lib/erp/liberacao';
import { COR, modulosDoParceiro, type ModuloNav, type Navegacao } from '@/lib/erp/modulos';

export const ROTULO_PARCEIROS = 'Parceiros Flow';

export function modulosDoNivel1(): ModuloNav[] {
  return [
    {
      chave: 'comercial',
      nome: 'Comercial',
      subtitulo: 'Prospecção com o Barney',
      resumo: 'Prospecção Barney',
      icone: 'comercial',
      cor: COR.comercial,
      href: '/rodolfo/hoje',
      // Atalhos do Ctrl+K (decisão 469).
      acoes: [{ href: '/rodolfo/leads/importar', rotulo: 'Importar leads', icone: 'importar', subtitulo: 'Colar a planilha do ledsflowfoods' }],
      grupos: [
        {
          rotulo: 'Prospecção',
          icone: 'leads',
          itens: [
            { href: '/rodolfo/hoje', rotulo: 'Hoje', icone: 'hoje', subtitulo: 'Se o envio está rodando, e por quê' },
            { href: '/rodolfo/leads', rotulo: 'Leads', icone: 'leads', subtitulo: 'Base, filtros e importação' },
            {
              href: '/rodolfo/barney',
              rotulo: 'Cadência',
              icone: 'cadencia',
              subtitulo: 'Lote do dia, fila e aprovação',
            },
            // Era o módulo "Sistema", com esta tela só (decisão 469): ela só regula a prospecção, então mora aqui.
            { href: '/rodolfo/config', rotulo: 'Regras de envio', icone: 'config', subtitulo: 'Configuração: chave do disparo, janela e limites' },
          ],
        },
        {
          rotulo: 'Conversas',
          icone: 'inbox',
          itens: [
            {
              href: '/rodolfo/inbox',
              rotulo: 'Inbox',
              icone: 'inbox',
              subtitulo: 'Respostas classificadas, com rascunho',
            },
            { href: '/rodolfo/visitas', rotulo: 'Visita e Instagram', icone: 'visitas', subtitulo: 'Telefone fixo e Instagram' },
          ],
        },
        {
          rotulo: 'Resultado',
          icone: 'metricas',
          itens: [
            {
              href: '/rodolfo/metricas',
              rotulo: 'Métricas',
              icone: 'metricas',
              subtitulo: 'Funil, saúde do número e custo de IA',
            },
          ],
        },
      ],
    },
    {
      chave: 'clientes',
      nome: 'Clientes',
      subtitulo: 'Formulário inicial dos clientes',
      resumo: 'Formulário inicial',
      icone: 'clientes',
      cor: COR.clientes,
      href: '/rodolfo/portal',
      acoes: [],
      grupos: [
        {
          rotulo: 'Diagnóstico',
          icone: 'portal',
          itens: [
            {
              href: '/rodolfo/portal',
              rotulo: 'Portal do cliente',
              icone: 'portal',
              subtitulo: 'O que cada cliente já respondeu',
            },
          ],
        },
      ],
    },
    {
      chave: 'parceiros',
      nome: ROTULO_PARCEIROS,
      subtitulo: 'O ERP de cada parceiro',
      resumo: 'ERP dos parceiros',
      icone: 'parceiros',
      cor: COR.parceiros,
      href: '/rodolfo/erp',
      acoes: [{ href: '/rodolfo/onboarding/novo', rotulo: 'Cadastrar pedido manual', icone: 'novo', subtitulo: 'Quem chegou por outro caminho' }],
      grupos: [
        {
          rotulo: 'Parceiros',
          icone: 'parceiros',
          itens: [
            {
              href: '/rodolfo/erp',
              rotulo: 'Todos os parceiros',
              icone: 'parceiros',
              subtitulo: 'Lista e situação de cada um',
            },
            {
              href: '/rodolfo/onboarding',
              rotulo: 'Aguardando liberação',
              icone: 'acesso',
              subtitulo: 'Pedidos do site: ativar ou recusar',
            },
            // INT-1.8 (decisão 490): a Central de Integrações, só do nível 1.
            { href: '/rodolfo/integracoes', rotulo: 'Integrações', icone: 'canais', subtitulo: 'Apps do iFood, lojas ligadas e liberação', termos: ['iFood', 'Integração', 'Configurações', 'Configuração'] },
          ],
        },
      ],
    },
  ];
}

export function navegacaoDoNivel1(): Navegacao {
  return {
    inicio: { href: '/rodolfo', titulo: 'Início', subtitulo: 'O dia, o que precisa de você e os módulos' },
    rotuloDaArea: 'Barney',
    modulos: modulosDoNivel1(),
  };
}

/** Slug do parceiro aberto no caminho (`/rodolfo/erp/<slug>/...`), ou null. */
export function slugNoCaminho(caminho: string): string | null {
  const m = /^\/rodolfo\/erp\/([^/?#]+)/.exec(caminho);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * B0.1 · onde "Voltar ao Barney" leva: a ficha do mesmo parceiro na lista de Parceiros Flow (a linha dele, com situação,
 * lojas, marcas e insumos), e não o Início do Barney nem outro parceiro. O `?parceiro=` marca a linha; a âncora a mostra.
 */
export function fichaDoParceiroNoBarney(slug: string): string {
  return `/rodolfo/erp?parceiro=${encodeURIComponent(slug)}#${ancoraDoParceiro(slug)}`;
}

/** O `id` da linha do parceiro na lista de Parceiros Flow (o destino de `fichaDoParceiroNoBarney`). */
export function ancoraDoParceiro(slug: string): string {
  return `parceiro-${encodeURIComponent(slug)}`;
}

/**
 * B0.1 · menu único da operação. Dentro de um parceiro (`/rodolfo/erp/<slug>/...`), o nível 1 usa a MESMA navegação do
 * ERP do parceiro (`navegacaoDoParceiro`): mesmas áreas, na mesma ordem, com os mesmos nomes, ícones, grupos, abas e
 * ações, sob a base do parceiro. Muda a montagem do menu, não o catálogo: as áreas vêm de `modulosDoParceiro`, com o
 * alcance do nível 1 (as abas de módulo com liberação aparecem em qualquer parceiro, porque é ele quem libera; Integração
 * leva à Central do parceiro) e o catálogo "Em breve", como no hub. Comercial, Clientes e Parceiros Flow saem do menu da
 * operação e ficam na busca ⌘K (`viaBarney.gestao`); "Voltar ao Barney" leva à ficha do mesmo parceiro. As permissões não
 * mudam: cada página continua conferindo a sessão do nível 1 (`exigirParceiro`). Fora de um parceiro conhecido, a
 * navegação fica como está.
 *
 * Parte 2 (acesso indisponível): `naoLiberados` são os módulos com liberação que este parceiro NÃO tem liberados, lidos no
 * servidor. As abas deles continuam no menu do nível 1 (é por elas que ele libera), marcadas "Não liberado", para não se
 * confundirem com o "Em breve" (módulo sem tela) nem com um módulo em uso. Sem a lista, nada é marcado: falta de dado não
 * vira "liberado" nem "não liberado".
 */
export function comParceiroAtual(
  nav: Navegacao,
  caminho: string,
  parceiros: readonly { slug: string; nome: string; naoLiberados?: readonly string[] }[],
): Navegacao {
  const slug = slugNoCaminho(caminho);
  const parceiro = slug ? parceiros.find((p) => p.slug === slug) : undefined;
  if (!parceiro) return nav;
  const base = `/rodolfo/erp/${parceiro.slug}`;
  return {
    // O hub do parceiro, com o mesmo nome do Início do /erp (a Home analítica: "Analytics" é o nome curto do plano).
    inicio: { href: base, titulo: 'Áreas da Rede', subtitulo: `Hub de ${parceiro.nome}`, termos: ['Analytics'] },
    rotuloDaArea: 'ERP',
    modulos: modulosDoParceiro(
      ALCANCE_FLOWFOODS,
      base,
      TODOS_OS_MODULOS_COM_LIBERACAO,
      parceiro.naoLiberados ? new Set(parceiro.naoLiberados.filter(ehModuloComLiberacao)) : undefined,
    ),
    viaBarney: { parceiro: parceiro.nome, voltar: fichaDoParceiroNoBarney(parceiro.slug), gestao: nav.modulos, inicioDaGestao: nav.inicio },
  };
}
