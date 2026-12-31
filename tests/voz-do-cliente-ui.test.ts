import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VozDoCliente from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/page';
import { abrirCaso, aprovarRascunho, salvarRascunho } from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/actions';

const api = vi.hoisted(() => ({ contexto: vi.fn(), exigirPermissao: vi.fn(), ler: vi.fn(),
  listarHistorico: vi.fn(), lerHistorico: vi.fn(), abrir: vi.fn(), salvar: vi.fn(), aprovar: vi.fn(), revalidar: vi.fn() }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: api.exigirPermissao }));
vi.mock('@/lib/integracoes/core/caso-review-test', () => ({ lerCasoReviewTest: api.ler, abrirCasoReviewTest: api.abrir,
  salvarRascunhoCasoReviewTest: api.salvar, aprovarRascunhoCasoReviewTest: api.aprovar }));
vi.mock('next/cache', () => ({ revalidatePath: api.revalidar }));
vi.mock('@/lib/integracoes/core/historico-casos-review-test', () => ({
  listarHistoricoCasosReviewTest: api.listarHistorico, lerHistoricoCasoReviewTest: api.lerHistorico,
}));

const ctx = { parceiro: { slug: 'rede-local', homologacaoDeIntegracao: true }, podeEscrever: true };
const painel = { lojaNome: 'Loja de homologação', origem: 'DEMONSTRACAO',
  avaliacao: { criadaEm: '2026-12-01T12:00:00.000Z', nota: 3, status: 'NOT_REPLIED', temRespostaDaLoja: true, visibilidade: 'PUBLIC', versao: 'V2' }, caso: null,
  politica: { numero: 2, tom: 'Cordial', assinatura: 'Equipe', limiteEditorial: 220, restricoes: ['Regra vigente'] } };
const alvo = { lojaId: 'unidade', exemplo: 1 } as const;
const caso = { id: 'caso-interno', criadoEm: new Date('2026-12-01T13:00:00Z'), responsavel: 'Operação de teste',
  rascunho: { revisao: 1, texto: 'Recebemos sua avaliação.', estado: 'RASCUNHO', fatosAtuais: true, editadoPor: 'Operação de teste', revisadoPor: null,
    politica: { ...painel.politica, numero: 1, restricoes: ['Regra aplicada na abertura'] } } };
const html = async (busca: Awaited<Parameters<typeof VozDoCliente>[0]['searchParams']>) =>
  renderToStaticMarkup(await VozDoCliente({ params: Promise.resolve({ slug: ctx.parceiro.slug }), searchParams: Promise.resolve(busca) }));

beforeEach(() => {
  vi.resetAllMocks();
  api.contexto.mockResolvedValue(ctx);
  api.ler.mockResolvedValue(painel);
});

describe('Voz do Cliente · origem, caso e revisão interna', () => {
  it.each([
    ['PUBLISHED', 5, false, 'Avaliação já publicada'],
    ['INVALID', 2, false, 'O iFood não aceita resposta neste estado'],
    ['DISCARDED', 1, false, 'O iFood não aceita resposta neste estado'],
    ['UNKNOWN', 3, false, 'O iFood não aceita resposta neste estado'],
    ['CREATED', 4, false, 'O iFood não aceita resposta neste estado'],
    ['REPLIED', 3, false, 'O iFood indica uma resposta, mas o recibo não a confirma'],
    ['REPLIED', 3, null, 'O iFood indica uma resposta, mas o recibo não a confirma'],
    ['REPLIED', 3, true, 'Resposta já registrada'],
    ['NOT_REPLIED', 2, true, 'Resposta já registrada'],
    ['NOT_REPLIED', 5, false, 'cinco estrelas'],
    ['NOT_REPLIED', 4, false, 'Confira o estado e o prazo'],
    ['NOT_REPLIED', 4, null, 'O recibo não permite confirmar'],
    [null, 3, false, 'O recibo não permite confirmar'],
  ] as const)('informa o limite de resposta do recibo %s, nota %s, resposta %s', async (status, nota, temRespostaDaLoja, aviso) => {
    api.ler.mockResolvedValue({ ...painel, origem: 'IFOOD_TEST', avaliacao: { ...painel.avaliacao, status, nota, temRespostaDaLoja } });
    const tela = await html({ loja: alvo.lojaId, recibo: 'recibo-teste', item: '1' });
    expect(tela).toContain(aviso);
    expect(tela).toContain('O envio pelo ERP está desativado.');
    expect(tela).toContain('href="https://portal.ifood.com.br/evaluation-policies" rel="noopener noreferrer" target="_blank"');
    expect(tela).toContain('Política de Avaliações do iFood');
    expect(tela).not.toMatch(/>Responder|>Publicar|>Enviar|\/answers/);
    expect(api.abrir).not.toHaveBeenCalled();
    expect(api.aprovar).not.toHaveBeenCalled();
  });

  it('separa os dois exemplos e não abre caso ao consultar por link', async () => {
    const tela = await html({ loja: alvo.lojaId, exemplo: '1' });
    expect(api.ler).toHaveBeenCalledWith(ctx, alvo);
    expect(api.abrir).not.toHaveBeenCalled();
    expect(tela).toContain('Demonstração · avaliação fictícia');
    expect(tela).toContain('Não respondida');
    expect(tela).toContain('Com resposta');
    expect(tela).toContain('?loja=unidade&amp;exemplo=2');
    expect(tela).toContain('Abrir caso e criar rascunho');
    expect(tela).not.toContain('Aprovar revisão interna');
  });

  it('preserva recibo e página ao voltar à origem oficial e exibe o bloqueio específico da política', async () => {
    api.ler.mockResolvedValue({ ...painel, origem: 'IFOOD_TEST', politica: null });
    const tela = await html({ loja: 'unidade', recibo: 'recibo-teste', item: '21' });
    expect(api.ler).toHaveBeenCalledWith(ctx, { lojaId: 'unidade', recibo: 'recibo-teste', item: 21 });
    expect(tela).toContain('iFood · avaliação TEST');
    expect(tela).toContain('loja=unidade&amp;recibo=recibo-teste&amp;pagina=2#avaliacoes-individuais');
    expect(tela).toContain('aguardam uma política editorial');
    expect(tela).not.toMatch(/avaliação fictícia|Abrir caso e criar rascunho/);
  });

  it('mostra o rascunho, seu responsável e a revisão persistida e respeita leitura sem alterações', async () => {
    api.ler.mockResolvedValue({ ...painel, caso });
    const tela = await html({ loja: 'unidade', exemplo: '1' });
    expect(tela).toContain('Responsável pelo caso · Operação de teste');
    expect(tela).toContain('loja=unidade&amp;caso=caso-interno');
    expect(tela).toContain('Ver caso no histórico');
    expect(tela).toContain('Recebemos sua avaliação.');
    expect(tela).toContain('Regra aplicada na abertura');
    expect(tela).toContain('Regra vigente');
    expect(tela).toContain('Aprovar revisão interna');
    expect(tela).toContain('Preparando o editor');
    expect(tela).toMatch(/<fieldset[^>]* disabled=""[^>]*>[\s\S]*<textarea[\s\S]*Aprovar revisão interna[\s\S]*<\/fieldset>/);
    expect(tela).not.toMatch(/Abrir caso e criar rascunho|>Publicar|>Enviar/);
    api.contexto.mockResolvedValue({ ...ctx, podeEscrever: false });
    api.ler.mockResolvedValue({ ...painel, caso: { ...caso, rascunho: { ...caso.rascunho, estado: 'APROVADA', revisadoPor: 'Revisor de teste' } } });
    const leitura = await html({ loja: 'unidade', exemplo: '1' });
    expect(leitura).toContain('Revisão interna aprovada');
    expect(leitura).toContain('loja=unidade&amp;caso=caso-interno');
    expect(leitura).toContain('Revisão por Revisor de teste');
    expect(leitura).not.toMatch(/Salvar nova versão|Aprovar revisão interna|<textarea/);
  });

  it('nega produção e seleções misturadas antes de ler casos', async () => {
    await expect(html({ loja: 'unidade', recibo: 'anterior', exemplo: '1' })).rejects.toThrow('404');
    await expect(html({ loja: 'unidade', recibo: 'recibo', item: ['1', '2'] })).rejects.toThrow('404');
    api.contexto.mockResolvedValue({ ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } });
    await expect(html({ loja: 'unidade', exemplo: '2' })).rejects.toThrow('404');
    expect(api.ler).not.toHaveBeenCalled();
  });

  it('lista casos da loja com página preservada ao abrir um registro e distingue as origens', async () => {
    api.listarHistorico.mockResolvedValue({ lojaNome: painel.lojaNome, itens: [
      { ...caso, origem: 'DEMONSTRACAO', exemplo: 2, revisao: 1, estadoRascunho: 'RASCUNHO' },
      { ...caso, id: 'outro-caso', origem: 'IFOOD_TEST', exemplo: null, revisao: 2, estadoRascunho: 'APROVADA' },
    ], proximo: 'outro-caso' });
    const tela = await html({ loja: 'unidade', historico: '1', depois: 'pagina-anterior' });
    expect(api.listarHistorico).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', 'pagina-anterior');
    expect(tela).toContain('Exemplo B · demonstração');
    expect(tela).toContain('Avaliação oficial TEST');
    expect(tela).toContain('loja=unidade&amp;caso=outro-caso&amp;depois=pagina-anterior');
    expect(tela).toContain('loja=unidade&amp;historico=1&amp;depois=outro-caso');
    expect(tela).toContain('Início do histórico');
    expect(api.abrir).not.toHaveBeenCalled();
    api.listarHistorico.mockResolvedValue({ lojaNome: painel.lojaNome, itens: [], proximo: null });
    expect(await html({ loja: 'unidade', historico: '1' })).toContain('Nenhum caso registrado nesta consulta.');
  });

  it('reabre o rascunho fora da caixa atual com os fatos do recibo da abertura, sem ação editorial', async () => {
    const registro = { ...painel, ...caso, rascunho: { ...caso.rascunho, estado: 'APROVADA', revisadoPor: 'Revisor de teste' },
      origem: 'IFOOD_TEST', exemplo: null, alvoAtual: null,
      reciboDaAbertura: { de: '2026-11-25', ate: '2026-11-28', concluidoEm: new Date('2026-11-29T13:00:00Z') } };
    api.lerHistorico.mockResolvedValue(registro);
    const busca = { loja: 'unidade', caso: 'caso-interno', depois: 'pagina-anterior' };
    const tela = await html(busca);
    expect(api.lerHistorico).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', 'caso-interno');
    expect(tela).toContain('Avaliação na abertura do caso');
    expect(tela).toContain('25/11/2026 a 28/11/2026');
    expect(tela).toContain('Recebemos sua avaliação.');
    expect(tela).toContain('Regra aplicada na abertura');
    expect(tela).toContain('Revisão da versão por Revisor de teste');
    expect(tela).toContain('loja=unidade&amp;historico=1&amp;depois=pagina-anterior');
    expect(tela).toContain('loja=unidade&amp;caso=caso-interno&amp;versoes=1&amp;depois=pagina-anterior');
    expect(tela).not.toMatch(/<textarea|Abrir avaliação atual|Aprovar revisão interna|Abrir caso e criar rascunho/);
    api.lerHistorico.mockResolvedValue({ ...registro, alvoAtual: { lojaId: 'unidade', recibo: 'recibo-confirmado', item: 42 } });
    expect(await html(busca)).toContain('loja=unidade&amp;recibo=recibo-confirmado&amp;item=42');
    api.lerHistorico.mockResolvedValue({ ...registro, origem: 'DEMONSTRACAO', exemplo: 2, reciboDaAbertura: null,
      alvoAtual: { lojaId: 'unidade', exemplo: 2 } });
    const demo = await html(busca);
    expect(demo).toContain('loja=unidade&amp;exemplo=2');
    expect(demo).not.toContain('Avaliação oficial TEST');
    expect(api.salvar).not.toHaveBeenCalled();
    expect(api.aprovar).not.toHaveBeenCalled();
  });

  it('consulta o texto, autoria, política e revisão de cada versão e mantém o retorno ao caso', async () => {
    const v1 = { revisao: 1, texto: 'Texto original.', editadoPor: 'Autor inicial', criadoEm: new Date('2026-12-01T11:00:00Z'),
      politica: caso.rascunho.politica, aprovacao: { revisadoPor: 'Revisora anterior', aprovadaEm: new Date('2026-12-01T12:00:00Z') } };
    const v2 = { revisao: 2, texto: 'Texto atualizado.', editadoPor: 'Autor atual', criadoEm: new Date('2026-12-02T13:00:00Z'),
      politica: painel.politica, aprovacao: null };
    api.lerHistorico.mockResolvedValue({ ...caso, lojaNome: painel.lojaNome, origem: 'DEMONSTRACAO', exemplo: 1,
      versoes: { itens: [v2, v1], proximaAntesDe: null } });
    const tela = await html({ loja: 'unidade', caso: caso.id, versoes: '1', depois: 'cursor-dos-casos' });
    expect(api.lerHistorico).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', caso.id, {});
    expect(tela).toContain('Histórico de versões do rascunho');
    expect(tela).toContain('Exemplo A · demonstração');
    expect(tela).toContain('loja=unidade&amp;caso=caso-interno&amp;depois=cursor-dos-casos');
    const [, atual, anterior] = tela.split(/<h3[^>]*>/);
    expect(atual).toContain('Versão 2');
    expect(atual).toContain('Texto atualizado.');
    expect(atual).toContain('Edição por Autor atual');
    expect(atual).toContain('2026-12-02T13:00:00.000Z');
    expect(atual).toContain('Regra vigente');
    expect(atual).toContain('Rascunho');
    expect(atual).not.toMatch(/Revisora anterior|Revisão interna registrada|Regra aplicada na abertura/);
    expect(anterior).toContain('Versão 1');
    expect(anterior).toContain('Texto original.');
    expect(anterior).toContain('Edição por Autor inicial');
    expect(anterior).toContain('Revisão interna registrada');
    expect(anterior).toContain('Revisão por Revisora anterior');
    expect(anterior).toContain('2026-12-01T12:00:00.000Z');
    expect(anterior).toContain('Regra aplicada na abertura');
    expect(tela).not.toMatch(/<textarea|<form|Versões anteriores|Versões mais recentes/);
    expect(api.aprovar).not.toHaveBeenCalled();
    expect(api.salvar).not.toHaveBeenCalled();
  });

  it('preserva o caso e os cursores independentes ao paginar versões em modo leitura', async () => {
    api.contexto.mockResolvedValue({ ...ctx, podeEscrever: false });
    api.lerHistorico.mockResolvedValue({ ...caso, lojaNome: painel.lojaNome, origem: 'IFOOD_TEST',
      versoes: { itens: [{ revisao: 12, texto: 'Texto registrado.', editadoPor: 'Autor', criadoEm: caso.criadoEm,
        politica: painel.politica, aprovacao: null }], proximaAntesDe: 12 } });
    const tela = await html({ loja: 'unidade', caso: caso.id, versoes: '1', antesDe: '22', depois: 'cursor-dos-casos' });
    expect(api.lerHistorico).toHaveBeenCalledExactlyOnceWith({ ...ctx, podeEscrever: false }, 'unidade', caso.id, { antesDe: 22 });
    expect(tela).toContain('Avaliação oficial TEST');
    expect(tela).toContain('loja=unidade&amp;caso=caso-interno&amp;versoes=1&amp;antesDe=12&amp;depois=cursor-dos-casos');
    expect(tela).toContain('loja=unidade&amp;caso=caso-interno&amp;versoes=1&amp;depois=cursor-dos-casos');
    expect(tela).toContain('loja=unidade&amp;caso=caso-interno&amp;depois=cursor-dos-casos');
    api.lerHistorico.mockResolvedValue(null);
    await expect(html({ loja: 'unidade', caso: caso.id, versoes: '1' })).rejects.toThrow('404');
  });

  it('exige a modalidade exclusiva e contexto de homologação para consultar o histórico', async () => {
    for (const selecao of [{ historico: '1', recibo: 'recibo', item: '1' }, { caso: 'um', historico: '1' },
      { caso: 'um', exemplo: '2' }, { historico: '1', depois: ['um', 'dois'] }, { depois: 'caso' },
      { versoes: '1' }, { versoes: '1', historico: '1' }, { versoes: '1', caso: 'um', recibo: 'recibo', item: '1' },
      { caso: 'um', versoes: ['1', '1'] }, { caso: 'um', antesDe: '3' }, { caso: 'um', versoes: '1', antesDe: ['2', '3'] },
      ...['0', '1', '-1', '1.5', '01', '2147483648'].map(antesDe => ({ caso: 'um', versoes: '1', antesDe }))]) {
      await expect(html({ loja: 'unidade', ...selecao })).rejects.toThrow('404');
    }
    api.contexto.mockResolvedValue({ ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } });
    await expect(html({ loja: 'unidade', historico: '1' })).rejects.toThrow('404');
    await expect(html({ loja: 'unidade', caso: 'caso' })).rejects.toThrow('404');
    await expect(html({ loja: 'unidade', caso: 'caso', versoes: '1' })).rejects.toThrow('404');
    expect(api.listarHistorico).not.toHaveBeenCalled();
    expect(api.lerHistorico).not.toHaveBeenCalled();
  });

  it('pede nova revisão quando o recibo atual mudou os fatos usados na aprovação anterior', async () => {
    api.ler.mockResolvedValue({ ...painel, caso: { ...caso, rascunho: { ...caso.rascunho,
      fatosAtuais: false, estado: 'APROVADA', revisadoPor: 'Revisor de teste' } } });
    const tela = await html({ loja: 'unidade', recibo: 'nova-leitura', item: '1' });
    expect(tela).toContain('Nova revisão necessária');
    expect(tela).toContain('Revisão dos dados anteriores por Revisor de teste');
    const botao = tela.match(/<button[^>]*>Salvar nova versão<\/button>/)?.[0];
    expect(botao).toBeDefined();
    expect(botao).not.toContain(' disabled=""');
    expect(tela).not.toMatch(/Aprovar revisão interna|Revisão interna aprovada/);
  });

  it('encaminha apenas a origem, a versão e o texto ao serviço autorizado pelo servidor', async () => {
    api.abrir.mockResolvedValue({ ok: true });
    api.salvar.mockResolvedValue({ ok: true });
    api.aprovar.mockResolvedValue({ ok: false, mensagem: 'A revisão mudou.' });
    await abrirCaso(ctx.parceiro.slug, alvo, '');
    expect(api.abrir).toHaveBeenCalledExactlyOnceWith(ctx, alvo);
    const form = new FormData();
    form.set('texto', 'Agradecemos pela avaliação.');
    form.set('autor', 'campo ignorado');
    await salvarRascunho(ctx.parceiro.slug, alvo, 2, '', form);
    expect(api.salvar).toHaveBeenCalledExactlyOnceWith(ctx, alvo, { revisao: 2, texto: 'Agradecemos pela avaliação.' });
    expect(await aprovarRascunho(ctx.parceiro.slug, alvo, 2, '')).toBe('A revisão mudou.');
    expect(api.aprovar).toHaveBeenCalledExactlyOnceWith(ctx, alvo, { revisao: 2 });
    form.append('texto', 'Duplicado');
    await salvarRascunho(ctx.parceiro.slug, alvo, 2, '', form);
    expect(api.salvar).toHaveBeenCalledTimes(1);
  });
});
