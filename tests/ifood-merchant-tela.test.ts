import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MerchantNoNivel1 from '@/app/rodolfo/(painel)/integracoes/[slug]/merchant/page';
import { pedirConsultaMerchantTest, pedirEnsaioMerchantTest } from '@/app/rodolfo/(painel)/integracoes/[slug]/merchant/actions';

const api = vi.hoisted(() => ({
  contexto: vi.fn(), permissao: vi.fn(), liberado: vi.fn(), lojas: vi.fn(), ler: vi.fn(), solicitar: vi.fn(), revalidar: vi.fn(),
  lerCiclo: vi.fn(), ensaiar: vi.fn(),
}));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: api.permissao }));
vi.mock('@/lib/erp/liberacao', () => ({ moduloLiberado: api.liberado }));
vi.mock('@/lib/integracoes/core/consulta-merchant-test', () => ({
  lerConsultaMerchantTest: api.ler, solicitarConsultaMerchantTest: api.solicitar,
}));
vi.mock('@/lib/integracoes/core/ciclo-merchant-test', () => ({
  lerCicloMerchantTest: api.lerCiclo, solicitarCicloMerchantTest: api.ensaiar,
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
  estado: 'CONFERIDA', inicio: chamadas[0].em, fim: chamadas[4].em, quantidadeOperacoes: 2, canais: [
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
  api.lerCiclo.mockResolvedValue(null);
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
    expect(html).not.toContain('Prazo encerrado');
    expect(html).toContain('Grade reproduzível');
    expect(html.indexOf('10:00 às 11:00')).toBeGreaterThan(0);
    expect(html.indexOf('23:59:30 às 01:29:30 (+1 dia)')).toBeGreaterThan(html.indexOf('10:00 às 11:00'));
    expect(html).not.toContain('Homologado');
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('sinaliza o intervalo vencido ainda listado sem afirmar que a pausa foi removida', async () => {
    const dados = { ...painel, pausas: [{ inicio: '2026-12-09T13:10:00Z', fim: '2026-12-09T13:15:00Z' }] };
    api.ler.mockResolvedValue({ ...leitura, recibo: { ...fim, resultado: { chamadas, painel: dados } } });
    const html = await tela('unidade');
    expect(html).toContain('Prazo encerrado antes da consulta. O iFood ainda lista a pausa.');
    expect(html).not.toMatch(/Pausa removida|Homologado/);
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

  it('explica o intervalo sem fuso sem atribuir uma disponibilidade ao recibo incompleto', async () => {
    api.ler.mockResolvedValue({ ...leitura, recibo: { ...fim, situacao: 'INCONCLUSIVA', motivo: 'pausas-local-extras',
      resultado: { chamadas: chamadas.slice(0, 4), painel: null } } });
    const html = await tela('unidade');
    expect(html).toContain('horários sem fuso e campos adicionais');
    expect(html).toContain('Sem resultado confirmado');
    expect(html).not.toMatch(/pausas-local-extras|Indisponível · ERROR|lista de pausas vazia/);
  });

  it.each([
    ['pausas-local-literal', 'números enviados em UTC'],
    ['pausas-local-acre', 'relógio do Acre'],
    ['pausas-local-divergente', 'divergem da proposta'],
    ['pausas-local-id', 'difere do salvo'],
    ['pausas-local-marcador', 'mesmo marcador'],
    ['pausas-local-incompativel', 'comparação exata'],
  ])('informa %s sem declarar uma recuperação', async (motivo, texto) => {
    api.ler.mockResolvedValue({ ...leitura, recibo: { ...fim, situacao: 'INCONCLUSIVA', motivo,
      resultado: { chamadas: chamadas.slice(0, 4), painel: null } } });
    const html = await tela('unidade');
    expect(html).toContain(texto);
    expect(html).toContain('Sem resultado confirmado');
    expect(html).not.toMatch(/pausas-local-|Estado final conferido|lista de pausas vazia/);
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

const ciclo = { anterior: 'versao-ensaio', ultimo: null };
const inicio = { acao: 'PAUSA', dia: null, conflito: false, recuperacao: false, solicitadoEm: new Date('2026-12-10T15:00:00Z'),
  situacao: 'PENDENTE', motivo: null, concluidoEm: null, passos: [] };
const pausa = { acao: 'PAUSA', confirmado: 'PAUSA/-/SEM-CONFLITO' };
const grade = { acao: 'GRADE', dia: 'TUESDAY', conflito: 'GRADE', confirmado: 'GRADE/TUESDAY/COM-CONFLITO' };
const recuperar = { acao: 'RECUPERAR', confirmado: 'RECUPERAR/-/SEM-CONFLITO' };

function ensaiar(campos: Record<string, string | undefined>, duplicado?: string, anterior = ciclo.anterior) {
  const dados = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) dados.append(k, v);
  if (duplicado) dados.append(duplicado, campos[duplicado] ?? '');
  return pedirEnsaioMerchantTest('demo', 'unidade', anterior, '', dados);
}

describe('Ensaios Merchant TEST no ERP', () => {
  beforeEach(() => {
    api.lerCiclo.mockResolvedValue(ciclo);
    api.ensaiar.mockResolvedValue({ ok: true, mensagem: 'Ensaio solicitado' });
  });

  it('separa a consulta do ensaio e exige a habilitação específica da loja', async () => {
    api.lerCiclo.mockResolvedValue(null);
    const comum = await tela('unidade');
    expect(comum).toContain('Consultar Merchant TEST');
    expect(comum).toContain('Preparando a confirmação da consulta');
    expect(comum).toMatch(/<input(?=[^>]*name="confirmado")[^>]* disabled=""/);
    expect(comum).toMatch(/<button[^>]* disabled=""[^>]*>Consultar Merchant TEST<\/button>/);
    expect(comum).not.toContain('Ensaios de alteração');
    await ensaiar(pausa);
    api.lerCiclo.mockResolvedValue(ciclo);
    const html = await tela('unidade');
    expect(html).toContain('Pausa de 5 minutos');
    expect(html).toContain('09h às 12h e 13h às 18h');
    expect(html).toContain('Iniciar ensaio TEST');
    expect(html).not.toMatch(/checked=""|Recuperar alteração/);
    expect(api.ensaiar).not.toHaveBeenCalled();
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it.each([
    { campos: pausa, pedido: { acao: 'PAUSA', dia: null, conflito: false } },
    { campos: { ...pausa, conflito: 'PAUSA', confirmado: 'PAUSA/-/COM-CONFLITO' },
      pedido: { acao: 'PAUSA', dia: null, conflito: true } },
    { campos: grade, pedido: { acao: 'GRADE', dia: 'TUESDAY', conflito: true } },
    { campos: { acao: 'GRADE', dia: 'SUNDAY', confirmado: 'GRADE/SUNDAY/SEM-CONFLITO' },
      pedido: { acao: 'GRADE', dia: 'SUNDAY', conflito: false } },
  ])('envia exatamente o pedido confirmado %#', async ({ campos, pedido }) => {
    expect(await ensaiar(campos)).toBe('Ensaio solicitado');
    expect(api.permissao).toHaveBeenCalledWith(ctx, 'integracao.ver', { lojaId: 'unidade' });
    expect(api.ensaiar).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', ciclo.anterior, pedido);
    expect(api.solicitar).not.toHaveBeenCalled();
    expect(api.revalidar).toHaveBeenCalledExactlyOnceWith('/rodolfo/integracoes/demo/merchant');
  });

  it('recusa troca de ação, dia, conflito, reenvio, recuperação sem pendência e campos duplicados', async () => {
    for (const dados of [{ ...pausa, confirmado: 'merchant-test' }, { ...pausa, dia: '' }, { ...pausa, conflito: 'PAUSA' },
      { ...grade, dia: 'SUNDAY' }, { ...grade, dia: 'SUN', confirmado: 'GRADE/SUN/COM-CONFLITO' },
      { ...grade, conflito: 'PAUSA' }, { ...grade, acao: 'PAUSA' }, recuperar]) await ensaiar(dados);
    for (const nome of ['acao', 'dia', 'conflito', 'confirmado']) await ensaiar(grade, nome);
    await ensaiar(pausa, undefined, 'versao-antiga');
    expect(api.ensaiar).not.toHaveBeenCalled();
    expect(api.revalidar).not.toHaveBeenCalled();
  });

  it.each([{ podeEscrever: false }, { bloqueio: 'bloqueado' }, { cliente: { ...ctx.cliente, somenteLeitura: true } },
    { alcance: { nivel: 'REDE' } }, { parceiro: { ...ctx.parceiro, status: 'SUSPENSO' } },
    { parceiro: { ...ctx.parceiro, homologacaoDeIntegracao: false } }])('protege a ação no servidor %o', async alteracao => {
    api.contexto.mockResolvedValue({ ...ctx, ...alteracao });
    await ensaiar(pausa);
    expect(api.ensaiar).not.toHaveBeenCalled();
  });

  it('impede nova alteração durante o ensaio e não repete a operação ao exibir o andamento', async () => {
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: inicio });
    const html = await tela('unidade');
    expect(html).toContain('Atualizar recibo');
    expect(html).not.toContain('Iniciar ensaio TEST');
    expect(html).not.toContain('Compare os três status');
    await ensaiar(pausa);
    await ensaiar(recuperar);
    expect(api.ensaiar).not.toHaveBeenCalled();
  });

  it('na recuperação permite só a reconciliação explícita e mantém dados internos fora da tela', async () => {
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: { ...inicio, situacao: 'RECUPERAR', motivo: 'privado',
      backup: 'privado', passos: [{ metodo: 'DELETE', rota: 'PAUSAS', em: '2026-12-10T15:01:00Z', http: null }] } });
    const html = await tela('unidade');
    expect(html).toContain('Recuperar alteração TEST');
    expect(html).toContain('aguarde o fim dos 5 minutos');
    expect(html).toContain('Sem retorno HTTP');
    expect(html).toContain('DELETE · Pausas');
    expect(html).not.toMatch(/privado|Iniciar ensaio TEST|name="conflito"/);
    await ensaiar(grade);
    await ensaiar(pausa);
    await ensaiar({ ...recuperar, conflito: 'RECUPERAR' });
    await ensaiar({ ...recuperar, confirmado: pausa.confirmado });
    expect(api.ensaiar).not.toHaveBeenCalled();
    await ensaiar(recuperar);
    expect(api.ensaiar).toHaveBeenCalledExactlyOnceWith(ctx, 'unidade', ciclo.anterior,
      { acao: 'RECUPERAR', dia: null, conflito: false });
  });

  it.each([false, true])('não afirma divergência sem confirmar a pausa do ensaio (recuperação = %s)', async recuperacao => {
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: { ...inicio, recuperacao, situacao: 'RECUPERAR',
      motivo: 'pausa-divergente', passos: [
        { metodo: 'GET', rota: 'PAUSAS', em: '2026-12-10T15:01:00Z', http: 200, quantidade: 1 },
      ] } });
    const html = await tela('unidade');
    expect(html).toContain('O ERP não conseguiu confirmar se a pausa corresponde ao ensaio.');
    expect(html).toContain('Não remova pausas sem confirmar a origem.');
    expect(html).toContain('Recuperação necessária');
    expect(html).toContain('Recuperar alteração TEST');
    expect(html).not.toMatch(/difere da registrada|pausa-divergente|Iniciar ensaio TEST|Estado final conferido/);
    expect(api.ensaiar).not.toHaveBeenCalled();
  });

  it('distingue recuperação conferida de comprovação do ensaio e de seu conflito', async () => {
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: { ...inicio, recuperacao: true, conflito: true,
      situacao: 'CONFERIDO', concluidoEm: new Date('2026-12-10T15:02:00Z') } });
    const html = await tela('unidade');
    expect(html).toContain('Recuperação · Pausa');
    expect(html).toContain('12:02:00');
    expect(html).toContain('sem comprovação completa');
    expect(html).not.toContain('com teste de conflito');
    expect(html).not.toMatch(/mudança de disponibilidade|Compare os três status/i);
  });

  it.each([
    { disponibilidade: [true, false, true], sequencia: true },
    { disponibilidade: [false, false, false], sequencia: false },
    { disponibilidade: [true, false, true], falhaHTTP: true, sequencia: false },
    { disponibilidade: [true, false], sequencia: false },
    { disponibilidade: [true, undefined, true], sequencia: false },
  ])('separa estado final e efeito da pausa mesmo com três status %#', async ({ disponibilidade, falhaHTTP, sequencia }) => {
    const passos = disponibilidade.map((disponivel, i) => ({ metodo: 'GET', rota: 'STATUS', disponivel,
      http: falhaHTTP && i === 1 ? 503 : 200, em: `2026-12-10T15:01:0${i}Z`,
      validacoes: i === 1 ? painel.canais[0].validacoes : [] }));
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: { ...inicio, situacao: 'CONFERIDO', passos } });
    const html = await tela('unidade');
    expect(html).toContain('Estado final conferido');
    expect(html).toContain('O efeito da pausa exige conferência separada do estado final');
    expect(html).toContain('Compare os três status de entrega com o vídeo');
    expect(html).toContain('Sem conexão com o iFood');
    expect(html.includes('O recibo não mostra a sequência esperada')).toBe(!sequencia);
    expect(html).not.toMatch(/Mudança de disponibilidade observada|pausa comprovada|homologado/i);
    expect(api.ensaiar).not.toHaveBeenCalled();
  });

  it('registra o conflito esperado sem tratar apenas o HTTP como comprovação', async () => {
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: { ...inicio, situacao: 'FALHOU', conflito: true,
      motivo: 'conflito-pausa-inconclusivo', passos: [
        { metodo: 'POST', rota: 'PAUSAS', http: 409, em: '2026-12-10T15:01:00Z', conflito: true },
      ] } });
    const html = await tela('unidade');
    expect(html).toContain('esperado 409 InterruptionOverlap');
    expect(html).toContain('o conflito de pausa não foi confirmado');
    expect(html).not.toContain('Estado final conferido');
  });

  it('mostra os métodos, a resposta de conflito, o status e os turnos relidos no fuso correto', async () => {
    const em = '2026-12-10T15:01:00Z';
    api.lerCiclo.mockResolvedValue({ ...ciclo, ultimo: { ...inicio, acao: 'GRADE', dia: 'MONDAY', conflito: true,
      situacao: 'CONFERIDO', passos: [
        { metodo: 'PUT', rota: 'HORARIOS', http: 400, em, conflito: true, quantidade: 2, turnos: painel.grade.turnos },
        { metodo: 'GET', rota: 'HORARIOS', http: 200, em, turnos: painel.grade.turnos },
        { metodo: 'GET', rota: 'STATUS', http: 200, em, disponivel: false, estado: 'ERROR',
          validacoes: painel.canais[0].validacoes },
      ] } });
    const html = await tela('unidade');
    expect(html).toContain('Estado final conferido');
    expect(html).toContain('12:01:00');
    expect(html).toContain('PUT · Horários');
    expect(html).not.toContain('Compare os três status');
    expect(html).toContain('HTTP 400');
    expect(html).toContain('Teste de conflito · esperado 400');
    expect(html).toContain('Turnos enviados · 2');
    expect(html).toContain('Segunda · 23:59:30 às 01:29:30 (+1 dia)');
    expect(html).toContain('Indisponível · ERROR');
    expect(html).toContain('Sem conexão com o iFood');
  });
});
