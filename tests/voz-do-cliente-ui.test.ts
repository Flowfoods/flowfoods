import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VozDoCliente from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/page';
import { abrirCaso, aprovarRascunho, salvarRascunho } from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/actions';

const api = vi.hoisted(() => ({ contexto: vi.fn(), exigirPermissao: vi.fn(), ler: vi.fn(),
  abrir: vi.fn(), salvar: vi.fn(), aprovar: vi.fn(), revalidar: vi.fn() }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: api.exigirPermissao }));
vi.mock('@/lib/integracoes/core/caso-review-test', () => ({ lerCasoReviewTest: api.ler, abrirCasoReviewTest: api.abrir,
  salvarRascunhoCasoReviewTest: api.salvar, aprovarRascunhoCasoReviewTest: api.aprovar }));
vi.mock('next/cache', () => ({ revalidatePath: api.revalidar }));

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
    expect(tela).toContain('Recebemos sua avaliação.');
    expect(tela).toContain('Regra aplicada na abertura');
    expect(tela).toContain('Regra vigente');
    expect(tela).toContain('Aprovar revisão interna');
    expect(tela).not.toMatch(/Abrir caso e criar rascunho|>Publicar|>Enviar/);
    api.contexto.mockResolvedValue({ ...ctx, podeEscrever: false });
    api.ler.mockResolvedValue({ ...painel, caso: { ...caso, rascunho: { ...caso.rascunho, estado: 'APROVADA', revisadoPor: 'Revisor de teste' } } });
    const leitura = await html({ loja: 'unidade', exemplo: '1' });
    expect(leitura).toContain('Revisão interna aprovada');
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
