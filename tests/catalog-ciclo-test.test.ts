import { randomUUID as id } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { executarCicloCatalogo } from '@/lib/integracoes/ifood/ciclo-catalogo-test';
import { CAMINHO_DAS_LOJAS } from '@/lib/integracoes/ifood/leitura-test';
import type { ChamadaIfood } from '@/lib/integracoes/ifood/http';

function laboratorio(falha = '') {
  const merchantId = id(), catalogId = id(), grupo = id();
  const cats = [id(), id(), id()].map((id, index) => ({ id, index, name: 'Exemplo', status: 'AVAILABLE' }));
  const [origem, interna, oficial] = cats;
  const raiz = (categoria: string) => ({ id: id(), produto: id(), categoria });
  const itens = [raiz(interna.id), raiz(interna.id), raiz(oficial.id)];
  const referencia = raiz(origem.id);
  const alvos = { itens, referencia: referencia.id, categoriaOrigem: origem.id, pai: itens[1].id, grupo: id(),
    opcao: id(), produto: id(), controle: id() };
  const venda = (chave: string, productId: string) => ({ id: chave, productId, price: { value: 10 }, status: 'AVAILABLE',
    contextModifiers: [{ catalogContext: 'DEFAULT', itemContextId: id(), status: 'AVAILABLE' }] });
  const controle = venda(alvos.controle, id());
  const extra = venda(alvos.opcao, alvos.produto);
  if (falha === 'raiz' || falha === 'reescrita') Reflect.deleteProperty(extra.contextModifiers[0], 'status');
  const pratos = [...itens, referencia].map(t => {
    const pai = t.id === alvos.pai || falha === 'compartilhada' && t.id === referencia.id;
    const options = pai ? [extra, controle] : [];
    return {
      item: { ...venda(t.id, t.produto), categoryId: t.categoria, type: 'DEFAULT' },
      options, products: [{ id: t.produto, name: 'Prato', optionGroups: pai ? [{ id: alvos.grupo }] : [] },
        ...options.map(o => ({ id: o.productId, name: 'Extra' }))],
      optionGroups: pai ? [{ id: alvos.grupo, status: 'AVAILABLE', optionIds: options.map(o => o.id) }] : [],
    };
  });
  if (falha === 'indisponivel') pratos[0].item.contextModifiers[0].status = 'UNAVAILABLE';
  if (falha === 'semId' || falha === 'novoId') {
    for (const p of pratos) Reflect.deleteProperty(p.item.contextModifiers[0], 'itemContextId');
  }
  if (falha === 'idInvalido') pratos[0].item.contextModifiers[0].itemContextId = 'uuid-invalido-para-o-teste';
  if (falha === 'inversa') {
    for (const p of pratos.slice(0, 3)) p.item.contextModifiers[0].status = 'UNAVAILABLE';
    extra.status = extra.contextModifiers[0].status = 'UNAVAILABLE';
  }
  const alteracoes: string[] = [], recibos: string[] = [];
  const caminho = '/catalog/v2.0/merchants/' + merchantId;
  const resposta = (dados: unknown) => ({ http: 200, dados: structuredClone(dados) });
  const enviar = async (p: ChamadaIfood) => {
    if (p.metodo === 'GET') {
      if (p.caminho === CAMINHO_DAS_LOJAS) return resposta([{ id: merchantId }]);
      const rota = p.caminho.slice(caminho.length);
      if (rota === '/catalogs') return resposta([{ catalogId, groupId: grupo, modifiedAt: alteracoes.length,
        context: falha === 'contexto' ? ['DEFAULT','INDOOR'] : ['DEFAULT'], status: 'AVAILABLE' }]);
      if (rota === '/catalogs/' + catalogId + '/categories') return resposta(cats);
      const categoria = cats.find(c => rota === '/categories/' + c.id + '/items');
      if (categoria) {
        const lista = pratos.filter(r => r.item.categoryId === categoria.id);
        return resposta({ categoryId: categoria.id, items: lista.map(r => r.item), products: lista.flatMap(r => r.products),
          options: lista.flatMap(r => r.options), optionGroups: lista.flatMap(r => r.optionGroups),
          ...(falha === 'parcial' && { hasMore: true }) });
      }
      const detalhe = pratos.find(r => rota === '/items/' + r.item.id + '/flat');
      if (detalhe) return resposta(detalhe);
      throw new Error('Rota imprevista.');
    }
    const { itemId, optionId, status } = p.corpo as { itemId?: string; optionId?: string; status: string };
    expect(p.metodo).toBe('PATCH');
    expect(p.caminho).toBe(caminho + (itemId ? '/items/status' : '/options/status'));
    expect(recibos.at(-1)).toBe('INTENCAO');
    const t = itemId ? pratos.find(r => r.item.id === itemId)?.item : optionId === extra.id ? extra : null;
    if (!t) throw new Error('Alvo inválido.');
    alteracoes.push(t.id + ':' + status);
    if (falha === 'recusa' && alteracoes.length === 3) return { http: 422, dados: { error: true } };
    if (falha === 'recusaInicial' && alteracoes.length === 1) return { http: 422, dados: { error: true } };
    if (t === extra && falha === 'raiz') t.status = status;
    else t.contextModifiers[0].status = status;
    if (falha === 'timeout') throw new Error('incerto');
    if (falha === 'controle') controle.price.value++;
    if (falha === 'novoId') pratos[0].item.contextModifiers[0].itemContextId = id();
    if (falha === 'mascara') pratos[0].item.status = 'UNAVAILABLE';
    return { http: 204, dados: null };
  };
  const executar = () => executarCicloCatalogo({ merchantId, catalogId, grupo, alvos }, enviar, async p => {
    if (falha === 'banco' && p.tipo === 'INTENCAO') throw new Error('Sem reserva.');
    recibos.push(String(p.tipo));
  }, () => falha !== 'prazo' || alteracoes.length < 2);
  return { executar, alteracoes, recibos, sequencia: [extra.id, ...itens.map(i => i.id)] };
}

describe('Ciclo de disponibilidade do catálogo TEST', () => {
  it('confere as oito mudanças por lista e detalhe e restaura na ordem inversa', async () => {
    const l = laboratorio();
    expect(await l.executar()).toEqual({ estado: 'CONFIRMADO', motivo: null });
    expect(l.alteracoes).toEqual([...l.sequencia.map(i => i + ':UNAVAILABLE'),
      ...l.sequencia.reverse().map(i => i + ':AVAILABLE')]);
    expect(l.recibos).toEqual(['INICIAL', ...Array(8).fill(['INTENCAO','LEITURA']).flat(), 'FINAL']);
  });
  it('inverte uma única vez se os quatro estiverem pausados em DEFAULT e preserva cada raiz', async () => {
    const l = laboratorio('inversa');
    expect(await l.executar()).toEqual({ estado: 'CONFIRMADO', motivo: null });
    expect(l.alteracoes).toEqual([...[...l.sequencia].reverse().map(k => k + ':AVAILABLE'),
      ...l.sequencia.map(k => k + ':UNAVAILABLE')]);
    expect(l.recibos).toHaveLength(18);
  });
  it('confere o DEFAULT único mesmo sem itemContextId, como nos roteiros de cadastro', async () => {
    const l = laboratorio('semId');
    expect((await l.executar()).estado).toBe('CONFIRMADO');
    expect(l.alteracoes).toHaveLength(8);
  });
  it.each(['compartilhada','indisponivel','parcial','contexto','banco','idInvalido'])('interrompe antes da escrita em %s', async falha => {
    const l = laboratorio(falha);
    expect((await l.executar()).estado).toBe('BLOQUEADO');
    expect(l.alteracoes).toEqual([]);
  });
  it.each(['timeout','controle','mascara','novoId'])('não repete nem compensa alteração incerta em %s', async falha => {
    const l = laboratorio(falha);
    expect((await l.executar()).estado).toBe('INCERTO');
    expect(l.alteracoes).toHaveLength(1);
  });
  it('registra a recusa inicial sem nova tentativa nem ciclo concluído', async () => {
    const l = laboratorio('recusaInicial');
    expect((await l.executar()).estado).toBe('RESTAURADO');
    expect(l.alteracoes).toHaveLength(1);
    expect(l.recibos).toEqual(['INICIAL','INTENCAO','LEITURA','FINAL']);
  });
  it('preserva a ausência de status no contexto da opção quando prevalece a raiz', async () => {
    expect((await laboratorio('raiz').executar()).estado).toBe('CONFIRMADO');
    expect((await laboratorio('reescrita').executar()).estado).toBe('INCERTO');
  });
  it.each(['recusa','prazo'])('restaura apenas mudanças comprovadas em %s', async falha => {
    const l = laboratorio(falha);
    expect((await l.executar()).estado).toBe('RESTAURADO');
    expect(l.alteracoes.slice(-2)).toEqual([l.sequencia[1] + ':AVAILABLE', l.sequencia[0] + ':AVAILABLE']);
    expect(l.alteracoes).toHaveLength(falha === 'prazo' ? 4 : 5);
  });
});
