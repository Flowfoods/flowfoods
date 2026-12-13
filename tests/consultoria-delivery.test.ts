import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormularioDoRecorte } from '@/app/rodolfo/(painel)/erp/[slug]/consultoria-delivery/formulario';
import { beforeEach, expect, it, vi } from 'vitest';

const caso = vi.hoisted(() => ({
  ctx: {
    parceiro: { id: 'parceiro-servidor', slug: 'casa-de-teste', nome: 'Casa de teste', homologacaoDeIntegracao: false },
    cliente: { parceiroId: 'parceiro-servidor' },
    sessao: { userId: 'nivel-1', autorNome: 'Operador de teste' },
    alcance: { nivel: 'LOJA', lojas: ['loja-1'], permissoes: new Set<string>() },
    podeEscrever: true,
    bloqueio: null as string | null,
  },
  ler: vi.fn(),
  sessaoBarney: vi.fn(),
  mudar: vi.fn(),
  recorte: vi.fn(),
  moduloLiberado: vi.fn(),
  opcoes: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/erp/contexto', () => ({
  exigirParceiroDaSessao: async () => caso.ctx,
  exigirParceiro: async (slug: string) => { caso.sessaoBarney(slug); return caso.ctx; },
  exigirPermissaoNaPagina: (_ctx: unknown, permissao: string) => {
    if (!caso.ctx.alcance.permissoes.has(permissao)) throw new Error(`SEM_ACESSO ${permissao}`);
  },
}));
vi.mock('@/lib/erp/liberacao', () => ({
  moduloLiberado: (...args: unknown[]) => caso.moduloLiberado(...args),
  mudarLiberacao: (...args: unknown[]) => caso.mudar(...args),
  recorteDaConsultoria: (...args: unknown[]) => caso.recorte(...args),
  opcoesDeRecorteDaConsultoria: (...args: unknown[]) => caso.opcoes(...args),
}));
vi.mock('@/lib/integracoes/core/consultoria-delivery', () => ({ lerConsultoriaDelivery: (...args: unknown[]) => caso.ler(...args) }));

import ConsultoriaNoERP from '@/app/erp/consultoria-delivery/page';
import ConsultoriaNoBarney from '@/app/rodolfo/(painel)/erp/[slug]/consultoria-delivery/page';
import { acaoLiberarConsultoria, acaoPausarConsultoria } from '@/app/rodolfo/(painel)/erp/[slug]/consultoria-delivery/actions';
import { periodosDaConsultoria } from '@/lib/integracoes/core/consultoria-periodos';
import { MARCA_FORA_DO_RECORTE } from '@/lib/integracoes/core/consultoria-rede';
import { LojaNoPeriodo } from '@/components/erp/telas/consultoria-periodos-loja';
import { RedeNoPeriodo } from '@/components/erp/telas/consultoria-rede';

/** A loja aberta, primeira das lojas do recorte que a pessoa abre. */
const LOJA_1 = { id: 'loja-1', nome: 'Loja de teste' };

beforeEach(() => {
  vi.clearAllMocks();
  caso.ctx.alcance.permissoes = new Set(['consultoria.ver']);
  caso.ctx.parceiro.homologacaoDeIntegracao = false;
  caso.ctx.podeEscrever = true;
  caso.ctx.bloqueio = null;
  caso.ler.mockResolvedValue({ ok: false, motivo: 'consulta', mensagem: 'Fonte em preparação.' });
  caso.recorte.mockResolvedValue({ liberado: false, consultoriaConexaoId: null, conexoesAdicionais: [], lojas: [], versaoRecorte: 'versao-inicial' });
  caso.opcoes.mockResolvedValue([{ id: 'conexao-autorizada', lojaId: 'loja-1', rotulo: 'Loja · Marca' }]);
  caso.moduloLiberado.mockResolvedValue(true);
  caso.mudar.mockResolvedValue({ ok: true, mudou: true, liberado: true });
});

it('o ERP bloqueia URL direta sem permissão e volta ao hub se o módulo estiver bloqueado', async () => {
  caso.ctx.alcance.permissoes.clear();
  await expect(ConsultoriaNoERP({})).rejects.toThrow('SEM_ACESSO consultoria.ver');
  expect(caso.ler).not.toHaveBeenCalled();
  caso.ctx.alcance.permissoes.add('consultoria.ver');
  caso.ler.mockResolvedValue({ ok: false, motivo: 'bloqueada', mensagem: 'Bloqueado.' });
  await expect(ConsultoriaNoERP({})).rejects.toThrow('REDIRECT /erp?sem-modulo=consultoria-de-delivery');
});

it('o ERP encaminha dia e origem sem aceitar parceiro ou ambiente da URL', async () => {
  await ConsultoriaNoERP({ searchParams: Promise.resolve({
    parceiroId: 'outro', dia: '2026-01-01', homologacaoDeIntegracao: 'true', fonte: 'fonte-1',
  }) });
  expect(caso.ler).toHaveBeenCalledExactlyOnceWith(caso.ctx.cliente, caso.ctx.alcance,
    { parceiroId: 'parceiro-servidor', homologacaoDeIntegracao: false }, { lojaId: undefined, fonteId: 'fonte-1', dia: '2026-01-01' });
});

it('as duas rotas encaminham a seleção de vitrines da mesa para a validação no servidor', async () => {
  const vitrines = ['vitrine-1', 'vitrine-2'];
  await ConsultoriaNoERP({ searchParams: Promise.resolve({ dia: '2026-01-01', vitrines }) });
  await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }), searchParams: Promise.resolve({ vitrines: 'vitrine-1' }) });
  expect(caso.ler.mock.calls.map(chamada => chamada[3])).toEqual([
    { lojaId: undefined, fonteId: undefined, dia: '2026-01-01', inicio: undefined, fim: undefined, vitrines },
    { lojaId: undefined, fonteId: undefined, dia: undefined, inicio: undefined, fim: undefined, vitrines: 'vitrine-1' },
  ]);
});

it('as duas rotas mostram o parceiro do contexto e abrem a conferência financeira da própria superfície', async () => {
  const fonte = { chave: 'fonte-1', nome: 'Origem de teste', marca: 'Marca de teste' };
  const vitrine = { chave: 'fonte-1', nome: 'Origem de teste', marca: 'Marca de teste', incluida: true, leitura: 'ausente', explicacao: null,
    publicadaEm: null, revisaoPendente: false, falhaDaTentativa: null, vendas: null, releitura: null };
  caso.ler.mockResolvedValue({
    ok: true, dia: '2026-11-26', ambiente: 'PRODUCAO', vozDoCliente: 'sem-vinculo', loja: { id: 'loja-1', nome: 'Loja de teste' }, lojasDoRecorte: [LOJA_1], fonte, fontesLiberadas: [fonte], vitrinesDaMesa: [],
    visaoGeral: { estado: 'sem-dados', mensagem: 'Sem leitura.', publicadaEm: null, revisaoPendente: false, ultimaLeituraAnterior: null,
      cobertura: null, indicadores: null, canalSituacao: null, historicoPublicacoes: null },
    mesa: { ok: true, mesa: { situacao: 'parcial', vitrines: [vitrine], cobertura: { esperadas: 1, incluidas: 1, lidas: 0 }, totais: null, ultimaPublicacao: null },
      dinheiro: { competencia: '2026-11', coleta: { estado: 'leitura', vitrines: [{ chave: 'fonte-1', estado: 'sem-leitura' }] },
        repasse: 'nao-verificado', credito: 'sem-extrato', conferencia: { loja: 'loja-1', competencia: '2026-11', conexao: 'fonte-1' } } },
  });
  const consulta = 'loja=loja-1&amp;competencia=2026-11&amp;conexao=fonte-1';
  const erp = renderToStaticMarkup(await ConsultoriaNoERP({}));
  expect(erp).toContain('Casa de teste › Loja de teste › 1 de 1 vitrine liberada');
  expect(erp).toContain(`href="/erp/integracoes/financial?${consulta}"`);
  const barney = renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }) }));
  expect(barney).toContain('Casa de teste › Loja de teste › 1 de 1 vitrine liberada');
  expect(barney).toContain(`href="/rodolfo/integracoes/casa-de-teste/financial?${consulta}"`);
  for (const html of [erp, barney]) {
    expect(html).toContain('Sem leitura da competência');
    expect(html).not.toContain('entram depois do recibo');
  }
});

it('o Barney mantém o contexto TEST explícito e a administração na rota de nível 1', async () => {
  caso.ctx.parceiro.homologacaoDeIntegracao = true;
  const html = renderToStaticMarkup(await ConsultoriaNoBarney({
    params: Promise.resolve({ slug: 'apelido-da-rota' }), searchParams: Promise.resolve({ dia: '2026-01-01' }),
  }));
  expect(caso.sessaoBarney).toHaveBeenCalledExactlyOnceWith('apelido-da-rota');
  expect(caso.ler).toHaveBeenCalledExactlyOnceWith(caso.ctx.cliente, caso.ctx.alcance,
    { parceiroId: 'parceiro-servidor', homologacaoDeIntegracao: true }, { lojaId: undefined, fonteId: undefined, dia: '2026-01-01' });
  expect(html).toContain('Prévia por loja · TEST');
  expect(html).toContain('Liberar prévia');
  expect(html).not.toContain('Imprimir ou salvar em PDF');
  expect(html).toContain('href="/rodolfo/erp/casa-de-teste"');
  const erp = renderToStaticMarkup(await ConsultoriaNoERP({}));
  expect(erp).not.toContain('Liberar prévia');
});

it.each([true, false])('avisa a saída da origem indisponível sem incluí-la entre as que entram (liberada %s)', liberada => {
  const html = renderToStaticMarkup(createElement(FormularioDoRecorte, {
    acao: async () => null, versao: 'vista', liberada, atual: 'a', adicionais: ['indisponivel-b'],
    opcoes: [{ id: 'a', lojaId: 'loja', rotulo: 'Marca A' }, { id: 'c', lojaId: 'loja', rotulo: 'Marca C' }],
  }));
  expect(html).toContain('Saem da prévia');
  expect(html.split('Saem da prévia')[1]).toContain('Origem indisponível');
  expect(html.split('Saem da prévia')[0]).not.toContain('Origem indisponível');
  expect(html).not.toContain('indisponivel-b');
  expect(html).toContain('name="confirmarAcesso"');
  expect(html).not.toContain('checked=""');
  expect(html).toMatch(/<button[^>]*disabled=""/);
});

it('a ação de nível 1 exige uma origem, conserva o ambiente autenticado e recusa escrita em parceiro bloqueado', async () => {
  const form = new FormData();
  expect(await acaoLiberarConsultoria('apelido-da-rota', null, form)).toMatchObject({ ok: false });
  expect(caso.mudar).not.toHaveBeenCalled();
  caso.sessaoBarney.mockClear();
  form.set('confirmarAcesso', 'sim');
  form.set('conexao', 'conexao-autorizada');
  form.set('ambiente', 'TEST');
  expect(await acaoLiberarConsultoria('apelido-da-rota', null, form)).toMatchObject({ ok: false });
  expect(await acaoPausarConsultoria('apelido-da-rota')).toMatchObject({ ok: false });
  expect(caso.mudar).not.toHaveBeenCalled();
  caso.sessaoBarney.mockClear();
  form.set('versaoRecorte', 'versao-exibida');
  expect(await acaoLiberarConsultoria('apelido-da-rota', null, form)).toMatchObject({ ok: true, vez: 1 });
  expect(caso.sessaoBarney).toHaveBeenCalledExactlyOnceWith('apelido-da-rota');
  expect(caso.mudar).toHaveBeenCalledExactlyOnceWith(caso.ctx.cliente, 'consultoria-de-delivery', true, 'Operador de teste', {
    conexaoId: 'conexao-autorizada', ambiente: 'PRODUCAO', versaoEsperada: 'versao-exibida', conexoesAdicionais: [],
  });
  caso.mudar.mockClear();
  caso.ctx.podeEscrever = false;
  expect(await acaoLiberarConsultoria('apelido-da-rota', null, form)).toMatchObject({ ok: false });
  expect(await acaoPausarConsultoria('apelido-da-rota')).toMatchObject({ ok: false });
  expect(caso.mudar).not.toHaveBeenCalled();
});

it.each([[], ['nao'], ['sim', 'sim'], ['sim', 'nao']].map(valores => ({ valores })))(
  'sem confirmação única o acesso não muda ($valores)', async ({ valores }) => {
    const form = new FormData();
    form.set('conexao', 'principal');
    form.set('versaoRecorte', 'versao-exibida');
    for (const valor of valores) form.append('confirmarAcesso', valor);
    const resposta = await acaoLiberarConsultoria('casa', null, form);
    expect(resposta).toMatchObject({ ok: false, erros: { geral: expect.stringContaining('confirme a alteração de acesso') } });
    expect(caso.mudar).not.toHaveBeenCalled();
  },
);

it('o formulário versionado salva as marcas marcadas e permite remover a última adicional', async () => {
  const form = new FormData();
  form.set('confirmarAcesso', 'sim');
  form.set('conexao', 'principal');
  form.set('adicional', 'segunda');
  expect(await acaoLiberarConsultoria('casa', null, form)).toMatchObject({ ok: false });
  expect(caso.mudar).not.toHaveBeenCalled();
  form.set('versaoRecorte', 'versao-exibida');
  for (const adicionais of [['segunda'], []]) {
    expect(await acaoLiberarConsultoria('casa', null, form)).toMatchObject({ ok: true });
    expect(caso.mudar).toHaveBeenLastCalledWith(caso.ctx.cliente, 'consultoria-de-delivery', true, 'Operador de teste', {
      conexaoId: 'principal', ambiente: 'PRODUCAO', conexoesAdicionais: adicionais, versaoEsperada: 'versao-exibida',
    });
    form.delete('adicional');
  }
  form.append('versaoRecorte', 'outra');
  expect(await acaoLiberarConsultoria('casa', null, form)).toMatchObject({ ok: false });
  expect(caso.mudar).toHaveBeenCalledTimes(2);
  expect(await acaoPausarConsultoria('casa', 'versao-exibida')).toMatchObject({ ok: true });
  expect(caso.mudar).toHaveBeenLastCalledWith(caso.ctx.cliente, 'consultoria-de-delivery', false, 'Operador de teste',
    { versaoEsperada: 'versao-exibida' });
});

it('identifica a última publicação do dia e mantém a revisão como parcial na tela', async () => {
  const dois = { estado: 'disponivel', valor: '2' };
  caso.ler.mockResolvedValue({
    ok: true, dia: '2026-11-26', ambiente: 'PRODUCAO', vozDoCliente: 'sem-vinculo', loja: { id: 'loja-1', nome: 'Loja de teste' }, lojasDoRecorte: [LOJA_1],
    fonte: { chave: 'fonte-1', nome: 'Origem de teste', marca: 'Marca de teste' },
    fontesLiberadas: [{ chave: 'fonte-1', nome: 'Origem de teste', marca: 'Marca de teste' }], vitrinesDaMesa: [],
    visaoGeral: {
      estado: 'parcial', mensagem: 'A revisão deste dia está pendente.', publicadaEm: '2026-11-27T12:15:00Z',
      revisaoPendente: true, ultimaLeituraAnterior: null, cobertura: { fontesCobertas: 1, fontesEsperadas: 1 },
      indicadores: {
        gmvConcluido: { estado: 'disponivel', valor: '1500' }, pedidos: dois, concluidos: dois,
        cancelados: { estado: 'disponivel', valor: '0' },
        ticketConcluidos: { estado: 'disponivel', valor: { numerador: '1500', denominador: '2' } },
      },
    },
  });
  const html = renderToStaticMarkup(await ConsultoriaNoERP({}));
  expect(html).toContain('action="/erp/consultoria-delivery"');
  expect(html).toContain('name="dia"');
  expect(html).toContain('value="2026-11-26"');
  expect(html).toContain('value="fonte-1"');
  expect(html).toContain('>Parcial<');
  expect(html).toContain('Última publicação do dia');
  expect(html).toContain('A revisão deste dia está pendente.');
  expect(html).toContain('Imprimir ou salvar em PDF');
  expect(html).toContain('Marca de teste · Origem de teste');
  expect(html).toContain('Sem vínculo habilitado');
  expect(html).not.toMatch(/Abrir demonstração da Voz do Cliente|Avaliações fictícias/);
  expect(html).toContain('R$ 15,00');
  expect(html).not.toContain('>Disponível<');
  expect(html).not.toContain('Ver marca');
});

it('mantém a demonstração TEST e a falta de cobertura no relatório diário', async () => {
  caso.ctx.parceiro.homologacaoDeIntegracao = true;
  const fonte = { chave: 'teste', nome: 'Fonte de teste', marca: null };
  caso.ler.mockResolvedValue({
    ok: true, ambiente: 'TEST', vozDoCliente: 'homologacao', dia: '2026-11-26', loja: { id: 'loja-1', nome: 'Loja de teste' }, lojasDoRecorte: [LOJA_1], fonte, fontesLiberadas: [fonte], vitrinesDaMesa: [],
    visaoGeral: { estado: 'demonstracao', mensagem: 'Leitura de demonstração.', cobertura: null, indicadores: null,
      publicadaEm: null, revisaoPendente: false, ultimaLeituraAnterior: null, historicoPublicacoes: null, canalSituacao: null },
  });
  const html = renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }) }));
  for (const campo of ['Imprimir ou salvar em PDF', 'Demonstração · TEST', 'iFood · Analytics · TEST',
    'Sem cobertura confirmada', 'Sem publicação confirmada']) expect(html).toContain(campo);
  expect(html).not.toContain('R$ 0,00');
  expect(html).toContain('Abrir demonstração da Voz do Cliente');
  expect(renderToStaticMarkup(await ConsultoriaNoERP({}))).not.toContain('Abrir demonstração da Voz do Cliente');
  caso.moduloLiberado.mockResolvedValue(false);
  expect(renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }) }))).not.toContain('Abrir demonstração da Voz do Cliente');
});

it('compara dias civis inclusivos, com limite de 31 e referência válida antes do início', () => {
  const ontem = '2024-04-01';
  expect(periodosDaConsultoria('2024-03-01', '2024-03-31', ontem)).toEqual({
    selecionado: { inicio: '2024-03-01', fim: '2024-03-31' }, anterior: { inicio: '2024-01-30', fim: '2024-02-29' },
  });
  for (const [a, b] of [[undefined, ontem], [ontem, ''], [['2024-03-01'], ontem], ['2024-02-30', ontem],
    ['2024-03-01', ontem], [ontem, '2024-03-31'], [ontem, '2024-04-02'], ['0001-01-01', '0001-01-01']]) {
    expect(periodosDaConsultoria(a, b, ontem)).toBeNull();
  }
});

const DIA_DO_PERIODO = '2026-11-26', DIA_ANTERIOR = '2026-11-25';
const BUSCA_DO_PERIODO = { inicio: DIA_DO_PERIODO, fim: DIA_DO_PERIODO, loja: 'loja-1', fonte: 'fonte-1' };

/** Resultado de período com a marca aberta (fonte-1) e a comparação da loja informada. */
function resultadoDoPeriodo(comparacaoDaLoja: unknown, vitrinesDaMesa: string[], lojasDoRecorte = [LOJA_1]) {
  const dia = DIA_DO_PERIODO, anterior = DIA_ANTERIOR;
  const zero = { estado: 'disponivel', valor: '0' };
  return { ok: true, dia, ambiente: 'TEST', loja: { id: 'loja-1', nome: 'Loja de teste' }, lojasDoRecorte,
    fontesLiberadas: [{ chave: 'fonte-1', nome: 'Marca de teste', marca: null }, { chave: 'fonte-2', nome: 'Outra marca', marca: null },
      { chave: 'fonte-3', nome: 'Marca pausada', marca: null }], vitrinesDaMesa,
    fonte: { chave: 'fonte-1', nome: 'Origem de teste', marca: 'Marca de teste' }, comparacao: {
      selecionado: { inicio: dia, fim: dia, diasEsperados: 1, diasCobertos: 1, dias: [{ dia, estado: 'vazio-oficial', publicadaEm: '2026-11-27T12:00:00Z', revisaoPendente: true }],
        indicadores: { gmvConcluido: zero, pedidos: zero, concluidos: zero, cancelados: zero, ticketConcluidos: { estado: 'sem-dado', motivo: 'sem-pedidos' } } },
      anterior: { inicio: anterior, fim: anterior, diasEsperados: 1, diasCobertos: 0, dias: [{ dia: anterior, estado: 'ausente', publicadaEm: null, revisaoPendente: false, falhaDaTentativa: 'A leitura recebida precisa ser conferida.' }], indicadores: null },
    }, comparacaoDaLoja };
}

const paginasDoPeriodo = async () => [
  renderToStaticMarkup(await ConsultoriaNoERP({ searchParams: Promise.resolve(BUSCA_DO_PERIODO) })),
  renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }), searchParams: Promise.resolve(BUSCA_DO_PERIODO) })),
];

/** Só o painel da loja: ele vem acima da seleção de marca. */
const painelDaLoja = (html: string) => {
  const inicio = html.indexOf('id="consultoria-loja-periodo"'), fim = html.indexOf('aria-label="Consultar outra marca"');
  expect(inicio).toBeGreaterThan(-1);
  expect(fim).toBeGreaterThan(inicio);
  return html.slice(inicio, fim);
};
const formulario = (html: string, rotulo: string) => html.match(new RegExp(`<form[^>]*aria-label="${rotulo}"[\\s\\S]*?</form>`))?.[0] ?? '';
/** A tabela "Por vitrine" do painel da loja e, por vitrine (tbody), o texto de cada linha. */
const tabelaPorVitrine = (html: string) => html.match(/<table[^>]*>\s*<caption[^>]*>Por vitrine[\s\S]*?<\/table>/)?.[0] ?? '';
const texto = (trecho: string) => trecho.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const linhasPorVitrine = (html: string) => [...tabelaPorVitrine(html).matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/g)]
  .map(([, corpo]) => [...corpo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, linha]) => texto(linha)));
const linksAbrir = (html: string) => [...tabelaPorVitrine(html).matchAll(/<a[^>]*href="([^"]*)"[^>]*>Abrir no período/g)].map(([, href]) => href.replaceAll('&amp;', '&'));

it('ERP e Barney encaminham o intervalo e exibem indicadores e cobertura da origem selecionada', async () => {
  const dia = DIA_DO_PERIODO, anterior = DIA_ANTERIOR;
  const vitrine = (chave: string, nome: string, incluida: boolean, leitura = 'com-coleta', explicacao: string | null = null) =>
    ({ chave, nome, marca: null, incluida, leitura, explicacao });
  caso.ler.mockResolvedValue(resultadoDoPeriodo({ ok: true,
    vitrines: [vitrine('fonte-1', 'Marca de teste', true), vitrine('fonte-2', 'Outra marca', true),
      vitrine('fonte-3', 'Marca pausada', false, 'sem-autorizacao', 'A coleta desta vitrine está pausada.')],
    selecionado: { inicio: dia, fim: dia, incluidas: 2, diasEsperados: 1, diasCompletos: 1, totais: { concluidos: '5', gmvConcluido: '12345', cancelados: '1' },
      dias: [{ dia, lidas: 2, semLeitura: [], revisaoPendente: true, vendas: { concluidos: '5', gmvConcluido: '12345', cancelados: '1' } }],
      composicao: [
        { chave: 'fonte-1', diasLidos: 1, revisaoPendente: true, totais: { concluidos: '2', gmvConcluido: '4500', cancelados: '1' } },
        { chave: 'fonte-2', diasLidos: 1, revisaoPendente: false, totais: { concluidos: '3', gmvConcluido: '7845', cancelados: '0' } },
      ] },
    anterior: { inicio: anterior, fim: anterior, incluidas: 2, diasEsperados: 1, diasCompletos: 0, totais: null,
      dias: [{ dia: anterior, lidas: 1, semLeitura: ['fonte-2'], revisaoPendente: false, vendas: null }],
      composicao: [
        { chave: 'fonte-1', diasLidos: 1, revisaoPendente: false, totais: { concluidos: '4', gmvConcluido: '2000', cancelados: '0' } },
        { chave: 'fonte-2', diasLidos: 0, revisaoPendente: false, totais: null },
      ] },
  }, ['fonte-1', 'fonte-2']));
  const bases = ['/erp/consultoria-delivery', '/rodolfo/erp/casa-de-teste/consultoria-delivery'];
  for (const [indice, html] of (await paginasDoPeriodo()).entries()) {
    expect(html).not.toContain('Imprimir ou salvar em PDF');
    const seletor = formulario(html, 'Consultar outra marca');
    for (const trecho of ['Marca para consultar', 'Ver marca', 'name="inicio"', 'name="fim"', 'name="loja"', 'Outra marca', dia]) expect(seletor).toContain(trecho);
    for (const trecho of ['Comparação de períodos', '26/11/2026', '25/11/2026', 'Marca de teste', '1 de 1 dias', '0 de 1 dias',
      'Revisão pendente', 'Zero confirmado', 'Sem leitura', 'R$ 0,00', 'Cobertura incompleta',
      'Falha na leitura', 'Falha na última tentativa.', 'A leitura recebida precisa ser conferida.']) expect(html).toContain(trecho);

    // A seleção da mesa (duas de três vitrines) segue em todos os formulários e no retorno ao dia.
    const selecao = '<input type="hidden" name="vitrines" value="fonte-1"/><input type="hidden" name="vitrines" value="fonte-2"/>';
    expect(seletor).toContain(selecao);
    expect(formulario(html, 'Comparar períodos')).toContain(selecao);
    expect(html).toMatch(/href="[^"]*\?loja=loja-1&amp;fonte=fonte-1&amp;dia=2026-11-26&amp;vitrines=fonte-1&amp;vitrines=fonte-2"/);

    const loja = painelDaLoja(html);
    for (const trecho of ['Loja no período', 'Casa de teste › Loja de teste › 2 de 3 vitrines · iFood Analytics · TEST · America/Sao_Paulo',
      'Vitrines no total', 'Atualizar vitrines', 'Com coleta', 'Coleta não ativa. A coleta desta vitrine está pausada.',
      'Totais da loja nos dois períodos', 'R$ 123,45', 'R$ 24,69', 'Cobertura incompleta', 'Parcial', 'Sem cobertura',
      '1 de 1 dias com todas as vitrines lidas', '0 de 1 dias com todas as vitrines lidas',
      'O iFood revisa um ou mais dias: o total usa a última publicação confirmada.',
      'Os dois períodos usam as mesmas vitrines. Incluir ou retirar uma vitrine muda o recorte, não é crescimento.',
      'Evolução do período selecionado', 'GMV concluído', 'Dia a dia do período selecionado', 'qui 26/11',
      'Conferir os dias do período anterior', 'qua 25/11', '1 de 2', 'Sem dado', 'Sem leitura: Outra marca']) expect(loja).toContain(trecho);
    // Como na comparação da marca, revisão pendente deixa a cobertura parcial mesmo com todos os dias lidos.
    expect(loja).not.toContain('>Completo<');
    // Sem variação nem percentual entre os períodos; o dia sem leitura nunca vira zero.
    expect(loja).not.toMatch(/R\$ 0,00|%|Variação|Crescimento/);
    const vitrines = formulario(loja, 'Vitrines da loja no período');
    for (const trecho of ['name="loja" value="loja-1"', 'name="fonte" value="fonte-1"', `name="inicio" value="${dia}"`, `name="fim" value="${dia}"`])
      expect(vitrines).toContain(trecho);
    const marcadas = [...vitrines.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map(([input]) => [input.match(/value="([^"]+)"/)?.[1], input.includes('checked=""')]);
    expect(marcadas).toEqual([['fonte-1', true], ['fonte-2', true], ['fonte-3', false]]);

    // Por vitrine: só as incluídas, na ordem do recorte; a marca aberta não tem link e a outra abre no mesmo período e seleção.
    expect(loja).toContain('>Por vitrine</h3>');
    expect(linhasPorVitrine(loja)).toEqual([
      ['Marca de teste Aberta abaixo Selecionado 1 de 1 dias com leitura Revisão do iFood em andamento 2 R$ 45,00 1',
        'Anterior 1 de 1 dias com leitura 4 R$ 20,00 0'],
      ['Outra marca Abrir no período · Outra marca Selecionado 1 de 1 dias com leitura 3 R$ 78,45 0',
        'Anterior 0 de 1 dias com leitura Sem dado Sem dado Sem dado'],
    ]);
    expect(linksAbrir(loja)).toEqual([`${bases[indice]}?loja=loja-1&fonte=fonte-2&inicio=${dia}&fim=${dia}&vitrines=fonte-1&vitrines=fonte-2`]);
    expect(tabelaPorVitrine(loja)).not.toContain('Marca pausada');
    expect(loja).toContain('Fora da soma: Marca pausada.');
    // O painel vem antes da evolução: o total, quem o compõe, depois o tempo.
    expect(loja.indexOf('Totais da loja nos dois períodos')).toBeLessThan(loja.indexOf('>Por vitrine</h3>'));
    expect(loja.indexOf('>Por vitrine</h3>')).toBeLessThan(loja.indexOf('Evolução do período selecionado'));
  }
  expect(caso.ler.mock.calls.map(chamada => chamada[3])).toEqual(Array(2).fill({
    lojaId: 'loja-1', fonteId: 'fonte-1', dia: undefined, inicio: dia, fim: dia,
  }));
});

it('a loja no período marca o dia sem leitura no gráfico, sem zero, e nomeia homônimos e identificação a conferir', () => {
  const vendas = { concluidos: '0', gmvConcluido: '0', cancelados: '0' };
  const periodo = (inicio: string, fim: string, dias: object[], diasCompletos: number, totais: object | null) =>
    ({ inicio, fim, incluidas: 2, diasEsperados: dias.length, diasCompletos, dias, totais, composicao: [] });
  const vitrines = [
    { chave: 'conexao-aaaa1111', nome: 'Burger', marca: null, incluida: true, leitura: 'com-coleta', explicacao: null },
    { chave: 'conexao-bbbb2222', nome: 'Burger', marca: null, incluida: true, leitura: 'identificacao-a-conferir', explicacao: 'A identificação desta fonte precisa ser conferida.' },
  ] as const;
  const tela = (selecionado: object, anterior: object, lista: readonly object[] = vitrines) => renderToStaticMarkup(LojaNoPeriodo({
    resultado: { ok: true, vitrines: lista, selecionado, anterior } as never, base: '/erp/consultoria-delivery', parceiro: 'Parceiro',
    loja: { id: 'loja-1', nome: 'Loja Delivery' }, fonte: 'conexao-aaaa1111', ambiente: 'PRODUCAO', intervalo: { inicio: '2026-11-25', fim: '2026-11-26' },
  }));
  const html = tela(
    periodo('2026-11-25', '2026-11-26', [
      { dia: '2026-11-25', lidas: 2, semLeitura: [], revisaoPendente: false, vendas: { concluidos: '3', gmvConcluido: '4500', cancelados: '0' } },
      { dia: '2026-11-26', lidas: 1, semLeitura: ['conexao-bbbb2222'], revisaoPendente: false, vendas: null },
    ], 1, null),
    // Zero confirmado em todas as vitrines é número: o ticket fica sem dado por falta de pedidos, nunca R$ 0,00.
    periodo('2026-11-23', '2026-11-24', ['2026-11-23', '2026-11-24'].map(dia => ({ dia, lidas: 2, semLeitura: [], revisaoPendente: false, vendas })), 2, vendas),
  );
  for (const trecho of ['Parceiro › Loja Delivery › 2 de 2 vitrines · iFood Analytics · Produção · America/Sao_Paulo',
    'Burger · origem final aaaa1111', 'Burger · origem final bbbb2222', 'Identificação a conferir. A identificação desta fonte precisa ser conferida.',
    'Parcial', '1 de 2 dias com todas as vitrines lidas', 'Completo', 'Cobertura incompleta', 'Não há pedidos no denominador desta medida.',
    'Sem dado: 1 de 2 vitrines com leitura', '>Sem dado<', 'Sem leitura: Burger · origem final bbbb2222', 'R$ 45,00', 'qua 25/11', 'qui 26/11']) expect(html).toContain(trecho);
  expect(html).toContain('R$ 0,00');
  expect(html).not.toMatch(/O iFood revisa/);

  const vazio = tela(periodo('2026-11-26', '2026-11-26', [{ dia: '2026-11-26', lidas: 0, semLeitura: ['conexao-aaaa1111', 'conexao-bbbb2222'], revisaoPendente: false, vendas: null }], 0, null),
    periodo('2026-11-25', '2026-11-25', [{ dia: '2026-11-25', lidas: 0, semLeitura: ['conexao-aaaa1111', 'conexao-bbbb2222'], revisaoPendente: false, vendas: null }], 0, null));
  for (const trecho of ['Sem cobertura', 'Nenhum dia do período tem o GMV de todas as vitrines incluídas.', '0 de 2']) expect(vazio).toContain(trecho);
  expect(vazio).not.toMatch(/R\$|role="img"/);

  const uma = tela(periodo('2026-11-26', '2026-11-26', [{ dia: '2026-11-26', lidas: 1, semLeitura: [], revisaoPendente: true, vendas: { concluidos: '1', gmvConcluido: null, cancelados: '0' } }], 1,
    { concluidos: '1', gmvConcluido: null, cancelados: '0' }), periodo('2026-11-25', '2026-11-25', [], 0, null), [vitrines[0]]);
  expect(uma).toContain('1 de 1 vitrine ·');
  expect(uma).toContain('O provedor não informou todos os valores necessários.');
  expect(uma).toContain('O iFood revisa um ou mais dias: o total usa a última publicação confirmada.');
  expect(uma).not.toMatch(/Vitrines no total|Atualizar vitrines|<form/);
});

it('por vitrine: cobertura própria, sem dado em vez de zero e abrir cada vitrine com coleta no mesmo período e seleção', () => {
  const vitrine = (chave: string, nome: string, incluida: boolean, leitura = 'com-coleta', explicacao: string | null = null, marca: string | null = null) =>
    ({ chave, nome, marca, incluida, leitura, explicacao });
  const parte = (chave: string, diasLidos: number, totais: object | null, revisaoPendente = false) => ({ chave, diasLidos, revisaoPendente, totais });
  const periodo = (inicio: string, fim: string, composicao: object[]) => ({ inicio, fim, incluidas: composicao.length, diasEsperados: 2,
    diasCompletos: 0, dias: [inicio, fim].map(dia => ({ dia, lidas: 0, semLeitura: [], revisaoPendente: false, vendas: null })), totais: null, composicao });
  const tela = (vitrines: object[], selecionado: object, anterior: object, base = '/erp/consultoria-delivery') => renderToStaticMarkup(LojaNoPeriodo({
    resultado: { ok: true, vitrines, selecionado, anterior } as never, base, parceiro: 'Parceiro',
    loja: { id: 'loja-1', nome: 'Loja Delivery' }, fonte: 'conexao-norte', ambiente: 'PRODUCAO', intervalo: { inicio: '2026-11-25', fim: '2026-11-26' },
  }));
  const vitrines = [
    vitrine('conexao-norte', 'Norte Centro', true, 'com-coleta', null, 'Marca Norte'),
    vitrine('conexao-sul', 'Marca Sul', true),
    vitrine('conexao-leste', 'Marca Leste', true, 'sem-autorizacao', 'A coleta desta vitrine está pausada.'),
    vitrine('conexao-oeste', 'Marca Oeste', false),
  ];
  const html = tela(vitrines,
    periodo('2026-11-25', '2026-11-26', [parte('conexao-norte', 2, { concluidos: '7', gmvConcluido: '1234567', cancelados: '2' }),
      parte('conexao-sul', 2, { concluidos: '3', gmvConcluido: null, cancelados: '0' }, true), parte('conexao-leste', 0, null)]),
    periodo('2026-11-23', '2026-11-24', [parte('conexao-norte', 2, { concluidos: '0', gmvConcluido: '0', cancelados: '0' }),
      parte('conexao-sul', 1, null, true), parte('conexao-leste', 0, null)]));
  expect(linhasPorVitrine(html)).toEqual([
    ['Marca Norte · Norte Centro Aberta abaixo Selecionado 2 de 2 dias com leitura 7 R$ 12.345,67 2',
      // Zero confirmado em todos os dias é número; não é a falta de leitura.
      'Anterior 2 de 2 dias com leitura 0 R$ 0,00 0'],
    ['Marca Sul Abrir no período · Marca Sul Selecionado 2 de 2 dias com leitura Revisão do iFood em andamento 3 Sem dado 0',
      'Anterior 1 de 2 dias com leitura Revisão do iFood em andamento Sem dado Sem dado Sem dado'],
    ['Marca Leste Coleta não ativa. A coleta desta vitrine está pausada. Selecionado 0 de 2 dias com leitura Sem dado Sem dado Sem dado',
      'Anterior 0 de 2 dias com leitura Sem dado Sem dado Sem dado'],
  ]);
  // Só a vitrine com coleta que não é a marca aberta tem link; a seleção (três de quatro) e o período seguem na URL.
  expect(linksAbrir(html)).toEqual(['/erp/consultoria-delivery?loja=loja-1&fonte=conexao-sul&inicio=2026-11-25&fim=2026-11-26' +
    '&vitrines=conexao-norte&vitrines=conexao-sul&vitrines=conexao-leste']);
  expect(html).toContain('Fora da soma: Marca Oeste.');
  expect(tabelaPorVitrine(html)).not.toContain('Marca Oeste');
  const tabela = tabelaPorVitrine(html);
  for (const trecho of ['<caption class="sr-only">Por vitrine:', '25/11/2026 a 26/11/2026', '23/11/2026 a 24/11/2026',
    'scope="rowgroup" rowSpan="2"', 'scope="row"', 'scope="col"']) expect(tabela).toContain(trecho);
  expect(html).toMatch(/role="region" aria-label="Por vitrine nos dois períodos" tabindex="0" class="overflow-x-auto/);
  // Sem participação nem variação: incluir ou retirar uma vitrine muda o recorte.
  expect(tabela).not.toMatch(/%|Variação|Participação/);

  // Com todas incluídas, a seleção não vai à URL (a consulta volta a incluir todas), como nos formulários; o Barney usa a própria rota.
  const todas = tela(vitrines.slice(0, 2).map(v => ({ ...v, incluida: true })),
    periodo('2026-11-25', '2026-11-26', [parte('conexao-norte', 2, null), parte('conexao-sul', 2, null)]),
    periodo('2026-11-23', '2026-11-24', [parte('conexao-norte', 2, null), parte('conexao-sul', 2, null)]),
    '/rodolfo/erp/casa-de-teste/consultoria-delivery');
  expect(linksAbrir(todas)).toEqual(['/rodolfo/erp/casa-de-teste/consultoria-delivery?loja=loja-1&fonte=conexao-sul&inicio=2026-11-25&fim=2026-11-26']);
  expect(todas).not.toContain('Fora da soma');
});

it('a seleção indisponível na loja deixa só a comparação da loja indisponível e oferece incluir todas', async () => {
  caso.ler.mockResolvedValue(resultadoDoPeriodo({ ok: false, mensagem: 'As vitrines escolhidas não estão disponíveis nesta loja.', selecaoIndisponivel: true }, []));
  const [erp, barney] = await paginasDoPeriodo();
  const todas = `?loja=loja-1&amp;fonte=fonte-1&amp;inicio=${DIA_DO_PERIODO}&amp;fim=${DIA_DO_PERIODO}"`;
  for (const [html, base] of [[erp, '/erp/consultoria-delivery'], [barney, '/rodolfo/erp/casa-de-teste/consultoria-delivery']]) {
    const loja = painelDaLoja(html);
    for (const trecho of ['Loja no período', 'Indisponível', 'As vitrines escolhidas não estão disponíveis nesta loja.',
      'Incluir todas as vitrines liberadas', `href="${base}${todas}`]) expect(loja).toContain(trecho);
    expect(loja).not.toMatch(/Atualizar vitrines|Totais da loja|R\$/);
    // A comparação da marca continua, e nenhum formulário leva a seleção recusada.
    expect(html).toContain('Indicadores dos dois períodos da mesma origem');
    expect(html).not.toContain('name="vitrines"');
  }
  caso.ler.mockResolvedValue(resultadoDoPeriodo({ ok: false, mensagem: 'Não foi possível conferir as vitrines desta loja.' }, []));
  const [semLink] = await paginasDoPeriodo();
  expect(painelDaLoja(semLink)).toContain('Não foi possível conferir as vitrines desta loja.');
  expect(painelDaLoja(semLink)).not.toContain('Incluir todas as vitrines liberadas');
});

const LOJA_2 = { id: 'loja-2', nome: 'Loja vizinha' };
const BASES = ['/erp/consultoria-delivery', '/rodolfo/erp/casa-de-teste/consultoria-delivery'];

/** Dia com duas marcas na loja aberta e uma vitrine selecionada na mesa: o formulário de marca leva a seleção; o de loja, não. */
function resultadoDoDia(lojasDoRecorte: { id: string; nome: string; inativa?: true }[]) {
  const marca = (chave: string, nome: string) => ({ chave, nome, marca: null });
  const vitrine = (chave: string, nome: string, incluida: boolean) => ({ chave, nome, marca: null, incluida, leitura: 'ausente', explicacao: null,
    publicadaEm: null, revisaoPendente: false, falhaDaTentativa: null, vendas: null, releitura: null });
  return {
    ok: true, dia: '2026-11-26', ambiente: 'PRODUCAO', vozDoCliente: 'sem-vinculo', loja: LOJA_1, lojasDoRecorte,
    fonte: marca('fonte-1', 'Marca Norte'), fontesLiberadas: [marca('fonte-1', 'Marca Norte'), marca('fonte-2', 'Marca Sul')], vitrinesDaMesa: ['fonte-1'],
    visaoGeral: { estado: 'sem-dados', mensagem: 'Sem leitura.', publicadaEm: null, revisaoPendente: false, ultimaLeituraAnterior: null,
      cobertura: null, indicadores: null, canalSituacao: null, historicoPublicacoes: null },
    mesa: { ok: true, mesa: { situacao: 'parcial', vitrines: [vitrine('fonte-1', 'Marca Norte', true), vitrine('fonte-2', 'Marca Sul', false)],
      cobertura: { esperadas: 2, incluidas: 1, lidas: 0 }, totais: null, ultimaPublicacao: null } },
  };
}

const paginasDoDia = async () => [
  renderToStaticMarkup(await ConsultoriaNoERP({ searchParams: Promise.resolve({ dia: '2026-11-26', vitrines: 'fonte-1' }) })),
  renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }), searchParams: Promise.resolve({ dia: '2026-11-26', vitrines: 'fonte-1' }) })),
];
const opcoesDoSelect = (html: string) => [...html.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)]
  .map(([, atributos, rotulo]) => [atributos.match(/value="([^"]*)"/)?.[1], rotulo, atributos.includes('selected=""')]);

it('com marcas de mais de uma loja no recorte, ERP e Barney trocam de loja no topo e mantêm o dia, sem levar marca nem vitrines', async () => {
  caso.ler.mockResolvedValue(resultadoDoDia([LOJA_1, LOJA_2]));
  for (const [indice, html] of (await paginasDoDia()).entries()) {
    const loja = formulario(html, 'Consultar outra loja');
    expect(loja).toContain(`action="${BASES[indice]}"`);
    expect(loja).toContain('method="get"');
    expect(loja).toMatch(/<label for="consultoria-loja"[^>]*>Loja para consultar<\/label>/);
    expect(loja).toContain('<select name="loja" id="consultoria-loja"');
    expect(opcoesDoSelect(loja)).toEqual([['loja-1', 'Loja de teste', true], ['loja-2', 'Loja vizinha', false]]);
    expect(loja).toContain('<input type="hidden" name="dia" value="2026-11-26"/>');
    expect(loja).toMatch(/<button type="submit"[^>]*>Ver loja<\/button>/);
    // Marca e seleção da mesa pertencem à loja aberta: a outra loja abre com a própria marca e todas as vitrines.
    expect(loja).not.toMatch(/name="(fonte|vitrines|inicio|fim)"/);
    expect(formulario(html, 'Consultar outra marca')).toContain('<input type="hidden" name="vitrines" value="fonte-1"/>');
    // No topo do conteúdo liberado: antes da mesa do dia, da seleção de marca e da Visão geral.
    const posicao = html.indexOf('aria-label="Consultar outra loja"');
    for (const depois of ['id="consultoria-mesa"', 'aria-label="Consultar outra marca"', 'id="consultoria-relatorio-diario"'])
      expect(posicao).toBeLessThan(html.indexOf(depois));
    // A troca de loja fica fora do relatório impresso.
    expect(html.slice(html.indexOf('id="consultoria-relatorio-diario"'))).not.toContain('Loja para consultar');
  }
});

it('uma loja do recorte desativada depois da liberação aparece no seletor com "(inativa)", na aberta e nas outras', async () => {
  caso.ler.mockResolvedValue(resultadoDoDia([LOJA_1, { ...LOJA_2, inativa: true }]));
  for (const html of await paginasDoDia()) {
    expect(opcoesDoSelect(formulario(html, 'Consultar outra loja'))).toEqual([['loja-1', 'Loja de teste', true], ['loja-2', 'Loja vizinha (inativa)', false]]);
  }
  caso.ler.mockResolvedValue(resultadoDoDia([{ ...LOJA_1, inativa: true }, LOJA_2]));
  for (const html of await paginasDoDia()) {
    expect(opcoesDoSelect(formulario(html, 'Consultar outra loja'))).toEqual([['loja-1', 'Loja de teste (inativa)', true], ['loja-2', 'Loja vizinha', false]]);
  }
});

it('com uma loja só no recorte, a tela não mostra a troca de loja', async () => {
  caso.ler.mockResolvedValue(resultadoDoDia([LOJA_1]));
  for (const html of await paginasDoDia()) {
    expect(html).not.toMatch(/Consultar outra loja|Loja para consultar|Ver loja|name="loja" id=/);
    expect(html).toContain('Marca para consultar');
  }
  caso.ler.mockResolvedValue(resultadoDoPeriodo({ ok: false, mensagem: 'Sem vitrines.' }, []));
  for (const html of await paginasDoPeriodo()) expect(html).not.toContain('Loja para consultar');
});

it('no período, a troca de loja mantém início e fim e vem antes da loja no período', async () => {
  caso.ler.mockResolvedValue(resultadoDoPeriodo({ ok: false, mensagem: 'Sem vitrines.' }, ['fonte-1', 'fonte-2'], [LOJA_1, LOJA_2]));
  for (const [indice, html] of (await paginasDoPeriodo()).entries()) {
    const loja = formulario(html, 'Consultar outra loja');
    expect(loja).toContain(`action="${BASES[indice]}"`);
    expect(opcoesDoSelect(loja)).toEqual([['loja-1', 'Loja de teste', true], ['loja-2', 'Loja vizinha', false]]);
    for (const campo of [`name="inicio" value="${DIA_DO_PERIODO}"`, `name="fim" value="${DIA_DO_PERIODO}"`]) expect(loja).toContain(campo);
    expect(loja).not.toMatch(/name="(fonte|vitrines|dia)"/);
    expect(html.indexOf('aria-label="Consultar outra loja"')).toBeLessThan(html.indexOf('id="consultoria-loja-periodo"'));
  }
});

/** Fieldset do formulário do recorte pelo título (legend). */
const grupo = (html: string, legenda: string) => html.match(new RegExp(`<fieldset[^>]*>\\s*<legend[^>]*>${legenda}</legend>[\\s\\S]*?</fieldset>`))?.[0] ?? '';
const caixas = (trecho: string) => [...trecho.matchAll(/<label[^>]*><input([^>]*)\/><span[^>]*>([^<]*)<\/span><\/label>/g)]
  .map(([, atributos, rotulo]) => [atributos.match(/value="([^"]*)"/)?.[1], rotulo, atributos.includes('checked=""')]);

it('o Barney separa as marcas da loja da principal das marcas de outras lojas e conta as lojas do recorte', async () => {
  caso.opcoes.mockResolvedValue([
    { id: 'norte', lojaId: 'loja-1', rotulo: 'Loja de teste · Marca Norte' },
    { id: 'sul', lojaId: 'loja-1', rotulo: 'Loja de teste · Marca Sul' },
    { id: 'vizinha', lojaId: 'loja-2', rotulo: 'Loja vizinha · Marca da loja vizinha' },
    { id: 'centro', lojaId: 'loja-3', rotulo: 'Loja centro · Marca Centro' },
  ]);
  caso.recorte.mockResolvedValue({ liberado: true, consultoriaConexaoId: 'norte', conexoesAdicionais: ['sul', 'vizinha'], versaoRecorte: 'v1',
    lojas: [{ lojaId: 'loja-1', conexoes: ['norte', 'sul'] }, { lojaId: 'loja-2', conexoes: ['vizinha'] }] });
  const barney = () => ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }) }).then(renderToStaticMarkup);
  const html = await barney();
  expect(html).toContain('Liberada para 3 origens em 2 lojas');
  expect(html).not.toContain('Outras marcas da mesma loja');
  expect(caixas(grupo(html, 'Outras marcas desta loja'))).toEqual([['sul', 'Loja de teste · Marca Sul', true]]);
  const outras = grupo(html, 'Marcas de outras lojas');
  expect(caixas(outras)).toEqual([['vizinha', 'Loja vizinha · Marca da loja vizinha', true], ['centro', 'Loja centro · Marca Centro', false]]);
  expect(outras).toContain('Cada loja do recorte abre separada na Consultoria, com as próprias marcas.');
  expect(outras).toMatch(/<fieldset[^>]*aria-describedby="consultoria-outras-lojas-ajuda"/);
  expect(html).not.toMatch(/soma da rede|somad[ao]s? entre lojas/i);

  // Uma loja só: o texto de hoje e nenhum grupo de outras lojas quando o parceiro não tem outra loja com Analytics.
  caso.opcoes.mockResolvedValue([{ id: 'norte', lojaId: 'loja-1', rotulo: 'Loja de teste · Marca Norte' }, { id: 'sul', lojaId: 'loja-1', rotulo: 'Loja de teste · Marca Sul' }]);
  caso.recorte.mockResolvedValue({ liberado: true, consultoriaConexaoId: 'norte', conexoesAdicionais: ['sul'], versaoRecorte: 'v2',
    lojas: [{ lojaId: 'loja-1', conexoes: ['norte', 'sul'] }] });
  const umaLoja = await barney();
  expect(umaLoja).toContain('Liberada para 2 origens da mesma loja');
  expect(caixas(grupo(umaLoja, 'Outras marcas desta loja'))).toEqual([['sul', 'Loja de teste · Marca Sul', true]]);
  expect(umaLoja).not.toMatch(/Marcas de outras lojas|Cada loja do recorte/);
  caso.recorte.mockResolvedValue({ liberado: true, consultoriaConexaoId: 'norte', conexoesAdicionais: [], versaoRecorte: 'v3',
    lojas: [{ lojaId: 'loja-1', conexoes: ['norte'] }] });
  expect(await barney()).toContain('Liberada para a origem selecionada');

  // Sem principal escolhida, nenhum grupo de marcas adicionais aparece.
  caso.recorte.mockResolvedValue({ liberado: false, consultoriaConexaoId: null, conexoesAdicionais: [], lojas: [], versaoRecorte: 'v4' });
  const bloqueada = await barney();
  expect(bloqueada).toContain('Bloqueada neste parceiro');
  expect(bloqueada).not.toMatch(/Outras marcas desta loja|Marcas de outras lojas/);
});

// Rede no período: a soma das lojas do recorte, só quando o servidor a envia (rede inteira e mais de uma loja).
const vendasDaRede = (concluidos: number, gmv: number | null, cancelados = 0) =>
  ({ concluidos: String(concluidos), gmvConcluido: gmv === null ? null : String(gmv), cancelados: String(cancelados) });
const LOJA_FECHADA = { id: 'loja-3', nome: 'Loja fechada' };
/** Rede sem marca vinculada nem vitrine sem marca: nenhum seletor nem nota de marca. */
const SEM_MARCAS = { opcoes: [], escolhida: null, semAMarca: [], vitrinesSemMarca: 0 };
/** O que a página tem aberto além da loja: o seletor de marca da rede mantém tudo isso. */
const pagina = (inicio: string, fim: string, vitrines: string[] = []) => ({ fonte: 'fonte-1', vitrines, intervalo: { inicio, fim } });

/** Período da rede de um dia (o mesmo intervalo do resultado de período), com cada loja completa. */
function periodoDaRedeDeUmDia(dia: string, porLoja: Array<[string, ReturnType<typeof vendasDaRede> | null]>) {
  const comNumero = porLoja.filter(([, v]) => v);
  const vendas = comNumero.length === porLoja.length ? comNumero.reduce((soma, [, v]) => vendasDaRede(
    Number(soma.concluidos) + Number(v!.concluidos), Number(soma.gmvConcluido) + Number(v!.gmvConcluido), Number(soma.cancelados) + Number(v!.cancelados)), vendasDaRede(0, 0)) : null;
  return { inicio: dia, fim: dia, diasEsperados: 1, diasCompletos: vendas ? 1 : 0, totais: vendas,
    dias: [{ dia, lojasComNumero: comNumero.length, semNumero: porLoja.filter(([, v]) => !v).map(([id]) => id), revisaoPendente: false, vendas }],
    porLoja: porLoja.map(([lojaId, v]) => ({ lojaId, diasCompletos: v ? 1 : 0, revisaoPendente: false, totais: v })) };
}

const painelDaRede = (html: string) => {
  const inicio = html.indexOf('id="consultoria-rede-periodo"'), fim = html.indexOf('id="consultoria-loja-periodo"');
  expect(inicio).toBeGreaterThan(-1);
  expect(fim).toBeGreaterThan(inicio);
  return html.slice(inicio, fim);
};
const tabelaPorLoja = (html: string) => html.match(/<table[^>]*>\s*<caption[^>]*>Por loja[\s\S]*?<\/table>/)?.[0] ?? '';
const linhasPorLoja = (html: string) => [...tabelaPorLoja(html).matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/g)]
  .map(([, corpo]) => [...corpo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, linha]) => texto(linha)));
const linksAbrirLoja = (html: string) => [...tabelaPorLoja(html).matchAll(/<a[^>]*href="([^"]*)"[^>]*>Abrir loja/g)].map(([, href]) => href.replaceAll('&amp;', '&'));
/** Cada barra por loja: o texto e se desenha a barra (largura). Com a marca da rede, o título da lista nomeia a marca. */
const barrasPorLoja = (html: string, titulo = 'GMV concluído por loja') => [...(html.match(new RegExp(`<ul aria-label="${titulo}[^"]*"[\\s\\S]*?</ul>`))?.[0] ?? '')
  .matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, item]) => [texto(item), /style="width:/.test(item)]);
const cartao = (html: string, id: string) => html.match(new RegExp(`<section aria-labelledby="${id}"[\\s\\S]*?</section>`))?.[0] ?? '';

it('a rede no período só aparece quando o servidor a envia, acima da loja no período, e abre cada loja no mesmo período', async () => {
  // Sem a rede (pessoa sem a rede inteira ou recorte de uma loja), nada da seção.
  caso.ler.mockResolvedValue(resultadoDoPeriodo({ ok: false, mensagem: 'Sem vitrines.' }, [], [LOJA_1, LOJA_2]));
  for (const html of await paginasDoPeriodo()) expect(html).not.toMatch(/consultoria-rede-periodo|Rede no período|Abrir loja|Fora da Consultoria/);

  caso.ler.mockResolvedValue({ ...resultadoDoPeriodo({ ok: false, mensagem: 'Sem vitrines.' }, ['fonte-1'], [LOJA_1, LOJA_2]), comparacaoDaRede: {
    ok: true, marcas: SEM_MARCAS, lojas: [{ ...LOJA_1, vitrines: 3, indisponivel: null, semColeta: 0 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }], foraDoRecorte: [],
    selecionado: periodoDaRedeDeUmDia(DIA_DO_PERIODO, [['loja-1', vendasDaRede(5, 12345, 1)], ['loja-2', vendasDaRede(40, 400000)]]),
    anterior: periodoDaRedeDeUmDia(DIA_ANTERIOR, [['loja-1', vendasDaRede(4, 2000)], ['loja-2', null]]),
  } });
  for (const [indice, html] of (await paginasDoPeriodo()).entries()) {
    const rede = painelDaRede(html);
    // Depois da troca de loja e antes da loja aberta.
    expect(html.indexOf('aria-label="Consultar outra loja"')).toBeLessThan(html.indexOf('id="consultoria-rede-periodo"'));
    for (const trecho of ['Rede no período', 'Casa de teste › 2 lojas · iFood Analytics · TEST · America/Sao_Paulo',
      'R$ 4.123,45', '45', 'Completo', '1 de 1 dias com número em todas as lojas', 'Sem cobertura', 'Sem total: falta número em 1 de 1 dia.',
      'Dia a dia da rede no período selecionado', 'Conferir os dias da rede no período anterior', 'Sem número: Loja vizinha']) expect(rede).toContain(trecho);
    // A loja aberta não tem link; a outra abre com loja, início e fim, sem marca nem vitrines (a seleção é da loja aberta).
    expect(linhasPorLoja(rede).map(([selecionado]) => selecionado)).toEqual([
      'Loja de teste 3 vitrines somadas Aberta abaixo Selecionado 1 de 1 dias com número 5 R$ 123,45 1',
      'Loja vizinha 1 vitrine somada Abrir loja · Loja vizinha Selecionado 1 de 1 dias com número 40 R$ 4.000,00 0',
    ]);
    expect(linksAbrirLoja(rede)).toEqual([`${BASES[indice]}?loja=loja-2&inicio=${DIA_DO_PERIODO}&fim=${DIA_DO_PERIODO}`]);
    // Sem participação nem variação: mudar o recorte não é crescimento.
    expect(texto(rede)).not.toMatch(/%|Variação|Participação|Crescimento/);
    expect(rede).not.toContain('Fora da Consultoria');
  }
});

it('rede no período: sem dado nos totais e na barra, zero confirmado como número e o dia sem número com o nome da loja', () => {
  const dias = ['2026-11-25', '2026-11-26'], antes = ['2026-11-23', '2026-11-24'];
  const html = renderToStaticMarkup(RedeNoPeriodo({
    resultado: { ok: true, marcas: SEM_MARCAS, foraDoRecorte: [],
      lojas: [{ ...LOJA_1, vitrines: 2, indisponivel: null, semColeta: 0 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
      selecionado: { inicio: dias[0], fim: dias[1], diasEsperados: 2, diasCompletos: 1, totais: null, dias: [
        { dia: dias[0], lojasComNumero: 2, semNumero: [], revisaoPendente: false, vendas: vendasDaRede(7, 4500, 1) },
        { dia: dias[1], lojasComNumero: 1, semNumero: ['loja-2'], revisaoPendente: false, vendas: null },
      ], porLoja: [
        { lojaId: 'loja-1', diasCompletos: 2, revisaoPendente: false, totais: vendasDaRede(5, 3000, 1) },
        { lojaId: 'loja-2', diasCompletos: 1, revisaoPendente: false, totais: null },
      ] },
      // Zero confirmado pelo iFood em todas as lojas e dias é número, não falta.
      anterior: { inicio: antes[0], fim: antes[1], diasEsperados: 2, diasCompletos: 2, totais: vendasDaRede(0, 0),
        dias: antes.map(dia => ({ dia, lojasComNumero: 2, semNumero: [], revisaoPendente: false, vendas: vendasDaRede(0, 0) })),
        porLoja: ['loja-1', 'loja-2'].map(lojaId => ({ lojaId, diasCompletos: 2, revisaoPendente: false, totais: vendasDaRede(0, 0) })) },
    }, base: '/erp/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_1, ambiente: 'PRODUCAO', pagina: pagina(dias[0], dias[1]),
  }));
  const selecionado = texto(cartao(html, 'consultoria-rede-periodo-selecionado'));
  expect(selecionado).toBe('Período selecionado 25/11/2026 a 26/11/2026 Parcial 1 de 2 dias com número em todas as lojas ' +
    'GMV de pedidos concluídos Sem dado Pedidos concluídos Sem dado Cancelados Sem dado Sem total: falta número em 1 de 2 dias. O dia a dia mostra quais lojas faltam.');
  expect(texto(cartao(html, 'consultoria-rede-periodo-anterior'))).toBe('Período anterior 23/11/2026 a 24/11/2026 Completo 2 de 2 dias com número em todas as lojas ' +
    'GMV de pedidos concluídos R$ 0,00 Pedidos concluídos 0 Cancelados 0');
  // A loja sem total não desenha barra e diz "Sem dado"; a outra tem barra com o valor escrito ao lado.
  expect(barrasPorLoja(html)).toEqual([['Loja de teste 2 de 2 dias com número R$ 30,00', true], ['Loja vizinha 1 de 2 dias com número Sem dado', false]]);
  expect(linhasPorLoja(html)).toEqual([
    ['Loja de teste 2 vitrines somadas Aberta abaixo Selecionado 2 de 2 dias com número 5 R$ 30,00 1', 'Anterior 2 de 2 dias com número 0 R$ 0,00 0'],
    ['Loja vizinha 1 vitrine somada Abrir loja · Loja vizinha Selecionado 1 de 2 dias com número Sem dado Sem dado Sem dado', 'Anterior 2 de 2 dias com número 0 R$ 0,00 0'],
  ]);
  // O dia sem número é lacuna no gráfico e na tabela, com o nome da loja que faltou.
  for (const trecho of ['Sem dado: 1 de 2 lojas com número. Falta: Loja vizinha', 'Sem número: Loja vizinha', 'GMV concluído por dia · Rede · 25/11/2026 a 26/11/2026',
    'qua 25/11', 'qui 26/11', 'R$ 45,00']) expect(html).toContain(trecho);
  const diaADia = html.match(/<table[^>]*>\s*<caption[^>]*>Dia a dia da rede no período selecionado[\s\S]*?<\/table>/)?.[0] ?? '';
  expect([...diaADia.matchAll(/<tr class="align-top">([\s\S]*?)<\/tr>/g)].map(([, linha]) => texto(linha))).toEqual([
    'qua 25/11 2 de 2 7 R$ 45,00 1', 'qui 26/11 1 de 2 Sem número: Loja vizinha Sem dado Sem dado Sem dado',
  ]);
  for (const trecho of ['scope="rowgroup" rowSpan="2"', 'scope="row"', 'scope="col"', '<caption class="sr-only">Por loja:']) expect(tabelaPorLoja(html)).toContain(trecho);
  expect(html).toMatch(/role="region" aria-label="Por loja nos dois períodos" tabindex="0" class="overflow-x-auto/);
  expect(texto(html)).not.toMatch(/%|Variação|Participação|Fora da Consultoria|O iFood revisa/);
});

it('rede no período: loja indisponível, revisão pendente, lojas fora da Consultoria e a rede indisponível', () => {
  const dia = '2026-11-26', anterior = '2026-11-25';
  const tela = (resultado: object, aberta = LOJA_2) => renderToStaticMarkup(RedeNoPeriodo({
    resultado: resultado as never, base: '/rodolfo/erp/casa-de-teste/consultoria-delivery', parceiro: 'Parceiro', aberta, ambiente: 'TEST',
    pagina: pagina(dia, dia),
  }));
  const html = tela({ ok: true, marcas: SEM_MARCAS,
    lojas: [{ ...LOJA_FECHADA, vitrines: 1, indisponivel: 'A loja está inativa.', semColeta: 0 }, { ...LOJA_1, vitrines: 2, indisponivel: null, semColeta: 0 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
    foraDoRecorte: [{ id: 'loja-4', nome: 'Loja sem marca' }, { id: 'loja-5', nome: 'Quiosque' }],
    selecionado: { inicio: dia, fim: dia, diasEsperados: 1, diasCompletos: 0, totais: null,
      dias: [{ dia, lojasComNumero: 2, semNumero: ['loja-3'], revisaoPendente: true, vendas: null }],
      porLoja: [
        { lojaId: 'loja-3', diasCompletos: 0, revisaoPendente: false, totais: null },
        { lojaId: 'loja-1', diasCompletos: 1, revisaoPendente: true, totais: vendasDaRede(3, null) },
        { lojaId: 'loja-2', diasCompletos: 1, revisaoPendente: false, totais: vendasDaRede(0, 0) },
      ] },
    anterior: { inicio: anterior, fim: anterior, diasEsperados: 1, diasCompletos: 0, totais: null,
      dias: [{ dia: anterior, lojasComNumero: 0, semNumero: ['loja-3', 'loja-1', 'loja-2'], revisaoPendente: false, vendas: null }],
      porLoja: ['loja-3', 'loja-1', 'loja-2'].map(lojaId => ({ lojaId, diasCompletos: 0, revisaoPendente: false, totais: null })) },
  });
  // A loja indisponível fica sem número, com a explicação, e continua podendo ser aberta como no seletor de lojas.
  expect(linhasPorLoja(html)).toEqual([
    ['Loja fechada 1 vitrine liberada A loja está inativa. Abrir loja · Loja fechada Selecionado 0 de 1 dias com número Sem dado Sem dado Sem dado',
      'Anterior 0 de 1 dias com número Sem dado Sem dado Sem dado'],
    ['Loja de teste 2 vitrines somadas Abrir loja · Loja de teste Selecionado 1 de 1 dias com número Revisão do iFood em andamento 3 Sem dado 0',
      'Anterior 0 de 1 dias com número Sem dado Sem dado Sem dado'],
    ['Loja vizinha 1 vitrine somada Aberta abaixo Selecionado 1 de 1 dias com número 0 R$ 0,00 0', 'Anterior 0 de 1 dias com número Sem dado Sem dado Sem dado'],
  ]);
  expect(linksAbrirLoja(html)).toEqual([`/rodolfo/erp/casa-de-teste/consultoria-delivery?loja=loja-3&inicio=${dia}&fim=${dia}`,
    `/rodolfo/erp/casa-de-teste/consultoria-delivery?loja=loja-1&inicio=${dia}&fim=${dia}`]);
  expect(barrasPorLoja(html)).toEqual([['Loja fechada A loja está inativa. Sem dado', false],
    ['Loja de teste O iFood não informou o GMV de um ou mais dias. Sem dado', false], ['Loja vizinha 1 de 1 dias com número R$ 0,00', false]]);
  // Revisão pendente: cobertura parcial, como na loja.
  const selecionado = texto(cartao(html, 'consultoria-rede-periodo-selecionado'));
  for (const trecho of ['Parcial', 'O iFood revisa um ou mais dias: o total usa a última publicação confirmada.', 'Sem total: falta número em 1 de 1 dia.'])
    expect(selecionado).toContain(trecho);
  expect(texto(cartao(html, 'consultoria-rede-periodo-anterior'))).toContain('Sem cobertura');
  for (const trecho of ['Parceiro › 3 lojas · iFood Analytics · TEST', 'Sem número: Loja fechada', 'Sem número: Loja fechada, Loja de teste, Loja vizinha',
    'Revisão do iFood em andamento', 'Nenhum dia do período tem o GMV de todas as lojas.']) expect(html).toContain(trecho);
  // Lojas ativas fora da Consultoria: pelo nome, para o total não ser lido como a rede inteira.
  const fora = cartao(html, 'consultoria-rede-periodo-fora');
  expect(texto(fora)).toBe('Fora da Consultoria Estas lojas ativas não têm vitrine liberada na Consultoria e não entram na soma. O total acima não é a rede inteira. Loja sem marca Quiosque');
  expect(html.indexOf('id="consultoria-rede-periodo-fora"')).toBeLessThan(html.indexOf('GMV concluído por loja'));
  const uma = tela({ ok: true, marcas: SEM_MARCAS, lojas: [{ ...LOJA_1, vitrines: 1, indisponivel: null, semColeta: 0 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
    foraDoRecorte: [{ id: 'loja-4', nome: 'Loja sem marca' }],
    selecionado: periodoDaRedeDeUmDia(dia, [['loja-1', vendasDaRede(1, 100)], ['loja-2', vendasDaRede(1, 100)]]),
    anterior: periodoDaRedeDeUmDia(anterior, [['loja-1', vendasDaRede(1, 100)], ['loja-2', vendasDaRede(1, 100)]]) });
  expect(texto(cartao(uma, 'consultoria-rede-periodo-fora'))).toBe('Fora da Consultoria Esta loja ativa não tem vitrine liberada na Consultoria e não entra na soma. O total acima não é a rede inteira. Loja sem marca');

  // Rede indisponível: a mensagem e mais nada.
  const indisponivel = tela({ ok: false, mensagem: 'Escolha um período válido para comparar a rede.' });
  expect(texto(indisponivel)).toBe('Rede no período Indisponível Escolha um período válido para comparar a rede.');
  expect(indisponivel).not.toMatch(/<table|<a |R\$|Sem dado/);
});

it('rede no período: vitrine sem coleta deixa a loja sem número e diz por quê, sem abrir a loja', () => {
  const dia = '2026-11-26', anterior = '2026-11-25';
  const semTotal = (inicio: string) => ({ inicio, fim: inicio, diasEsperados: 1, diasCompletos: 0, totais: null,
    dias: [{ dia: inicio, lojasComNumero: 1, semNumero: ['loja-1'], revisaoPendente: false, vendas: null }],
    porLoja: [{ lojaId: 'loja-1', diasCompletos: 0, revisaoPendente: false, totais: null },
      { lojaId: 'loja-2', diasCompletos: 1, revisaoPendente: false, totais: vendasDaRede(1, 100) }] });
  const html = renderToStaticMarkup(RedeNoPeriodo({
    resultado: { ok: true, marcas: SEM_MARCAS, lojas: [{ ...LOJA_1, vitrines: 2, indisponivel: null, semColeta: 1 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
      foraDoRecorte: [], selecionado: semTotal(dia), anterior: semTotal(anterior) } as never,
    base: '/erp/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_2, ambiente: 'TEST', pagina: pagina(dia, dia),
  }));
  expect(linhasPorLoja(html)[0][0]).toBe('Loja de teste 2 vitrines liberadas 1 vitrine sem coleta: abra a loja para ver o motivo. Abrir loja · Loja de teste '
    + 'Selecionado 0 de 1 dias com número Sem dado Sem dado Sem dado');
  expect(barrasPorLoja(html)[0]).toEqual(['Loja de teste 1 vitrine sem coleta: abra a loja para ver o motivo. Sem dado', false]);
  expect(html).not.toContain('R$ 0,00');
  // Na loja aberta, o motivo já está logo abaixo.
  const aberta = renderToStaticMarkup(RedeNoPeriodo({
    resultado: { ok: true, marcas: SEM_MARCAS, lojas: [{ ...LOJA_1, vitrines: 2, indisponivel: null, semColeta: 1 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
      foraDoRecorte: [], selecionado: semTotal(dia), anterior: semTotal(anterior) } as never,
    base: '/erp/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_1, ambiente: 'TEST', pagina: pagina(dia, dia),
  }));
  expect(linhasPorLoja(aberta)[0][0]).toBe('Loja de teste 2 vitrines liberadas 1 vitrine sem coleta: veja o motivo abaixo. Aberta abaixo '
    + 'Selecionado 0 de 1 dias com número Sem dado Sem dado Sem dado');
  expect(barrasPorLoja(aberta)[0]).toEqual(['Loja de teste 1 vitrine sem coleta: veja o motivo abaixo. Sem dado', false]);
});

// Marca na rede (Fatia H): a marca comercial do parceiro, pelo vínculo da vitrine no Barney, filtra a Rede no período.
const BURGER = { id: 'marca-burger', nome: 'Burger', lojas: 2 };
const GOURMET = { id: 'marca-gourmet', nome: 'Gourmet', inativa: true as const, lojas: 1 };
const OCULTO = '<input type="hidden" name="marca" value="marca-burger"/>';
/** Os campos ocultos da marca da rede em toda a página. */
const ocultos = (html: string) => html.match(/<input type="hidden" name="marca"[^>]*>/g) ?? [];

/** Loja no período com as duas vitrines incluídas: o formulário de vitrines e o "Abrir no período" aparecem. */
function lojaComDuasVitrines() {
  const periodo = (dia: string) => ({ inicio: dia, fim: dia, incluidas: 2, diasEsperados: 1, diasCompletos: 1, totais: vendasDaRede(3, 3000),
    dias: [{ dia, lidas: 2, semLeitura: [], revisaoPendente: false, vendas: vendasDaRede(3, 3000) }],
    composicao: [{ chave: 'fonte-1', diasLidos: 1, revisaoPendente: false, totais: vendasDaRede(1, 1000) },
      { chave: 'fonte-2', diasLidos: 1, revisaoPendente: false, totais: vendasDaRede(2, 2000) }] });
  const vitrine = (chave: string, nome: string) => ({ chave, nome, marca: null, incluida: true, leitura: 'com-coleta', explicacao: null });
  return { ok: true, vitrines: [vitrine('fonte-1', 'Marca de teste'), vitrine('fonte-2', 'Outra marca')],
    selecionado: periodo(DIA_DO_PERIODO), anterior: periodo(DIA_ANTERIOR) };
}

/** Rede da marca Burger nas duas lojas: a vitrine fonte-2 na loja aberta e uma vitrine na vizinha. */
const redeDaBurger = () => ({ ok: true, marcas: { opcoes: [BURGER, GOURMET], escolhida: BURGER, semAMarca: [], vitrinesSemMarca: 0 }, foraDoRecorte: [],
  lojas: [{ ...LOJA_1, vitrines: 1, indisponivel: null, semColeta: 0, vitrinesDaMarca: [{ chave: 'fonte-2', nome: 'Outra marca', comColeta: true }] },
    { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0, vitrinesDaMarca: [{ chave: 'conexao-vizinha', nome: 'Burger da vizinha', comColeta: true }] }],
  selecionado: periodoDaRedeDeUmDia(DIA_DO_PERIODO, [['loja-1', vendasDaRede(2, 2000)], ['loja-2', vendasDaRede(9, 9000)]]),
  anterior: periodoDaRedeDeUmDia(DIA_ANTERIOR, [['loja-1', vendasDaRede(1, 1000)], ['loja-2', vendasDaRede(3, 3000)]]) });

/** Período com a loja aberta somando duas de três vitrines (fonte-1 e fonte-2), duas lojas no recorte e a rede informada. */
const periodoComRede = (comparacaoDaRede: object, comparacaoDaLoja: unknown = lojaComDuasVitrines()) =>
  ({ ...resultadoDoPeriodo(comparacaoDaLoja, ['fonte-1', 'fonte-2'], [LOJA_1, LOJA_2]), comparacaoDaRede });

it('marca na rede: o seletor oferece "Todas as marcas" e cada marca com as lojas e "(inativa)", mantendo loja, marca para consultar, período e vitrines', async () => {
  caso.ler.mockResolvedValue(periodoComRede({ ok: true, marcas: { opcoes: [BURGER, GOURMET], escolhida: null, semAMarca: [], vitrinesSemMarca: 1 },
    foraDoRecorte: [], lojas: [{ ...LOJA_1, vitrines: 2, indisponivel: null, semColeta: 0 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
    selecionado: periodoDaRedeDeUmDia(DIA_DO_PERIODO, [['loja-1', vendasDaRede(3, 3000)], ['loja-2', vendasDaRede(9, 9000)]]),
    anterior: periodoDaRedeDeUmDia(DIA_ANTERIOR, [['loja-1', vendasDaRede(3, 3000)], ['loja-2', vendasDaRede(3, 3000)]]) }));
  for (const [indice, html] of (await paginasDoPeriodo()).entries()) {
    const rede = painelDaRede(html);
    const filtro = formulario(rede, 'Filtrar a rede por marca');
    expect(filtro).toContain(`action="${BASES[indice]}"`);
    expect(filtro).toContain('method="get"');
    // Rótulo visível ligado ao campo; a nota das vitrines sem marca é a descrição do campo.
    expect(filtro).toMatch(/<label for="consultoria-rede-periodo-marca"[^>]*>Marca na rede<\/label>/);
    expect(filtro).toContain('<select name="marca" id="consultoria-rede-periodo-marca"');
    expect(filtro).toContain('aria-describedby="consultoria-rede-periodo-marca-nota"');
    expect(rede).toMatch(/<p id="consultoria-rede-periodo-marca-nota"[^>]*>1 vitrine liberada sem marca vinculada no Barney não entra em nenhuma marca.<\/p>/);
    expect(opcoesDoSelect(filtro)).toEqual([['', 'Todas as marcas', true], ['marca-burger', 'Burger · 2 lojas', false], ['marca-gourmet', 'Gourmet (inativa) · 1 loja', false]]);
    // Mantém a loja aberta, a marca para consultar, o período e a seleção de vitrines; a marca vai no campo escolhido.
    for (const campo of ['name="loja" value="loja-1"', 'name="fonte" value="fonte-1"', `name="inicio" value="${DIA_DO_PERIODO}"`,
      `name="fim" value="${DIA_DO_PERIODO}"`, 'name="vitrines" value="fonte-1"', 'name="vitrines" value="fonte-2"']) expect(filtro).toContain(`<input type="hidden" ${campo}/>`);
    expect(filtro).toMatch(/<button type="submit"[^>]*>Atualizar rede<\/button>/);
    // O filtro vem logo depois do contexto da rede e antes dos totais.
    expect(rede.indexOf('Casa de teste › 2 lojas · iFood Analytics · TEST')).toBeLessThan(rede.indexOf('aria-label="Filtrar a rede por marca"'));
    expect(rede.indexOf('aria-label="Filtrar a rede por marca"')).toBeLessThan(rede.indexOf('id="consultoria-rede-periodo-selecionado"'));
    // Sem marca escolhida: a rede de antes, e nenhum formulário nem link leva marca.
    expect(rede).toMatch(/<h2[^>]*>Rede no período<\/h2>/);
    expect(ocultos(html)).toEqual([]);
    expect(linksAbrirLoja(rede)).toEqual([`${BASES[indice]}?loja=loja-2&inicio=${DIA_DO_PERIODO}&fim=${DIA_DO_PERIODO}`]);
    expect(linksAbrir(painelDaLoja(html))).toEqual([`${BASES[indice]}?loja=loja-1&fonte=fonte-2&inicio=${DIA_DO_PERIODO}&fim=${DIA_DO_PERIODO}`]);
  }
});

it('marca na rede escolhida: segue oculta nos formulários e links que recarregam o período; recusada, some; no dia, nunca', async () => {
  caso.ler.mockResolvedValue(periodoComRede(redeDaBurger()));
  const busca = { ...BUSCA_DO_PERIODO, vitrines: ['fonte-1', 'fonte-2'], marca: 'marca-burger' };
  const paginas = [
    renderToStaticMarkup(await ConsultoriaNoERP({ searchParams: Promise.resolve(busca) })),
    renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }), searchParams: Promise.resolve(busca) })),
  ];
  // As duas rotas encaminham a marca da URL; é o servidor quem decide se ela vale.
  expect(caso.ler.mock.calls.map(chamada => chamada[3].marca)).toEqual(['marca-burger', 'marca-burger']);
  for (const [indice, html] of paginas.entries()) {
    for (const rotulo of ['Consultar outra loja', 'Consultar outra marca', 'Comparar períodos', 'Vitrines da loja no período']) {
      expect(formulario(html, rotulo)).toContain(OCULTO);
    }
    expect(ocultos(html)).toEqual(Array(4).fill(OCULTO));
    // O seletor da própria rede leva a marca no campo escolhido, não num campo oculto repetido.
    const filtro = formulario(html, 'Filtrar a rede por marca');
    expect(filtro).not.toContain('type="hidden" name="marca"');
    expect(opcoesDoSelect(filtro)).toEqual([['', 'Todas as marcas', false], ['marca-burger', 'Burger · 2 lojas', true], ['marca-gourmet', 'Gourmet (inativa) · 1 loja', false]]);
    // Abrir outra vitrine no período mantém a marca; voltar ao dia, não.
    expect(linksAbrir(painelDaLoja(html))).toEqual([`${BASES[indice]}?loja=loja-1&fonte=fonte-2&inicio=${DIA_DO_PERIODO}&fim=${DIA_DO_PERIODO}&marca=marca-burger`]);
    expect(html).toContain(`href="${BASES[indice]}?loja=loja-1&amp;fonte=fonte-1&amp;dia=${DIA_DO_PERIODO}&amp;vitrines=fonte-1&amp;vitrines=fonte-2"`);
    // Abrir a vizinha pela rede leva só as vitrines da marca nela, a primeira como marca para consultar, e a marca.
    expect(linksAbrirLoja(painelDaRede(html))).toEqual([`${BASES[indice]}?loja=loja-2&fonte=conexao-vizinha&inicio=${DIA_DO_PERIODO}&fim=${DIA_DO_PERIODO}` +
      '&vitrines=conexao-vizinha&marca=marca-burger']);
  }

  // A seleção indisponível na loja: "Incluir todas" mantém a marca da rede.
  caso.ler.mockResolvedValue(periodoComRede(redeDaBurger(), { ok: false, mensagem: 'As vitrines escolhidas não estão disponíveis nesta loja.', selecaoIndisponivel: true }));
  for (const [indice, html] of (await paginasDoPeriodo()).entries()) {
    expect(painelDaLoja(html)).toContain(`href="${BASES[indice]}?loja=loja-1&amp;fonte=fonte-1&amp;inicio=${DIA_DO_PERIODO}&amp;fim=${DIA_DO_PERIODO}&amp;marca=marca-burger"`);
  }

  // Teto com a marca escolhida: a rede explica, o seletor continua e a marca segue nos formulários.
  const marcas = { opcoes: [BURGER, GOURMET], semAMarca: [], vitrinesSemMarca: 0 };
  caso.ler.mockResolvedValue(periodoComRede({ ok: false, mensagem: 'Teto da rede (teste).', marcas: { ...marcas, escolhida: BURGER } }));
  for (const html of await paginasDoPeriodo()) {
    expect(painelDaRede(html)).toContain('Teto da rede (teste).');
    expect(ocultos(html)).toEqual(Array(4).fill(OCULTO));
    expect(opcoesDoSelect(formulario(html, 'Filtrar a rede por marca'))[1]).toEqual(['marca-burger', 'Burger · 2 lojas', true]);
  }
  // Marca fora do recorte: a rede recusa e devolve a escolha; nenhum formulário leva a marca recusada.
  caso.ler.mockResolvedValue(periodoComRede({ ok: false, mensagem: MARCA_FORA_DO_RECORTE, marcas: { ...marcas, escolhida: null } }));
  for (const html of await paginasDoPeriodo()) {
    expect(painelDaRede(html)).toContain(MARCA_FORA_DO_RECORTE);
    expect(ocultos(html)).toEqual([]);
    expect(opcoesDoSelect(formulario(html, 'Filtrar a rede por marca'))[0]).toEqual(['', 'Todas as marcas', true]);
  }
  // No dia não há rede: nenhum formulário leva marca, mesmo com a marca na URL.
  caso.ler.mockResolvedValue(resultadoDoDia([LOJA_1, LOJA_2]));
  const busca2 = { dia: '2026-11-26', marca: 'marca-burger' };
  for (const html of [renderToStaticMarkup(await ConsultoriaNoERP({ searchParams: Promise.resolve(busca2) })),
    renderToStaticMarkup(await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }), searchParams: Promise.resolve(busca2) }))]) {
    expect(html).not.toMatch(/name="marca"|Marca na rede/);
  }
});

it('marca na rede: título, contexto, barras e tabela só com as vitrines da marca, lojas sem a marca pelo nome e abrir loja com a marca', () => {
  const dia = '2026-11-26', anterior = '2026-11-25';
  const barra = [{ chave: 'conexao-bbbb1111', nome: 'Burger Barra', comColeta: true }, { chave: 'conexao-bbbb2222', nome: 'Burger Barra', comColeta: true }];
  const html = renderToStaticMarkup(RedeNoPeriodo({
    resultado: { ok: true, marcas: { opcoes: [BURGER, GOURMET], escolhida: BURGER, semAMarca: [LOJA_FECHADA], vitrinesSemMarca: 2 }, foraDoRecorte: [],
      lojas: [{ ...LOJA_1, vitrines: 1, indisponivel: null, semColeta: 0, vitrinesDaMarca: [{ chave: 'fonte-2', nome: 'Burger Centro', comColeta: true }] },
        { ...LOJA_2, vitrines: 2, indisponivel: null, semColeta: 0, vitrinesDaMarca: barra }],
      selecionado: periodoDaRedeDeUmDia(dia, [['loja-1', vendasDaRede(2, 3000)], ['loja-2', vendasDaRede(6, 7000)]]),
      anterior: periodoDaRedeDeUmDia(anterior, [['loja-1', vendasDaRede(1, 1000)], ['loja-2', null]]),
    }, base: '/erp/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_1, ambiente: 'PRODUCAO', pagina: pagina(dia, dia),
  }));
  // Título, subtítulo, contexto e o aviso do recorte dizem que é só a marca.
  expect(html).toMatch(/<h2[^>]*>Rede no período · Burger<\/h2>/);
  for (const trecho of ['Soma só das vitrines da marca Burger em cada loja da Consultoria, no período escolhido e no anterior.',
    'Parceiro › Burger › 2 lojas · iFood Analytics · Produção · America/Sao_Paulo',
    'Cada loja entra só com as vitrines liberadas da marca Burger, mesmo quando a loja aberta abaixo soma outras vitrines. Os dois períodos usam as ' +
      'mesmas lojas e vitrines: liberar ou retirar uma loja ou vitrine, ou trocar a marca de uma vitrine, muda o recorte, não é crescimento.',
    '2 vitrines liberadas sem marca vinculada no Barney não entram em nenhuma marca.',
    'A parte da marca Burger em cada loja, só com as vitrines dela e a sua própria cobertura. Loja com algum dia sem número fica sem dado, nunca zero.',
    '<caption class="sr-only">Por loja, só a marca Burger: vitrines,', 'GMV concluído por dia · Rede · Burger · 26/11/2026 a 26/11/2026',
    'Dia a dia da rede no período selecionado, só a marca Burger: 26/11/2026 a 26/11/2026']) expect(html).toContain(trecho);
  expect(texto(cartao(html, 'consultoria-rede-periodo-selecionado'))).toContain('GMV de pedidos concluídos R$ 100,00 Pedidos concluídos 8 Cancelados 0');
  // A loja sem a marca fica fora da soma, pelo nome: sem barra, sem linha, nunca zero.
  expect(texto(cartao(html, 'consultoria-rede-periodo-sem-a-marca'))).toBe(
    'Lojas sem a marca Esta loja da Consultoria não tem vitrine liberada da marca Burger e fica fora da soma. Loja fechada');
  expect(html.indexOf('id="consultoria-rede-periodo-sem-a-marca"')).toBeLessThan(html.indexOf('GMV concluído da marca Burger por loja'));
  expect(html).toContain('GMV concluído da marca Burger por loja no período selecionado');
  expect(barrasPorLoja(html, 'GMV concluído da marca Burger por loja · 26/11/2026 a 26/11/2026')).toEqual([
    ['Loja de teste 1 de 1 dias com número R$ 30,00', true], ['Loja vizinha 1 de 1 dias com número R$ 70,00', true]]);
  // Por loja: as vitrines da marca em cada loja, pelo nome (homônimas com a referência da origem).
  expect(linhasPorLoja(html)).toEqual([
    ['Loja de teste 1 vitrine da marca somada: Burger Centro Aberta abaixo Selecionado 1 de 1 dias com número 2 R$ 30,00 0',
      'Anterior 1 de 1 dias com número 1 R$ 10,00 0'],
    ['Loja vizinha 2 vitrines da marca somadas: Burger Barra · origem final bbbb1111, Burger Barra · origem final bbbb2222 Abrir loja · Loja vizinha ' +
      'Selecionado 1 de 1 dias com número 6 R$ 70,00 0', 'Anterior 0 de 1 dias com número Sem dado Sem dado Sem dado'],
  ]);
  // Abrir loja leva as vitrines da marca, a primeira como marca para consultar, e a marca da rede.
  expect(linksAbrirLoja(html)).toEqual(['/erp/consultoria-delivery?loja=loja-2&fonte=conexao-bbbb1111&inicio=2026-11-26&fim=2026-11-26' +
    '&vitrines=conexao-bbbb1111&vitrines=conexao-bbbb2222&marca=marca-burger']);
  expect(tabelaPorLoja(html)).not.toContain('Loja fechada');
  expect(html).not.toContain('R$ 0,00');
  // A primeira vitrine da marca sem coleta: "Abrir loja" abre pela que tem coleta, porque o período de uma vitrine sem coleta é
  // recusado. As duas continuam na soma da loja, que mostra por que a primeira está sem número.
  const umaSemColeta = renderToStaticMarkup(RedeNoPeriodo({
    resultado: { ok: true, marcas: { opcoes: [BURGER, GOURMET], escolhida: BURGER, semAMarca: [], vitrinesSemMarca: 0 }, foraDoRecorte: [],
      lojas: [{ ...LOJA_1, vitrines: 1, indisponivel: null, semColeta: 0, vitrinesDaMarca: [{ chave: 'fonte-2', nome: 'Burger Centro', comColeta: true }] },
        { ...LOJA_2, vitrines: 2, indisponivel: null, semColeta: 1, vitrinesDaMarca: [{ ...barra[0], comColeta: false }, barra[1]] }],
      selecionado: periodoDaRedeDeUmDia(dia, [['loja-1', vendasDaRede(2, 3000)], ['loja-2', null]]),
      anterior: periodoDaRedeDeUmDia(anterior, [['loja-1', vendasDaRede(1, 1000)], ['loja-2', null]]),
    }, base: '/erp/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_1, ambiente: 'PRODUCAO', pagina: pagina(dia, dia),
  }));
  expect(linksAbrirLoja(umaSemColeta)).toEqual(['/erp/consultoria-delivery?loja=loja-2&fonte=conexao-bbbb2222&inicio=2026-11-26&fim=2026-11-26' +
    '&vitrines=conexao-bbbb1111&vitrines=conexao-bbbb2222&marca=marca-burger']);
  expect(texto(html)).not.toMatch(/%|Variação|Participação|Fora da Consultoria/);

  // Marca inativa, a loja da marca indisponível e duas lojas sem a marca (a aberta entre elas): nada vira zero.
  const inativa = renderToStaticMarkup(RedeNoPeriodo({
    resultado: { ok: true, marcas: { opcoes: [BURGER, GOURMET], escolhida: GOURMET, semAMarca: [LOJA_1, LOJA_2], vitrinesSemMarca: 0 }, foraDoRecorte: [],
      lojas: [{ ...LOJA_FECHADA, vitrines: 1, indisponivel: 'A loja está inativa.', semColeta: 0,
        vitrinesDaMarca: [{ chave: 'conexao-gourmet', nome: 'Gourmet Centro', comColeta: false }] }],
      selecionado: periodoDaRedeDeUmDia(dia, [['loja-3', null]]), anterior: periodoDaRedeDeUmDia(anterior, [['loja-3', null]]),
    }, base: '/rodolfo/erp/casa-de-teste/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_1, ambiente: 'TEST', pagina: pagina(dia, dia),
  }));
  expect(inativa).toMatch(/<h2[^>]*>Rede no período · Gourmet \(inativa\)<\/h2>/);
  expect(inativa).toContain('Parceiro › Gourmet (inativa) › 1 loja · iFood Analytics · TEST');
  expect(texto(cartao(inativa, 'consultoria-rede-periodo-sem-a-marca'))).toBe('Lojas sem a marca Estas lojas da Consultoria não têm vitrine ' +
    'liberada da marca Gourmet (inativa) e ficam fora da soma. Loja de teste Loja vizinha');
  expect(linhasPorLoja(inativa)).toEqual([[
    'Loja fechada 1 vitrine da marca: Gourmet Centro A loja está inativa. Abrir loja · Loja fechada Selecionado 0 de 1 dias com número Sem dado Sem dado Sem dado',
    'Anterior 0 de 1 dias com número Sem dado Sem dado Sem dado']]);
  // Sem leitura da loja, nenhuma vitrine da marca tem coleta confirmada: a loja abre pela sua marca padrão, com as vitrines da marca.
  expect(linksAbrirLoja(inativa)).toEqual(['/rodolfo/erp/casa-de-teste/consultoria-delivery?loja=loja-3&inicio=2026-11-26' +
    '&fim=2026-11-26&vitrines=conexao-gourmet&marca=marca-gourmet']);
  expect(opcoesDoSelect(inativa)).toEqual([['', 'Todas as marcas', false], ['marca-burger', 'Burger · 2 lojas', false], ['marca-gourmet', 'Gourmet (inativa) · 1 loja', true]]);
  expect(inativa).not.toMatch(/R\$|vinculada no Barney/);
});

it('marca na rede: sem marca vinculada só a nota, sem inferir pelo nome; recusada pelo filtro ou pelo teto, o seletor continua, e a recusa da marca leva à soma de todas', () => {
  const dia = '2026-11-26', anterior = '2026-11-25';
  const tela = (resultado: object) => renderToStaticMarkup(RedeNoPeriodo({
    resultado: resultado as never, base: '/erp/consultoria-delivery', parceiro: 'Parceiro', aberta: LOJA_1, ambiente: 'TEST',
    pagina: pagina(dia, dia, ['fonte-1']),
  }));
  const rede = (marcas: object) => tela({ ok: true, marcas, foraDoRecorte: [],
    lojas: [{ ...LOJA_1, vitrines: 1, indisponivel: null, semColeta: 0 }, { ...LOJA_2, vitrines: 1, indisponivel: null, semColeta: 0 }],
    selecionado: periodoDaRedeDeUmDia(dia, [['loja-1', vendasDaRede(1, 100)], ['loja-2', vendasDaRede(1, 100)]]),
    anterior: periodoDaRedeDeUmDia(anterior, [['loja-1', vendasDaRede(1, 100)], ['loja-2', vendasDaRede(1, 100)]]) });
  const NOTA = 'Nenhuma vitrine da Consultoria tem marca vinculada no Barney. A visão por marca aparece quando houver o vínculo.';

  // Nenhuma vitrine do recorte com marca vinculada: a nota, sem seletor; a rede segue somando todas as vitrines.
  const semVinculo = rede({ ...SEM_MARCAS, vitrinesSemMarca: 3 });
  expect(semVinculo).toContain(NOTA);
  expect(semVinculo).not.toMatch(/<form|<select|Marca na rede|Todas as marcas/);
  expect(semVinculo).toMatch(/<h2[^>]*>Rede no período<\/h2>/);
  expect(linksAbrirLoja(semVinculo)).toEqual(['/erp/consultoria-delivery?loja=loja-2&inicio=2026-11-26&fim=2026-11-26']);
  // A marca vem do vínculo, nunca do nome da vitrine.
  expect(NOTA).not.toMatch(/nome/i);
  // Sem marca e sem vitrine para explicar, nada sobre marca.
  expect(rede(SEM_MARCAS)).not.toMatch(/<form|marca vinculada|Marca na rede/);

  // Marca fora do recorte: a mensagem e o seletor, com a soma de todas escolhida e o estado da página mantido.
  const marcas = { opcoes: [BURGER], semAMarca: [], vitrinesSemMarca: 0 };
  const recusada = tela({ ok: false, mensagem: MARCA_FORA_DO_RECORTE, marcas: { ...marcas, escolhida: null } });
  expect(texto(recusada)).toBe(`Rede no período Indisponível ${MARCA_FORA_DO_RECORTE} Ver a soma de todas as marcas Marca na rede Todas as marcas ` +
    'Burger · 2 lojas Atualizar rede');
  // A soma de todas: a mesma página, com a loja aberta como estava e sem a marca.
  const somaDeTodas = (html: string) => [...html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>Ver a soma de todas as marcas/g)].map(([, href]) => href.replaceAll('&amp;', '&'));
  expect(somaDeTodas(recusada)).toEqual(['/erp/consultoria-delivery?loja=loja-1&fonte=fonte-1&inicio=2026-11-26&fim=2026-11-26&vitrines=fonte-1']);
  expect(opcoesDoSelect(recusada)).toEqual([['', 'Todas as marcas', true], ['marca-burger', 'Burger · 2 lojas', false]]);
  for (const campo of ['name="loja" value="loja-1"', 'name="fonte" value="fonte-1"', 'name="inicio" value="2026-11-26"', 'name="fim" value="2026-11-26"',
    'name="vitrines" value="fonte-1"']) expect(formulario(recusada, 'Filtrar a rede por marca')).toContain(`<input type="hidden" ${campo}/>`);
  expect(recusada).not.toMatch(/<table|R\$|Sem dado/);
  // Teto com a marca escolhida: o seletor mostra a marca, para trocar por uma com menos lojas.
  const teto = tela({ ok: false, mensagem: 'Teto da rede (teste).', marcas: { ...marcas, escolhida: BURGER } });
  expect(opcoesDoSelect(teto)).toEqual([['', 'Todas as marcas', false], ['marca-burger', 'Burger · 2 lojas', true]]);
  expect(somaDeTodas(teto)).toEqual([]);
  // Recusa sem nenhuma marca vinculada (um link salvo depois de o vínculo sair no Barney): a mensagem, o link para a soma de
  // todas, que não tem seletor para escolher, e a nota.
  const semSeletor = tela({ ok: false, mensagem: MARCA_FORA_DO_RECORTE, marcas: { ...SEM_MARCAS, vitrinesSemMarca: 2 } });
  expect(texto(semSeletor)).toBe(`Rede no período Indisponível ${MARCA_FORA_DO_RECORTE} Ver a soma de todas as marcas ${NOTA}`);
  expect(somaDeTodas(semSeletor)).toEqual(['/erp/consultoria-delivery?loja=loja-1&fonte=fonte-1&inicio=2026-11-26&fim=2026-11-26&vitrines=fonte-1']);
});
