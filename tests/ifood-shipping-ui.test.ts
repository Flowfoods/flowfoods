import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ShippingNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/shipping/page';
import { pedirCotacaoShippingTest, pedirEtapaOutsideTest } from '@/app/rodolfo/(painel)/integracoes/[slug]/shipping/actions';

const api = vi.hoisted(() => ({
  contexto: vi.fn(), permissao: vi.fn(), liberado: vi.fn(), lojas: vi.fn(), ler: vi.fn(), solicitar: vi.fn(), revalidar: vi.fn(),
  lerPedidos: vi.fn(), etapa: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: api.permissao }));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: api.liberado }));
vi.mock('@/lib/integracoes/core/cotacao-shipping-test', () => ({
  PONTO_SHIPPING_TEST: { id: 'ponto-v1', nome: 'Bujari/AC' }, lerCotacaoShippingTest: api.ler, solicitarCotacaoShippingTest: api.solicitar,
}));
vi.mock('@/lib/integracoes/core/pedido-outside-test', () => ({
  lerPedidosOutsideTest: api.lerPedidos, solicitarPedidoOutsideTest: api.etapa,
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
  api.lerPedidos.mockResolvedValue(null);
  api.etapa.mockResolvedValue({ ok: true, mensagem: 'Etapa solicitada' });
});

const novo = {
  cenario: 'A', referencia: null, anterior: 'estado-1', acao: 'COTAR', situacao: 'NOVO', http: null, motivo: null, expiraEm: null,
  distanciaMetros: null, liquidoCentavos: null, minSegundos: null, maxSegundos: null, pedidoFinal: null, evento: null,
};
const cotado = {
  ...novo, referencia: 'referencia-A', anterior: 'estado-2', acao: 'CRIAR', situacao: 'COTADO', http: 200,
  expiraEm: new Date('2099-08-01T18:00:00Z'), distanciaMetros: 870, liquidoCentavos: 958, minSegundos: 900, maxSegundos: 1200,
};
const painel = { merchantFinal: leitura.merchantFinal, destino: 'Ponto de entrega TEST', janelaAberta: true,
  agora: new Date('2026-12-29T14:00:00Z'), cenarios: [cotado] };
function etapa(valores: string[], acao = 'CRIAR', cenario = 'A', anterior = 'estado-2') {
  const dados = new FormData();
  for (const valor of valores) dados.append('confirmado', valor);
  return pedirEtapaOutsideTest('demo', 'unidade', cenario, acao, anterior, '', dados);
}

describe('Pedidos externos fictícios no ERP', () => {
  beforeEach(() => {
    api.ler.mockResolvedValue({ ...leitura, recibo: {
      ...pendente, situacao: 'COTADA', http: 200, distanciaMetros: 0, liquidoCentavos: 1199,
    } });
    api.lerPedidos.mockResolvedValue(painel);
  });

  it('mantém a cotação original separada e só oferece o primeiro cenário novo', async () => {
    api.lerPedidos.mockResolvedValue({ ...painel, janelaAberta: false, cenarios: [novo, { ...novo, cenario: 'B', acao: null },
      { ...novo, cenario: 'C', acao: null }] });
    const html = await tela('unidade');
    expect(html).toContain('O iFood informou 0 m.');
    expect(html.indexOf('Cotação recebida')).toBeLessThan(html.indexOf('Pedidos externos fictícios'));
    expect(html).toContain('Ciclo de entrega');
    expect(html).toContain('Recusa de endereço e cancelamento');
    expect(html).toContain('Aceite de endereço e coleta');
    expect(html).toContain('Ponto de entrega TEST');
    expect(html.match(/Cotar frete TEST · [ABC]<\/button>/g)).toHaveLength(1);
    expect(html).toContain('Aguarde a conclusão do pedido A.');
    expect(html).toContain('Aguarde o cancelamento do pedido B.');
    expect(html).not.toMatch(/Criar pedido TEST|checked=""/);
    expect(api.etapa).not.toHaveBeenCalled();
    await etapa(['CRIAR-A']);
    await etapa(['COTAR-C'], 'COTAR', 'B', novo.anterior);
    await etapa(['COTAR-B'], 'COTAR', 'B', novo.anterior);
    expect(api.etapa).not.toHaveBeenCalled();
    await etapa(['COTAR-A'], 'COTAR', 'A', novo.anterior);
    expect(api.etapa).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', 'A', 'COTAR', 'estado-1');
  });

  it('separa os três pedidos e espera o evento terminal correto antes de avançar', async () => {
    const a = { ...cotado, situacao: 'RECEBIDO', pedidoFinal: '0001', acao: null, evento: 'CONCLUDED' };
    const b = { ...novo, cenario: 'B' }, c = { ...novo, cenario: 'C' };
    api.lerPedidos.mockResolvedValue({ ...painel, cenarios: [a, b, c] });
    const html = await tela('unidade');
    expect(html).toContain('Cotar frete TEST · B');
    expect(html).not.toContain('Cotar frete TEST · C');
    await etapa(['COTAR-C'], 'COTAR', 'C', novo.anterior);
    api.lerPedidos.mockResolvedValue({ ...painel, cenarios: [a, { ...a, cenario: 'B', evento: 'CONFIRMED' }, c] });
    await etapa(['COTAR-C'], 'COTAR', 'C', novo.anterior);
    expect(api.etapa).not.toHaveBeenCalled();
    api.lerPedidos.mockResolvedValue({ ...painel, cenarios: [a, { ...a, cenario: 'B', evento: 'CANCELLED' }, c] });
    expect(await tela('unidade')).toContain('Cotar frete TEST · C');
    await etapa(['COTAR-C'], 'COTAR', 'C', novo.anterior);
    expect(api.etapa).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', 'C', 'COTAR', 'estado-1');
  });

  it('prevê a janela manual e links da loja certa antes de exibir a criação', async () => {
    api.lerPedidos.mockResolvedValue({ ...painel, janelaAberta: false });
    const html = await tela('unidade');
    expect(html).toContain('/rodolfo/erp/demo/fichas/ofertas-ifood?loja=unidade');
    expect(html).toContain('/rodolfo/erp/demo/pedidos-na-cozinha?loja=unidade');
    expect(html).toContain('Recepção TEST fechada');
    expect(html).toContain('Inicie a gravação');
    expect(html).toMatch(/<form [^>]*method="get"[^>]*>.*Atualizar recibos/);
    expect(html).not.toContain('Criar pedido TEST');
    expect(await etapa(['CRIAR-A'])).toContain('indisponível');
    expect(api.etapa).not.toHaveBeenCalled();
  });

  it('exibe o frete, a distância e o prazo antes da criação e aceita só a confirmação individual e atual', async () => {
    const html = await tela('unidade');
    expect(html).toMatch(/R\$\s*9,58/);
    expect(html).toContain('870 m');
    expect(html).toContain('15 min a 20 min');
    expect(html).toContain('Recepção TEST aberta');
    expect(html).toContain('referencia-A');
    expect(html).not.toMatch(/checked=""|Cotar frete TEST/);
    expect(html).toMatch(/<button [^>]*disabled=""[^>]*>Criar pedido TEST · A/);
    for (const valores of [[], ['sim'], ['COTAR-A'], ['CRIAR-B'], ['CRIAR-A', 'CRIAR-A']]) await etapa(valores);
    await etapa(['CRIAR-A'], 'CRIAR', 'A', 'estado-1');
    await etapa(['CRIAR-Z'], 'CRIAR', 'Z');
    await etapa(['DESPACHAR-A'], 'DESPACHAR');
    expect(api.etapa).not.toHaveBeenCalled();
    expect(await etapa(['CRIAR-A'])).toBe('Etapa solicitada');
    expect(api.etapa).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', 'A', 'CRIAR', 'estado-2');
    expect(api.permissao).toHaveBeenCalledWith(ctx, 'kds.ver', { lojaId: 'unidade' });
    expect(api.revalidar).toHaveBeenCalledExactlyOnceWith('/rodolfo/integracoes/demo/shipping');
  });

  it('bloqueia a criação com distância inválida, dados incompletos, cotação vencida ou janela encerrada', async () => {
    for (const alteracao of [{ distanciaMetros: 0 }, { distanciaMetros: null }, { liquidoCentavos: null },
      { maxSegundos: 0 }, { expiraEm: new Date(0) }, { expiraEm: new Date(painel.agora.getTime() + 15_000) },
      { expiraEm: null }, { http: 403 }, { acao: null }]) {
      api.lerPedidos.mockResolvedValue({ ...painel, cenarios: [{ ...cotado, ...alteracao }] });
      expect(await tela('unidade')).not.toContain('Criar pedido TEST');
      await etapa(['CRIAR-A']);
    }
    expect(api.etapa).not.toHaveBeenCalled();
  });

  it('evita outra operação quando houver cotação em andamento, envio ou resultado incerto', async () => {
    for (const situacao of ['COTANDO', 'SOLICITADO', 'ENVIANDO', 'INCERTO', 'RECEBIDO']) {
      api.lerPedidos.mockResolvedValue({ ...painel, cenarios: [cotado, { ...novo, cenario: 'B', situacao }] });
      expect(await tela('unidade')).not.toMatch(/Criar pedido TEST|Cotar frete TEST/);
      await etapa(['CRIAR-A']);
    }
    expect(api.etapa).not.toHaveBeenCalled();
  });

  it('requer o evento e conserva o comprovante de falha sem oferecer reenvio', async () => {
    const recebido = { ...cotado, situacao: 'RECEBIDO', http: 202, pedidoFinal: '0091', acao: null };
    api.lerPedidos.mockResolvedValueOnce({ ...painel, cenarios: [recebido] });
    const html = await tela('unidade');
    expect(html).toContain('Pedido iFood final 0091');
    expect(html).toContain('HTTP 202');
    expect(html).toContain('Aguardando o evento oficial');
    expect(html).not.toMatch(/Criar pedido TEST|Cotar frete TEST/);
    api.lerPedidos.mockResolvedValueOnce({ ...painel, cenarios: [{ ...recebido, evento: 'PLACED' }] });
    expect(await tela('unidade')).toContain('PLACED');
    api.lerPedidos.mockResolvedValueOnce({ ...painel, cenarios: [{ ...cotado, situacao: 'BLOQUEADO', motivo: 'loja-nao-test' }] });
    const falha = await tela('unidade');
    expect(falha).toContain('O iFood não confirmou que esta loja é de teste');
    expect(falha).not.toMatch(/loja-nao-test|Criar pedido TEST|Cotar frete TEST/);
  });

  it('protege acesso por parceiro, nível e módulo e respeita o bloqueio de escrita', async () => {
    for (const contexto of [{ ...ctx, parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } },
      { ...ctx, alcance: { ...ctx.alcance, nivel: 'PARCEIRO' } }, { ...ctx, bloqueio: 'Consulta' }]) {
      api.contexto.mockResolvedValue(contexto);
      expect(await etapa(['CRIAR-A'])).toContain('indisponível');
    }
    expect(await tela('unidade')).not.toContain('Criar pedido TEST');
    api.contexto.mockResolvedValue(ctx);
    api.liberado.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await etapa(['CRIAR-A'])).toContain('indisponível');
    expect(api.etapa).not.toHaveBeenCalled();
  });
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
