/** Apresentação exata dos inteiros decimais do Analytics; nunca passa dinheiro por Number. */
import type { EstadoCoberturaAnalytics, FonteDoPainelAnalytics, FracaoAnalytics } from '@/lib/integracoes/ifood/painel-campos';
import type { Tom } from '@/components/erp/ui/superficies';
const INTEIRO = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;

export const APRESENTACAO_DA_COBERTURA: Record<EstadoCoberturaAnalytics, { texto: string; tom: Tom }> = {
  publicado: { texto: 'Leitura publicada', tom: 'ok' },
  'vazio-oficial': { texto: 'Vazio oficial publicado', tom: 'ok' },
  ausente: { texto: 'Sem leitura publicada', tom: 'neutro' },
  'vinculo-ambiguo': { texto: 'Vínculo a conferir', tom: 'alerta' },
  'identidade-incompativel': { texto: 'Identidade da leitura a conferir', tom: 'alerta' },
  'versao-pendente': { texto: 'Revisão ainda não publicada', tom: 'alerta' },
};

/** A lista da loja mantém a mesma ordem no filtro e no relatório, inclusive para fontes homônimas. */
export function rotulosDasFontes(fontes: FonteDoPainelAnalytics[]) {
  const grupos = new Map<string, string[]>();
  for (const fonte of fontes) {
    const nome = fonte.marca ? `${fonte.nome} · ${fonte.marca}` : fonte.nome;
    const grupo = grupos.get(nome);
    if (grupo) grupo.push(fonte.chave);
    else grupos.set(nome, [fonte.chave]);
  }
  const rotulos = new Map<string, string>();
  for (const [nome, chaves] of grupos) {
    chaves.forEach((chave, i) => rotulos.set(chave, chaves.length === 1 ? nome : `${nome} · fonte ${i + 1} de ${chaves.length}`));
  }
  return rotulos;
}

const ROTULOS = {
  canal: { IFOOD: 'iFood', POS: 'Ponto de venda', DIGITAL_CATALOG: 'Catálogo digital' },
  status: { CONCLUDED: 'Concluídos', CANCELLED: 'Cancelados' },
  logistica: { IFOOD_DELIVERY: 'Entrega iFood', MERCHANT_DELIVERY: 'Entrega da loja' },
} satisfies Record<string, Record<string, string>>;

export function rotuloDaDimensaoAnalytics(dimensao: keyof typeof ROTULOS, valor: string | null) {
  if (valor === null) return 'Não informado';
  const rotulos: Readonly<Record<string, string>> = ROTULOS[dimensao];
  return Object.hasOwn(rotulos, valor) ? rotulos[valor] : valor;
}

function inteiro(valor: string): bigint {
  if (!INTEIRO.test(valor)) throw new RangeError('Inteiro decimal do Analytics inválido.');
  return BigInt(valor);
}

function grupos(valor: string): string {
  return valor.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function quantidadeAnalytics(valor: string): string {
  const n = inteiro(valor);
  return `${n < 0n ? '−' : ''}${grupos((n < 0n ? -n : n).toString())}`;
}

export function dinheiroAnalytics(centavos: string): string {
  const n = inteiro(centavos), absoluto = n < 0n ? -n : n;
  return `${n < 0n ? '−' : ''}R$ ${grupos((absoluto / 100n).toString())},${(absoluto % 100n).toString().padStart(2, '0')}`;
}

/** Metade afastando de zero; arredonda apenas o texto final, sem alterar a fração recebida. */
function arredondar(fracao: FracaoAnalytics, escala: bigint): bigint {
  const n = inteiro(fracao.numerador), d = inteiro(fracao.denominador);
  if (d <= 0n) throw new RangeError('A apresentação de uma fração exige denominador positivo.');
  const absoluto = (n < 0n ? -n : n) * escala;
  const q = absoluto / d + (2n * (absoluto % d) >= d ? 1n : 0n);
  return n < 0n ? -q : q;
}

/** Numerador em centavos, denominador em pedidos; mantém os dois inteiros exatos até a apresentação. */
export function ticketAnalytics(fracao: FracaoAnalytics): string {
  return dinheiroAnalytics(arredondar(fracao, 1n).toString());
}

/** Fração de pedidos (não percentual pré-multiplicado); uma casa decimal, arredondada só para exibição. */
export function percentualAnalytics(fracao: FracaoAnalytics): string {
  const n = arredondar(fracao, 1_000n), absoluto = n < 0n ? -n : n;
  return `${n < 0n ? '−' : ''}${grupos((absoluto / 10n).toString())},${absoluto % 10n}%`;
}

/** Dia civil já validado pelo domínio. Não aplica o fuso do browser à meia-noite UTC. */
export function diaAnalytics(dia: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : 'Dia não disponível';
}

/** Instantes de publicação são distintos do dia civil e sempre apresentados em São Paulo. */
export function instanteAnalytics(valor: string): string {
  const d = new Date(valor);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(d) : 'Data não disponível';
}
