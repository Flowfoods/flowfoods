import { z } from 'zod';

import { conferirSequenciaMerchantTest, idRecibo as id, instante, origemMerchantTest as origem,
  reciboMerchantTest as recibo, uuidMerchant as loja } from './merchant-recibo-test';
const intervalo = z.strictObject({
  description: z.string().min(1).max(255).refine(valor => valor.trim().length > 0),
  start: instante,
  end: instante,
});
const pausa = intervalo.extend({ id, merchantId: loja.optional(), storeId: loja.optional() });
const lista = z.array(pausa);
type Pausa = z.infer<typeof pausa>;

export class ErroPausasMerchantTest extends Error {
  constructor(public readonly codigo: 'ESQUEMA' | 'IDENTIDADE' | 'INTERVALO' | 'SOBREPOSICAO' | 'DIVERGENCIA' | 'SEQUENCIA') {
    super('Não foi possível confirmar as pausas da loja de teste.');
    this.name = 'ErroPausasMerchantTest';
  }
}

function conferirLista(merchantId: string, pausas: Pausa[]) {
  const porId = new Map<string, Pausa>();
  for (const p of pausas) {
    if ((p.merchantId && p.merchantId !== merchantId) || (p.storeId && p.storeId !== merchantId) || porId.has(p.id)) {
      throw new ErroPausasMerchantTest('IDENTIDADE');
    }
    if (Date.parse(p.start) >= Date.parse(p.end)) throw new ErroPausasMerchantTest('INTERVALO');
    porId.set(p.id, p);
  }
  return porId;
}

/** Para a tela de leitura. Não expor identificadores ou descrições das interrupções. */
export function resumirPausasMerchantTest(merchantId: string, resposta: unknown) {
  const resultado = z.object({ merchantId: loja, resposta: lista }).safeParse({ merchantId, resposta });
  if (!resultado.success) throw new ErroPausasMerchantTest('ESQUEMA');
  const dados = resultado.data;
  conferirLista(dados.merchantId, dados.resposta);
  return { pausas: dados.resposta.map(({ start, end }) => ({ inicio: start, fim: end })) };
}

const leitura = recibo.extend({ http: z.literal(200), corpo: lista });
const plano = origem.extend({
  etapa: z.literal('planejar'),
  instanteDaCriacao: instante,
  anterior: leitura,
  proposta: intervalo,
});
const criada = plano.extend({
  etapa: z.literal('criada'),
  criacao: recibo.extend({ http: z.literal(201), corpo: pausa }),
  durante: leitura,
});
const removida = criada.extend({
  etapa: z.literal('removida'),
  remocao: recibo.extend({ id, http: z.literal(204), corpo: z.null().optional() }),
  final: leitura,
});
const evidencia = z.discriminatedUnion('etapa', [plano, criada, removida]);

// "em" é o instante da requisição. Não basta repetir a lista original
// como se fosse uma nova leitura depois da remoção.
function conferirRecibos(dados: z.infer<typeof evidencia>) {
  const registros: z.infer<typeof recibo>[] = [dados.anterior];
  if (dados.etapa !== 'planejar') registros.push(dados.criacao, dados.durante);
  if (dados.etapa === 'removida') registros.push(dados.remocao, dados.final);
  const erro = conferirSequenciaMerchantTest(dados, registros);
  if (erro) throw new ErroPausasMerchantTest(erro);
  const criacaoEm = Date.parse(dados.instanteDaCriacao);
  if (Date.parse(dados.anterior.em) >= criacaoEm
    || (dados.etapa !== 'planejar' && Date.parse(dados.criacao.em) !== criacaoEm)) {
    throw new ErroPausasMerchantTest('SEQUENCIA');
  }
  const fim = Date.parse(dados.proposta.end);
  if ((dados.etapa !== 'planejar' && Date.parse(dados.durante.em) >= fim)
    || (dados.etapa === 'removida' && Date.parse(dados.remocao.em) >= fim)) {
    throw new ErroPausasMerchantTest('INTERVALO');
  }
}

function mesmaPausa(a: Pausa, b: z.infer<typeof intervalo>) {
  return a.description === b.description
    && Date.parse(a.start) === Date.parse(b.start) && Date.parse(a.end) === Date.parse(b.end);
}

function conferirConjunto(esperado: Map<string, Pausa>, recebido: Map<string, Pausa>) {
  if (esperado.size !== recebido.size) throw new ErroPausasMerchantTest('DIVERGENCIA');
  for (const [chave, original] of esperado) {
    const atual = recebido.get(chave);
    if (!atual || !mesmaPausa(atual, original)) throw new ErroPausasMerchantTest('DIVERGENCIA');
  }
}

/**
 * Confere somente os registros de M2, sem fazer chamadas nem autorizar escritas.
 * Cada recibo deve trazer a origem da requisição. A disponibilidade por canal
 * exige prova própria de status, mesmo quando a lista foi restaurada.
 */
export function conferirPausaMerchantTest(entrada: unknown) {
  const resultado = evidencia.safeParse(entrada);
  if (!resultado.success) throw new ErroPausasMerchantTest('ESQUEMA');
  const dados = resultado.data;
  const { merchantId, proposta } = dados;
  conferirRecibos(dados);
  const anterior = conferirLista(merchantId, dados.anterior.corpo);
  const inicio = Date.parse(proposta.start);
  const fim = Date.parse(proposta.end);
  const agora = Date.parse(dados.instanteDaCriacao);
  if (fim - inicio < 60_000 || fim - inicio > 7 * 86_400_000 || inicio > agora || agora >= fim) {
    throw new ErroPausasMerchantTest('INTERVALO');
  }
  for (const p of anterior.values()) {
    if (inicio < Date.parse(p.end) && Date.parse(p.start) < fim) throw new ErroPausasMerchantTest('SOBREPOSICAO');
  }
  if (dados.etapa === 'planejar') return dados.etapa;

  const nova = dados.criacao.corpo;
  if (anterior.has(nova.id)) throw new ErroPausasMerchantTest('IDENTIDADE');
  conferirLista(merchantId, [nova]);
  if (!mesmaPausa(nova, proposta)) throw new ErroPausasMerchantTest('DIVERGENCIA');
  conferirConjunto(new Map(anterior).set(nova.id, nova), conferirLista(merchantId, dados.durante.corpo));
  if (dados.etapa === 'criada') return dados.etapa;

  if (dados.remocao.id !== nova.id) throw new ErroPausasMerchantTest('IDENTIDADE');
  conferirConjunto(anterior, conferirLista(merchantId, dados.final.corpo));
  return dados.etapa;
}
