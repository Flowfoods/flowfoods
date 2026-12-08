import { renderToStaticMarkup } from 'react-dom/server';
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
import { LojaNoPeriodo } from '@/components/erp/telas/consultoria-periodos-loja';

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

it('a ação de nível 1 exige uma origem, conserva o ambiente autenticado e recusa escrita em parceiro bloqueado', async () => {
  const form = new FormData();
  expect(await acaoLiberarConsultoria('apelido-da-rota', null, form)).toMatchObject({ ok: false });
  expect(caso.mudar).not.toHaveBeenCalled();
  caso.sessaoBarney.mockClear();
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

it('o formulário versionado salva as marcas marcadas e permite remover a última adicional', async () => {
  const form = new FormData();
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
function resultadoDoDia(lojasDoRecorte: { id: string; nome: string }[]) {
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
