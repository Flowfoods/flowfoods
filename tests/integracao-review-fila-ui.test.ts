import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/review/page';

// A renderização estática não dispara o clique em Filtro. Montar só o diálogo desta tela aberto.
vi.mock('@/components/erp/ui/Dialogo', async (original) => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) =>
    createElement(Dialogo, { ...props, aberto: props.aberto || props.id === 'review-fila-filtro' }) };
});

const api = vi.hoisted(() => ({
  exigirParceiro: vi.fn(), exigirPermissao: vi.fn(), leituraDoParceiro: vi.fn(),
  moduloLiberado: vi.fn(), transacao: vi.fn(), lojas: vi.fn(), listar: vi.fn(), consultar: vi.fn(), periodo: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', () => ({
  exigirParceiro: api.exigirParceiro, exigirPermissao: api.exigirPermissao, leituraDoParceiro: api.leituraDoParceiro,
}));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: api.moduloLiberado }));
vi.mock('@/lib/integracoes/ifood/review-fila', () => ({ listarReviewFila: api.listar, consultarReviewFila: api.consultar }));
vi.mock('@/lib/integracoes/core/consulta-periodo-review-test', () => ({ lerConsultaPeriodoReviewTest: api.periodo, solicitarConsultaPeriodoReviewTest: vi.fn() }));

const ctx = { parceiro: { id: 'parceiro-teste', slug: 'sandbox', nome: 'Parceiro sintético', homologacaoDeIntegracao: true } };
const tx = { loja: { findMany: api.lojas } };
const loja = { id: 'loja-autorizada', nome: 'Loja de teste' };
const criadoEm = '2026-11-27T13:00:00.000Z';
const itens = [
  { avaliacaoLocalId: 'sugestao-teste', estado: 'RASCUNHO', revisaoAtual: 2, criadoEm, parceiroId: 'segredo-de-fixture' },
  { avaliacaoLocalId: 'aprovacao-teste', estado: 'APROVADA', revisaoAtual: 1, criadoEm },
];
const pagina = (busca: Awaited<Parameters<typeof ReviewNoNivel1>[0]['searchParams']> = {}) =>
  ReviewNoNivel1({ params: Promise.resolve({ slug: ctx.parceiro.slug }), searchParams: Promise.resolve(busca) });
const html = async (busca?: Parameters<typeof pagina>[0]) => renderToStaticMarkup(await pagina(busca));

beforeEach(() => {
  vi.resetAllMocks();
  api.exigirParceiro.mockResolvedValue(ctx);
  api.leituraDoParceiro.mockReturnValue({ transacao: api.transacao });
  api.transacao.mockImplementation(fn => fn(tx));
  api.moduloLiberado.mockResolvedValue(true);
  api.lojas.mockResolvedValue([loja]);
  api.listar.mockResolvedValue({ itens, proximoId: null });
  api.periodo.mockResolvedValue({ origemDisponivel: false, recibo: null });
});

describe('Review no Barney · consulta de demonstração', () => {
  it('usa leitura do parceiro e o filtro da loja em uma transação repetível', async () => {
    const conteudo = await html();
    expect(conteudo).toContain(`/crm-clube/voz-do-cliente?loja=${loja.id}&amp;historico=1`);
    expect(conteudo).toContain('Histórico de casos');
    expect(conteudo).toContain('href="https://portal.ifood.com.br/evaluation-policies"');
    expect(conteudo).toContain('Política de Avaliações do iFood');
    expect(api.exigirParceiro).toHaveBeenCalledWith('sandbox');
    expect(api.leituraDoParceiro).toHaveBeenCalledExactlyOnceWith('parceiro-teste');
    expect(api.transacao).toHaveBeenCalledWith(expect.any(Function), { repetivel: true });
    expect(api.lojas).toHaveBeenCalledWith(expect.objectContaining({ where: { ativa: true } }));
    expect(api.exigirPermissao).toHaveBeenCalledWith(ctx, 'integracao.ver', { lojaId: loja.id });
    expect(api.listar).toHaveBeenCalledExactlyOnceWith(tx, { lojaId: loja.id, limite: 20 });
    expect(api.consultar).not.toHaveBeenCalled();
    expect(api.periodo).not.toHaveBeenCalled();
    expect(conteudo).toContain('Demonstração · dados simulados');
    expect(conteudo).toContain('/crm-clube/voz-do-cliente?loja=loja-autorizada&amp;exemplo=1');
    expect(conteudo).toContain('Aprovada na simulação');
    expect(conteudo).toContain('>Rascunho<');
    expect(conteudo).toContain('method="get"');
    expect(conteudo).toContain('avaliacao=aprovacao-teste#review-fila-revisao');
    expect(conteudo).not.toMatch(/\$ACTION|>Enviar|segredo-de-fixture/);
  });

  it('mostra só a revisão atual da linha selecionada e mantém o filtro ao voltar e avançar', async () => {
    api.listar.mockResolvedValue({ itens: [itens[0]], proximoId: 'seguinte' });
    api.consultar.mockResolvedValue({ revisaoAtual: 2, revisoes: [
      { numero: 1, texto: 'Texto histórico', criadoEm },
      { numero: 2, texto: 'Texto sintético <b>literal</b>', criadoEm, fatosComentario: 'Fato interno' },
    ] });
    const conteudo = await html({ loja: loja.id, estado: 'RASCUNHO', depois: 'anterior', avaliacao: 'sugestao-teste' });
    expect(api.listar).toHaveBeenCalledWith(tx, { lojaId: loja.id, estado: 'RASCUNHO', depoisId: 'anterior', limite: 20 });
    expect(api.consultar).toHaveBeenCalledExactlyOnceWith(tx, { lojaId: loja.id, avaliacaoLocalId: 'sugestao-teste' });
    expect(api.periodo).toHaveBeenCalledExactlyOnceWith(ctx, loja.id, { pagina: undefined, recibo: undefined });
    expect(conteudo).toContain('Texto sintético &lt;b&gt;literal&lt;/b&gt;');
    expect(conteudo).toContain('id="review-fila-revisao"');
    expect(conteudo).not.toMatch(/Texto histórico|Fato interno/);
    expect(conteudo).toContain(`?loja=${loja.id}&amp;estado=RASCUNHO&amp;depois=anterior`);
    expect(conteudo).toContain(`?loja=${loja.id}&amp;estado=RASCUNHO&amp;depois=seguinte`);
  });

  it('calcula a média pelas mesmas avaliações das cinco faixas e distingue a janela oficial de três meses', async () => {
    const recibo = { id: 'solicitacao', de: '2026-10-13', ate: '2026-10-14', fimApi: '2026-10-15T02:59:59Z',
      solicitadoEm: new Date(criadoEm), concluidoEm: new Date(criadoEm), estado: 'CONCLUIDA', cobertura: 'COMPLETA',
      total: 5, distribuicao: [1, 0, 0, 0, 2], semNota: 2, paginas: 1, httpResumo: 200, totalResumo: 50, validasResumo: 43, notaResumo: 4.9, motivo: null };
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo });
    const tela = await html({ loja: loja.id });
    expect(tela).toContain('3,67');
    expect(tela).toContain('3 avaliações com nota');
    expect(tela).not.toContain('5 avaliações com nota');
    expect(tela).toContain('Resumo oficial dos últimos três meses');
    expect(tela).toContain('4,9');
    expect(tela).toContain('Distribuição das notas');
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: { ...recibo, distribuicao: [0, 0, 0, 0, 0], semNota: 5 } });
    const semNotas = await html({ loja: loja.id });
    expect(semNotas).toContain('Sem nota disponível');
    expect(semNotas).toContain('0 avaliações com nota');
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: { ...recibo, total: 0, semNota: 0, distribuicao: [0, 0, 0, 0, 0], httpResumo: 404 } });
    const vazia = await html({ loja: loja.id });
    expect(vazia).toContain('A consulta ao iFood não retornou avaliações para este período.');
    expect(vazia).toContain('Avaliações recentes podem aparecer mais tarde. Consulte novamente incluindo a data da avaliação.');
    expect(vazia).toContain('Resumo oficial indisponível');
    expect(vazia).toContain('Consulta do resumo · HTTP 404');
    expect(vazia).toContain('O iFood desativou o resumo no ambiente de teste.');
    expect(vazia).not.toMatch(/4,9|Solicite uma nova consulta do período|Avaliações individuais/);
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: { ...recibo, estado: 'INCONCLUSIVA', cobertura: 'PARCIAL' } });
    const parcial = await html({ loja: loja.id });
    expect(parcial).toContain('Cobertura parcial');
    expect(parcial).not.toMatch(/3,67|Distribuição das notas|A consulta ao iFood não retornou/);
    api.periodo.mockResolvedValue({ origemDisponivel: false, recibo });
    expect(await html({ loja: loja.id })).not.toMatch(/Distribuição das notas|3,67|4,9|Solicitar consulta no iFood TEST/);
  });

  it('uma lista completa na TEST dispensa o resumo sem fabricar nota, HTTP ou falha', async () => {
    const recibo = { id: 'lista-sem-resumo', de: '2026-10-13', ate: '2026-10-14', fimApi: '2026-10-15T02:59:59Z',
      solicitadoEm: new Date(criadoEm), concluidoEm: new Date(criadoEm), estado: 'CONCLUIDA', cobertura: 'COMPLETA',
      total: 3, distribuicao: [0, 1, 0, 0, 1], semNota: 1, paginas: 1, httpLista: 200, httpResumo: null,
      totalResumo: null, validasResumo: null, notaResumo: null, motivo: null };
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo });
    const tela = await html({ loja: loja.id });
    expect(tela).toContain('Consulta concluída');
    expect(tela).toContain('2 avaliações com nota');
    expect(tela).toContain('3,5');
    expect(tela).toContain('O iFood desativou o resumo no ambiente de teste.');
    expect(tela).not.toMatch(/Sem resposta HTTP|Nota oficial|Consulta do resumo|Resumo oficial indisponível/);
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: {
      ...recibo, total: 0, distribuicao: [0, 0, 0, 0, 0], semNota: 0,
    } });
    const vazia = await html({ loja: loja.id });
    expect(vazia).toContain('A consulta ao iFood não retornou avaliações para este período.');
    expect(vazia).not.toMatch(/Média das avaliações|Nota oficial|Sem resposta HTTP|HTTP 404/);
  });

  it('distingue o retorno HTTP de uma página validada e de uma etapa sem consulta', async () => {
    const recibo = { id: 'consulta-inconclusiva', de: '2026-11-27', ate: '2026-11-27', fimApi: criadoEm,
      solicitadoEm: new Date(criadoEm), concluidoEm: new Date(criadoEm), estado: 'INCONCLUSIVA', cobertura: 'PARCIAL',
      paginas: 0, total: null, httpMerchant: 200, httpLista: 200, httpResumo: null, motivo: 'A paginação não confirmou o total informado.' };
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo });
    const parcial = await html({ loja: loja.id });
    expect(parcial).toContain('Confirmação da loja no iFood · HTTP 200');
    expect(parcial).toContain('Listagem de avaliações · HTTP 200');
    expect(parcial).toContain('0 páginas validadas');
    expect(parcial).toContain(recibo.motivo);
    expect(parcial).toContain('Resumo não consultado');
    expect(parcial).not.toMatch(/A consulta ao iFood não retornou|Distribuição das notas|Avaliações individuais/);

    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: { ...recibo, estado: 'FALHA',
      cobertura: null, httpMerchant: null, httpLista: null, motivo: null } });
    const legado = await html({ loja: loja.id });
    expect(legado).toContain('Listagem de avaliações · Sem resposta HTTP registrada');
    expect(legado).toContain('Sem resposta HTTP registrada para o resumo');
    expect(legado).not.toMatch(/HTTP 200|Resumo não consultado|A consulta ao iFood não retornou/);
  });

  it.each([
    ['LOJA', 'Política desta loja'],
    ['PARCEIRO', 'Política do parceiro'],
  ])('mostra a política oficial de origem %s antes da primeira consulta da loja', async (origem, rotulo) => {
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: null,
      politicaOficial: { estado: 'CONFIGURADA', origem, numero: 3, limiteEditorial: 450, assinatura: 'Assinatura privada de teste' } });
    const tela = await html({ loja: loja.id });
    expect(tela).toContain('Política para rascunhos oficiais');
    expect(tela).toContain(rotulo + ' · Versão 3');
    expect(tela).toContain('Limite para aprovação interna · 450 caracteres');
    expect(tela).toContain('Nenhuma consulta de avaliações registrada');
    expect(tela).not.toMatch(/Assinatura privada de teste|Aguardando cadastro/);
  });

  it('avisa sobre o cadastro somente para a origem autorizada, mesmo com a demonstração disponível', async () => {
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: null, politicaOficial: { estado: 'AUSENTE' } });
    const pendente = await html({ loja: loja.id });
    expect(pendente).toContain('Aguardando cadastro');
    expect(pendente).toContain('Abrir demonstração da Voz do Cliente');
    expect(pendente).not.toContain('Limite para aprovação interna');
    api.periodo.mockResolvedValue({ origemDisponivel: false, recibo: null, politicaOficial: { estado: 'ORIGEM_INDISPONIVEL' } });
    const indisponivel = await html({ loja: loja.id });
    expect(indisponivel).toContain('Consulta oficial indisponível para esta loja.');
    expect(indisponivel).not.toMatch(/Política para rascunhos oficiais|Aguardando cadastro|Limite para aprovação interna/);
  });

  it('mostra fatos individuais do recibo, preserva a origem na paginação e omite campos livres', async () => {
    const recibo = { id: 'periodo-confirmado', de: '2026-11-27', ate: '2026-11-27', fimApi: criadoEm,
      solicitadoEm: new Date(criadoEm), concluidoEm: new Date(criadoEm), cobertura: 'COMPLETA',
      estado: 'CONCLUIDA', total: 43, distribuicao: [0, 0, 0, 0, 40], semNota: 3, paginas: 1 };
    const item = { criadaEm: criadoEm, nota: 5, status: 'REPLIED', visibilidade: 'PRIVATE', temRespostaDaLoja: true,
      id: 'identidade-externa-ficticia', texto: 'texto livre descartado' };
    const caixa = { reciboId: recibo.id, pagina: 2, paginas: 3, total: 43, itens: [
      item,
      { ...item, nota: null, status: null, visibilidade: null, temRespostaDaLoja: null },
      { ...item, status: 'CREATED', visibilidade: 'PUBLIC', temRespostaDaLoja: false },
      { ...item, status: 'NOT_REPLIED', temRespostaDaLoja: true },
        { ...item, status: 'PUBLISHED', temRespostaDaLoja: false },
        ...['INVALID', 'DISCARDED', 'UNKNOWN'].map(status => ({ ...item, status, temRespostaDaLoja: false })),
    ] };
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo, caixa });
    const tela = await html({ loja: loja.id, recibo: recibo.id, pagina: '2' });
    expect(api.periodo).toHaveBeenCalledExactlyOnceWith(ctx, loja.id, { recibo: recibo.id, pagina: '2' });
    expect(tela).toContain('aria-label="Avaliações individuais"');
    expect(tela).toContain(`/crm-clube/voz-do-cliente?loja=${loja.id}&amp;recibo=${recibo.id}&amp;item=21`);
    for (const valor of ['5 de 5', 'Sem nota informada', 'Respondida', 'Não respondida', 'Não informado', 'Pública', 'Privada',
      'Com resposta', 'Sem resposta', 'Sem confirmação', 'Página 2 de 3']) expect(tela).toContain(valor);
    const linhaComFatosDistintos = tela.split('</li>').find(linha => linha.includes('>Não respondida<'));
    expect(linhaComFatosDistintos).toContain('Com resposta');
    for (const rotulo of ['Criada', 'Publicada', 'Inválida', 'Descartada', 'Desconhecido']) expect(tela).toContain(`>${rotulo}<`);
    expect(tela).not.toMatch(/>Responder|>Enviar resposta/);
    for (const pagina of [1, 3]) expect(tela).toContain(`?loja=${loja.id}&amp;recibo=${recibo.id}&amp;pagina=${pagina}#avaliacoes-individuais`);
    expect(tela).not.toMatch(/identidade-externa-ficticia|texto livre descartado/);

    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo, caixa: null });
    const legado = await html({ loja: loja.id });
    expect(legado).toContain('Solicite uma nova consulta do período');
    expect(legado).not.toContain('5 de 5');
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo, caixa: { ...caixa, reciboId: 'outra-leitura' } });
    expect(await html({ loja: loja.id })).not.toContain('Com resposta');
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: { ...recibo, cobertura: 'PARCIAL' }, caixa });
    expect(await html({ loja: loja.id })).not.toContain('aria-label="Avaliações individuais"');
    api.periodo.mockResolvedValue({ origemDisponivel: false, recibo, caixa });
    expect(await html({ loja: loja.id })).not.toContain('Com resposta');
    api.periodo.mockResolvedValue({ origemDisponivel: true, recibo: { ...recibo, total: 0 },
      caixa: { ...caixa, itens: [], total: 0, pagina: 1, paginas: 0 } });
    const vazia = await html({ loja: loja.id });
    expect(vazia).toContain('A consulta ao iFood não retornou avaliações para este período.');
    expect(vazia).toContain('Avaliações recentes podem aparecer mais tarde. Consulte novamente incluindo a data da avaliação.');
    expect(vazia).not.toMatch(/Solicite uma nova consulta do período|Páginas das avaliações individuais/);
  });

  it('exibe o horário da retomada do iFood, mantém o envio bloqueado até o prazo e preserva a consulta sem prazo', async () => {
    api.exigirParceiro.mockResolvedValue({ ...ctx, podeEscrever: true });
    const base = { id: 'teste', de: '2026-11-26', ate: '2026-11-26', fimApi: criadoEm, solicitadoEm: new Date(criadoEm),
      concluidoEm: new Date(criadoEm), estado: 'INDISPONIVEL', httpMerchant: 429, httpResumo: null };
    const comPrazo = async (retomarEm: Date | null, vigente = false) => {
      api.periodo.mockResolvedValue({ origemDisponivel: true, prazoAtivo: vigente ? retomarEm : null, recibo: { ...base, retomarEm } });
      return html({ loja: loja.id });
    };
    const antes = await comPrazo(new Date('2099-06-10T15:45:57Z'), true);
    expect(antes).toContain('Confirmação da loja no iFood · HTTP 429');
    expect(antes).toContain('10/06/2099, 12:45:57');
    expect(antes).toContain('Atualizar andamento');
    expect(antes).not.toContain('Solicitar consulta no iFood TEST');
    expect(await comPrazo(new Date('2020-06-10T15:45:57Z'))).toContain('Solicitar consulta no iFood TEST');
    const semPrazo = await comPrazo(null);
    expect(semPrazo).toContain('Solicitar consulta no iFood TEST');
    expect(semPrazo).not.toContain('Prazo do iFood para nova consulta');
    api.periodo.mockResolvedValue({ origemDisponivel: true, prazoAtivo: new Date('2099-06-10T15:45:57Z'), recibo: null });
    const reconectada = await html({ loja: loja.id });
    expect(reconectada).toContain('10/06/2099, 12:45:57');
    expect(reconectada).not.toContain('Solicitar consulta no iFood TEST');
  });

  it('não consulta sugestão que não veio da página da loja selecionada', async () => {
    const conteudo = await html({ loja: loja.id, avaliacao: 'sugestao-de-outra-loja' });
    expect(api.consultar).not.toHaveBeenCalled();
    expect(conteudo).toContain('Sugestão indisponível nesta consulta.');
  });

  it('distingue fila local vazia de uma loja indisponível', async () => {
    api.listar.mockResolvedValue({ itens: [], proximoId: null });
    expect(await html()).toContain('Nenhuma sugestão de demonstração nesta consulta.');
    api.lojas.mockResolvedValue([]);
    expect(await html()).toContain('Nenhuma loja de teste disponível para consulta.');
    expect(api.listar).toHaveBeenCalledTimes(1);
  });

  it.each([{ loja: 'loja-de-outro-parceiro' }, { loja: [loja.id, loja.id] }, { estado: 'ENVIADA' },
    { pagina: ['1', '2'] }, { recibo: ['um', 'outro'] }])(
    'rejeita URL sem escopo de consulta válido (%j)', async (busca) => {
      await expect(pagina(busca)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      expect(api.listar).not.toHaveBeenCalled();
    },
  );

  it('bloqueia parceiro de produção antes de construir o cliente de leitura', async () => {
    api.exigirParceiro.mockResolvedValue({ parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } });
    await expect(pagina()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(api.leituraDoParceiro).not.toHaveBeenCalled();
  });

  it('bloqueia o link direto se o módulo estiver bloqueado ou faltar permissão', async () => {
    api.moduloLiberado.mockResolvedValue(false);
    await expect(pagina()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(api.lojas).not.toHaveBeenCalled();
    api.exigirPermissao.mockImplementation(() => { throw new Error('Permissão ausente'); });
    await expect(pagina()).rejects.toThrow('Permissão ausente');
    expect(api.listar).not.toHaveBeenCalled();
  });
});
