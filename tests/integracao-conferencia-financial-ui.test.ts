import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TelaConferenciaFinancial } from '@/components/erp/telas/integracoes/tela-conferencia-financial';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { doParceiro } from '@/lib/erp/tenant';
import { lerConferenciaFinancial, type ResultadoConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';
import { motivosDaTentativa } from '@/components/erp/telas/integracoes/leituras-eventos-financial';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/integracoes/core/conferencia-financial', () => ({ lerConferenciaFinancial: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));

// A renderização estática não dispara o clique em Filtro. Montar só o diálogo desta tela aberto.
vi.mock('@/components/erp/ui/Dialogo', async (original) => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) =>
    createElement(Dialogo, { ...props, aberto: props.aberto || props.id === 'financial-filtro' }) };
});

const loja = { id: 'loja-consulta', nome: 'Unidade selecionada' };
const consulta: Extract<ResultadoConferenciaFinancial, { ok: true }> = {
  ok: true, loja, lojas: [loja], competencia: '2026-06', ambiente: 'TEST', fonteMensal: 'SEM_DADOS',
  evidenciasEventos: [], tentativasColeta: [], filtroEventos: null,
  recibos: { total: 0, pagina: 1, paginas: 0, itens: [] },
  conexoes: [{ id: 'conexao', nome: 'Vínculo cadastrado', estado: 'ATIVA', estadoFinancial: 'ATIVO' }],
};
const ctx = { parceiro: { id: 'parceiro-tela', homologacaoDeIntegracao: true }, alcance: ALCANCE_FLOWFOODS, cliente: doParceiro('parceiro-tela') };
const ler = vi.mocked(lerConferenciaFinancial);
const html = async (busca: Record<string, string | string[] | undefined>, central = '/erp/integracoes') =>
  renderToStaticMarkup(await TelaConferenciaFinancial({ ctx, central, busca }));

describe('tela de conferência Financial · fontes e navegação', () => {
  beforeEach(() => { ler.mockReset(); ler.mockResolvedValue(consulta); });

  it('mantém cadastro, mês e origem distintos, mesmo com Financial ativo no ambiente de teste', async () => {
    const tela = await html({ loja: loja.id, competencia: '2026-06', origem: 'SIMULACAO' });
    expect(ler).toHaveBeenCalledWith(ctx.cliente, ctx.alcance, { parceiroId: ctx.parceiro.id, homologacaoDeIntegracao: true }, { lojaId: loja.id, competencia: '2026-06' });
    for (const texto of ['Unidade selecionada · junho de 2026 · Teste', 'Sem dados', 'Vínculo cadastrado', 'Financial ativo',
      'Nenhum pacote Financial recebido para esta loja e competência']) expect(tela).toContain(texto);
    expect(tela).not.toMatch(/R\$|data:application\/gzip|Baixar CSV/);
    expect(tela).not.toContain('Recibos de fontes');
    expect(tela).not.toContain('Leituras da API Financial Events');
  });

  it.each(['/erp/integracoes', '/rodolfo/integracoes/rede'])('mostra as leituras por marca no mês da loja em %s', async central => {
    const evidencia = { id: 'leitura-1', conexaoId: 'conexao-1', marcaId: 'marca-1', nomeMarca: 'Marca um', nomeConexao: 'Vínculo um',
      observadoEm: new Date('2026-07-02T01:20:00Z'), paginas: 2, eventos: 12, eventosComId: 10, impactoCentavos: '-1005', pendencias: [] };
    ler.mockResolvedValue({ ...consulta, ambiente: 'PRODUCAO', filtroEventos: { conexaoId: null, antes: null, proxima: null,
      origens: [evidencia, { conexaoId: 'conexao-2', nomeMarca: null, nomeConexao: 'Vínculo dois' }] }, evidenciasEventos: [evidencia,
      { ...evidencia, id: 'leitura-2', conexaoId: 'conexao-2', marcaId: null, nomeMarca: null, nomeConexao: 'Vínculo dois',
        eventosComId: null, impactoCentavos: null, pendencias: ['MOEDA_NAO_COMPROVADA'] }] });
    const tela = await html({ loja: loja.id, competencia: '2026-06' }, central);
    const secao = tela.match(/<section id="leituras-api".*?<\/section>/s)?.[0] ?? '';
    for (const texto of ['Leituras da API Financial Events', 'Unidade selecionada · junho de 2026 · Produção', 'Marca um', 'Vínculo um', 'Vínculo dois',
      '01/07/2026, 22:20', 'Páginas lidas', 'Eventos observados', 'Soma com impacto no repasse', '−R$ 10,05', 'Indisponível',
      'Eventos com UUID', '10 de 12', 'Não aferido', 'Sem UUID, não é possível identificar reenvios',
      'A fonte não confirmou a moeda dos valores.', 'A cobertura do mês continua pendente']) expect(secao).toContain(texto);
    expect(secao).not.toMatch(/MOEDA_NAO_COMPROVADA|R\$ 0,00|Recibos de fontes/);
    expect(tela).toContain('Nenhum pacote Financial recebido para esta loja e competência');
  });

  it.each([0, 1_234])('mostra a contagem medida de %i eventos com UUID mesmo sem moeda confirmada', async eventosComId => {
    ler.mockResolvedValue({ ...consulta, ambiente: 'PRODUCAO', evidenciasEventos: [{ id: 'leitura', conexaoId: 'c1', marcaId: null,
      nomeMarca: null, nomeConexao: 'Vínculo sintético', observadoEm: new Date(), paginas: 13, eventos: 1_234, eventosComId,
      impactoCentavos: null, pendencias: ['MOEDA_NAO_COMPROVADA'] }] });
    const tela = await html({ loja: loja.id, competencia: '2026-06' });
    const secao = tela.match(/<section id="leituras-api".*?<\/section>/s)?.[0] ?? '';
    expect(secao).toContain(eventosComId ? '1.234 de 1.234' : '0 de 1.234');
    expect(secao.includes('Sem UUID, não é possível identificar reenvios')).toBe(eventosComId === 0);
    expect(secao).toContain('A fonte não confirmou a moeda dos valores.');
    expect(secao).not.toMatch(/Não aferido|R\$/);
  });

  it('mantém a ausência de leitura distinta de um impacto observado de zero', async () => {
    ler.mockResolvedValue({ ...consulta, ambiente: 'PRODUCAO' });
    const tela = await html({ loja: loja.id, competencia: '2026-06' });
    expect(tela).toContain('Nenhuma leitura da API disponível para esta loja e competência.');
    expect(tela).not.toContain('R$');
    ler.mockResolvedValue({ ...consulta, ambiente: 'PRODUCAO', evidenciasEventos: [{ id: 'leitura', conexaoId: 'c1', marcaId: null,
      nomeMarca: null, nomeConexao: 'Vínculo sintético', observadoEm: new Date(), paginas: 1, eventos: 2, eventosComId: null, impactoCentavos: '0', pendencias: [] }] });
    expect(await html({ loja: loja.id, competencia: '2026-06' })).toContain('R$ 0,00');
  });

  it.each(['/erp/integracoes', '/rodolfo/integracoes/rede'])('mostra a última tentativa da coleta automática sem códigos nem valores em %s', async central => {
    const base = { ...consulta, ambiente: 'PRODUCAO' as const, filtroEventos: { conexaoId: null, antes: null, proxima: null, origens: [] } };
    ler.mockResolvedValue(base);
    const vazia = await html({ loja: loja.id, competencia: '2026-06' }, central);
    for (const texto of ['Coleta automática', 'a partir do dia 8 do mês seguinte',
      'Nenhuma tentativa da coleta automática registrada nesta competência.']) expect(vazia).toContain(texto);
    const tentadaEm = new Date('2026-07-08T15:01:00Z');
    ler.mockResolvedValue({ ...base, tentativasColeta: [
      { conexaoId: 'c1', nomeConexao: 'Vínculo um', nomeMarca: 'Marca um', estado: 'INCONCLUSIVA', motivo: null, http: null,
        eventos: 0, pendencias: ['SEM_EVENTOS'], tentadaEm },
      { conexaoId: 'c2', nomeConexao: 'Vínculo dois', nomeMarca: null, estado: 'RECUSADA', motivo: 'consulta-merchant', http: 503,
        eventos: null, pendencias: [], tentadaEm },
      { conexaoId: 'c3', nomeConexao: 'Vínculo três', nomeMarca: null, estado: 'COLETADA', motivo: null, http: null,
        eventos: 1234, pendencias: [], tentadaEm },
      { conexaoId: 'c5', nomeConexao: 'Vínculo cinco', nomeMarca: null, estado: 'COLETADA', motivo: null, http: null,
        eventos: 1, pendencias: [], tentadaEm },
      { conexaoId: 'c4', nomeConexao: 'Vínculo quatro', nomeMarca: null, estado: 'RECUSADA', motivo: 'motivo-novo', http: null,
        eventos: null, pendencias: [], tentadaEm },
    ] });
    const tela = await html({ loja: loja.id, competencia: '2026-06' }, central);
    const secao = tela.match(/<section aria-labelledby="coleta-automatica".*?<\/section>/s)?.[0] ?? '';
    for (const texto of ['Marca um · Vínculo um', 'Última tentativa em <time dateTime="2026-07-08T15:01:00.000Z">08/07/2026, 12:01</time>',
      'Inconclusiva', 'O iFood não devolveu eventos financeiros para esta competência.',
      'Vínculo dois', 'Recusada', 'O iFood não confirmou a loja vinculada.', 'Código de resposta do iFood: 503.',
      'Vínculo três</h4>', 'Coletada', 'Leitura confirmada com 1.234 eventos.', 'Leitura confirmada com 1 evento.',
      'Vínculo quatro', 'A leitura não foi concluída.']) expect(secao).toContain(texto);
    expect(secao).not.toMatch(/SEM_EVENTOS|consulta-merchant|motivo-novo|R\$/);
    // O histórico de leituras anteriores não repete a tentativa.
    ler.mockResolvedValue({ ...base, filtroEventos: { ...base.filtroEventos, conexaoId: 'c1', antes: 'leitura' } });
    expect(await html({ loja: loja.id, competencia: '2026-06', fonteLeitura: 'c1', antesLeitura: 'leitura' }, central)).not.toContain('Coleta automática');
    ler.mockResolvedValue({ ...base, filtroEventos: { ...base.filtroEventos, conexaoId: 'c1' } });
    expect(await html({ loja: loja.id, competencia: '2026-06', fonteLeitura: 'c1' }, central))
      .toContain('Nenhuma tentativa da coleta automática registrada para esta origem nesta competência.');
  });

  it('a tentativa usa o mesmo nome da origem no seletor das leituras', async () => {
    const origens = ['origem-a1234567', 'origem-b1234567'].map(conexaoId => ({ conexaoId, nomeMarca: 'Marca', nomeConexao: 'Vínculo' }));
    ler.mockResolvedValue({ ...consulta, ambiente: 'PRODUCAO', filtroEventos: { conexaoId: null, antes: null, proxima: null, origens },
      tentativasColeta: [{ conexaoId: 'origem-b1234567', nomeConexao: 'Vínculo', nomeMarca: 'Marca', estado: 'RECUSADA',
        motivo: 'origem-nao-autorizada', http: null, eventos: null, pendencias: [], tentadaEm: new Date() }] });
    const secao = (await html({ loja: loja.id, competencia: '2026-06' })).match(/<section aria-labelledby="coleta-automatica".*?<\/section>/s)?.[0] ?? '';
    expect(secao).toContain('Marca · Vínculo · origem final b1234567</h4>');
  });

  it.each([
    ['configuracao-referencia-invalida', 'Corrija a referência da credencial no cadastro do app.'],
    ['configuracao-credencial-ausente', 'Disponibilize a credencial do app ao coletor.'],
    ['configuracao-chave-ausente', 'Disponibilize ao coletor a chave que protege os tokens.'],
    ['configuracao-chave-invalida', 'Confira o formato da chave que protege os tokens.'],
    ['configuracao-base-invalida', 'Confira o endereço da API oficial usado pelo coletor.'],
    ['consulta-origem-indisponivel', 'O ERP não conseguiu consultar o vínculo da loja.'],
    ['preparo-indisponivel', 'O serviço não conseguiu preparar a consulta ao iFood.'],
    ['origem-ou-configuracao-indisponivel', 'Não foi possível conferir o vínculo ou a configuração da coleta.'],
    ['configuracao-do-coletor', 'A FlowFoods precisa conferir a configuração da coleta.'],
    ['id-evento-invalido', 'Um evento veio com o identificador fora do formato UUID. A leitura foi descartada.'],
    ['id-evento-repetido', 'O mesmo identificador apareceu em mais de um evento. A leitura foi descartada.'],
  ])('traduz a recusa %s sem mostrar o código nem sugerir nova autorização', async (motivo, texto) => {
    ler.mockResolvedValue({ ...consulta, ambiente: 'PRODUCAO', tentativasColeta: [
      { conexaoId: 'c1', nomeConexao: 'Vínculo', nomeMarca: null, estado: 'RECUSADA', motivo, http: null,
        eventos: null, pendencias: [], tentadaEm: new Date() },
    ] });
    const tela = await html({ loja: loja.id, competencia: '2026-06' }, '/rodolfo/integracoes/rede');
    const secao = tela.match(/<section aria-labelledby="coleta-automatica".*?<\/section>/s)?.[0] ?? '';
    expect(secao).toContain(texto);
    expect(secao).not.toContain(motivo);
    expect(secao).not.toMatch(/CLIENT_SECRET|INTEGRACAO_|R\$|Código de resposta|autoriza/i);
    if (motivo === 'configuracao-do-coletor') expect(secao).not.toMatch(/credencial|chave|tokens|API/i);
  });

  it('todo motivo da leitura Financial de produção tem texto na tela', () => {
    const fonte = readFileSync('src/lib/integracoes/ifood/leitura-financial-producao.ts', 'utf8');
    // Todo código em kebab-case do arquivo é motivo, menos a mensagem interna do erro da consulta de eventos.
    const motivos = new Set([...fonte.matchAll(/'([a-z]+(?:-[a-z]+)+)'/g)].map(m => m[1]).filter(m => m !== 'consulta-eventos'));
    expect(motivos.size).toBeGreaterThanOrEqual(16);
    expect([...motivos].filter(m => !motivosDaTentativa.has(m))).toEqual([]);
  });

  it('em teste não há coleta automática na tela', async () => {
    expect(await html({ loja: loja.id, competencia: '2026-06' })).not.toContain('Coleta automática');
  });

  it.each(['/erp/integracoes', '/rodolfo/integracoes/rede'])('respeita a conexão dos links e preserva a marca no histórico em %s', async central => {
    const origem = { conexaoId: 'c2', nomeMarca: 'Marca dois', nomeConexao: 'Origem dois' };
    const filtroEventos = { origens: [origem], conexaoId: 'c2', antes: null, proxima: null };
    const base = { ...consulta, ambiente: 'PRODUCAO' as const, conexoes: [
      { ...consulta.conexoes[0], id: 'c2' }, { ...consulta.conexoes[0], id: 'envio' }], filtroEventos };
    ler.mockResolvedValue(base);
    const ctxProducao = { ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } };
    const contexto = { parceiroId: ctxProducao.parceiro.id, homologacaoDeIntegracao: false };
    const renderizar = async (busca: Record<string, string>) => renderToStaticMarkup(await TelaConferenciaFinancial({
      ctx: ctxProducao, central, busca: { loja: loja.id, competencia: '2026-06', ...busca },
    }));
    const tela = await renderizar({ conexao: 'c2' });
    expect(ler).toHaveBeenLastCalledWith(expect.anything(), ctx.alcance, contexto,
      { lojaId: loja.id, competencia: '2026-06', conexaoLeitura: 'c2' });
    expect(tela).toContain('Nenhuma leitura da API disponível para Marca dois · Origem dois nesta competência.');
    expect(tela).toContain('name="fonteLeitura"');
    expect(tela).toContain('<option value="*">Todas as origens</option>');
    expect(tela).toMatch(/<option [^>]*value="c2"[^>]*selected=""[^>]*>Marca dois · Origem dois<\/option>/);
    expect(tela).not.toContain('Ver leituras anteriores');
    const leitura = { ...origem, id: 'observacao-anterior', marcaId: null, observadoEm: new Date('2026-07-01T00:00:00Z'),
      paginas: 1, eventos: 2, eventosComId: null, impactoCentavos: '110', pendencias: [] };
    ler.mockResolvedValue({ ...base, evidenciasEventos: [leitura], filtroEventos: { ...filtroEventos, proxima: leitura.id } });
    expect(await renderizar({ conexao: 'c2' })).toContain('fonteLeitura=c2&amp;antesLeitura=observacao-anterior#leituras-api');
    ler.mockResolvedValue({ ...base, filtroEventos: { ...filtroEventos, antes: leitura.id } });
    const anterior = await renderizar({ conexao: 'envio', fonteLeitura: 'c2', antesLeitura: leitura.id });
    expect(ler).toHaveBeenLastCalledWith(expect.anything(), ctx.alcance, contexto,
      { lojaId: loja.id, competencia: '2026-06', conexaoLeitura: 'c2', antesLeitura: 'observacao-anterior' });
    expect(anterior).toContain('Voltar às leituras mais recentes');
    expect(anterior).toContain('fonteLeitura=c2&amp;antesLeitura=observacao-anterior&amp;conexao=envio&amp;exemplo=conforme');
    await renderizar({ conexao: 'envio', fonteLeitura: '*' });
    expect(ler).toHaveBeenLastCalledWith(expect.anything(), ctx.alcance, contexto,
      { lojaId: loja.id, competencia: '2026-06' });
  });

  it.each(['/erp/integracoes', '/rodolfo/integracoes/rede'])('distingue origens homônimas no seletor e no histórico de %s', async central => {
    const nome = 'Marca · Vínculo';
    const origens = ['origem-a1234567', 'origem-b1234567'].map(conexaoId => ({ conexaoId, nomeMarca: 'Marca', nomeConexao: 'Vínculo' }));
    const [a, b] = origens;
    const base = { ...consulta, ambiente: 'PRODUCAO' as const, filtroEventos: { conexaoId: b.conexaoId, origens, antes: null, proxima: null } };
    ler.mockResolvedValue({ ...base, evidenciasEventos: [{ ...b, id: 'leitura', marcaId: null, observadoEm: new Date(),
      paginas: 1, eventos: 2, eventosComId: null, impactoCentavos: '0', pendencias: [] }] });
    const tela = await html({}, central);
    const rotulo = (id: string) => nome + ' · origem final ' + id.slice(-8);
    expect(tela).toContain(rotulo(a.conexaoId) + '</option>');
    expect(tela).toContain(rotulo(b.conexaoId) + '</option>');
    expect(tela).toContain('Histórico de ' + rotulo(b.conexaoId));
    expect(tela).toContain(rotulo(b.conexaoId) + '</h3>');
    ler.mockResolvedValue(base);
    expect(await html({}, central)).toContain('Nenhuma leitura da API disponível para ' + rotulo(b.conexaoId));
  });

  it.each(['/erp/integracoes', '/rodolfo/integracoes/rede'])('preserva o recorte no retorno e restringe os valores à loja fictícia em %s', async central => {
    const tela = await html({ loja: loja.id, competencia: '2026-06', exemplo: 'divergente' }, central);
    expect(tela).toContain(`href="${central}/financial?loja=loja-consulta&amp;competencia=2026-06"`);
    for (const texto of ['Loja fictícia', 'fevereiro de 2026', 'Dados simulados', 'Divergente', 'R$ 26,70', '−R$ 0,30', '9%', '8%', 'Baixar CSV.gz simulado']) expect(tela).toContain(texto);
    for (const texto of ['0012', 'Cartão de crédito', 'Recebedor', '03/02/2026', '04/03/2026', 'Pago', '+R$ 30,00', 'Sem impacto no repasse', 'Arquivo disponível e verificado']) expect(tela).toContain(texto);
    expect(tela).toContain('Data da referência · 03/02/2026');
    expect(tela).toContain('Previsão de repasse · 04/03/2026');
    expect(tela).toContain('Previsão de repasse · Não informada');
    expect(tela).not.toMatch(/Unidade selecionada|junho de 2026|Vínculo cadastrado/);
  });

  it('mostra as fontes faltantes sem converter ausência em valor zero', async () => {
    const tela = await html({ exemplo: 'incompleto' });
    expect(tela).toContain('Apenas o arquivo mensal está disponível');
    expect(tela).toContain('Pendente');
    for (const texto of ['Fonte de vendas ausente', 'Fonte de eventos ausente', 'Fonte de liquidações ausente']) expect(tela).toContain(texto);
    expect(tela).toContain('Baixar CSV.gz simulado');
    expect(tela).not.toContain('R$');
  });

  it('exibe o histórico do mês, paginação e taxas declaradas sem lançar valores no resultado', async () => {
    const recibo = { id: 'recibo-qa', conexaoId: 'conexao', ambiente: 'TEST' as const, competencia: '2026-06', produto: 'DELIVERY',
      origem: 'MANUAL_DECLARADA' as const, situacao: 'RECEBIDO_PARA_CONFERENCIA' as const, recebidoEm: new Date('2026-07-03T15:00:00Z'),
      requestIdSha256: '1'.repeat(64), arquivoSha256: '2'.repeat(64), manifestoSha256: '3'.repeat(64),
      eventosSha256: '4'.repeat(64), vigenciasSha256: '5'.repeat(64), pacoteSha256: '6'.repeat(64),
      linhasArquivo: 8, pedidosDistintos: 3, paginasEventos: 1, quantidadeEventos: 5, somas: null,
      vigencias: [{ inicio: '2026-06-01', fim: '2026-06-30', comissaoBp: 850, pagamentoBp: 315 }] };
    ler.mockResolvedValue({ ...consulta, fonteMensal: 'RECEBIDA_PARA_CONFERENCIA', recibos: { total: 13, paginas: 2, pagina: 1, itens: [recibo] } });
    const tela = await html({ loja: loja.id, competencia: '2026-06', pagina: '1' });
    for (const texto of ['Recibos de fontes', 'Recebido para conferência', '13 recibos', 'Produto DELIVERY', '8,5%', '3,15%', recibo.arquivoSha256, 'pagina=2#recibos']) expect(tela).toContain(texto);
    for (const texto of ['A conciliação da competência segue pendente', 'Recebido em', '03/07/2026, 12:00',
      'Arquivo mensal de conciliação', 'CSV.gz · competência declarada de junho de 2026', 'Eventos financeiros',
      'Consulta declarada para o mês inteiro', 'Liquidações e antecipações · Sem fonte neste recibo']) expect(tela).toContain(texto);
    expect(tela).not.toMatch(/Registrar recebimento|Baixar modelo do manifesto|R\$/);
    expect(tela).toContain('Somas indisponíveis neste recibo');
    const comSomas = { ...recibo, somas: { arquivoCentavos: '-1250', eventosCentavos: '-1251' } };
    ler.mockResolvedValue({ ...consulta, fonteMensal: 'RECEBIDA_PARA_CONFERENCIA', recibos: { total: 1, paginas: 1, pagina: 1, itens: [comSomas] } });
    const comValores = await html({ loja: loja.id, competencia: '2026-06' });
    for (const texto of ['Lançamentos com impacto no repasse', '−R$ 12,50', '−R$ 12,51', 'Eventos menos arquivo', '−R$ 0,01']) expect(comValores).toContain(texto);
    const foco = await html({ recibo: recibo.id }, '/rodolfo/integracoes/qa');
    expect(foco).toContain('Recibo disponível na consulta');
    expect(foco).toMatch(/<details[^>]*\bopen/);
    expect(await html({ recibo: 'inexistente' })).not.toContain('Recibo disponível na consulta');
    expect(await html({ erroEnvio: '413' })).toContain('Cada arquivo pode ter até 2 MiB.');
    expect(await html({ erroEnvio: '422' })).toContain('BRL na página ou em amount.currency da resposta original');
    expect(await html({ exemplo: 'conforme' })).not.toContain(recibo.pacoteSha256);
  });

  it('gera o modelo com o mês e a conexão autorizados somente no formulário de escrita', async () => {
    ler.mockResolvedValue({ ...consulta, competencia: '2024-02', conexoes: [{ ...consulta.conexoes[0], merchantDoModelo: 'merchant-sintetico' }] });
    const base = '/rodolfo/integracoes/qa';
    const tela = renderToStaticMarkup(await TelaConferenciaFinancial({ ctx, central: base, busca: {}, permitirEnvio: true }));
    expect(tela).toContain('Registrar recebimento');
    expect(tela).toContain('A moeda do CSV não comprova a dos eventos');
    const dados = /data:application\/json;charset=utf-8;base64,([\w+=/]+)/.exec(tela);
    const modelo = JSON.parse(Buffer.from(dados![1], 'base64').toString());
    expect(modelo).toMatchObject({ escopo: { lojaId: loja.id, merchantId: 'merchant-sintetico', competencia: '2024-02', ambiente: 'TEST' },
      arquivo: { sha256: null, produto: null }, configuracao: { canal: 'IFOOD', vigencias: [{ fim: '2024-02-29', comissaoBp: null, pagamentoBp: null }] } });
    expect(await html({}, base)).not.toContain('Registrar recebimento');
  });

  it('os links nativos de conexão mantêm a mesma escolha no manifesto e na ação de envio', async () => {
    ler.mockResolvedValue({ ...consulta, conexoes: [
      { ...consulta.conexoes[0], id: 'primeira', merchantDoModelo: 'merchant-1' },
      { ...consulta.conexoes[0], id: 'segunda', merchantDoModelo: 'merchant-2' },
    ] });
    const renderizar = async (conexao: string) => renderToStaticMarkup(await TelaConferenciaFinancial({
      ctx, central: '/rodolfo/integracoes/rede', busca: { conexao }, permitirEnvio: true,
    }));
    const tela = await renderizar('segunda');
    expect(tela).toContain('conexao=primeira#envio-fontes');
    expect(tela).toContain('conexao=segunda#envio-fontes');
    expect(tela).toContain('/financial/fontes?loja=loja-consulta&amp;conexao=segunda&amp;competencia=2026-06');
    expect(tela).not.toContain('/financial/fontes?loja=loja-consulta&amp;conexao=primeira');
    const href = /data:application\/json;charset=utf-8;base64,([\w+=/]+)/.exec(tela);
    expect(JSON.parse(Buffer.from(href![1], 'base64').toString()).escopo).toMatchObject({ conexaoId: 'segunda', merchantId: 'merchant-2' });
    const fora = await renderizar('fora');
    expect(fora).toContain('Escolha uma conexão disponível');
    expect(fora).not.toContain('multipart/form-data');
  });

  it.each([{ exemplo: 'desconhecido' }, { exemplo: ['conforme', 'divergente'] }])('recusa um cenário inválido ou repetido', async ({ exemplo }) => {
    const tela = await html({ exemplo });
    expect(tela).toContain('Cenário inválido');
    expect(tela).not.toMatch(/R\$|data:application\/gzip/);
  });

  it('exige consulta autorizada com loja inclusive pelo link direto do exemplo', async () => {
    ler.mockResolvedValueOnce({ ok: false, motivo: 'sem-permissao', mensagem: 'Loja indisponível.' });
    const negada = await html({ loja: 'fora', exemplo: 'conforme' });
    ler.mockResolvedValueOnce({ ...consulta, loja: null, lojas: [], conexoes: [] });
    const vazia = await html({ exemplo: 'conforme' });
    expect(negada).toContain('Loja indisponível');
    expect(vazia).toContain('Nenhuma loja disponível');
    for (const tela of [negada, vazia]) expect(tela).not.toMatch(/R\$|Loja fictícia|data:application\/gzip|Ver exemplo/);
  });
});
