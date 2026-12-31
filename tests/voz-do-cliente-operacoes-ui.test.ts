import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VozDoCliente from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/page';
import { solicitarOperacao } from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/actions';
import { resumoDaOperacao } from '@/app/rodolfo/(painel)/erp/[slug]/crm-clube/voz-do-cliente/operacoes-ifood';
import type { OperacaoRegistradaReview, PainelOperacoesReview } from '@/lib/integracoes/core/operacao-review-test';

const api = vi.hoisted(() => ({ contexto: vi.fn(), ler: vi.fn(), historico: vi.fn(), liberado: vi.fn(), operacoes: vi.fn(), solicitar: vi.fn(), revalidar: vi.fn() }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: api.contexto, exigirPermissao: vi.fn() }));
vi.mock('@/lib/integracoes/core/caso-review-test', () => ({ lerCasoReviewTest: api.ler }));
vi.mock('@/lib/integracoes/core/historico-casos-review-test', () => ({ lerHistoricoCasoReviewTest: api.historico }));
vi.mock('@/lib/integracoes/core/operacao-review-test', () => ({ lerOperacoesReviewTest: api.operacoes, solicitarOperacaoReviewTest: api.solicitar,
  envioReviewLiberado: api.liberado }));
vi.mock('next/cache', () => ({ revalidatePath: api.revalidar }));
vi.mock('next/navigation', async original => ({ ...await original<typeof import('next/navigation')>(), useRouter: () => ({ refresh: vi.fn() }) }));

const ctx = { parceiro: { slug: 'rede-local', homologacaoDeIntegracao: true }, podeEscrever: true };
const politica = { numero: 1, tom: 'Cordial', assinatura: '', limiteEditorial: 250, restricoes: [] };
const painel = { lojaNome: 'Loja de homologação', origem: 'IFOOD_TEST', politica,
  avaliacao: { criadaEm: '2026-12-01T12:00:00.000Z', nota: 2, status: 'NOT_REPLIED', temRespostaDaLoja: false, visibilidade: 'PUBLIC', versao: 'V2' },
  caso: { id: 'caso', criadoEm: new Date('2026-12-01T13:00:00Z'), responsavel: 'Operação de teste', rascunho: { revisao: 2, texto: 'Obrigado pelo retorno.',
    estado: 'APROVADA', fatosAtuais: true, editadoPor: 'Edição', revisadoPor: 'Revisão', politica } } };
const recibo = (dados: Partial<OperacaoRegistradaReview> = {}): OperacaoRegistradaReview => ({ id: 'op-1', operacao: 'RESPONDER', situacao: 'CONFIRMADA',
  motivo: 'resposta-confirmada', http: 201, revisao: 2, solicitadoEm: new Date('2026-12-01T15:00:00Z'), concluidoEm: new Date('2026-12-01T15:00:07Z'),
  chamadas: [{ etapa: 'RESPOSTA', metodo: 'POST', http: 201, inicio: '2026-12-01T15:00:04.000Z', ms: 1234, requestId: null },
    { etapa: 'RELEITURA', metodo: 'GET', http: null, inicio: '2026-12-01T15:00:06.000Z', ms: 90, requestId: null }], ...dados });
const operacoes = (dados: Partial<PainelOperacoesReview> = {}): PainelOperacoesReview => ({ clientId: 'app-de-teste', merchantId: 'merchant-7815',
  operacoes: ['RESPONDER', 'AUSENTE', 'LIMITE'], aviso: null, revisao: 2, textoAprovado: painel.caso.rascunho.texto,
  emCurso: false, retomarEm: null, historico: [], leituraAvulsa: false, ...dados });
const alvo = { lojaId: 'unidade', recibo: 'recibo', item: 1 } as const;
const html = async () => renderToStaticMarkup(await VozDoCliente({ params: Promise.resolve({ slug: 'rede-local' }),
  searchParams: Promise.resolve({ loja: 'unidade', recibo: 'recibo', item: '1' }) }));
const botoes = (tela: string) => Array.from(tela.matchAll(/<button type="submit" disabled=""[^>]*>([^<]+)</g), m => m[1]);

beforeEach(() => {
  vi.resetAllMocks();
  api.contexto.mockResolvedValue(ctx);
  api.ler.mockResolvedValue(painel);
  api.operacoes.mockResolvedValue(operacoes());
});

describe('Resposta oficial na loja TEST · tela', () => {
  it('isola as duas leituras avulsas da aprovação e oculta até botões de escrita indevidos', async () => {
    api.operacoes.mockResolvedValue(operacoes({ leituraAvulsa: true, revisao: 0, textoAprovado: 'Texto vedado',
      operacoes: ['RESPONDER', 'CONFERIR', 'CONFLITO', 'AUSENTE', 'LIMITE'] }));
    const tela = await html();
    expect(tela).toContain('Leituras avulsas no iFood TEST');
    expect(tela).toContain('O envio pelo ERP está desativado.');
    expect(tela).toContain('A revisão fica registrada apenas no ERP.');
    expect(tela).toContain('90 segundos');
    expect(tela).toContain('value="LEITURA_AVULSA/AUSENTE"');
    expect(tela).toContain('value="LEITURA_AVULSA/LIMITE"');
    expect(tela.match(/name="confirmado"/g)).toHaveLength(2);
    expect(tela).not.toMatch(/Texto vedado|Resposta aprovada · versão|Conferir resposta por leitura|O envio ao iFood TEST é outro passo/);
  });

  it('sem a liberação do ambiente, a tela continua sem caminho de envio', async () => {
    api.operacoes.mockResolvedValue(null);
    const tela = await html();
    expect(tela).toContain('O envio pelo ERP está desativado.');
    expect(tela).toContain('A revisão fica registrada apenas no ERP.');
    expect(tela).not.toMatch(/iFood TEST|client_id|limite-ifood|name="confirmado"/);
    api.ler.mockResolvedValue({ ...painel, caso: null });
    await html();
    expect(api.operacoes).toHaveBeenCalledTimes(1);
  });

  it('mostra aplicativo, loja, relógio, contagem e uma confirmação por operação, sem envio direto', async () => {
    const tela = await html();
    expect(api.operacoes).toHaveBeenCalledExactlyOnceWith(ctx, alvo);
    expect(tela).toContain('app-de-teste');
    expect(tela).toContain('Loja de homologação · Loja TEST final 7815');
    expect(tela).toContain('Horário do computador');
    expect(tela).toContain('22 caracteres. O iFood aceita de 10 a 300.');
    expect(tela).toContain('aria-describedby="limite-rascunho limite-ifood"');
    expect(tela).toContain('O envio pelo ERP vale somente para esta loja TEST.');
    expect(tela).toContain('Aprovar não envia.');
    expect(tela).toContain('Autorizo ler a avaliação e enviar a versão 2 da resposta, uma única vez, na loja TEST final 7815.');
    expect(tela).toContain('Antes de cada operação, o ERP confirma a loja no iFood e, se preciso, renova o acesso.');
    // Todos os botões começam desligados: só a caixa marcada libera o envio.
    expect(botoes(tela)).toEqual(expect.arrayContaining(['Enviar resposta ao iFood', 'Consultar avaliação inexistente', 'Pedir 100 avaliações por página']));
    expect(tela.match(/name="confirmado"/g)).toHaveLength(3);
    expect(tela).not.toContain('Último recibo');
  });

  it.each(['RESPONDER', 'CONFLITO'] as const)('confirma %s com o texto integral da versão da operação, mesmo com o editor em outra versão', async operacao => {
    const textoAprovado = 'Agradecemos o retorno.\n  Vamos conferir o pedido com a equipe.';
    api.operacoes.mockResolvedValue(operacoes({ operacoes: [operacao], revisao: 3, textoAprovado }));
    const grupo = (await html()).match(/<fieldset[^>]*><legend[^>]*>Resposta aprovada · versão 3<\/legend>[\s\S]*?<\/fieldset>/)?.[0] ?? '';
    expect(grupo).toContain(textoAprovado);
    expect(grupo).not.toContain(painel.caso.rascunho.texto);
    expect(grupo).toContain(`value="${operacao}"`);
    expect(grupo).toContain(operacao === 'RESPONDER' ? 'enviar a versão 3' : 'Se ele aceitar, a versão 3 fica publicada');
    expect(grupo).not.toMatch(/<textarea|name="texto"/);
  });

  it.each(['RESPONDER', 'CONFLITO'] as const)('sem texto aprovado, não oferece %s e preserva as leituras', async operacao => {
    api.operacoes.mockResolvedValue(operacoes({ operacoes: [operacao, 'LIMITE'], textoAprovado: null }));
    const tela = await html();
    expect(tela).toContain('Texto aprovado indisponível.');
    expect(botoes(tela)).toContain('Pedir 100 avaliações por página');
    expect(tela.match(/name="confirmado"/g)).toHaveLength(1);
    expect(tela).not.toContain(`value="${operacao}"`);
  });

  it('não exibe a confirmação do texto em uma operação de leitura', async () => {
    api.operacoes.mockResolvedValue(operacoes({ operacoes: ['CONFERIR', 'LIMITE', 'AUSENTE'], textoAprovado: 'Versão exclusiva de envio' }));
    expect(await html()).not.toMatch(/Resposta aprovada · versão|Versão exclusiva de envio/);
  });

  it('avisa no editor que um texto fora do tamanho não pode ser enviado', async () => {
    api.ler.mockResolvedValue({ ...painel, caso: { ...painel.caso, rascunho: { ...painel.caso.rascunho, texto: 'Obrigado', estado: 'RASCUNHO' } } });
    expect(await html()).toContain('8 caracteres. O iFood aceita de 10 a 300. Este texto não pode ser enviado.');
  });

  it('durante a espera, com limite de chamadas ou sem escrita, não oferece operação', async () => {
    api.operacoes.mockResolvedValue(operacoes({ emCurso: true, historico: [recibo({ situacao: 'PENDENTE', motivo: null, http: null, concluidoEm: null, chamadas: [] })] }));
    const espera = await html();
    expect(espera).toContain('Aguardando o recibo do ERP.');
    expect(espera).toContain('Na fila');
    api.operacoes.mockResolvedValue(operacoes({ operacoes: [], retomarEm: new Date('2026-12-01T16:00:00Z') }));
    const limitada = await html();
    expect(limitada).toContain('O iFood limitou as chamadas. Aguarde até 01/12/2026, 13:00:00.');
    api.operacoes.mockResolvedValue(operacoes());
    api.contexto.mockResolvedValue({ ...ctx, bloqueio: 'Bloqueado' });
    for (const tela of [espera, limitada, await html()]) expect(tela).not.toContain('name="confirmado"');
  });

  it('uma operação em outra avaliação da loja explica a espera', async () => {
    api.operacoes.mockResolvedValue(operacoes({ operacoes: [], emCurso: true, aviso: 'Outra avaliação desta loja tem uma operação em andamento.' }));
    const tela = await html();
    expect(tela).toContain('Outra avaliação desta loja tem uma operação em andamento.');
    expect(tela).toContain('Aguardando o recibo do ERP.');
    expect(tela).not.toMatch(/name="confirmado"|Último recibo/);
  });

  it.each([[true, 'IFOOD_TEST', 'vale somente para esta loja TEST'], [false, 'IFOOD_TEST', 'está desativado'], [true, 'DEMONSTRACAO', 'está desativado']] as const)(
    'o caso registrado acompanha a liberação %s de uma avaliação %s', async (liberado, origem, trecho) => {
      api.liberado.mockResolvedValue(liberado);
      api.historico.mockResolvedValue({ ...painel, ...painel.caso, origem, exemplo: null, reciboDaAbertura: null, alvoAtual: null, versoes: null });
      expect(renderToStaticMarkup(await VozDoCliente({ params: Promise.resolve({ slug: 'rede-local' }),
        searchParams: Promise.resolve({ loja: 'unidade', caso: 'caso' }) }))).toContain('O envio pelo ERP ' + trecho);
    });

  it('o recibo lista cada chamada com hora de Brasília, HTTP e duração, e guarda os anteriores', async () => {
    api.operacoes.mockResolvedValue(operacoes({ operacoes: ['AUSENTE', 'LIMITE'], aviso: 'A resposta está registrada no iFood. Novo envio bloqueado.',
      historico: [recibo(), recibo({ id: 'op-0', operacao: 'LIMITE', motivo: 'limite-conferido', http: 400, revisao: null, chamadas: [] })] }));
    const tela = await html();
    expect(tela).toContain('Enviar resposta ao iFood · versão 2');
    expect(tela).toContain('Envio da resposta · POST · HTTP 201 · 01/12/2026, 12:00:04 · 1.234 ms');
    expect(tela).toContain('Nova leitura da avaliação · GET · sem resposta · 01/12/2026, 12:00:06 · 90 ms');
    expect(tela).toContain('Recibos anteriores (1)');
    expect(tela).toContain('Novo envio bloqueado.');
    expect(botoes(tela)).not.toContain('Enviar resposta ao iFood');
  });

  it.each([
    [{ operacao: 'CONFLITO', situacao: 'RECUSADA', motivo: 'conflito', http: 409 }, 'Recusa prevista', 'ok', 'os mesmos dados conferidos e nenhuma resposta da loja'],
    [{ operacao: 'CONFLITO', situacao: 'RECUSADA', motivo: 'recusa-sem-leitura', http: 409 }, 'Recusada', 'alerta', 'não permitiu confirmar o resultado'],
    [{ operacao: 'CONFLITO', situacao: 'INCERTA', motivo: 'avaliacao-mudou', http: 409 }, 'Sem confirmação', 'alerta', 'A avaliação mudou'],
    [{ operacao: 'CONFLITO', situacao: 'RECUSADA', motivo: 'recusa-conferida', http: 422 }, 'Recusada', 'alerta', 'não identifica a causa'],
    [{ operacao: 'CONFLITO', situacao: 'RECUSADA', motivo: 'recusa-conferida', http: 400 }, 'Recusada', 'alerta', 'não identifica a causa'],
    [{ operacao: 'CONFLITO', situacao: 'CONFIRMADA', motivo: 'resposta-confirmada', http: 201 }, 'Confirmada', 'ok', 'mostrou o texto enviado'],
    [{ operacao: 'RESPONDER', situacao: 'RECUSADA', motivo: 'texto-recusado', http: 422 }, 'Recusada', 'alerta', 'não identifica a causa'],
    [{ operacao: 'RESPONDER', situacao: 'RECUSADA', motivo: 'texto-recusado', http: 400 }, 'Recusada', 'alerta', 'não identifica a causa'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'recusa-sem-leitura', http: 400 }, 'Sem confirmação', 'alerta', 'não permitiu confirmar o resultado'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'recusa-sem-leitura', http: 422 }, 'Sem confirmação', 'alerta', 'não permitiu confirmar o resultado'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'conflito', http: 409 }, 'Sem confirmação', 'alerta', 'conflito de estado'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'sem-confirmacao', http: null }, 'Sem confirmação', 'alerta', 'O ERP não repete o envio'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'envio-interrompido', http: 200 }, 'Sem confirmação', 'alerta', 'O ERP não repete o envio'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'prazo-encerrado', http: null }, 'Sem confirmação', 'alerta', 'parou depois da reserva do envio'],
    [{ operacao: 'RESPONDER', situacao: 'INCERTA', motivo: 'recusa-com-resposta', http: 422 }, 'Sem confirmação', 'alerta', 'mostra uma resposta da loja'],
    [{ operacao: 'CONFLITO', situacao: 'INCERTA', motivo: 'recusa-sem-leitura', http: 422 }, 'Sem confirmação', 'alerta', 'não permitiu confirmar o resultado'],
    [{ operacao: 'RESPONDER', situacao: 'BLOQUEADA', motivo: 'consulta-merchant', http: 503 }, 'Não executada', 'alerta', 'Nada foi enviado. O iFood não confirmou a lista de lojas'],
    [{ operacao: 'CONFERIR', situacao: 'BLOQUEADA', motivo: 'consulta-merchant', http: 503 }, 'Não executada', 'alerta', 'O iFood não confirmou a lista de lojas'],
    [{ operacao: 'CONFERIR', situacao: 'BLOQUEADA', motivo: 'prazo-encerrado', http: null }, 'Não executada', 'alerta', 'O prazo do pedido terminou'],
    [{ operacao: 'CONFERIR', situacao: 'BLOQUEADA', motivo: 'origem-indisponivel', http: null }, 'Não executada', 'alerta', 'O pedido deixou de valer'],
    [{ operacao: 'AUSENTE', situacao: 'INCERTA', motivo: 'servico-parado', http: 200 }, 'Sem confirmação', 'alerta', 'O serviço de integração parou'],
    [{ operacao: 'LIMITE', situacao: 'INCERTA', motivo: 'origem-indisponivel', http: 400 }, 'Sem confirmação', 'alerta', 'A leitura da avaliação não foi confirmada'],
    [{ operacao: 'RESPONDER', situacao: 'BLOQUEADA', motivo: 'prazo-encerrado', http: null }, 'Não executada', 'alerta', 'Nada foi enviado'],
    [{ operacao: 'RESPONDER', situacao: 'BLOQUEADA', motivo: 'envio-interrompido', http: 200 }, 'Não executada', 'alerta', 'Nada foi enviado'],
    [{ operacao: 'RESPONDER', situacao: 'BLOQUEADA', motivo: 'origem-indisponivel', http: null }, 'Não executada', 'alerta', 'Nada foi enviado'],
    [{ operacao: 'CONFERIR', situacao: 'CONFIRMADA', motivo: 'resposta-encontrada', http: 200 }, 'Confirmada', 'ok', 'A leitura mostra o texto enviado.'],
    [{ operacao: 'CONFERIR', situacao: 'INCERTA', motivo: 'sem-resposta', http: 200 }, 'Sem confirmação', 'alerta', 'continua sem confirmação'],
    [{ operacao: 'LIMITE', situacao: 'CONFIRMADA', motivo: 'limite-conferido', http: 400 }, 'Confirmada', 'ok', 'recusou 100'],
    [{ operacao: 'AUSENTE', situacao: 'INCERTA', motivo: 'ausente-divergente', http: 403 }, 'Sem confirmação', 'alerta', 'não respondeu como previsto'],
  ] as const)('traduz o desfecho %o', (linha, selo, tom, trecho) => {
    const resumo = resumoDaOperacao(linha);
    expect(resumo).toMatchObject({ selo, tom });
    expect(resumo.mensagem).toContain(trecho);
    if (linha.motivo === 'recusa-sem-leitura') {
      expect(resumo.mensagem).toContain('Confira por leitura se a loja já respondeu.');
      expect(resumo.mensagem).not.toContain('não chegou');
    }
    // Um resultado incerto ou uma leitura nunca é descrito como se nada tivesse saído. Só uma recusa sem efeito pede texto novo.
    if (linha.situacao === 'INCERTA' || !['RESPONDER', 'CONFLITO'].includes(linha.operacao)) expect(resumo.mensagem).not.toContain('Nada foi enviado');
    if (linha.situacao !== 'RECUSADA') expect(resumo.mensagem).not.toMatch(/texto novo/);
  });
});

describe('Resposta oficial na loja TEST · pedido', () => {
  const formulario = (...pares: [string, string][]) => { const dados = new FormData(); for (const [k, v] of pares) dados.append(k, v); return dados; };
  const pedir = (dados: FormData) => solicitarOperacao('rede-local', alvo, 'RESPONDER', 2, 'op-0', dados);

  it('a autorização avulsa vale apenas para o teste lido e confirmado na tela', async () => {
    api.solicitar.mockResolvedValue({ ok: true, mensagem: 'Registrado.' });
    for (const tipo of ['RESPONDER', 'CONFLITO', 'CONFERIR', 'LIMITE'] as const) {
      const dados = formulario(['confirmado', 'LEITURA_AVULSA/' + (tipo === 'LIMITE' ? 'AUSENTE' : tipo)]);
      expect(await solicitarOperacao('rede-local', alvo, tipo, 0, null, dados)).toMatchObject({ ok: false });
    }
    expect(api.solicitar).not.toHaveBeenCalled();
    for (const tipo of ['AUSENTE', 'LIMITE'] as const) {
      await solicitarOperacao('rede-local', alvo, tipo, 0, null, formulario(['confirmado', 'LEITURA_AVULSA/' + tipo]));
      expect(api.solicitar).toHaveBeenLastCalledWith(ctx, alvo, { operacao: tipo, revisao: 0, anterior: null, leituraAvulsa: true });
    }
  });

  it('repassa a operação confirmada, com a versão e o último recibo vistos na tela', async () => {
    api.solicitar.mockResolvedValue({ ok: true, mensagem: 'Operação registrada.' });
    expect(await pedir(formulario(['confirmado', 'RESPONDER']))).toEqual({ ok: true, mensagem: 'Operação registrada.' });
    expect(api.solicitar).toHaveBeenCalledExactlyOnceWith(ctx, alvo, { operacao: 'RESPONDER', revisao: 2, anterior: 'op-0' });
    expect(api.revalidar).toHaveBeenCalledExactlyOnceWith('/rodolfo/erp/rede-local/crm-clube/voz-do-cliente');
  });

  it('recusa confirmação ausente, trocada, repetida ou com campo extra', async () => {
    for (const dados of [formulario(), formulario(['confirmado', 'CONFLITO']), formulario(['confirmado', 'RESPONDER'], ['confirmado', 'RESPONDER']),
      formulario(['confirmado', 'RESPONDER'], ['texto', 'outro'])]) expect(await pedir(dados)).toMatchObject({ ok: false });
    expect(api.solicitar).not.toHaveBeenCalled();
  });

  it('uma falha ao registrar pede conferência, sem sugerir repetir', async () => {
    api.solicitar.mockRejectedValue(new Error('banco indisponível'));
    expect(await pedir(formulario(['confirmado', 'RESPONDER']))).toEqual({ ok: false,
      mensagem: 'Solicitação sem confirmação. Atualize a página e confira o último recibo antes de continuar.' });
  });
});
