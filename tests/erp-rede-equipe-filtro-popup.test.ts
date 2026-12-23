/**
 * FILTRO-POPUP (decisão 551) em Rede e Equipe: o histórico de alterações (tipo de registro) e a equipe (setor), no ERP e no
 * Barney. O diálogo é montado aberto para conferir o GET sem navegador nem banco.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { destinoDoFiltro, FiltroDaRede, mesmaSelecao } from '@/components/erp/telas/historico/filtro-da-rede';
import { TelaHistorico } from '@/components/erp/telas/historico/tela-historico';
import { TelaEquipe } from '@/components/erp/telas/equipe/tela-equipe';
import type { LinhaDeAcesso } from '@/lib/erp/credenciais';
import { ALCANCE_FLOWFOODS, type Alcance, type Setor } from '@/lib/erp/permissoes';

const consulta = vi.hoisted(() => ({ busca: '' }));
vi.mock('next/navigation', () => ({ usePathname: () => '/erp/equipe', useSearchParams: () => new URLSearchParams(consulta.busca), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));
vi.mock('@/components/erp/ui/filtro-popup', () => ({
  BotaoFiltro: ({ id, children }: { id: string; children: ReactNode }) => createElement('dialog', { id, open: true }, children),
}));

describe('Filtro da rede', () => {
  it('monta o endereço só com valores preenchidos e sem interrogação ao limpar', () => {
    const dados = new FormData();
    dados.set('setor', '');
    expect(destinoDoFiltro('/erp/equipe', dados)).toBe('/erp/equipe');
    dados.set('entidade', 'Nota & entrada');
    expect(destinoDoFiltro('/erp/historico', dados)).toBe('/erp/historico?entidade=Nota+%26+entrada');
  });

  it('a mesma seleção não navega: compara os campos do filtro, sem contar a aba; valor inválido no endereço é outra seleção', () => {
    const dados = new FormData();
    const igual = (setor: string, search: string, pathname = '/erp/equipe') => {
      dados.set('setor', setor);
      return mesmaSelecao('/erp/equipe', dados, { pathname, search });
    };
    expect(igual('COZINHA', '?setor=COZINHA')).toBe(true);
    expect(igual('COZINHA', '?ver=pessoas&setor=COZINHA')).toBe(true);
    expect(igual('', '')).toBe(true);
    expect(igual('', '?ver=pessoas')).toBe(true);
    expect(igual('COZINHA', '?setor=SALAO')).toBe(false);
    expect(igual('COZINHA', '?setor=COZINHA&setor=SALAO')).toBe(false);
    expect(igual('', '?setor=&setor=SALAO')).toBe(false);
    expect(igual('COZINHA', '')).toBe(false);
    expect(igual('', '?setor=INVALIDO')).toBe(false);
    expect(igual('COZINHA', '?setor=COZINHA', '/erp/historico')).toBe(false);
  });

  // A navegação está simulada. Inspecionamos o limite do pop-up antes que o HTML perca os eventos do React.
  const filtro = () => FiltroDaRede({ id: 'equipe-filtro', acao: '/erp/equipe', children: null });

  it.each(['onCancel', 'onClose'] as const)('%s não chega à janela de módulo', (evento) => {
    const parar = vi.fn();
    filtro().props[evento]({ stopPropagation: parar });
    expect(parar).toHaveBeenCalledTimes(1);
  });

  it('muda a chave que fecha o pop-up quando a consulta muda, sem remontar o botão', () => {
    try {
      const antes = filtro().props.children;
      consulta.busca = 'setor=COZINHA';
      const depois = filtro().props.children;
      expect(antes.props.fecharAoMudar).toBe('');
      expect(depois.props.fecharAoMudar).toBe('setor=COZINHA');
      expect(depois.key).toBe(antes.key);
    } finally {
      consulta.busca = '';
    }
  });
});

function separar(html: string, caminho: string) {
  const janelas = html.match(/<dialog\b[\s\S]*?<\/dialog>/g) ?? [];
  expect(janelas).toHaveLength(1);
  const popup = janelas[0]!;
  const fora = html.replace(popup, '');
  const form = /<form\b[^>]*>/.exec(popup)?.[0] ?? '';
  expect(form).toContain(` action="${caminho}"`);
  // Na janela de módulo do Barney, formulário GET marcado como filtro não conta como alteração não salva.
  expect(form).toContain(' method="get"');
  expect(form).toContain(' data-filtro=""');
  expect(popup).toContain('data-rodape-do-dialogo');
  expect(popup).toContain('Aplicar filtros');
  return { popup, fora };
}

const opcoesDe = (popup: string, nome: string) => {
  const select = new RegExp(`<select[^>]*name="${nome}"[^>]*>([\\s\\S]*?)</select>`).exec(popup)?.[1] ?? '';
  return [...select.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
};

describe.each(['/erp/historico', '/rodolfo/erp/teste/historico'])('Histórico de alterações em %s', (hrefBase) => {
  it('o tipo de registro vai para o pop-up; fora dele, o que vale', () => {
    const { popup, fora } = separar(renderToStaticMarkup(createElement(TelaHistorico, { linhas: [], entidade: 'Loja', hrefBase, verFaturamento: true, verDre: true })), hrefBase);
    expect(popup).toMatch(/<option value="Loja" selected="">Lojas<\/option>/);
    expect(opcoesDe(popup, 'entidade')).toContain('FaturamentoLancamento');
    expect(opcoesDe(popup, 'entidade')).toContain('Despesa');
    expect(popup).toContain(`href="${hrefBase}"`);
    expect(fora).toContain('Alterações de: Lojas');
    expect(fora).not.toMatch(/<select|<a [^>]*href="[^"]*\?entidade=/);
  });

  it('sem ver faturamento nem DRE, essas opções nem aparecem; sem filtro, sem Limpar', () => {
    const { popup, fora } = separar(renderToStaticMarkup(createElement(TelaHistorico, { linhas: [], entidade: undefined, hrefBase })), hrefBase);
    const opcoes = opcoesDe(popup, 'entidade');
    expect(opcoes).not.toContain('FaturamentoLancamento');
    expect(opcoes).not.toContain('Despesa');
    expect(opcoes[0]).toBe('');
    expect(popup).toMatch(/<option value="" selected="">Tudo<\/option>/);
    expect(popup).not.toContain('>Limpar<');
    expect(fora).toContain('Alterações de: Tudo');
  });
});

function pessoa(id: string, nome: string, setores: Setor[]): LinhaDeAcesso {
  return {
    acessoId: id,
    usuarioId: 'u-' + id,
    nome,
    email: `${id}@exemplo.test`,
    status: 'ATIVO',
    senhaDefinida: true,
    ultimoLogin: null,
    rostos: 0,
    linkValeAte: null,
    criadoEm: new Date('2026-12-01T12:00:00Z'),
    perfilBase: null,
    perfilId: null,
    perfilRotulo: 'Operador',
    setores,
    redeInteira: true,
    lojaIds: [],
    permissoesExtras: [],
    permissoesRemovidas: [],
    alcance: ALCANCE_FLOWFOODS,
  } as unknown as LinhaDeAcesso;
}

const nada = async () => ({}) as never;
const acoes = { criar: nada, atualizar: nada, gerarLink: nada, desativar: nada, reativar: nada, salvarPerfil: nada, excluirPerfil: nada };
const pessoas = [pessoa('a', 'Ana', ['COZINHA']), pessoa('b', 'Beto', ['SALAO']), pessoa('c', 'Caio', [])];

function equipe(hrefBase: string, setor?: string, outras?: { pessoas?: LinhaDeAcesso[]; alcance?: Alcance; lojas?: { id: string; nome: string; ativa: boolean }[] }) {
  return renderToStaticMarkup(
    createElement(TelaEquipe, {
      aba: 'pessoas',
      hrefBase,
      setor,
      pessoas: outras?.pessoas ?? pessoas,
      perfis: [],
      lojas: outras?.lojas ?? [],
      ator: { alcance: outras?.alcance ?? ALCANCE_FLOWFOODS, acessoId: null },
      acoes,
      bloqueio: null,
    }),
  );
}

describe.each(['/erp/equipe', '/rodolfo/erp/teste/equipe'])('Equipe em %s', (hrefBase) => {
  it('o setor vai para o pop-up só com os setores em uso; a lista segue filtrada', () => {
    const { popup, fora } = separar(equipe(hrefBase, 'COZINHA'), hrefBase);
    expect(opcoesDe(popup, 'setor')).toEqual(['', 'COZINHA', 'SALAO']);
    expect(popup).toMatch(/<option value="COZINHA" selected="">Cozinha<\/option>/);
    expect(popup).toContain(`href="${hrefBase}"`);
    expect(fora).toContain('Setor: Cozinha');
    expect(fora).toContain('Ana');
    expect(fora).not.toContain('Beto');
    expect(fora).not.toMatch(/href="[^"]*\?setor=/);
  });

  it('setor do link sem ninguém continua escolhido, na ordem dos setores, com o vazio e o Limpar', () => {
    const comEstoque = [...pessoas, pessoa('d', 'Duda', ['ESTOQUE'])];
    const { popup, fora } = separar(equipe(hrefBase, 'ADMINISTRATIVO', { pessoas: comEstoque }), hrefBase);
    expect(opcoesDe(popup, 'setor')).toEqual(['', 'COZINHA', 'SALAO', 'ADMINISTRATIVO', 'ESTOQUE']);
    expect(popup).toMatch(/<option value="ADMINISTRATIVO" selected="">Administrativo<\/option>/);
    expect(popup).toContain(`href="${hrefBase}"`);
    expect(fora).toContain('Ninguém de Administrativo ainda.');
  });

  it('sem setor: todos aparecem e não há Limpar', () => {
    const { popup, fora } = separar(equipe(hrefBase), hrefBase);
    expect(popup).toMatch(/<option value="" selected="">Todos os setores<\/option>/);
    expect(popup).not.toContain('>Limpar<');
    expect(fora).toContain('Setor: Todos os setores');
    for (const nome of ['Ana', 'Beto', 'Caio']) expect(fora).toContain(nome);
  });

  it('quem só vê algumas lojas: o setor de quem não aparece não vira opção', () => {
    const daOutraLoja = { ...pessoa('b', 'Beto', ['SALAO']), redeInteira: false, lojaIds: ['loja-2'] } as LinhaDeAcesso;
    const daMinha = { ...pessoa('a', 'Ana', ['COZINHA']), redeInteira: false, lojaIds: ['loja-1'] } as LinhaDeAcesso;
    const alcance: Alcance = { ...ALCANCE_FLOWFOODS, nivel: 'LOJA', lojas: ['loja-1'] };
    const { popup, fora } = separar(equipe(hrefBase, undefined, { pessoas: [daMinha, daOutraLoja], alcance, lojas: [{ id: 'loja-1', nome: 'Loja 1', ativa: true }] }), hrefBase);
    expect(opcoesDe(popup, 'setor')).toEqual(['', 'COZINHA']);
    expect(fora).toContain('Ana');
    expect(fora).not.toContain('Beto');
  });
});
