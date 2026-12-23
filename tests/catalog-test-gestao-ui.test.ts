import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { lerGestaoCatalogTeste, solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { GestaoCatalogo } from '@/app/rodolfo/(painel)/erp/[slug]/fichas/ofertas-ifood/gestao';
import { solicitarEtapaCatalogo } from '@/app/rodolfo/(painel)/erp/[slug]/fichas/ofertas-ifood/acoes-gestao';
import { JPG_LIMPO, PNG_LIMPO, WEBP_LIMPO } from './erp-fotos-teste';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: vi.fn(), exigirPermissao: vi.fn() }));
vi.mock('@/lib/integracoes/core/gestao-catalog-test', () => ({
  lerGestaoCatalogTeste: vi.fn(), solicitarGestaoCatalogTeste: vi.fn(),
}));

const ctx = {
  parceiro: { slug: 'cozinha-teste' }, sessao: { userId: 'admin-sintetico' },
} as unknown as ContextoDoParceiro;
const ofertaId = 'oferta-sintetica';
type Painel = NonNullable<Awaited<ReturnType<typeof lerGestaoCatalogTeste>>>;
function painel(confirmadas: number): Painel {
  return {
    loja: 'Cozinha de teste', merchantFinal: '9999', categoria: confirmadas ? 'FlowFoods TEST exemplo' : null,
    simples: confirmadas >= 2 ? 'Simples' : null, precoSimples: confirmadas >= 2 ? 1280 : null,
    composto: confirmadas >= 3 ? 'Composto' : null, precoComposto: confirmadas >= 3 ? 2345 : null,
    precoQueijo: confirmadas >= 3 ? 350 : null,
    historico: Array.from({ length: confirmadas }, (_, i) => ({
      etapa: i + 1, estado: 'CONFIRMADO', solicitadoEm: new Date('2026-01-01T12:00:00Z'),
      concluidoEm: new Date('2026-01-01T12:00:01Z'), mensagem: 'Etapa conferida.', http: [201, 200], duracaoMs: 950,
    })),
  };
}

function falhaInicial(): Painel['historico'][number] {
  return {
    ...painel(1).historico[0], estado: 'FALHA', mensagem: 'Nenhuma alteração enviada.',
    solicitadoEm: new Date('2026-01-01T11:50:00Z'), concluidoEm: new Date('2026-01-01T11:50:10Z'),
    http: [200, 200, 200, 200], duracaoMs: null,
  };
}

async function tela(dados: Painel | null) {
  vi.mocked(lerGestaoCatalogTeste).mockResolvedValueOnce(dados);
  return renderToStaticMarkup(await GestaoCatalogo({ ctx, ofertaId }));
}

function formulario() {
  const dados = new FormData();
  dados.set('confirmado', 'sim');
  dados.set('preco', '15,25');
  dados.set('nome', ' Item sintético ');
  dados.set('descricao', ' Descrição de teste ');
  return dados;
}
const enviar = (etapa: number, dados = formulario()) => solicitarEtapaCatalogo(ctx.parceiro.slug, ofertaId, etapa, dados);
const arquivo = (bytes: Uint8Array, type: string) => new File([new Uint8Array(bytes)], 'foto-teste', { type });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(exigirParceiro).mockResolvedValue(ctx);
  vi.mocked(solicitarGestaoCatalogTeste).mockResolvedValue({ ok: true, mensagem: 'Registrada.' });
});

describe('painel do catálogo iFood TEST', () => {
  it('não expõe a gestão quando o alvo não está habilitado', async () => {
    expect(await tela(null)).toBe('');
    expect(lerGestaoCatalogTeste).toHaveBeenCalledWith(ctx, ofertaId);
  });

  it.each([
    [1, 'Criar categoria exclusiva de teste'], [2, 'Adicionar item simples'], [3, 'Molho da casa por R$ 1,50'],
    [4, 'Composto, hoje em R$ 23,45'], [5, 'Queijo em Composto, hoje em R$ 3,50'],
    [6, 'Queijo ficará indisponível em Composto'], [7, 'Simples ficará indisponível'],
    [8, 'Composto ficará indisponível'],
  ] as const)('mostra somente a etapa %i com o alvo e a confirmação obrigatória', async (etapa, aviso) => {
    const html = (await tela(painel(etapa - 1))).replaceAll('\u00a0', ' ');
    expect(html).toContain('Cozinha de teste · Loja iFood final 9999');
    expect(html).toContain('Etapa ' + etapa + ' · ');
    expect(html.replace(/<[^>]+>/g, '')).toContain(aviso);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    const confirmacao = html.match(/<input[^>]*name="confirmado"[^>]*>/)?.[0];
    expect(confirmacao).toContain('type="checkbox"');
    expect(confirmacao).toContain('required');
    expect(confirmacao).not.toContain('checked');
    expect(html.match(/<button[^>]*type="submit"[^>]*>/)?.[0]).toContain('disabled');
    expect(html.includes('name="preco"')).toBe(etapa >= 2 && etapa <= 5);
    expect(html.includes('name="foto"')).toBe(etapa === 2 || etapa === 3);
    expect(html.includes('name="fotoExemplo"')).toBe(etapa === 3);
    expect(html.includes('Usar foto de exemplo do sanduíche')).toBe(etapa === 3);
    expect(html.includes('/catalogo-test/sanduiche.jpg')).toBe(etapa === 3);
    expect(html).toContain('Atualizar andamento');
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it('mostra a prévia do sanduíche sem selecionar o exemplo nem bloquear a foto manual', async () => {
    const html = await tela(painel(2));
    const exemplo = html.match(/<input[^>]*name="fotoExemplo"[^>]*>/g);
    expect(exemplo).toHaveLength(1);
    expect(exemplo?.[0]).toContain('type="checkbox"');
    expect(exemplo?.[0]).toContain('value="sanduiche"');
    expect(exemplo?.[0]).not.toMatch(/\s(?:checked|required|disabled)=/);
    expect(html).toMatch(/<img[^>]*\ssrc="\/catalogo-test\/sanduiche\.jpg"/);
    const manual = html.match(/<input[^>]*name="foto"[^>]*>/)?.[0];
    expect(manual).toContain('type="file"');
    expect(manual).not.toMatch(/\s(?:required|disabled)=/);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each(['PENDENTE', 'EM_EXECUCAO', 'INCERTO', 'FALHA'])('não permite avançar ou reenviar em %s', async estado => {
    const dados = painel(2);
    dados.historico[1].estado = estado;
    const html = await tela(dados);
    expect(html).not.toContain('<form');
    expect(html).toContain('HTTP 201, 200');
    expect(html).toContain('950 ms');
    expect(html).toContain('09:00:00');
    expect(html).toContain('Atualizar andamento');
  });

  it('exige nova confirmação e conferência do Portal quando o servidor permite retomar a criação', async () => {
    const dados = { ...painel(1), historico: [falhaInicial()] };
    expect(await tela(dados)).not.toContain('<form');
    const html = await tela({ ...dados, retomada: true });
    expect(html).toContain('0 de 8');
    expect(html).toContain('Etapa 1 · Criar categoria exclusiva de teste');
    expect(html).toContain('FlowFoods TEST exemplo');
    expect(html).toContain('Conferi o recibo e a ausência da categoria no Portal do Parceiro');
    expect(html).toContain('Retomar criação da categoria');
    expect(html).toContain('HTTP 200, 200, 200, 200');
    const caixa = html.match(/<input[^>]*name="confirmado"[^>]*>/)?.[0];
    expect(caixa).toContain('value="retomar-categoria"');
    expect(caixa).toContain('required');
    expect(caixa).not.toContain('checked');
    expect(html.match(/<button[^>]*type="submit"[^>]*>/)?.[0]).toContain('disabled');
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it('bloqueia retomada incompatível com a categoria ou o histórico', async () => {
    const dados = { ...painel(1), historico: [falhaInicial()], retomada: true };
    for (const alteracao of [
      { categoria: null }, { historico: [] }, { historico: [{ ...falhaInicial(), etapa: 2 }] },
      { historico: [{ ...falhaInicial(), estado: 'INCERTO' }] }, { historico: [falhaInicial(), falhaInicial()] },
    ]) {
      expect(await tela({ ...dados, ...alteracao })).not.toContain('<form');
    }
  });

  it.each(['PENDENTE', 'EM_EXECUCAO', 'INCERTO', 'FALHA'])('mantém as duas tentativas sem reenvio em %s', async estado => {
    const dados = painel(1);
    dados.historico[0].estado = estado;
    dados.historico.unshift(falhaInicial());
    const html = await tela(dados);
    expect(html).toContain('0 de 8');
    expect(html).toContain('1ª tentativa');
    expect(html).toContain('2ª tentativa');
    expect(html).not.toContain('<form');
  });

  it.each([1, 3, 8])('preserva o recibo anterior e conta %i etapas após a retomada', async n => {
    const dados = painel(n);
    dados.historico.unshift(falhaInicial());
    const html = await tela(dados);
    expect(html).toContain('Nenhuma alteração enviada.');
    expect(html).toContain('08:50:10');
    expect(html).toContain('09:00:01');
    expect(html).toContain(n + ' de 8');
    expect(html).not.toContain('retomar-categoria');
    if (n < 8) expect(html).toContain('Etapa ' + (n + 1) + ' · ');
    else expect(html).toContain('Todas as etapas do catálogo TEST foram confirmadas.');
  });

  it('impede envio com lacuna no histórico ou sequência concluída', async () => {
    const dados = painel(2);
    dados.historico.shift();
    expect(await tela(dados)).not.toContain('<form');
    const final = await tela(painel(8));
    expect(final).not.toContain('<form');
    expect(final).toContain('Todas as etapas do catálogo TEST foram confirmadas.');
  });
});

describe('ação de gestão do catálogo iFood TEST', () => {
  it.each(['fichas.ver', 'fichas.editar', 'precos.editar', 'integracao.ver'])('bloqueia sem %s', async negada => {
    vi.mocked(exigirPermissao).mockImplementation((contexto, permissao) => {
      expect(contexto).toBe(ctx);
      if (permissao === negada) throw new Error('Sem permissão');
    });
    await expect(enviar(1)).rejects.toThrow('Sem permissão');
    expect(exigirParceiro).toHaveBeenCalledWith(ctx.parceiro.slug);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([0, 1.5, 9, NaN])('descarta a etapa %s', async etapa => {
    expect((await enviar(etapa)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([[], ['on'], ['sim', 'sim']])('exige confirmação única e explícita (%#)', async (...valores) => {
    const dados = formulario();
    dados.delete('confirmado');
    for (const valor of valores) dados.append('confirmado', valor);
    expect((await enviar(1, dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([1, 6, 7, 8])('ignora alvos e valores fornecidos pelo navegador na etapa %i', async etapa => {
    const dados = formulario();
    dados.set('merchantId', 'outra-loja');
    dados.set('ofertaId', 'outra-oferta');
    dados.set('id', 'outro-item');
    expect((await enviar(etapa, dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, etapa, {}, true);
    expect(revalidatePath).toHaveBeenCalledWith('/rodolfo/erp/cozinha-teste/fichas/ofertas-ifood');
  });

  it('separa a confirmação de retomada da solicitação original e deixa o alvo a cargo do servidor', async () => {
    const dados = formulario();
    dados.set('retomar', 'true');
    dados.set('lote', 'outro-lote');
    await enviar(1, dados);
    expect(solicitarGestaoCatalogTeste).toHaveBeenNthCalledWith(1, ctx, ofertaId, 1, {}, true);
    dados.set('confirmado', 'retomar-categoria');
    await enviar(1, dados);
    expect(solicitarGestaoCatalogTeste).toHaveBeenNthCalledWith(2, ctx, ofertaId, 1, { retomar: true }, true);
  });

  it('recusa confirmação de retomada duplicada, misturada ou em outra etapa', async () => {
    const dados = formulario();
    dados.set('confirmado', 'retomar-categoria');
    for (let etapa = 2; etapa <= 8; etapa++) expect((await enviar(etapa, dados)).ok).toBe(false);
    dados.append('confirmado', 'sim');
    expect((await enviar(1, dados)).ok).toBe(false);
    dados.set('confirmado', 'retomar-categoria');
    dados.append('confirmado', 'retomar-categoria');
    expect((await enviar(1, dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([[4, '0,01', 1], [5, '999,99', 99999], [4, '3,5', 350]] as const)(
    'envia apenas o preço em centavos na etapa %i (%s)', async (etapa, preco, centavos) => {
      const dados = formulario();
      dados.set('preco', preco);
      await enviar(etapa, dados);
      expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, etapa, { centavos }, true);
    },
  );

  it.each(['', '0', '-1', '1.00', '1e2', '0,001', '1000', '999,999'])('recusa o preço %s', async preco => {
    const dados = formulario();
    dados.set('preco', preco);
    expect((await enviar(4, dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it.each([['nome', 'a'.repeat(101)], ['descricao', 'a'.repeat(501)], ['nome', ' '], ['descricao', '<tag>']])(
    'recusa texto inválido em %s (%#)', async (campo, valor) => {
      const dados = formulario();
      dados.set(campo, valor);
      expect((await enviar(2, dados)).ok).toBe(false);
      expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    },
  );

  it.each([[2, PNG_LIMPO, 'image/png'], [3, JPG_LIMPO, 'image/jpeg']] as const)(
    'encaminha os campos do item e a foto local na etapa %i', async (etapa, bytes, tipo) => {
      const dados = formulario();
      dados.set('foto', arquivo(bytes, tipo));
      await enviar(etapa, dados);
      expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, etapa, {
        nome: 'Item sintético', descricao: 'Descrição de teste', centavos: 1525,
        foto: 'data:' + tipo + ';base64,' + Buffer.from(bytes).toString('base64'),
      }, true);
    },
  );

  it('aceita cadastro sem foto nos limites de texto', async () => {
    const dados = formulario();
    dados.set('nome', 'A'.repeat(100));
    dados.set('descricao', 'B'.repeat(500));
    dados.set('foto', new File([], ''));
    expect((await enviar(2, dados)).ok).toBe(true);
    expect(vi.mocked(solicitarGestaoCatalogTeste).mock.calls[0][3]).not.toHaveProperty('foto');
  });

  function comExemplo() {
    const dados = formulario();
    dados.set('fotoExemplo', 'sanduiche');
    return dados;
  }

  it('encaminha a foto de exemplo exata do arquivo público no cadastro do item composto', async () => {
    const bytes = await readFile('public/catalogo-test/sanduiche.jpg');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '1bab66ed6622f804f2acd305bfa2e27c1858cb45d9e970259bbe2ea9d3e1b6c2',
    );
    expect((await enviar(3, comExemplo())).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, 3, {
      nome: 'Item sintético', descricao: 'Descrição de teste', centavos: 1525,
      foto: 'data:image/jpeg;base64,' + bytes.toString('base64'),
    }, true);
    expect(revalidatePath).toHaveBeenCalledWith('/rodolfo/erp/cozinha-teste/fichas/ofertas-ifood');
  });

  it('recusa o exemplo fora do cadastro do item composto, inclusive em retomadas e consultas', async () => {
    for (const etapa of [1, 2, 4, 5, 6, 7, 8]) expect((await enviar(etapa, comExemplo())).ok).toBe(false);
    for (const [etapa, acao] of [[1, 'retomar-categoria'], [1, 'conferir-categoria'],
      [2, 'conferir-simples'], [2, 'conferir-foto']] as const) {
      const dados = new FormData();
      dados.set('confirmado', acao);
      dados.set('fotoExemplo', 'sanduiche');
      expect((await enviar(etapa, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('recusa o exemplo sem uma única confirmação explícita do cadastro', async () => {
    for (const valores of [[], [''], ['on'], [' sim '], ['conferir-foto'], ['sim', 'sim'], ['sim', 'on']]) {
      const dados = comExemplo();
      dados.delete('confirmado');
      for (const valor of valores) dados.append('confirmado', valor);
      expect((await enviar(3, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('recusa seletor duplicado, desconhecido, caminho, URL ou arquivo no lugar do exemplo', async () => {
    for (const valores of [['sanduiche', 'sanduiche'], ['sanduiche', ''], [''], ['outro'], [' sanduiche '],
      ['/catalogo-test/sanduiche.jpg'], ['https://example.invalid/a.jpg'], [arquivo(JPG_LIMPO, 'image/jpeg')]]) {
      const dados = formulario();
      for (const valor of valores) dados.append('fotoExemplo', valor);
      expect((await enviar(3, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('recusa o exemplo junto com qualquer campo de foto manual, mesmo vazio', async () => {
    for (const foto of ['', new File([], ''), arquivo(JPG_LIMPO, 'image/jpeg')]) {
      const dados = comExemplo();
      dados.set('foto', foto);
      expect((await enviar(3, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([2, 3])('aceita campo de foto opcional serializado como texto vazio na etapa %i', async etapa => {
    const dados = formulario();
    dados.set('foto', '');
    expect((await enviar(etapa, dados)).ok).toBe(true);
    expect(vi.mocked(solicitarGestaoCatalogTeste).mock.calls[0][3]).not.toHaveProperty('foto');
  });

  it('recusa arquivo nomeado vazio, excedente, de tipo divergente, repetido ou remoto', async () => {
    const grande = new Uint8Array(240 * 1024 + 1);
    grande.set(PNG_LIMPO);
    const png = arquivo(PNG_LIMPO, 'image/png');
    for (const fotos of [[arquivo(new Uint8Array(), 'image/png')], [arquivo(grande, 'image/png')],
      [arquivo(JPG_LIMPO, 'image/png')], [arquivo(WEBP_LIMPO, 'image/webp')], [png, png], ['', png], ['', ''],
      [' '], ['https://example.invalid/a.png']]) {
      const dados = formulario();
      for (const foto of fotos) dados.append('foto', foto);
      expect((await enviar(3, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it('preserva o bloqueio do núcleo e não reenvia quando a resposta se perde', async () => {
    const bloqueio = { ok: false, mensagem: 'Alvo indisponível.' };
    vi.mocked(solicitarGestaoCatalogTeste).mockResolvedValueOnce(bloqueio).mockRejectedValueOnce(new Error('detalhe interno'));
    expect(await enviar(1)).toEqual(bloqueio);
    const resposta = await enviar(1);
    expect(resposta.ok).toBe(false);
    expect(resposta.mensagem).not.toContain('detalhe interno');
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledTimes(2);
  });
});

describe('conferência por leitura da primeira etapa', () => {
  const incerta = { ...falhaInicial(), estado:'INCERTO', http:[200,200,200,200,200,200,201] };
  const historico = [falhaInicial(),incerta];
  it('exige intenção explícita de conferir e não mostra envio nem retomada', async () => {
    const dados = { ...painel(1), historico, conferencia:true };
    const html = await tela(dados);
    expect(html).toContain('0 de 8');
    expect(html).toContain('Conferir categoria no iFood TEST');
    expect(html).toContain('value="conferir-categoria"');
    expect(html).not.toMatch(/Retomar criação|Enviar ao iFood TEST/);
    expect(await tela({...dados,categoria:null})).not.toContain('<form');
    expect(await tela({...dados,retomada:true})).not.toContain('<form');
    expect(await tela({...dados,historico:[falhaInicial()]})).not.toContain('<form');
    expect(await tela({...dados,conferencia:false})).not.toContain('<form');
  });
  it.each([1,2,8])('conta %i etapas e mantém os dois recibos separados', async n => {
    const dados = painel(n);
    const [primeira,...outras] = dados.historico;
    const html = await tela({...dados,historico:[...historico,{...primeira,conferencia:true},...outras]});
    expect(html).toContain(n+' de 8');
    expect(html).toContain('Conferência por leitura');
    expect(html).toContain('2ª tentativa');
    expect(html).not.toMatch(/3ª tentativa|Retomar criação/);
    if (n === 1) expect(html).toContain('Adicionar item simples');
  });
  it('rejeita confirmação trocada, duplicada ou fora da primeira etapa e ignora alvo enviado', async () => {
    const dados = formulario();
    dados.set('confirmado','conferir-categoria');
    dados.set('lote','incorreto');
    for (let i = 2; i <= 8; i++) expect((await enviar(i,dados)).ok).toBe(false);
    await enviar(1,dados);
    dados.append('confirmado','sim');
    expect((await enviar(1,dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx,ofertaId,1,{conferir:true},true);
  });
});

describe('conferência do item simples já cadastrado', () => {
  const [categoria, item] = painel(2).historico;
  const historico = [
    falhaInicial(),
    { ...categoria, estado: 'INCERTO', http: [200, 200, 200, 200, 200, 200, 201] },
    { ...categoria, conferencia: true, http: Array(13).fill(200) },
    { ...item, estado: 'INCERTO', http: [200, 200, 200, 200, 201, 200, 200] },
  ];
  const leitura = { ...item, conferencia: true, http: Array(8).fill(200) };
  const parada = { ...leitura, estado: 'FALHA', http: Array(5).fill(200) };
  const novamente = { ...leitura, reconferencia: true };

  const composto = painel(3).historico[2];
  const precoIncerto = { ...painel(4).historico[3], estado: 'INCERTO', http: Array(8).fill(200), duracaoMs: null };
  const atePreco = [...historico, parada, novamente, composto, precoIncerto];

  it('confere apenas o valor solicitado pelo recibo, sem campo para alteração nem reenvio', async () => {
    const dados = { ...painel(3), historico: atePreco, conferenciaPreco: true, precoParaConferir: 2490 };
    const html = await tela(dados);
    expect(html).toContain('Etapa 4 · Conferir preço do item por leitura');
    expect(html).toContain('3 de 8');
    expect(html).toContain('sem reenviar a alteração');
    expect(html).toContain('23,45');
    expect(html).toContain('24,90');
    expect(html.match(/<input[^>]*>/g)).toHaveLength(1);
    expect(html).toContain('value="conferir-preco"');
    expect(html).not.toMatch(/Enviar ao iFood TEST|Você vai alterar|Novo preço|name="preco"/);
    for (const erro of [{conferenciaPreco:false}, {precoParaConferir:2345}, {precoParaConferir:undefined},
      {composto:null}, {categoria:null}, {reconferenciaSimples:true}]) {
      expect(await tela({...dados,...erro})).not.toContain('<form');
    }
    for (const erro of [{estado:'FALHA'}, {http:Array(7).fill(200)}, {http:[...Array(7).fill(200),201]},
      {duracaoMs:10}, {conferencia:true}, {etapa:5}]) {
      expect(await tela({...dados,historico:[...atePreco.slice(0,-1),{...precoIncerto,...erro}]})).not.toContain('<form');
    }
  });

  it('preserva as duas linhas de preço e libera as próximas etapas somente após a leitura confirmada', async () => {
    const consulta = {...precoIncerto, conferencia:true, http:Array(10).fill(200)};
    for (const estado of ['FALHA','PENDENTE','EM_EXECUCAO','INCERTO']) {
      const html = await tela({...painel(3),historico:[...atePreco,{...consulta,estado}]});
      expect(html).toContain('3 de 8');
      expect(html).not.toContain('<form');
    }
    for (let n=4;n<=8;n++) {
      const p = painel(n);
      const html = await tela({...p,precoComposto:2490,historico:[...atePreco,
        {...consulta,estado:'CONFIRMADO'}, ...p.historico.slice(4)]});
      expect(html).toContain('4. Alterar preço do item com complementos');
      expect(html).toContain('4. Conferência do preço por leitura');
      expect(html).toContain(n+' de 8');
      expect(html).not.toContain('value="conferir-preco"');
      if (n<8) expect(html).toContain('Etapa '+(n+1)+' · ');
      else expect(html).toContain('Todas as etapas do catálogo TEST foram confirmadas.');
    }
  });

  const contexto = { ...precoIncerto, conferencia:true, estado:'FALHA', http:Array(6).fill(200) };
  const aposDivergencia = [...atePreco,contexto];

  const precoConferido = {...contexto, reconferencia:true, estado:'CONFIRMADO', http:Array(10).fill(200)};
  const valorQueijo = {...painel(5).historico[4], http:Array(12).fill(200)};
  const pausa = {...painel(6).historico[5], estado:'INCERTO', http:Array(12).fill(200), duracaoMs:null};
  const antesDaPausa = [...aposDivergencia, precoConferido, valorQueijo];
  const pausaIncerta = {...painel(5), precoQueijo:400, precoComposto:2490, precoBaseComposto:2390,
    historico:[...antesDaPausa, pausa]};

  it('oferece só uma consulta para a pausa incerta identificada pelo servidor', async () => {
    const dados = {...pausaIncerta, conferenciaPausa:true};
    const html = await tela(dados);
    expect(html.match(/<input[^>]*>/g)).toHaveLength(1);
    for (const texto of ['5 de 8', 'Etapa 6 · Conferir a pausa do Queijo', 'value="conferir-pausa"',
      'Conferir pausa no iFood TEST', 'sem reenviar a pausa', 'preserva o envio original', '4,00']) {
      expect(html).toContain(texto);
    }
    expect(html).not.toMatch(/Enviar ao iFood TEST|ficará indisponível|Etapa 7 ·|name="preco"/);
    for (const erro of [{conferenciaPausa:false}, {conferenciaPreco:true}, {categoria:null}, {composto:null},
      {precoQueijo:null}, {historico:antesDaPausa}, {historico:[...antesDaPausa,{...pausa,http:[200]}]},
      {historico:[...antesDaPausa,{...pausa,estado:'FALHA'}]}]) {
      expect(await tela({...dados,...erro})).not.toContain('<form');
    }
  });

  it('preserva a pausa original e conta uma única etapa após a confirmação por leitura', async () => {
    const consultaPausa = {...pausa, conferencia:true, http:Array(15).fill(200)};
    for (const estado of ['FALHA','INCERTO','PENDENTE','EM_EXECUCAO']) {
      const html = await tela({...pausaIncerta,historico:[...pausaIncerta.historico,{...consultaPausa,estado}]});
      expect(html).toContain('5 de 8');
      expect(html).not.toMatch(/<form|· Pausado/);
    }
    for (let n=6;n<=8;n++) {
      const historico = [...pausaIncerta.historico,{...consultaPausa,estado:'CONFIRMADO'},...painel(n).historico.slice(6)];
      const html = await tela({...pausaIncerta,historico});
      for (const texto of [n+' de 8','6. Pausar o complemento Queijo','6. Conferência da pausa do Queijo por leitura',
        'Sem confirmação','· Pausado']) expect(html).toContain(texto);
      expect(html).not.toContain('value="conferir-pausa"');
      if (n<8) expect(html).toContain('Etapa '+(n+1)+' · ');
      else expect(html).not.toContain('<form');
    }
  });

  const queijoLido = {...pausa, conferencia:true, estado:'CONFIRMADO', http:Array(15).fill(200)};
  const envioSete = {...painel(7).historico[6], estado:'INCERTO', http:Array(8).fill(200), duracaoMs:null};
  const ateSeis = [...pausaIncerta.historico, queijoLido];
  const ateSete = [...ateSeis, envioSete];

  it('exibe somente a leitura da pausa do item simples após a incerteza validada', async () => {
    const dados = {...pausaIncerta, conferenciaPausaSimples:true, historico:ateSete};
    const html = await tela(dados);
    for (const texto of ['6 de 8', 'Etapa 7 · Conferir a pausa do item simples', 'value="conferir-pausa-simples"',
      'Conferir pausa do item no iFood TEST', 'sem reenviar a pausa', 'preserva o recibo original']) {
      expect(html).toContain(texto);
    }
    expect(html).not.toMatch(/ficará indisponível|Enviar ao iFood TEST|name="preco"|name="foto"/);
    for (const erro of [{conferenciaPausaSimples:false}, {conferenciaPausa:true}, {categoria:null}, {simples:null},
      {composto:null}, {precoSimples:null}, {historico:ateSeis}, {historico:[...ateSeis,{...envioSete,http:[200]}]},
      {historico:[...ateSeis,{...envioSete,estado:'FALHA'}]}, {historico:[...ateSeis,{...envioSete,duracaoMs:1}]},
      {historico:[...pausaIncerta.historico, {...queijoLido,http:[200]}, envioSete]}]) {
      expect(await tela({...dados,...erro})).not.toContain('<form');
    }
  });

  it('mostra os dois recibos da etapa 7 e libera a próxima ação só após leitura confirmada', async () => {
    const leitura = {...envioSete, conferencia:true, estado:'CONFIRMADO', http:Array(15).fill(200)};
    for (const erro of [{estado:'PENDENTE'}, {estado:'EM_EXECUCAO'}, {estado:'FALHA'}, {estado:'INCERTO'},
      {http:[200]}, {http:Array(15).fill(202)}, {duracaoMs:10}, {reconferencia:true}]) {
      const html = await tela({...pausaIncerta,historico:[...ateSete,{...leitura,...erro}]});
      expect(html).not.toContain('<form');
      expect(html).not.toContain('Etapa 8 ·');
    }
    for (const n of [7,8]) {
      const historico = [...ateSete, leitura, ...painel(n).historico.slice(7)];
      const html = await tela({...pausaIncerta,historico});
      for (const texto of [n+' de 8','7. Pausar o item simples','7. Conferência da pausa do item simples por leitura',
        'Sem confirmação','· Pausado']) expect(html).toContain(texto);
      expect(html).not.toContain('value="conferir-pausa-simples"');
      if (n === 7) expect(html).toContain('Etapa 8 ·');
      else expect(html).not.toContain('<form');
    }
  });

  it('exige consentimento específico de consulta da etapa 7, sem outros campos', async () => {
    const dados = new FormData();
    const valor = 'conferir-pausa-simples';
    dados.set('confirmado',valor);
    for (const etapa of [1,2,3,4,5,6,8]) expect((await enviar(etapa,dados)).ok).toBe(false);
    for (const campo of ['confirmado','ofertaId','merchantId','itemId','status','foto','fotoExemplo','preco']) {
      dados.append(campo,'sim');
      expect((await enviar(7,dados)).ok).toBe(false);
      dados.delete(campo);
      dados.set('confirmado',valor);
    }
    dados.set('confirmado',' '+valor+' ');
    expect((await enviar(7,dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    dados.set('confirmado',valor);
    expect((await enviar(7,dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx,ofertaId,7,{conferir:true},true);
  });

  it('limita a confirmação da pausa à etapa 6, sem campos extras ou duplicados', async () => {
    const dados = new FormData();
    dados.set('confirmado','conferir-pausa');
    for (const etapa of [1,2,3,4,5,7,8]) expect((await enviar(etapa,dados)).ok).toBe(false);
    for (const campo of ['confirmado','retomar','ofertaId','merchantId','opcaoId','status','foto','fotoExemplo','preco']) {
      dados.append(campo,'sim');
      expect((await enviar(6,dados)).ok).toBe(false);
      dados.delete(campo);
      dados.set('confirmado','conferir-pausa');
    }
    dados.set('confirmado',' conferir-pausa ');
    expect((await enviar(6,dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    dados.set('confirmado','conferir-pausa');
    expect((await enviar(6,dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx,ofertaId,6,{conferir:true},true);
  });

  it('mostra os dois preços esperados sem oferecer escrita após a divergência autorizada', async () => {
    const dados = {...painel(3), historico:aposDivergencia, reconferenciaPreco:true, precoParaConferir:2490};
    const html = await tela(dados);
    for (const trecho of ['3 de 8','Etapa 4 · Reconferir preço-base e preço de entrega','23,45','24,90',
      'DEFAULT','value="reconferir-preco"','Reconferir preços no iFood TEST','sem reenviar a alteração']) {
      expect(html).toContain(trecho);
    }
    for (const campo of ['name="preco"','name="foto"','Enviar ao iFood TEST','value="conferir-preco"']) {
      expect(html).not.toContain(campo);
    }
    for (const erro of [{reconferenciaPreco:false},{conferenciaPreco:true},{precoParaConferir:2345},
      {precoParaConferir:undefined},{categoria:null},{composto:null},{historico:atePreco}]) {
      expect(await tela({...dados,...erro})).not.toContain('<form');
    }
    for (const erro of [{estado:'INCERTO'},{http:Array(5).fill(200)},{http:[...Array(5).fill(200),201]},
      {duracaoMs:10},{conferencia:false},{etapa:5},{reconferencia:true}]) {
      expect(await tela({...dados,historico:[...atePreco,{...contexto,...erro}]})).not.toContain('<form');
    }
  });

  it('exibe três recibos de preço, conta só a última leitura e distingue a base de DEFAULT', async () => {
    const ultima = {...contexto,reconferencia:true,estado:'CONFIRMADO',http:Array(10).fill(200)};
    for (const estado of ['FALHA','PENDENTE','EM_EXECUCAO','INCERTO']) {
      const html = await tela({...painel(3),historico:[...aposDivergencia,{...ultima,estado}]});
      expect(html).toContain('3 de 8');
      expect(html).not.toContain('<form');
    }
    for (let n=4;n<=8;n++) {
      const p = painel(n);
      const html = await tela({...p,precoComposto:2490,precoBaseComposto:2345,
        historico:[...aposDivergencia,ultima,...p.historico.slice(4)]});
      for (const trecho of ['4. Alterar preço','4. Conferência do preço','4. Reconferência dos preços por contexto',
        'Base','23,45','Entrega (DEFAULT)','24,90',n+' de 8']) expect(html).toContain(trecho);
      expect(html).not.toContain('value="reconferir-preco"');
      if (n<8) expect(html).toContain('Etapa '+(n+1)+' · ');
    }
  });

  it('reserva a reconferência à etapa 4, sem aceitar preço, destino ou outros campos', async () => {
    const dados = new FormData();
    dados.set('confirmado','reconferir-preco');
    for (const etapa of [1,2,3,5,6,7,8]) expect((await enviar(etapa,dados)).ok).toBe(false);
    for (const campo of ['confirmado','preco','merchantId','itemId','foto','fotoExemplo','ofertaId','retomar']) {
      dados.append(campo,'reconferir-preco');
      expect((await enviar(4,dados)).ok).toBe(false);
      dados.delete(campo);
      dados.set('confirmado','reconferir-preco');
    }
    dados.set('confirmado',' reconferir-preco ');
    expect((await enviar(4,dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    dados.set('confirmado','reconferir-preco');
    expect((await enviar(4,dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx,ofertaId,4,{reconferir:true},true);
  });

  it('aceita a confirmação isolada de leitura apenas na etapa de preço do item', async () => {
    const dados = new FormData();
    dados.set('confirmado','conferir-preco');
    for (const etapa of [1,2,3,5,6,7,8]) expect((await enviar(etapa,dados)).ok).toBe(false);
    for (const campo of ['confirmado','preco','merchantId','itemId','foto','fotoExemplo','ofertaId','retomar']) {
      dados.append(campo,'conferir-preco');
      expect((await enviar(4,dados)).ok).toBe(false);
      dados.delete(campo);
      dados.set('confirmado','conferir-preco');
    }
    dados.set('confirmado',' conferir-preco ');
    expect((await enviar(4,dados)).ok).toBe(false);
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
    dados.set('confirmado','conferir-preco');
    expect((await enviar(4,dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx,ofertaId,4,{conferir:true},true);
  });

  it('só exibe nova consulta sem campos de produto para a falha autorizada pelo servidor', async () => {
    const dados = { ...painel(1), historico:[...historico,parada], reconferenciaSimples:true };
    const html = await tela(dados);
    expect(html).toContain('1 de 8');
    expect(html).toContain('Etapa 2 · Conferir novamente o item e a foto');
    expect(html.match(/<input[^>]*>/g)).toHaveLength(1);
    expect(html).toContain('value="conferir-foto"');
    expect(html).not.toMatch(/Enviar ao iFood TEST|O item ficará disponível|conferir-simples/);
    for (const alteracao of [{reconferenciaSimples:false},{conferenciaSimples:true},{historico},
      {historico:[...historico,leitura]},{historico:[...historico,{...parada,http:[200,200,201,200,200]}]}]) {
      expect(await tela({...dados,...alteracao})).not.toContain('<form');
    }
    for (const estado of ['FALHA','PENDENTE','EM_EXECUCAO','INCERTO']) {
      expect(await tela({...painel(1),historico:[...historico,parada,{...novamente,estado}]})).not.toContain('<form');
    }
    for (let n=2;n<=8;n++) {
      const p = painel(n);
      const texto = await tela({...p,historico:[...historico,parada,novamente,...p.historico.slice(2)]});
      expect(texto).toContain(n+' de 8');
      expect(texto).toContain('Nova conferência do item e da foto');
      if (n<8) expect(texto).toContain('Etapa '+(n+1)+' · ');
    }
  });
  it('separa a nova consulta da anterior e rejeita campos extras, inclusive a foto', async () => {
    const dados = new FormData();
    dados.set('confirmado','conferir-foto');
    for (const etapa of [1,3,4,5,6,7,8]) expect((await enviar(etapa,dados)).ok).toBe(false);
    for (const campo of ['preco','foto','confirmado','itemId']) {
      dados.append(campo,'extra');
      expect((await enviar(2,dados)).ok).toBe(false);
      dados.delete(campo);
      dados.set('confirmado','conferir-foto');
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect((await enviar(2,dados)).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx,ofertaId,2,{reconferir:true},true);
  });
  const solicitar = () => {
    const dados = new FormData();
    dados.set('confirmado', 'conferir-simples');
    return dados;
  };

  it('mostra apenas a confirmação de leitura e exige conferência do recibo e do Portal', async () => {
    const html = await tela({ ...painel(1), historico, conferenciaSimples: true });
    expect(html).toContain('1 de 8');
    expect(html).toContain('Etapa 2 · Conferir item simples já cadastrado');
    expect(html).toContain('FlowFoods TEST exemplo');
    expect(html).toContain('foto (HTTP 201) e do item (HTTP 200)');
    expect(html).toContain('um único item com a foto e o preço corretos no Portal do Parceiro');
    expect(html).toContain('Conferir item simples no iFood TEST');
    expect(html).not.toMatch(/Enviar ao iFood TEST|O item ficará disponível|Retomar criação/);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    const campos = html.match(/<input[^>]*>/g);
    expect(campos).toHaveLength(1);
    expect(campos?.[0]).toContain('value="conferir-simples"');
    expect(campos?.[0]).toContain('required');
    expect(campos?.[0]).not.toMatch(/disabled|checked/);
    expect(html.match(/<button[^>]*type="submit"[^>]*>/)?.[0]).toContain('disabled');
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
  });

  it('exige autorização do servidor, categoria confirmada e cadastro sem confirmação', async () => {
    const dados = { ...painel(1), historico, conferenciaSimples: true };
    for (const alteracao of [
      { conferenciaSimples: false }, { retomada: true }, { conferencia: true }, { categoria: null },
      { historico: historico.slice(0, 3) }, { historico: [categoria, historico[3]] },
      { historico: [...historico.slice(0, 3), item] }, { historico: [...historico, leitura] },
      { historico: [...historico.slice(0, 2), { ...historico[2], estado: 'FALHA' }, historico[3]] },
      { historico: [...historico.slice(0, 3), { ...historico[3], conferencia: true }] },
    ]) expect(await tela({ ...dados, ...alteracao })).not.toContain('<form');
  });

  it.each(['PENDENTE', 'EM_EXECUCAO', 'INCERTO', 'FALHA'])('não reenvia nem avança durante leitura em %s', async estado => {
    const html = await tela({ ...painel(1), historico: [...historico, { ...leitura, estado }] });
    expect(html).toContain('1 de 8');
    expect(html).not.toContain('<form');
    expect(html).toContain('2. Adicionar item simples');
    expect(html).toContain('2. Conferência por leitura do item simples');
    expect(html).toContain('HTTP 200, 200, 200, 200, 201, 200, 200');
  });

  it.each([2, 3, 8])('mantém os recibos e conta %i etapas sem duplicar o item', async n => {
    const dados = painel(n);
    const html = await tela({ ...dados, historico: [...historico, leitura, ...dados.historico.slice(2)] });
    expect(html).toContain(n + ' de 8');
    expect(html).toContain('2. Adicionar item simples');
    expect(html).toContain('2. Conferência por leitura do item simples');
    expect(html).not.toContain('value="conferir-simples"');
    if (n < 8) expect(html).toContain('Etapa ' + (n + 1) + ' · ');
    else expect(html).toContain('Todas as etapas do catálogo TEST foram confirmadas.');
  });

  it('envia apenas a intenção de conferir na etapa 2', async () => {
    expect((await enviar(2, solicitar())).ok).toBe(true);
    expect(solicitarGestaoCatalogTeste).toHaveBeenCalledExactlyOnceWith(ctx, ofertaId, 2, { conferir: true }, true);
    expect(revalidatePath).toHaveBeenCalledWith('/rodolfo/erp/cozinha-teste/fichas/ofertas-ifood');
  });

  it('recusa troca de etapa, duplicação e outros campos na leitura', async () => {
    for (const etapa of [1, 3, 4, 5, 6, 7, 8]) expect((await enviar(etapa, solicitar())).ok).toBe(false);
    for (const campo of ['nome', 'descricao', 'preco', 'foto', 'itemId', 'ofertaId', 'merchantId', 'confirmado']) {
      const dados = solicitar();
      dados.append(campo, campo === 'foto' ? arquivo(JPG_LIMPO, 'image/jpeg') : 'conferir-simples');
      expect((await enviar(2, dados)).ok).toBe(false);
    }
    expect(solicitarGestaoCatalogTeste).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
