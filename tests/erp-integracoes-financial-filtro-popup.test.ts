import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TelaConferenciaFinancial } from '@/components/erp/telas/integracoes/tela-conferencia-financial';
import { CamposDaConexaoFinancial } from '@/components/erp/telas/integracoes/filtro-conferencia-financial';
import { ALCANCE_FLOWFOODS, type Alcance } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { lerConferenciaFinancial, type ResultadoConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';

vi.mock('@/lib/integracoes/core/conferencia-financial', () => ({ lerConferenciaFinancial: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
const estado = vi.hoisted(() => ({ aberto: false }));
vi.mock('@/components/erp/ui/Dialogo', async original => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) => createElement(Dialogo, {
    ...props, aberto: props.aberto || (props.id === 'financial-filtro' && estado.aberto),
  }) };
});

const loja = { id: 'l1', nome: 'Loja Norte' };
const origem = { conexaoId: 'leitura', nomeMarca: 'Marca Norte', nomeConexao: 'Unidade A' };
const filtroEventos = { origens: [origem], conexaoId: 'leitura', antes: 'leitura-anterior', proxima: 'outra-leitura' };
const consulta: Extract<ResultadoConferenciaFinancial, { ok: true }> = {
  ok: true, loja, lojas: [loja, { id: 'l2', nome: 'Loja Sul' }], competencia: '2026-06', ambiente: 'PRODUCAO',
  fonteMensal: 'SEM_DADOS', evidenciasEventos: [], tentativasColeta: [], filtroEventos,
  recibos: { total: 0, pagina: 1, paginas: 0, itens: [] },
  conexoes: [
    { id: 'leitura', nome: 'Unidade A', estado: 'ATIVA', estadoFinancial: 'ATIVO' },
    { id: 'envio', nome: 'Unidade B', estado: 'ATIVA', estadoFinancial: 'AUTORIZADO' },
  ],
};
const ler = vi.mocked(lerConferenciaFinancial);
const parceiro = { id: 'parceiro-qa', homologacaoDeIntegracao: false };
const cliente = doParceiro(parceiro.id);
const acesso: Alcance = { nivel: 'LOJA', lojas: ['l1', 'l2'], permissoes: new Set(['integracao.ver', 'faturamento.ver']) };
const buscaAtual = { loja: 'l1', competencia: '2026-06', conexao: 'envio', fonteLeitura: 'leitura', antesLeitura: 'leitura-anterior' };

beforeEach(() => {
  estado.aberto = true;
  // Julho em São Paulo, mesmo quando o servidor já está em agosto no UTC.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-01T01:10:00Z'));
  ler.mockReset();
});
afterEach(() => { vi.useRealTimers(); });

async function renderizar(central: string, resultado: ResultadoConferenciaFinancial = consulta, busca: Record<string, string> = buscaAtual) {
  ler.mockResolvedValue(resultado);
  const alcance = central.startsWith('/erp/') ? acesso : ALCANCE_FLOWFOODS;
  const ctx = { cliente, alcance, parceiro: { ...parceiro, homologacaoDeIntegracao: resultado.ok && resultado.ambiente === 'TEST' } };
  const html = renderToStaticMarkup(await TelaConferenciaFinancial({ ctx, central, busca })).replaceAll('&amp;', '&');
  const popup = html.match(/<dialog id="financial-filtro"[^>]*>([\s\S]*?)<\/dialog>/)?.[1] ?? '';
  return { html, popup };
}

describe.each(['/erp/integracoes', '/rodolfo/integracoes/redeqa'])('Conferência iFood em %s', central => {
  const base = central + '/financial';

  it('reúne os filtros num botão e deixa o histórico e a volta à loja visíveis', async () => {
    estado.aberto = false;
    const { html } = await renderizar(central);
    expect(html.match(/>Filtro<\/button>/g)).toHaveLength(1);
    expect(html).toMatch(/<button\b[^>]*aria-expanded="false"[^>]*aria-controls="financial-filtro"[^>]*bg-acao[^>]*>Filtro<\/button>/);
    expect(html).not.toMatch(/<select\b|type="month"|Aplicar filtros|>Consultar<\/button>/);
    expect(html).toContain('Loja Norte · junho de 2026 · Produção · Marca Norte · Unidade A');
    expect(html).toContain('href="' + central + '?loja=l1"');
    const retorno = base + '?loja=l1&competencia=2026-06&conexao=envio&fonteLeitura=leitura';
    expect(html).toContain('href="' + retorno + '#leituras-api"');
    expect(html).toContain('href="' + retorno + '&antesLeitura=outra-leitura#leituras-api"');
    expect(html).not.toContain('Coleta automática');
  });

  it('mantém leitura e envio independentes e descarta cursores no novo GET', async () => {
    const { popup } = await renderizar(central);
    expect(popup.match(/<form\b/g)).toHaveLength(1);
    expect(popup).toContain('action="' + base + '"');
    expect(popup).toContain('method="get"');
    expect(popup).toContain('name="loja"');
    expect(popup).toContain('value="l1" selected="">Loja Norte');
    expect(popup).toContain('value="l2">Loja Sul');
    expect(popup).toMatch(/<input\b[^>]*type="month"[^>]*name="competencia"[^>]*value="2026-06"/);
    expect(popup).toContain('name="fonteLeitura"');
    expect(popup).toContain('value="leitura" selected="">Marca Norte · Unidade A');
    expect(popup).toContain('type="hidden" name="conexao" value="envio"');
    expect(popup).not.toMatch(/name="(antesLeitura|pagina|recibo|arquivo|manifesto)"|multipart\/form-data/);
    expect(popup).toContain('href="' + base + '?loja=l1&conexao=envio&fonteLeitura=*"');
    expect(popup).toContain('data-rodape-do-dialogo');
    expect(popup).toContain('>Aplicar filtros</button>');
  });

  it('respeita a competência local padrão e o asterisco que impede usar o envio como leitura', async () => {
    const todas = { origens: [origem], conexaoId: null, antes: null, proxima: null };
    const { popup } = await renderizar(central, { ...consulta, competencia: '2026-07', filtroEventos: todas },
      { loja: 'l1', conexao: 'envio', fonteLeitura: '*' });
    expect(ler.mock.calls[0][3]).toEqual({ lojaId: 'l1', competencia: undefined });
    expect(popup).toContain('value="*" selected="">Todas as origens');
    expect(popup).not.toContain('>Limpar');
    const semOrigens = await renderizar(central, { ...consulta, filtroEventos: { ...todas, origens: [] } },
      { loja: 'l1', conexao: 'envio', fonteLeitura: '*' });
    expect(semOrigens.popup).not.toContain('id="financial-origem"');
    expect(semOrigens.popup).toContain('type="hidden" name="fonteLeitura" value="*"');
  });

  it('não apresenta uma origem sem autorização como se todas já estivessem selecionadas', async () => {
    const { popup, html } = await renderizar(central, {
      ...consulta, filtroEventos: { ...filtroEventos, origens: [], antes: null, proxima: null },
    });
    expect(html).toContain('Confira a autorização da origem.');
    expect(popup).toMatch(/<select[^>]*name="fonteLeitura"[^>]*required=""/);
    expect(popup).toMatch(/<option[^>]*value=""[^>]*disabled=""[^>]*selected=""[^>]*>Origem indisponível/);
    expect(popup).not.toContain('value="leitura"');
    expect(popup).not.toContain('value="*" selected=""');
  });

  it('no ambiente de teste só consulta loja e competência, preservando a conexão dos arquivos', async () => {
    const { popup, html } = await renderizar(central, { ...consulta, ambiente: 'TEST', filtroEventos: null },
      { loja: 'l1', competencia: '2026-06', conexao: 'envio' });
    expect(popup).toContain('href="' + base + '?loja=l1&conexao=envio"');
    expect(popup).toContain('type="hidden" name="conexao" value="envio"');
    expect(html).not.toMatch(/fonteLeitura|Coleta automática|Leituras da API Financial Events/);
  });

  it('preserva o aviso de acesso e não oferece opções de loja quando a consulta falha', async () => {
    const { html } = await renderizar(central, { ok: false, motivo: 'sem-permissao', mensagem: 'Loja indisponível.' });
    expect(html).toContain('Loja indisponível.');
    expect(html).toContain('href="' + base + '"');
    expect(html).not.toMatch(/financial-filtro|<option|Loja Norte|Marca Norte/);
  });
});

it('retira tanto a marca de leitura quanto o destino de envio quando a loja do rascunho muda', () => {
  const campos = (mesmaLoja: boolean) => renderToStaticMarkup(createElement(CamposDaConexaoFinancial, {
    mesmaLoja, conexao: 'envio', leituras: { origem: 'leitura', opcoes: [{ id: 'leitura', rotulo: 'Marca Norte' }] },
  }));
  expect(campos(true)).toContain('value="leitura" selected="">Marca Norte');
  expect(campos(true)).toContain('name="conexao" value="envio"');
  expect(campos(false)).toContain('Aplique a nova loja');
  expect(campos(false)).not.toMatch(/<input|<select|Marca Norte/);
});
