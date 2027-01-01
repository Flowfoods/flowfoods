import { diaNoPeriodoDeVendas, periodoDeApuracaoValido, type PeriodoVendas } from './ficha-vendas';

/** Valores totais em centavos, antes do desconto do item. O subsídio já
 * está incluído na receita de mercadoria. Carrinho e entrega não são itens. */
export type VendaMargem = {
  vitrine: string; pedido: string; linha: string; dia: string;
  produtoId: string; nome: string; campanha: { id: string; nome: string } | null;
  situacao: 'CONCLUIDA' | 'CANCELADA'; unidades: number;
  bruto: number | null; loja: number | null; subsidio: number | null;
  custo: number | null; taxas: number | null; taxasSemPromocao: number | null;
  versaoFicha: string | null;
};

export type FonteMargem = {
  origem: 'IFOOD_ORDER_EVENTS_FINANCIAL'; conciliada: boolean; cobertura: 'COMPLETA' | 'PARCIAL';
  parceiroId: string; vitrines: readonly string[]; periodo: PeriodoVendas; vendas: readonly VendaMargem[];
  cupomCarrinho: number | null; entrega: number | null;
};
export type MetaMargem = { metaBp: number; atencaoBp: number; dependenciaBp?: number };
export type EscopoMargem = Pick<FonteMargem, 'parceiroId' | 'vitrines' | 'periodo'>;
const valor = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0;
const percentual = (v: number, base: number) => base > 0 ? 100 * v / base : null;
const somar = (a: number, b: number) => {
  if (!Number.isSafeInteger(a + b)) throw new RangeError('Valor fora do intervalo.');
  return a + b;
};
type Verificada = VendaMargem & { bruto: number; loja: number; subsidio: number };
function valida(l: VendaMargem): l is Verificada {
  return !!l.produtoId.trim() && !!l.nome.trim() && valor(l.unidades) && l.unidades > 0 && valor(l.bruto)
    && valor(l.loja) && valor(l.subsidio) && l.loja + l.subsidio <= l.bruto
    && (l.campanha ? !!l.campanha.id.trim() && !!l.campanha.nome.trim() : l.loja + l.subsidio === 0)
    && [l.custo, l.taxas, l.taxasSemPromocao].every(n => n === null || valor(n));
}

function faixa(depois: number | null, receita: number, meta: MetaMargem | null) {
  if (!meta || depois == null || !receita) return 'Sem dados';
  const pontos = BigInt(depois) * 10000n;
  if (pontos >= BigInt(meta.metaBp) * BigInt(receita)) return 'Na meta';
  return pontos >= BigInt(meta.atencaoBp) * BigInt(receita) ? 'Atenção' : 'Crítico';
}

function resumir(linhas: Verificada[], meta: MetaMargem | null) {
  const com = linhas.filter(l => l.campanha);
  const sem = linhas.filter(l => !l.campanha);
  const soma = (ls: Verificada[], campo: 'unidades' | 'bruto' | 'loja' | 'subsidio') => ls.reduce((n, l) => somar(n, l[campo]), 0);
  const apurar = (campo: 'custo' | 'taxas' | 'taxasSemPromocao') => com.length && com.every(l => l[campo] != null &&
    (campo !== 'custo' || !!l.versaoFicha?.trim())) ? com.reduce((n, l) => somar(n, l[campo]!), 0) : null;
  const unidadesCom = soma(com, 'unidades'), unidadesSem = soma(sem, 'unidades');
  const unidades = somar(unidadesCom, unidadesSem);
  const bruto = soma(com, 'bruto'), loja = soma(com, 'loja'), subsidio = soma(com, 'subsidio');
  const receitaCom = bruto - loja, receitaSem = soma(sem, 'bruto');
  const receita = somar(receitaCom, receitaSem);
  const custo = apurar('custo'), taxas = apurar('taxas'), taxasSem = apurar('taxasSemPromocao');
  const contribuicao = custo == null || taxas == null ? null : somar(receitaCom - custo, -taxas);
  const referencia = custo == null || taxasSem == null ? null : somar(bruto - custo, -taxasSem);
  let minimo: number | null = null;
  if (referencia !== null && referencia >= 0 && contribuicao !== null && contribuicao > 0) {
    const necessario = (BigInt(referencia) * BigInt(unidadesCom) + BigInt(contribuicao) - 1n) / BigInt(contribuicao);
    if (necessario <= BigInt(Number.MAX_SAFE_INTEGER)) minimo = Number(necessario);
  }
  const extras = minimo === null ? null : Math.max(0, minimo - unidadesCom);
  return {
    unidades, unidadesCom, unidadesSem, dependencia: percentual(unidadesCom, unidades),
    altaDependencia: meta?.dependenciaBp == null || !unidades ? null :
      BigInt(unidadesCom) * 10000n >= BigInt(meta.dependenciaBp) * BigInt(unidades),
    parteDescontoLoja: percentual(loja, loja + subsidio), parteDescontoIfood: percentual(subsidio, loja + subsidio),
    receita, receitaCom, receitaSem, participacaoCom: percentual(receitaCom, receita), participacaoSem: percentual(receitaSem, receita),
    bruto, loja, subsidio, parteLoja: percentual(loja, bruto), parteIfood: percentual(subsidio, bruto),
    custo, taxas, contribuicao, referencia, minimo, extras, faixa: faixa(contribuicao, receitaCom, meta),
    margem: contribuicao == null ? null : percentual(contribuicao, receitaCom),
    cmvAntes: custo == null ? null : percentual(custo, bruto), cmvDepois: custo == null ? null : percentual(custo, receitaCom),
  };
}

function porId(linhas: Verificada[], chave: (l: Verificada) => string) {
  const indice = new Map<string, Verificada[]>();
  for (const l of linhas) {
    const id = chave(l);
    if (!indice.has(id)) indice.set(id, []);
    indice.get(id)!.push(l);
  }
  return [...indice.entries()];
}

/** Única entrada de cálculo. Nenhum preço de catálogo comprova uma promoção. */
export function calcularMargem(escopo: EscopoMargem, fonte: FonteMargem | null, meta: MetaMargem | null) {
  if (meta && (!valor(meta.metaBp) || !valor(meta.atencaoBp) || meta.atencaoBp >= meta.metaBp || meta.metaBp > 10000
    || (meta.dependenciaBp != null && (!valor(meta.dependenciaBp) || meta.dependenciaBp < 1 || meta.dependenciaBp > 10000))))
    throw new RangeError('Confira a meta e a faixa de atenção.');
  const { periodo, parceiroId } = escopo;
  const vitrines = new Set(escopo.vitrines);
  if (!fonte || fonte.origem !== 'IFOOD_ORDER_EVENTS_FINANCIAL' || !fonte.conciliada || fonte.cobertura !== 'COMPLETA'
    || !parceiroId || fonte.parceiroId !== parceiroId || !vitrines.size || vitrines.has('') || vitrines.size !== escopo.vitrines.length
    || fonte.vitrines.length !== vitrines.size || new Set(fonte.vitrines).size !== vitrines.size || fonte.vitrines.some(v => !vitrines.has(v))
    || !periodoDeApuracaoValido(periodo) || periodo.de !== fonte.periodo.de || periodo.ate !== fonte.periodo.ate
    || [fonte.cupomCarrinho, fonte.entrega].some(n => n != null && !valor(n))) return null;
  const linhas: Verificada[] = [];
  const vistos = new Set<string>();
  for (const l of fonte.vendas) {
    const chave = JSON.stringify([l.vitrine, l.pedido, l.linha]);
    if (!l.pedido.trim() || !l.linha.trim() || !vitrines.has(l.vitrine) || vistos.has(chave)
      || !diaNoPeriodoDeVendas(l.dia, periodo)) return null;
    vistos.add(chave);
    if (l.situacao === 'CANCELADA') continue;
    if (l.situacao !== 'CONCLUIDA' || !valida(l)) return null;
    linhas.push(l);
  }
  const produtos = porId(linhas, l => l.produtoId).map(([id, vendas]) => ({
    id, nome: vendas[0].nome, ...resumir(vendas, meta),
    campanhas: porId(vendas.filter(l => l.campanha), l => l.campanha!.id).map(([chave, parcelas]) =>
      ({ id: chave, nome: parcelas[0].campanha!.nome, ...resumir(parcelas, meta) })),
  })).sort((a, b) => b.loja - a.loja || a.id.localeCompare(b.id));
  return { ...resumir(linhas, meta), produtos, meta, periodo, cupomCarrinho: fonte.cupomCarrinho, entrega: fonte.entrega };
}
export type Margem = NonNullable<ReturnType<typeof calcularMargem>>;
export type ProdutoMargem = Margem['produtos'][number];

export function compararMargem(escopo: EscopoMargem, anterior: FonteMargem | null, meta: MetaMargem | null) {
  if (!anterior || !periodoDeApuracaoValido(escopo.periodo) || !periodoDeApuracaoValido(anterior.periodo)
    || anterior.periodo.ate >= escopo.periodo.de) return null;
  const dias = (p: PeriodoVendas) => Date.parse(p.ate) - Date.parse(p.de);
  if (dias(anterior.periodo) !== dias(escopo.periodo)) return null;
  return calcularMargem({ ...escopo, periodo: anterior.periodo }, anterior, meta);
}
