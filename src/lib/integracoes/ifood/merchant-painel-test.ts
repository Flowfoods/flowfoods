import { z } from 'zod';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { resumirGradeMerchantTest } from './merchant-grade-test';
import { resumirPausasMerchantTest } from './merchant-pausas-test';
import { resumirValidacoesStatusMerchant } from './merchant-status';
import { conferirSequenciaMerchantTest, origemMerchantTest, reciboMerchantTest, uuidMerchant as uuid } from './merchant-recibo-test';

const texto = z.string().trim().min(1);
const semErro = z.object({
  error: z.never().optional(), errors: z.never().optional(), errorType: z.never().optional(),
  errorCode: z.never().optional(), error_code: z.never().optional(), errorMessage: z.never().optional(),
  failure: z.never().optional(), hasError: z.literal(false).optional(), ok: z.literal(true).optional(),
  status: texto.refine(s => !['FAILED', 'FAILURE', 'ERROR', 'REJECTED'].includes(s.toUpperCase())).optional(),
  merchant_id: uuid.optional(), store_id: uuid.optional(),
  success: z.literal(true).optional(), merchantId: uuid.optional(), storeId: uuid.optional(),
});
const loja = semErro.extend({ id: uuid, name: texto, corporateName: texto, test: z.literal('TEST').optional() });
const detalhe = loja.extend({
  test: z.literal('TEST'),
  operations: z.array(semErro.extend({ name: texto })).min(1),
  address: semErro.extend({ street: texto, number: texto, district: texto, city: texto, state: texto,
    postalCode: texto, country: texto, latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
});
const statusCanal = semErro.extend({
  operation: texto, salesChannel: texto, available: z.boolean(),
  state: z.enum(['OK', 'WARNING', 'ERROR', 'CLOSED', 'UNAVAILABLE']),
  validations: z.array(semErro.extend({ code: texto, state: texto })),
});

function conferirIdentidade(id: string, item: z.infer<typeof semErro>) {
  if ([item.merchantId, item.storeId, item.merchant_id, item.store_id].some(valor => valor !== undefined && valor !== id)) {
    throw new Error('Identidade divergente.');
  }
}

/** Reutilizada antes de avançar a página ou abrir o detalhe. Não expõe o cadastro. */
export function paginaMerchantTestValida(dados: unknown, alvo?: string) {
  const lojas = z.array(loja).max(100).parse(dados);
  for (const item of lojas) conferirIdentidade(item.id, item);
  return new Set(lojas.map(l => l.id)).size === lojas.length && (!alvo || lojas.some(l => l.id === alvo));
}

/** Confirmar também o ambiente da loja antes de consultar disponibilidade ou configuração. */
export function conferirDetalhePainelMerchantTest(id: string, dados: unknown) {
  const cadastro = detalhe.parse(dados);
  if (cadastro.id !== id || !cadastro.operations.some(o => o.name.toUpperCase() === 'DELIVERY')) throw new Error();
  for (const item of [cadastro, cadastro.address, ...cadastro.operations]) conferirIdentidade(id, item);
  return cadastro.operations.length;
}

function resumirCanais(id: string, dados: unknown) {
  const vistos = new Set<string>();
  return z.array(statusCanal).min(1).parse(dados).map(c => {
    for (const item of [c, ...c.validations]) conferirIdentidade(id, item);
    const operacoes = ['DELIVERY', 'TAKEOUT', 'INDOOR', 'DINE_IN'];
    const nome = c.operation.toUpperCase();
    const recebido = c.salesChannel.toUpperCase();
    const normalizado = recebido === 'IFOOD-APP' ? 'MARKETPLACE' : recebido;
    const chave = JSON.stringify([nome, normalizado]);
    if (vistos.has(chave)) throw new Error('Canal duplicado.');
    vistos.add(chave);
    const coerente = c.available ? ['OK', 'WARNING'].includes(c.state) : c.state !== 'OK';
    return { operacao: operacoes.includes(nome) ? nome : 'OUTRA',
      canal: recebido === 'IFOOD-APP' ? 'ifood-app' : recebido === 'MARKETPLACE' ? recebido : 'OUTRO',
      disponivel: c.available, estado: c.state, coerente, validacoes: resumirValidacoesStatusMerchant(c.validations) };
  });
}

export function conferirCanaisPainelMerchantTest(id: string, dados: unknown) {
  const canais = resumirCanais(id, dados);
  const entrega = canais.find(c => c.operacao === 'DELIVERY' && c.canal !== 'OUTRO');
  if (!entrega || canais.some(c => !c.coerente)) throw new Error();
  return canais;
}

const leitura = reciboMerchantTest.extend({
  metodo: z.literal('GET'), caminho: texto, http: z.literal(200), corpo: z.unknown(),
});
const painel = origemMerchantTest.extend({
  lista: leitura, detalhe: leitura, status: leitura, pausas: leitura, horarios: leitura,
});

export type EtapaPainel = 'ORIGEM' | 'SEQUENCIA' | 'LISTA' | 'DETALHE' | 'STATUS' | 'PAUSAS' | 'HORARIOS';

/**
 * Validação local dos cinco recibos da mesma consulta TEST. A lista corresponde
 * à página que contém a loja. O caminho é o pathname registrado pelo worker.
 * A função não chama o iFood, não atribui procedência oficial nem autoriza escrita.
 */
export function conferirPainelMerchantTest(entrada: unknown) {
  const dados = painel.safeParse(entrada);
  if (!dados.success) return { estado: 'INCONCLUSIVA', etapa: 'ORIGEM' } as const;
  const r = dados.data;
  const serie = [r.lista, r.detalhe, r.status, r.pausas, r.horarios];
  const erro = conferirSequenciaMerchantTest(r, serie);
  if (erro) return { estado: 'INCONCLUSIVA', etapa: erro === 'IDENTIDADE' ? 'ORIGEM' : erro } as const;
  const id = r.merchantId;
  const base = CAMINHO_DAS_LOJAS + '/' + id;
  const caminhos = [CAMINHO_DAS_LOJAS, base, base + '/status', base + '/interruptions', base + '/opening-hours'];
  if (serie.some((item, i) => item.caminho !== caminhos[i])) {
    return { estado: 'INCONCLUSIVA', etapa: 'ORIGEM' } as const;
  }
  let etapa: EtapaPainel = 'LISTA';
  try {
    if (!paginaMerchantTestValida(r.lista.corpo, id)) throw new Error();
    etapa = 'DETALHE';
    const quantidadeOperacoes = conferirDetalhePainelMerchantTest(id, r.detalhe.corpo);
    etapa = 'STATUS';
    const canais = conferirCanaisPainelMerchantTest(id, r.status.corpo);
    etapa = 'PAUSAS';
    const { pausas } = resumirPausasMerchantTest(id, r.pausas.corpo);
    etapa = 'HORARIOS';
    const grade = resumirGradeMerchantTest(id, r.horarios.corpo);
    return { estado: 'CONFERIDA', quantidadeOperacoes,
      canais, pausas, grade, inicio: r.lista.em, fim: r.horarios.em } as const;
  } catch {
    // Nunca propagar mensagens, endereços, descrições ou respostas brutas ao frontend.
    return { estado: 'INCONCLUSIVA', etapa } as const;
  }
}
