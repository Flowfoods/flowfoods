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

beforeEach(() => {
  vi.clearAllMocks();
  caso.ctx.alcance.permissoes = new Set(['consultoria.ver']);
  caso.ctx.parceiro.homologacaoDeIntegracao = false;
  caso.ctx.podeEscrever = true;
  caso.ctx.bloqueio = null;
  caso.ler.mockResolvedValue({ ok: false, motivo: 'consulta', mensagem: 'Fonte em preparação.' });
  caso.recorte.mockResolvedValue({ liberado: false, consultoriaConexaoId: null, conexoesAdicionais: [], versaoRecorte: 'versao-inicial' });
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
    ok: true, dia: '2026-11-26', ambiente: 'PRODUCAO', vozDoCliente: 'sem-vinculo', loja: { id: 'loja-1', nome: 'Loja de teste' }, fonte, fontesLiberadas: [fonte], vitrinesDaMesa: [],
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
    ok: true, dia: '2026-11-26', ambiente: 'PRODUCAO', vozDoCliente: 'sem-vinculo', loja: { id: 'loja-1', nome: 'Loja de teste' },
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
    ok: true, ambiente: 'TEST', vozDoCliente: 'homologacao', dia: '2026-11-26', loja: { id: 'loja-1', nome: 'Loja de teste' }, fonte, fontesLiberadas: [fonte], vitrinesDaMesa: [],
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

it('ERP e Barney encaminham o intervalo e exibem indicadores e cobertura da origem selecionada', async () => {
  const dia = '2026-11-26', anterior = '2026-11-25';
  const busca = { inicio: dia, fim: dia, loja: 'loja-1', fonte: 'fonte-1' };
  const zero = { estado: 'disponivel', valor: '0' };
  caso.ler.mockResolvedValue({ ok: true, dia, ambiente: 'TEST', loja: { id: 'loja-1', nome: 'Loja de teste' },
    fontesLiberadas: [{ chave: 'fonte-1', nome: 'Marca de teste', marca: null }, { chave: 'fonte-2', nome: 'Outra marca', marca: null }], vitrinesDaMesa: [],
    fonte: { chave: 'fonte-1', nome: 'Origem de teste', marca: 'Marca de teste' }, comparacao: {
      selecionado: { inicio: dia, fim: dia, diasEsperados: 1, diasCobertos: 1, dias: [{ dia, estado: 'vazio-oficial', publicadaEm: '2026-11-27T12:00:00Z', revisaoPendente: true }],
        indicadores: { gmvConcluido: zero, pedidos: zero, concluidos: zero, cancelados: zero, ticketConcluidos: { estado: 'sem-dado', motivo: 'sem-pedidos' } } },
      anterior: { inicio: anterior, fim: anterior, diasEsperados: 1, diasCobertos: 0, dias: [{ dia: anterior, estado: 'ausente', publicadaEm: null, revisaoPendente: false, falhaDaTentativa: 'A leitura recebida precisa ser conferida.' }], indicadores: null },
    } });
  for (const pagina of [
    await ConsultoriaNoERP({ searchParams: Promise.resolve(busca) }),
    await ConsultoriaNoBarney({ params: Promise.resolve({ slug: 'casa-de-teste' }), searchParams: Promise.resolve(busca) }),
  ]) {
    const html = renderToStaticMarkup(pagina);
    expect(html).not.toContain('Imprimir ou salvar em PDF');
    const seletor = html.match(/<form[^>]*aria-label="Consultar outra marca"[\s\S]*?<\/form>/)?.[0];
    for (const trecho of ['Marca para consultar', 'Ver marca', 'name="inicio"', 'name="fim"', 'name="loja"', 'Outra marca', dia]) expect(seletor).toContain(trecho);
    for (const trecho of ['Comparação de períodos', '26/11/2026', '25/11/2026', 'Marca de teste', '1 de 1 dias', '0 de 1 dias',
      'Revisão pendente', 'Zero confirmado', 'Sem leitura', 'R$ 0,00', 'Cobertura incompleta',
      'Falha na leitura', 'Falha na última tentativa.', 'A leitura recebida precisa ser conferida.']) expect(html).toContain(trecho);
  }
  expect(caso.ler.mock.calls.map(chamada => chamada[3])).toEqual(Array(2).fill({
    lojaId: 'loja-1', fonteId: 'fonte-1', dia: undefined, inicio: dia, fim: dia,
  }));
});
