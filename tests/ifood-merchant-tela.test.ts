import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MerchantNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/merchant/page';
import { pedirConsultaMerchantTest } from '@/app/rodolfo/(painel)/integracoes/[slug]/merchant/actions';

const api = vi.hoisted(() => ({
  contexto: vi.fn(), permissao: vi.fn(), liberado: vi.fn(), lojas: vi.fn(), ler: vi.fn(), solicitar: vi.fn(), revalidar: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: api.permissao }));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: api.liberado }));
vi.mock('@/lib/integracoes/core/consulta-merchant-test', () => ({
  lerConsultaMerchantTest: api.ler, solicitarConsultaMerchantTest: api.solicitar,
}));
vi.mock('next/cache', () => ({ revalidatePath: api.revalidar }));
vi.mock('next/navigation', async original => ({
  ...await original<typeof import('next/navigation')>(), usePathname: () => '/rodolfo/integracoes/demo/merchant',
  notFound: () => { throw new Error('NOT_FOUND'); },
}));

const ctx = {
  parceiro: { nome: 'Demonstração', slug: 'demo', homologacaoDeIntegracao: true, status: 'ATIVO' },
  cliente: { loja: { findMany: api.lojas }, somenteLeitura: false },
  alcance: { nivel: 'FLOWFOODS', lojas: ['unidade'] }, podeEscrever: true, bloqueio: null,
};
const leitura = { merchantFinal: '0a1b', anterior: 'versao-vista', recibo: null };
const pendente = {
  situacao: 'PENDENTE', solicitadoEm: new Date('2026-12-10T14:00:00Z'), limiteEm: new Date('2026-12-10T14:03:00Z'),
  concluidoEm: null, prazoEsgotado: false, motivo: null, resultado: null,
};
const chamadas = ['LISTA', 'DETALHE', 'STATUS', 'PAUSAS', 'HORARIOS'].map((etapa, i) =>
  ({ etapa, http: 200, em: `2026-12-10T14:00:0${i}Z` }));
const painel = {
  estado: 'CONFERIDA', quantidadeOperacoes: 2, canais: [
    { operacao: 'DELIVERY', canal: 'ifood-app', disponivel: false, estado: 'ERROR', validacoes: [
      { codigo: 'is.not.connected.config', estado: 'ERROR' }, { codigo: 'during.opening-hours.config', estado: 'OK' },
    ] },
    { operacao: 'TAKEOUT', canal: 'MARKETPLACE', disponivel: true, estado: 'OK', validacoes: [] },
  ],
  pausas: [{ inicio: '2026-12-11T10:00:00-05:00', fim: '2026-12-11T10:30:00-05:00' }],
  grade: { restauravel: true, turnos: [
    { diaDaSemana: 'MONDAY', inicioLocal: '23:59:30', duracaoEmMinutos: 90, habilitado: true },
    { diaDaSemana: 'MONDAY', inicioLocal: '10:00:00', duracaoEmMinutos: 60, habilitado: true },
  ] },
};
const fim = { ...pendente, situacao: 'CONFERIDA', concluidoEm: new Date('2026-12-10T14:00:05Z'), resultado: { chamadas, painel } };
const tela = async (loja?: string | string[]) => renderToStaticMarkup(await MerchantNoNivel1({
  params: Promise.resolve({ slug: 'demo' }), searchParams: Promise.resolve({ loja }),
}));
function pedir(confirmacoes = ['merchant-test'], anterior = leitura.anterior) {
  const dados = new FormData();
  for (const valor of confirmacoes) dados.append('confirmado', valor);
  return pedirConsultaMerchantTest('demo', 'unidade', anterior, '', dados);
}

beforeEach(() => {
  vi.resetAllMocks();
  api.contexto.mockResolvedValue(ctx);
  api.liberado.mockResolvedValue(true);
  api.lojas.mockResolvedValue([{ id: 'unidade', nome: 'Unidade TEST' }]);
  api.ler.mockResolvedValue(leitura);
  api.solicitar.mockResolvedValue({ ok: true, mensagem: 'Solicitada' });
});

describe('Merchant TEST no ERP', () => {
  it('exige loja explícita, filtra as unidades e não solicita leitura durante a navegação', async () => {
    expect(await tela()).not.toContain('Autorizar consulta');
    expect(api.lojas).toHaveBeenCalledWith(expect.objectContaining({ where: { ativa: true, id: { in: ['unidade'] } } }));
    expect(api.ler).not.toHaveBeenCalled();
    await expect(tela(['unidade', 'outra'])).rejects.toThrow('NOT_FOUND');
    await expect(tela('outra')).rejects.toThrow('NOT_FOUND');
    const html = await tela('unidade');
    expect(api.permissao).toHaveBeenCalledWith(ctx, 'integracao.ver', { lojaId: 'unidade' });
    expect(api.ler).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade');
    expect(html).toContain('Unidade TEST · ID iFood final 0a1b');
    expect(html).toContain('Autorizar consulta Merchant TEST');
    expect(html).toMatch(/type="checkbox"[^>]*required/);
    expect(html).not.toMatch(/checked=""|Abrir janela|Alterar horários|Remover pausa/);
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('não autoriza consulta sem vínculo válido', async () => {
    api.ler.mockResolvedValue(null);
    const html = await tela('unidade');
    expect(html).toContain('Consulta indisponível');
    expect(html).not.toContain('Autorizar consulta');
  });

  it.each([{ alcance: { nivel: 'REDE' } }, { parceiro: { ...ctx.parceiro, status: 'SUSPENSO' } },
    { parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } }])('recusa acesso direto e ação fora do piloto %o', async alteracao => {
    api.contexto.mockResolvedValue({ ...ctx, ...alteracao });
    await expect(tela('unidade')).rejects.toThrow('NOT_FOUND');
    await pedir();
    expect(api.ler).not.toHaveBeenCalled();
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('revalida a liberação do módulo e a permissão na ação', async () => {
    api.liberado.mockResolvedValue(false);
    await expect(tela('unidade')).rejects.toThrow('NOT_FOUND');
    await pedir();
    api.liberado.mockResolvedValue(true);
    api.permissao.mockImplementation(() => { throw new Error('acesso revogado'); });
    await expect(pedir()).rejects.toThrow('acesso revogado');
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it.each([{ podeEscrever: false }, { bloqueio: 'bloqueado' }, { cliente: { ...ctx.cliente, somenteLeitura: true } }])(
    'protege o pedido de consulta em modo somente leitura %o', async alteracao => {
      api.contexto.mockResolvedValue({ ...ctx, ...alteracao });
      expect(await tela('unidade')).not.toContain('Autorizar consulta');
      await pedir();
      expect(api.solicitar).not.toHaveBeenCalled();
    });

  it('requer uma única confirmação da versão exibida e revalida a página após sucesso', async () => {
    await pedir([]);
    await pedir(['sim']);
    await pedir(['merchant-test', 'merchant-test']);
    await pedir(['merchant-test'], '');
    expect(api.solicitar).not.toHaveBeenCalled();
    expect(await pedir()).toBe('Solicitada');
    expect(api.solicitar).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', leitura.anterior);
    expect(api.revalidar).toHaveBeenCalledExactlyOnceWith('/rodolfo/integracoes/demo/merchant');
    api.solicitar.mockResolvedValue({ ok: false, mensagem: 'Pedido antigo' });
    expect(await pedir()).toBe('Pedido antigo');
    expect(api.revalidar).toHaveBeenCalledTimes(1);
  });

  it('na espera oferece apenas atualização local do recibo e preserva a loja', async () => {
    api.ler.mockResolvedValue({ ...leitura, recibo: pendente });
    const html = await tela('unidade');
    expect(html).toContain('Atualizar andamento');
    expect(html).toContain('11:03:00');
    expect(html).toContain('name="loja" value="unidade"');
    expect(html).not.toMatch(/Autorizar consulta|Sem turno informado|lista de pausas vazia/);
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('distingue canais, horário local, virada de dia e pausas de Brasília', async () => {
    api.ler.mockResolvedValue({ ...leitura, recibo: fim });
    const html = await tela('unidade');
    expect(html).toContain('Leitura conferida');
    expect(html.match(/HTTP 200/g)).toHaveLength(5);
    expect(html).toContain('Indisponível · ERROR');
    expect(html).toContain('Sem conexão com o iFood');
    expect(html).toContain('Dentro do horário de funcionamento');
    expect(html).toContain('Disponível · OK');
    expect(html).toContain('12:30:00');
    expect(html).toContain('Grade reproduzível');
    expect(html.indexOf('10:00 às 11:00')).toBeGreaterThan(0);
    expect(html.indexOf('23:59:30 às 01:29:30 (+1 dia)')).toBeGreaterThan(html.indexOf('10:00 às 11:00'));
    expect(html).not.toContain('Homologado');
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('informa quando não há turnos ou pausas no retorno confirmado', async () => {
    const dados = { ...painel, grade: { restauravel: false, turnos: [] }, pausas: [] };
    api.ler.mockResolvedValue({ ...leitura, recibo: { ...fim, resultado: { chamadas, painel: dados } } });
    const html = await tela('unidade');
    expect(html).toContain('lista de pausas vazia');
    expect(html).toContain('Restauração bloqueada');
    expect(html).toContain('não informou turnos');
  });

  it('mostra recibo parcial sem inferir fechamento nem divulgar mensagens livres', async () => {
    api.ler.mockResolvedValue({ ...leitura, recibo: { ...fim, situacao: 'INCONCLUSIVA', motivo: 'detalhe-privado',
      resultado: { chamadas: [{ ...chamadas[0], http: null }], painel: null } } });
    const html = await tela('unidade');
    expect(html).toContain('Sem retorno HTTP');
    expect(html).toContain('Inconclusiva');
    expect(html).not.toMatch(/privado|Indisponível · ERROR|lista de pausas vazia|Sem turno informado/);
  });

  it('informa expiração sem repetir a consulta', async () => {
    api.ler.mockResolvedValue({ ...leitura, recibo: { ...pendente, prazoEsgotado: true } });
    const html = await tela('unidade');
    expect(html).toContain('O prazo da consulta expirou');
    expect(html).not.toContain('Atualizar andamento');
    expect(html).not.toContain('Autorizar consulta');
    expect(api.solicitar).not.toHaveBeenCalled();
  });
});
