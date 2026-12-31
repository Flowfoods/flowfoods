import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { AppDeIntegracao } from '@/lib/integracoes/core/apps';
import { versaoDosFatos } from '@/lib/integracoes/core/caso-review-test';
import { destinoReviewTeste } from '@/lib/integracoes/core/operacao-review-test';
import { armazemEmMemoria } from '@/lib/integracoes/ifood/auth';
import { conferirDetalheReview, itemDoReciboReviewTest } from '@/lib/integracoes/ifood/review-leitura';
import { executarOperacaoReview, type AlvoOperacaoReview } from '@/lib/integracoes/ifood/review-operacao-test';
import {
  avaliacaoAceitaOperacao, chamadaDaRespostaReview, chamadasDoLimiteReview, desfechoDaRespostaReview, lerRespostaDaLojaReview,
  type LeituraDaResposta, type TipoOperacaoReview,
} from '@/lib/integracoes/ifood/review-resposta';
import { tamanhoDaRespostaReview } from '@/lib/integracoes/ifood/review-texto';
import { FalhaDeRede, type Transporte } from '@/lib/integracoes/ifood/transporte';

const merchantId = '90000000-0000-4000-8000-000000000001', avaliacaoId = '90000000-0000-4000-8000-000000000002';
const texto = '  Obrigado pelo retorno.\nVamos rever a embalagem.  ';
const oauth = '/authentication/v1.0/oauth/token', merchants = '/merchant/v1.0/merchants';
const lista = `/review/v2.0/merchants/${merchantId}/reviews`, detalhe = `${lista}/${avaliacaoId}`, envio = `${detalhe}/answers`;
const inexistente = `${lista}/00000000-0000-0000-0000-000000000000`;
const app: AppDeIntegracao = {
  id: 'app-local', provedor: 'IFOOD', ambiente: 'TEST', categoria: 'TEST', modulos: ['MERCHANT', 'REVIEW'],
  nome: 'App sintético', clientId: 'fixture', nomeDoSegredo: 'IFOOD_TEST_CLIENT_SECRET',
  estadoHomologacao: 'NAO_SE_APLICA', criadoEm: new Date(0), atualizadoEm: new Date(0),
};
type Resposta = { from: string | null; text: string };
const daLoja = (text = texto): Resposta => ({ from: 'MERCHANT', text });

function massa(operacao: TipoOperacaoReview = 'RESPONDER', status = operacao === 'CONFLITO' ? 'PUBLISHED' : 'NOT_REPLIED') {
  const avaliacao = { id: avaliacaoId, merchant: { id: merchantId }, createdAt: '2026-12-01T18:00:00Z', score: 2, status,
    visibility: 'PUBLIC', version: 'V2', comment: 'DADO_PRIVADO', customerName: 'DADO_PRIVADO', replies: [] as Resposta[] };
  const lida = conferirDetalheReview({ merchantId, reviewId: avaliacaoId }, avaliacao);
  if (lida.estado !== 'conferido') throw new Error('fixture');
  const alvo: AlvoOperacaoReview = { operacao, appId: app.id, merchantId, avaliacaoId, de: '2026-12-01T03:00:00Z', ate: '2026-12-02T02:59:59Z',
    texto, fatosVersao: versaoDosFatos(itemDoReciboReviewTest(lida.avaliacao)) };
  const json = (corpo: unknown, http = 200, cabecalhos: Record<string, string> = {}) => ({ status: http, corpo: JSON.stringify(corpo), cabecalhos });
  // `aoEnviar` decide o HTTP do POST e o que a leitura seguinte mostra. As demais rotas podem ser trocadas por teste.
  const rotas = { aoEnviar: (): ReturnType<typeof json> => { avaliacao.replies = [daLoja()]; return json({ text: 'DADO_PRIVADO' }, 201, { 'x-request-id': 'req-1' }); },
    aoLer: () => json(avaliacao), inexistente: () => json({ error: 'Review not found', status: 404 }, 404),
    acimaDoLimite: () => json({ error: 'pageSize must be <= 50', status: 400 }, 400) };
  const transporte = vi.fn<Transporte>(async p => {
    const { pathname, searchParams } = new URL(p.url);
    if (pathname === oauth) return json({ accessToken: 'token-local', expiresIn: 3600 });
    if (pathname === merchants) return json([{ id: merchantId }]);
    if (pathname === detalhe) return rotas.aoLer();
    if (pathname === inexistente) return rotas.inexistente();
    if (pathname === envio && p.metodo === 'POST') return rotas.aoEnviar();
    if (pathname === lista && searchParams.get('pageSize') === '100') return rotas.acimaDoLimite();
    if (pathname === lista) return json({ page: 1, size: 50, total: 1, pageCount: 1, reviews: [{ ...avaliacao, merchantId }] });
    throw new Error('Rota inesperada: ' + pathname);
  });
  const d = { transporte, armazem: armazemEmMemoria(), buscarApp: vi.fn(async () => app), aguardar: vi.fn(async () => undefined),
    confirmar: vi.fn(async () => true), antesDeEnviar: vi.fn(async () => true),
    env: { SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true', IFOOD_TEST_CLIENT_SECRET: 'fixture-local', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64) } };
  const feitas = () => transporte.mock.calls.map(([p]) => `${p.metodo} ${new URL(p.url).pathname}`);
  return { avaliacao, alvo, rotas, json, d, feitas, executar: () => executarOperacaoReview(alvo, d), posts: () => feitas().filter(c => c === 'POST ' + envio) };
}

describe('Regras da resposta oficial de Avaliações', () => {
  it.each([
    ['', 0, false], ['123456789', 9, false], ['  123456789  ', 9, false], ['1234567890', 10, true], ['👍'.repeat(9), 9, false],
    ['a'.repeat(300), 300, true], ['a'.repeat(301), 301, false], ['👍'.repeat(150), 300, true], ['👍'.repeat(151), 302, false],
  ])('confere o tamanho antes de qualquer envio, caso %#', (valor, caracteres, valida) => {
    expect(tamanhoDaRespostaReview(valor)).toEqual({ caracteres, valida });
    const criar = () => chamadaDaRespostaReview({ merchantId, reviewId: avaliacaoId, texto: valor });
    if (valida) expect(criar()).toEqual({ metodo: 'POST', familia: 'review', caminho: envio, corpo: { text: valor } });
    else expect(criar).toThrow('tamanho aceito');
  });

  it('só responde avaliação elegível e só testa conflito em avaliação publicada sem resposta', () => {
    const aceita = (operacao: TipoOperacaoReview, status: 'NOT_REPLIED' | 'REPLIED' | 'PUBLISHED' | null, nota: number | null, temRespostaDaLoja: boolean | null = false) =>
      avaliacaoAceitaOperacao(operacao, { status, nota, temRespostaDaLoja });
    expect([1, 2, 3, 4].every(nota => aceita('RESPONDER', 'NOT_REPLIED', nota))).toBe(true);
    for (const [status, nota, resposta] of [['NOT_REPLIED', 5, false], ['NOT_REPLIED', null, false], ['NOT_REPLIED', 2, true], ['NOT_REPLIED', 2, null],
      ['REPLIED', 2, false], ['PUBLISHED', 2, false], [null, 2, false]] as const) expect(aceita('RESPONDER', status, nota, resposta)).toBe(false);
    expect(aceita('CONFLITO', 'PUBLISHED', 5)).toBe(true);
    // Repetir o POST numa avaliação já respondida editaria a resposta por até dez minutos.
    for (const [status, resposta] of [['REPLIED', true], ['REPLIED', false], ['NOT_REPLIED', false], ['PUBLISHED', true], ['PUBLISHED', null]] as const) {
      expect(aceita('CONFLITO', status, 2, resposta)).toBe(false);
    }
    for (const operacao of ['CONFERIR', 'AUSENTE', 'LIMITE'] as const) expect(aceita(operacao, 'NOT_REPLIED', 2)).toBe(false);
  });

  it('muda somente o tamanho da página ao provar o limite de 50', () => {
    const { acima, aceita } = chamadasDoLimiteReview({ merchantId, de: '2026-12-01T03:00:00Z', ate: '2026-12-02T02:59:59Z' });
    expect(aceita).toMatchObject({ metodo: 'GET', caminho: lista, consulta: { page: '1', pageSize: '50', addCount: 'true' } });
    expect(acima).toEqual({ ...aceita, consulta: { ...aceita.consulta, pageSize: '100' } });
  });

  it('reconhece somente a resposta da loja com o texto enviado', () => {
    const { avaliacao } = massa();
    const ler = (replies: Resposta[], outros: object = {}) =>
      lerRespostaDaLojaReview({ merchantId, reviewId: avaliacaoId }, texto, { ...avaliacao, replies, ...outros });
    expect(ler([daLoja('Obrigado pelo retorno. Vamos rever a embalagem.')])).toBe('encontrada');
    expect(ler([{ from: 'CUSTOMER', text: texto }])).toBe('sem-resposta');
    expect(ler([])).toBe('sem-resposta');
    expect(ler([daLoja('Outro texto da loja')])).toBe('outra-resposta');
    expect(ler([{ from: null, text: texto }])).toBe('leitura-indisponivel');
    expect(ler([daLoja()], { merchant: { id: avaliacaoId } })).toBe('leitura-indisponivel');
    expect(ler([daLoja()], { merchant: null })).toBe('leitura-indisponivel');
  });

  it.each<[TipoOperacaoReview, number | null, LeituraDaResposta, string, string]>([
    ['RESPONDER', 201, 'encontrada', 'CONFIRMADA', 'resposta-confirmada'],
    ['RESPONDER', 201, 'sem-resposta', 'INCERTA', 'aceita-sem-leitura'],
    ['RESPONDER', 201, 'outra-resposta', 'INCERTA', 'outra-resposta'],
    ['RESPONDER', null, 'encontrada', 'CONFIRMADA', 'resposta-encontrada'],
    ['RESPONDER', null, 'sem-resposta', 'INCERTA', 'sem-confirmacao'],
    ['RESPONDER', 503, 'sem-resposta', 'INCERTA', 'sem-confirmacao'],
    ['RESPONDER', 503, 'outra-resposta', 'INCERTA', 'outra-resposta'],
    ['RESPONDER', 400, 'sem-resposta', 'RECUSADA', 'recusa-conferida'],
    ['RESPONDER', 400, 'leitura-indisponivel', 'INCERTA', 'recusa-sem-leitura'],
    ['RESPONDER', 422, 'leitura-indisponivel', 'INCERTA', 'recusa-sem-leitura'],
    ['RESPONDER', 422, 'encontrada', 'INCERTA', 'recusa-com-resposta'],
    ['RESPONDER', 400, 'outra-resposta', 'INCERTA', 'recusa-com-resposta'],
    ['RESPONDER', 409, 'sem-resposta', 'INCERTA', 'conflito'],
    ['RESPONDER', 409, 'encontrada', 'INCERTA', 'recusa-com-resposta'],
    ['RESPONDER', 403, 'leitura-indisponivel', 'RECUSADA', 'acesso-recusado'],
    ['RESPONDER', 429, 'leitura-indisponivel', 'RECUSADA', 'limite-de-chamadas'],
    ['CONFLITO', 409, 'sem-resposta', 'RECUSADA', 'conflito'],
    ['CONFLITO', 422, 'sem-resposta', 'RECUSADA', 'recusa-conferida'],
    ['CONFLITO', 409, 'leitura-indisponivel', 'INCERTA', 'conflito'],
    ['CONFLITO', 422, 'leitura-indisponivel', 'INCERTA', 'recusa-sem-leitura'],
    ['CONFLITO', 409, 'outra-resposta', 'INCERTA', 'recusa-com-resposta'],
    ['CONFLITO', 201, 'encontrada', 'CONFIRMADA', 'resposta-confirmada'],
  ])('%s com HTTP %s e leitura %s fica %s (%s)', (operacao, http, leitura, situacao, motivo) => {
    expect(desfechoDaRespostaReview(operacao, http, leitura)).toEqual({ situacao, motivo });
  });

  it('só libera a pessoa, a loja e o aplicativo do resumo configurado', () => {
    const origem = { lojaId: 'loja', appId: 'app', merchantId };
    const resumo = 'sha256:8e79d6c4';
    for (const valor of [undefined, '', resumo, JSON.stringify(['rede', 'loja', 'app', merchantId, 'pessoa'])]) {
      expect(destinoReviewTeste({ IFOOD_REVIEW_TEST_ALVO: valor }, 'rede', origem, 'pessoa')).toBe(false);
    }
    const compose = readFileSync('docker-compose.yml', 'utf8').replace(/#[^\n]*/g, '');
    const blocos = compose.split(/^  (?=[\w-]+:\s*$)/m).filter(b => b.includes('IFOOD_REVIEW_TEST_ALVO: ${IFOOD_REVIEW_TEST_ALVO:-}'));
    expect(blocos.map(b => b.split(':')[0])).toEqual(['web', 'worker']);
  });
});

describe('Execução das operações de Avaliações TEST com o iFood simulado', () => {
  it('confere a loja e a avaliação, envia o texto aprovado uma vez e relê o detalhe', async () => {
    const { d, executar, feitas } = massa();
    const r = await executar();
    expect(r).toMatchObject({ situacao: 'CONFIRMADA', motivo: 'resposta-confirmada', http: 201, retomarEm: null });
    expect(feitas()).toEqual(['POST ' + oauth, 'GET ' + merchants, 'GET ' + detalhe, 'POST ' + envio, 'GET ' + detalhe]);
    expect(JSON.parse(d.transporte.mock.calls[3][0].corpo!)).toEqual({ text: texto });
    expect(d.antesDeEnviar).toHaveBeenCalledTimes(1);
    expect(d.antesDeEnviar.mock.invocationCallOrder[0]).toBeLessThan(d.transporte.mock.invocationCallOrder[3]);
    expect(r.chamadas.map(c => [c.etapa, c.metodo, c.http])).toEqual([
      ['LOJA', 'GET', 200], ['DETALHE', 'GET', 200], ['RESPOSTA', 'POST', 201], ['RELEITURA', 'GET', 200]]);
    expect(r.chamadas[2].requestId).toBe('req-1');
    expect(JSON.stringify(r)).not.toMatch(/DADO_PRIVADO|embalagem|token-local|fixture-local/);
  });

  it('espera a resposta aparecer na leitura sem repetir o envio', async () => {
    const { avaliacao, rotas, json, executar, posts, d } = massa();
    let leituras = 0;
    rotas.aoEnviar = () => json({}, 201);
    rotas.aoLer = () => { if (++leituras === 4) avaliacao.replies = [daLoja()]; return json(avaliacao); };
    expect(await executar()).toMatchObject({ situacao: 'CONFIRMADA', motivo: 'resposta-confirmada' });
    expect([posts().length, d.aguardar.mock.calls.length]).toEqual([1, 2]);
  });

  it.each([
    ['queda sem efeito', false, 'INCERTA', 'sem-confirmacao'], ['queda depois de publicar', true, 'CONFIRMADA', 'resposta-encontrada'],
  ] as const)('após %s, decide pela leitura e nunca reenvia', async (_caso, publicou, situacao, motivo) => {
    const { avaliacao, rotas, executar, posts } = massa();
    rotas.aoEnviar = () => { if (publicou) avaliacao.replies = [daLoja()]; throw new FalhaDeRede('tempo-esgotado'); };
    expect(await executar()).toMatchObject({ situacao, motivo, http: null });
    expect(posts()).toHaveLength(1);
  });

  it.each([
    [400, 'RECUSADA', 'recusa-conferida', 1], [422, 'RECUSADA', 'recusa-conferida', 1], [409, 'INCERTA', 'conflito', 1],
    [500, 'INCERTA', 'sem-confirmacao', 3], [401, 'RECUSADA', 'acesso-recusado', 0], [403, 'RECUSADA', 'acesso-recusado', 0], [429, 'RECUSADA', 'limite-de-chamadas', 0],
  ] as const)('HTTP %s no envio fica %s, sem novo POST nem nova credencial', async (http, situacao, motivo, releituras) => {
    const { rotas, json, executar, feitas } = massa();
    rotas.aoEnviar = () => json({ error: 'DADO_PRIVADO' }, http, http === 429 ? { 'retry-after': '65' } : {});
    const r = await executar();
    expect(r).toMatchObject({ situacao, motivo, http });
    expect(feitas().slice(3)).toEqual(['POST ' + envio, ...Array(releituras).fill('GET ' + detalhe)]);
    expect(r.retomarEm === null).toBe(http !== 429);
    expect(JSON.stringify(r)).not.toContain('DADO_PRIVADO');
  });

  it.each([
    ['nota', { score: 1 }, 'avaliacao-mudou'], ['estado', { status: 'PUBLISHED' }, 'avaliacao-mudou'],
    ['resposta', { replies: [daLoja('Outra')] }, 'avaliacao-mudou'], ['loja', { merchant: { id: avaliacaoId } }, 'leitura-indisponivel'],
  ])('não envia quando a leitura mostra outra %s', async (_campo, mudanca, motivo) => {
    const { avaliacao, executar, posts, d } = massa();
    Object.assign(avaliacao, mudanca);
    expect(await executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo });
    expect(posts()).toEqual([]);
    expect(d.antesDeEnviar).not.toHaveBeenCalled();
  });

  it('não envia sem autorização vigente, com a integração desligada ou se a gravação anterior ao envio falhar', async () => {
    const semVaga = massa();
    semVaga.d.antesDeEnviar.mockResolvedValue(false);
    expect(await semVaga.executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'origem-indisponivel' });
    const falha = massa();
    falha.d.antesDeEnviar.mockRejectedValue(new Error('banco indisponível'));
    expect(await falha.executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'envio-interrompido' });
    const revogada = massa();
    revogada.d.confirmar.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false);
    expect(await revogada.executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'origem-indisponivel' });
    const desligada = massa();
    desligada.d.env = { ...desligada.d.env, INTEGRACAO_IFOOD_ATIVA: 'false' };
    expect(await desligada.executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'servico-parado', chamadas: [] });
    for (const m of [semVaga, falha, revogada, desligada]) expect(m.posts()).toEqual([]);
    expect(desligada.feitas()).toEqual([]);
  });

  it('ao encerrar o serviço, não começa um envio e fecha o recibo do que já saiu', async () => {
    const antes = massa(), depois = massa(), parada = [new AbortController(), new AbortController()];
    antes.rotas.aoLer = () => { parada[0].abort(); return antes.json(antes.avaliacao); };
    expect(await executarOperacaoReview(antes.alvo, { ...antes.d, signal: parada[0].signal })).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'servico-parado' });
    expect(antes.posts()).toEqual([]);
    const enviar = depois.rotas.aoEnviar;
    depois.rotas.aoEnviar = () => { parada[1].abort(); return enviar(); };
    const r = await executarOperacaoReview(depois.alvo, { ...depois.d, signal: parada[1].signal });
    expect(r).toMatchObject({ situacao: 'INCERTA', motivo: 'aceita-sem-leitura', http: 201 });
    expect(r.chamadas.map(c => c.etapa)).toEqual(['LOJA', 'DETALHE', 'RESPOSTA']);
    expect(depois.d.aguardar).not.toHaveBeenCalled();
  });

  it.each(['RESPONDER', 'CONFERIR'] as const)('sem a confirmação da loja, %s para antes da avaliação e registra o HTTP', async operacao => {
    const { d, json, executar, feitas } = massa(operacao);
    const normal = d.transporte.getMockImplementation()!;
    d.transporte.mockImplementation(async p => new URL(p.url).pathname === merchants ? json({}, 503) : normal(p));
    expect(await executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'consulta-merchant', http: 503, chamadas: [{ etapa: 'LOJA', http: 503 }] });
    expect(feitas()).toEqual(['POST ' + oauth, 'GET ' + merchants]);
  });

  it.each([400, 422])('o HTTP %i de envio normal não basta se a releitura falhar ou mudar os fatos', async http => {
    for (const mudou of [true, false]) {
      const { rotas, avaliacao, json, executar, posts } = massa();
      rotas.aoEnviar = () => {
        rotas.aoLer = () => mudou ? json({ ...avaliacao, status: 'PUBLISHED' }) : json({}, 503);
        return json({ error: 'DADO_PRIVADO' }, http);
      };
      const resultado = await executar();
      expect(resultado).toMatchObject({ situacao: 'INCERTA', http, motivo: mudou ? 'avaliacao-mudou' : 'recusa-sem-leitura' });
      expect(JSON.stringify(resultado)).not.toContain('DADO_PRIVADO');
      expect(posts()).toHaveLength(1);
    }
  });

  it.each([400, 409, 422])('confere a recusa %i numa avaliação publicada e só admite conflito no 409', async http => {
    const { rotas, json, executar, posts } = massa('CONFLITO');
    rotas.aoEnviar = () => json({}, http);
    expect(await executar()).toMatchObject({ situacao: 'RECUSADA', http, motivo: http === 409 ? 'conflito' : 'recusa-conferida',
      chamadas: [{}, {}, { etapa: 'RESPOSTA', http }, { etapa: 'RELEITURA', http: 200 }] });
    expect(posts()).toHaveLength(1);
  });

  it.each([{ status: 'INVALID' }, { score: 1 }, { visibility: 'PRIVATE' }, { version: 'V1' }])(
    'não comprova o 409 quando a releitura diverge da aprovação, caso %#', async alteracao => {
      const { rotas, avaliacao, json, executar, posts } = massa('CONFLITO');
      rotas.aoEnviar = () => { Object.assign(avaliacao, alteracao); return json({}, 409); };
      expect(await executar()).toMatchObject({ situacao: 'INCERTA', http: 409, motivo: 'avaliacao-mudou' });
      expect(posts()).toHaveLength(1);
    });

  it.each([0, 1, 77])('só comprova o limite com a primeira página de volta, numeração %i', async page => {
    const { d, json, executar } = massa('LIMITE');
    const normal = d.transporte.getMockImplementation()!;
    d.transporte.mockImplementation(p => new URL(p.url).searchParams.get('pageSize') === '50'
      ? Promise.resolve(json({ page, size: 50, total: 0, pageCount: 0, reviews: [] })) : normal(p));
    expect(await executar()).toMatchObject({ situacao: page === 77 ? 'INCERTA' : 'CONFIRMADA', http: 400 });
  });

  it('não testa conflito em avaliação que ainda aceita resposta', async () => {
    const { executar, posts } = massa('CONFLITO', 'NOT_REPLIED');
    expect(await executar()).toMatchObject({ situacao: 'BLOQUEADA', motivo: 'avaliacao-indisponivel' });
    expect(posts()).toEqual([]);
  });

  it('confere por leitura sem enviar', async () => {
    const { avaliacao, executar, feitas } = massa('CONFERIR');
    expect(await executar()).toMatchObject({ situacao: 'INCERTA', motivo: 'sem-resposta' });
    avaliacao.replies = [daLoja()];
    avaliacao.status = 'REPLIED';
    expect(await executar()).toMatchObject({ situacao: 'CONFIRMADA', motivo: 'resposta-encontrada' });
    expect(feitas().filter(c => c.startsWith('POST'))).toEqual(['POST ' + oauth]);
  });

  it('prova o identificador inexistente e volta à avaliação válida', async () => {
    const { rotas, json, executar } = massa('AUSENTE');
    const r = await executar();
    expect(r).toMatchObject({ situacao: 'CONFIRMADA', motivo: 'ausente-conferida', http: 404 });
    expect(r.chamadas.map(c => [c.etapa, c.http])).toEqual([['LOJA', 200], ['DETALHE', 200], ['INEXISTENTE', 404], ['RELEITURA', 200]]);
    rotas.inexistente = () => json({}, 403);
    expect(await executar()).toMatchObject({ situacao: 'INCERTA', motivo: 'ausente-divergente', http: 403 });
    const semDetalhe = massa('AUSENTE');
    semDetalhe.rotas.aoLer = () => json({}, 404);
    expect(await semDetalhe.executar()).toMatchObject({ situacao: 'INCERTA', motivo: 'leitura-indisponivel', chamadas: [{ etapa: 'LOJA' }, { etapa: 'DETALHE', http: 404 }] });
  });

  it('prova a página acima do limite e volta para 50', async () => {
    const { rotas, json, executar, feitas } = massa('LIMITE');
    const r = await executar();
    expect(r).toMatchObject({ situacao: 'CONFIRMADA', motivo: 'limite-conferido', http: 400 });
    expect(r.chamadas.map(c => [c.etapa, c.http])).toEqual([['LOJA', 200], ['ACIMA_DO_LIMITE', 400], ['NO_LIMITE', 200]]);
    expect(feitas().filter(c => c.startsWith('POST'))).toEqual(['POST ' + oauth]);
    rotas.acimaDoLimite = () => json({}, 429, { 'retry-after': '65' });
    const limitada = await executar();
    expect(limitada).toMatchObject({ situacao: 'INCERTA', motivo: 'limite-divergente', http: 429 });
    expect(limitada.retomarEm).toBeInstanceOf(Date);
    expect(limitada.chamadas.at(-1)).toMatchObject({ etapa: 'ACIMA_DO_LIMITE', http: 429 });
  });
});
