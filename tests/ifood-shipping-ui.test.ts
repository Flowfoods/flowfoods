import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ShippingNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/shipping/page';
import { pedirCotacaoShippingTest } from '@/app/rodolfo/(painel)/integracoes/[slug]/shipping/actions';

const api = vi.hoisted(() => ({
  contexto: vi.fn(), permissao: vi.fn(), liberado: vi.fn(), lojas: vi.fn(), ler: vi.fn(), solicitar: vi.fn(), revalidar: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: api.permissao }));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: api.liberado }));
vi.mock('@/lib/integracoes/core/cotacao-shipping-test', () => ({
  PONTO_SHIPPING_TEST: { id: 'ponto-v1', nome: 'Bujari/AC' }, lerCotacaoShippingTest: api.ler, solicitarCotacaoShippingTest: api.solicitar,
}));
vi.mock('next/cache', () => ({ revalidatePath: api.revalidar }));
vi.mock('next/navigation', async original => ({
  ...await original<typeof import('next/navigation')>(), usePathname: () => '/rodolfo/integracoes/demo/shipping',
  notFound: () => { throw new Error('NOT_FOUND'); },
}));

const ctx = {
  parceiro: { nome: 'Demonstração', slug: 'demo', homologacaoDeIntegracao: true, status: 'ATIVO' },
  cliente: { loja: { findMany: api.lojas } }, alcance: { nivel: 'FLOWFOODS', lojas: 'todas' }, podeEscrever: true, bloqueio: null,
};
const leitura = { merchantFinal: '0a1b', anterior: 'versao-vista', recibo: null };
const pendente = {
  situacao: 'PENDENTE', solicitadoEm: new Date('2026-12-29T14:00:00Z'), limiteEm: new Date('2026-12-29T14:01:30Z'),
  concluidoEm: null, http: null, motivo: null, criadaEm: null, expiraEm: null,
  distanciaMetros: null, minSegundos: null, maxSegundos: null, liquidoCentavos: null,
};
const tela = async (loja?: string | string[]) => renderToStaticMarkup(await ShippingNoNivel1({
  params: Promise.resolve({ slug: 'demo' }), searchParams: Promise.resolve({ loja }),
}));
function pedir(valores: string[], ponto = 'ponto-v1') {
  const dados = new FormData();
  for (const valor of valores) dados.append('confirmado', valor);
  return pedirCotacaoShippingTest('demo', 'unidade', 'versao-vista', ponto, '', dados);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.contexto.mockResolvedValue(ctx);
  api.liberado.mockResolvedValue(true);
  api.lojas.mockResolvedValue([{ id: 'unidade', nome: 'Loja TEST' }]);
  api.ler.mockResolvedValue(leitura);
  api.solicitar.mockResolvedValue({ ok: true, mensagem: 'Solicitada' });
});

describe('Cotação Shipping TEST na Central', () => {
  it('exige loja da URL sem escolher automaticamente nem aceitar loja ambígua ou fora da lista', async () => {
    expect(await tela()).not.toContain('Solicitar cotação TEST');
    await expect(tela(['unidade', 'outra'])).rejects.toThrow('NOT_FOUND');
    await expect(tela('outra')).rejects.toThrow('NOT_FOUND');
    expect(api.ler).not.toHaveBeenCalled();
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('recusa produção, outro nível e módulo desabilitado também na ação', async () => {
    for (const contexto of [{ ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } },
      { ...ctx, alcance: { ...ctx.alcance, nivel: 'PARCEIRO' } }, ctx]) {
      api.contexto.mockResolvedValue(contexto);
      api.liberado.mockResolvedValue(contexto !== ctx);
      await expect(tela('unidade')).rejects.toThrow('NOT_FOUND');
      expect(await pedir(['sim'])).toContain('indisponível');
    }
    expect(api.lojas).not.toHaveBeenCalled();
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('explica escopo e destino fixo, com confirmação desmarcada e envio desabilitado', async () => {
    const html = await tela('unidade');
    expect(api.ler).toHaveBeenCalledWith(ctx, 'unidade');
    expect(html).toContain('ID iFood final 0a1b');
    expect(html).toContain('Bujari/AC');
    expect(html).toContain('90 segundos');
    expect(html).toContain('não cria pedido, não chama entregador e não gera cobrança');
    expect(html).toContain('sem liberar a operação em produção');
    expect(html).toMatch(/<input type="checkbox"[^>]*required=""/);
    expect(html).not.toContain('checked=""');
    expect(html).toMatch(/<button [^>]*disabled=""[^>]*>Solicitar cotação TEST/);
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('oculta a solicitação sem origem ou com bloqueio de escrita', async () => {
    api.ler.mockResolvedValueOnce(null);
    expect(await tela('unidade')).not.toContain('Solicitar cotação TEST');
    api.contexto.mockResolvedValue({ ...ctx, bloqueio: 'Somente leitura', podeEscrever: false });
    expect(await tela('unidade')).not.toContain('Solicitar cotação TEST');
    await pedir(['sim']);
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('exige uma única confirmação exata, ponto e versão do formulário', async () => {
    await pedir([]);
    await pedir(['on']);
    await pedir(['sim', 'sim']);
    await pedir(['sim'], 'ponto-antigo');
    expect(api.solicitar).not.toHaveBeenCalled();
    expect(await pedir(['sim'])).toBe('Solicitada');
    expect(api.permissao).toHaveBeenCalledWith(ctx, 'integracao.ver', { lojaId: 'unidade' });
    expect(api.solicitar).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', 'versao-vista', 'ponto-v1');
    expect(api.revalidar).toHaveBeenCalledExactlyOnceWith('/rodolfo/integracoes/demo/shipping');
  });

  it('permite atualizar o recibo pendente por GET e não oferece reenvio após falha', async () => {
    api.ler.mockResolvedValueOnce({ ...leitura, recibo: pendente });
    const html = await tela('unidade');
    expect(html).toContain('Atualizar andamento');
    expect(html).toContain('11:01:30');
    expect(html).toContain('type="hidden" name="loja" value="unidade"');
    expect(html).not.toContain('Solicitar cotação TEST');
    api.ler.mockResolvedValueOnce({ ...leitura, recibo: { ...pendente, situacao: 'BLOQUEADA', motivo: 'dado-interno', http: 403 } });
    const falha = await tela('unidade');
    expect(falha).toContain('HTTP 403');
    expect(falha).toContain('Cotação não confirmada');
    expect(falha).not.toMatch(/Solicitar cotação TEST|dado-interno/);
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('encerra a espera na tela mesmo se o serviço não publicar o encerramento', async () => {
    api.ler.mockResolvedValueOnce({ ...leitura, recibo: { ...pendente, prazoEsgotado: true } });
    const html = await tela('unidade');
    expect(html).toContain('A autorização expirou sem um resultado confirmado');
    expect(html).not.toMatch(/Atualizar andamento|Solicitar cotação TEST|Aguardando resultado/);
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('exibe o comprovante sem permitir nova cotação, inclusive com frete zero', async () => {
    api.ler.mockResolvedValueOnce({ ...leitura, recibo: { ...pendente, situacao: 'COTADA', http: 200, liquidoCentavos: 0,
      distanciaMetros: 450, minSegundos: 590, maxSegundos: 900, criadaEm: pendente.solicitadoEm, expiraEm: pendente.limiteEm } });
    const html = await tela('unidade');
    expect(html).toContain('Cotação recebida');
    expect(html).toContain('Validade da cotação');
    expect(html).toMatch(/R\$\s*0,00/);
    expect(html).toContain('450 m');
    expect(html).toContain('9 min 50 s a 15 min');
    expect(html).not.toContain('Solicitar cotação TEST');
  });
});
