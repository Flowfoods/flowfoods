import { classificarFarolDeCmv, type CortesDoFarol } from './cmv-faixas-campos';
import type { CanalVenda } from './canal-campos';

export const grupos = ['Quebra-cabeças', 'Estrelas', 'Abacaxis', 'Cavalos de batalha'] as const;
export const dimensoes = ['rede', 'loja', 'vitrine', 'setor', 'subsetor', 'canal', 'dia', 'turno', 'itemId'] as const;
export type Dimensao = (typeof dimensoes)[number];
export type Recorte = Partial<Record<Dimensao, readonly string[]>> & { de?: string; ate?: string; popularidadeBp?: number };
export type CortesMatriz = { mixBp: number; contribuicao: number };

/** Linha já reconciliada. Preço efetivo, custo histórico e taxa por unidade em centavos.
 * As unidades e o custo da versão nunca são inferidos de totais da loja. */
export type LinhaEngenharia = Record<Dimensao, string> & {
  id: string;
  nome: string;
  canal: CanalVenda;
  versaoFicha: string | null;
  unidades: number | null;
  preco: number | null;
  custo: number | null;
  taxa: number | null;
  farol: CortesDoFarol | null;
  base: 'ESTIMADA' | 'REALIZADA';
  situacao?: 'CONCLUIDA' | 'CANCELADA';
  fichaIncompleta?: boolean;
};

const inteiro = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0;
type Acumulado = {
  itemId: string; nome: string; base: LinhaEngenharia['base']; unidades: number;
  receita: number; custo: number; taxa: number; farol: CortesDoFarol | null;
  motivo: string | null;
};

function dataDoDia(dia: string) {
  const t = Date.parse(dia + 'T00:00:00Z');
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== dia) throw new RangeError('Data inválida.');
  return t;
}

function noRecorte(l: LinhaEngenharia, filtro: Recorte) {
  return (!filtro.de || l.dia >= filtro.de) && (!filtro.ate || l.dia <= filtro.ate)
    && dimensoes.every(c => c === 'itemId' || !filtro[c]?.length || filtro[c]?.includes(l[c]));
}

function agrupar(linhas: readonly LinhaEngenharia[], filtro: Recorte) {
  const agrupados = new Map<string, Acumulado>();
  const vistos = new Set<string>();
  for (const l of linhas) {
    if (!l.id.trim() || !l.itemId.trim() || !l.rede.trim() || l.rede !== linhas[0].rede || vistos.has(l.id)) {
      throw new Error('Confira a rede e a identidade de cada linha.');
    }
    vistos.add(l.id);
    dataDoDia(l.dia);
    // Destacar um item não muda o denominador nem as referências.
    if (l.situacao === 'CANCELADA' || !noRecorte(l, filtro)) continue;

    const a: Acumulado = agrupados.get(l.itemId) ?? {
      itemId: l.itemId, nome: l.nome, base: l.base, unidades: 0, receita: 0,
      custo: 0, taxa: 0, farol: l.farol, motivo: null,
    };
    agrupados.set(l.itemId, a);
    if (l.unidades === 0) continue;
    if (a.unidades === 0) {
      a.base = l.base;
      a.farol = l.farol;
      a.nome = l.nome;
    }
    if (!inteiro(l.unidades)) a.motivo = 'Quantidade pendente';
    else if (l.fichaIncompleta || !l.versaoFicha?.trim() || !inteiro(l.custo)) a.motivo = 'Custo histórico pendente';
    else if (!inteiro(l.preco) || !inteiro(l.taxa)) a.motivo = 'Preço ou taxa pendente';
    else if (l.base !== a.base) a.motivo = 'Bases estimada e realizada misturadas';
    else {
      a.unidades += l.unidades;
      a.receita += l.preco * l.unidades;
      a.taxa += l.taxa * l.unidades;
      a.custo += l.custo * l.unidades;
      if (![a.unidades, a.receita, a.taxa, a.custo].every(inteiro)) throw new RangeError('Valor fora do intervalo.');
      if ((['aBp', 'bBp', 'cBp', 'dBp'] as const).some(k => a.farol?.[k] !== l.farol?.[k])) a.farol = null;
    }
  }
  return [...agrupados.values()];
}

type Valores = Pick<Acumulado, 'receita' | 'custo' | 'taxa' | 'unidades'>;
const saldo = (a: Valores) => BigInt(a.receita) - BigInt(a.custo) - BigInt(a.taxa);
const somaDasContribuicoes = (itens: readonly Valores[]) => itens.reduce((soma, a) => soma + saldo(a), 0n);
const REGRA_DE_POPULARIDADE_BP = 7000;

/** Coordenadas para exibição. As decisões abaixo usam as frações exatas. */
export function cortesClassicos(elegiveis: readonly Valores[], popularidadeBp = REGRA_DE_POPULARIDADE_BP): CortesMatriz | null {
  if (!inteiro(popularidadeBp) || popularidadeBp > 10000) throw new RangeError('Confira o percentual de popularidade.');
  const unidades = elegiveis.reduce((n, p) => n + p.unidades, 0);
  return unidades > 0 ? {
    mixBp: popularidadeBp / elegiveis.length,
    contribuicao: Number(somaDasContribuicoes(elegiveis)) / unidades,
  } : null;
}

export function calcularMatriz(linhas: readonly LinhaEngenharia[], filtro: Recorte, cortes?: CortesMatriz) {
  const popularidadeBp = filtro.popularidadeBp ?? REGRA_DE_POPULARIDADE_BP;
  if (!inteiro(popularidadeBp) || popularidadeBp > 10000) throw new RangeError('Confira o percentual de popularidade.');
  if ((cortes && (!inteiro(cortes.mixBp) || cortes.mixBp > 10000 || !Number.isSafeInteger(cortes.contribuicao))) ||
      (filtro.de && filtro.ate && filtro.de > filtro.ate)) throw new RangeError('Confira os cortes e o período.');
  if (filtro.de) dataDoDia(filtro.de);
  if (filtro.ate) dataDoDia(filtro.ate);
  const itens = agrupar(linhas, filtro);
  const elegiveis = itens.filter(a => !a.motivo && a.unidades > 0);
  const pendentes = itens.filter(a => a.motivo || !a.unidades).map(a => ({
    itemId: a.itemId, nome: a.nome, motivo: a.motivo ?? 'Sem vendas no período',
  }));
  const unidades = elegiveis.reduce((n, a) => n + a.unidades, 0);
  if (!inteiro(unidades)) throw new RangeError('Quantidade fora do intervalo.');
  const todos = BigInt(unidades);
  const contribuicaoTotal = somaDasContribuicoes(elegiveis);
  const pontos = elegiveis.map(a => {
    const u = BigInt(a.unidades);
    const margem = saldo(a);
    const popular = cortes
      ? u * 10000n >= BigInt(cortes.mixBp) * todos
      : u * 10000n * BigInt(elegiveis.length) >= BigInt(popularidadeBp) * todos;
    const rentavel = cortes ? margem >= BigInt(cortes.contribuicao) * u : margem * todos >= contribuicaoTotal * u;
    const grupo = grupos[(rentavel ? 0 : 2) + (popular ? 1 : 0)];
    const cmv = a.receita > 0 ? { num: BigInt(a.custo) * 10000n, den: BigInt(a.receita) } : null;
    const { faixa } = classificarFarolDeCmv({
      ofertado: true, custoCompleto: true, custoPositivo: a.custo > 0, cmvBp: cmv, motivoSemDados: null,
    }, a.farol);
    return {
      ...a, grupo, faixa, popular, rentavel, cmvBp: cmv ? Number(cmv.num) / Number(cmv.den) : null,
      mixBp: 10000 * a.unidades / unidades, contribuicao: Number(margem) / a.unidades,
    };
  });
  const total = !itens.length || (!unidades && itens.some(a => a.motivo)) ? null : unidades;
  return { pontos, pendentes, total };
}

export type PontoEngenharia = ReturnType<typeof calcularMatriz>['pontos'][number];

/** O primeiro dia de cada amostra é a âncora do seu intervalo de comparação. */
export function periodoAnterior(
  atual: readonly LinhaEngenharia[], anterior: readonly LinhaEngenharia[], filtro: Recorte, cortes?: CortesMatriz,
): ReturnType<typeof calcularMatriz> & { aviso?: string } {
  atual = atual.filter(l => l.situacao !== 'CANCELADA');
  anterior = anterior.filter(l => l.situacao !== 'CANCELADA');
  if (!atual.length || !anterior.length) return calcularMatriz([], filtro, cortes);
  if ([...atual, ...anterior].some(l => l.rede !== atual[0].rede)) throw new Error('Redes diferentes.');
  const inicioAtual = atual.reduce((a, x) => Math.min(a, dataDoDia(x.dia)), Infinity);
  let inicioAnterior = Infinity;
  // Conferir a amostra inteira antes do recorte. O filtro pode ocultar uma sobreposição.
  for (const linha of anterior) {
    const dia = dataDoDia(linha.dia);
    if (dia >= inicioAtual) return {
      ...calcularMatriz([], filtro, cortes),
      aviso: 'O período anterior deve terminar antes do início do período atual.',
    };
    inicioAnterior = Math.min(inicioAnterior, dia);
  }
  const intervalo = inicioAtual - inicioAnterior;
  const deslocar = (dia: string) => new Date(dataDoDia(dia) - intervalo).toISOString().slice(0, 10);
  const passado = {
    ...filtro, dia: filtro.dia?.map(deslocar),
    de: filtro.de && deslocar(filtro.de), ate: filtro.ate && deslocar(filtro.ate),
  };
  const resultado = calcularMatriz(anterior, passado, cortes);
  const a = atual.filter(l => noRecorte(l, filtro));
  const b = anterior.filter(l => noRecorte(l, passado));
  const recusar = (aviso: string) => ({ ...calcularMatriz([], filtro, cortes), aviso });
  if (!a.length || !b.length) return recusar('Faltam dados para comparar os dois períodos.');
  // Duas amostras podem ter a mesma lacuna. Conferir também o calendário
  // solicitado, sem inventar vendas nos dias ausentes. Zero explícito vale.
  const inicio = filtro.de ? dataDoDia(filtro.de) : inicioAtual;
  const fim = filtro.ate ? dataDoDia(filtro.ate) : atual.reduce((max, l) => Math.max(max, dataDoDia(l.dia)), -Infinity);
  const quantidadeDeDias = filtro.dia?.length
    ? new Set(filtro.dia.filter(dia => (!filtro.de || dia >= filtro.de) && (!filtro.ate || dia <= filtro.ate))).size
    : (fim - inicio) / 86_400_000 + 1;
  const dias = new Set(b.filter(l => inteiro(l.unidades)).map(l => l.dia));
  const esperados = new Set(a.filter(l => inteiro(l.unidades)).map(l => deslocar(l.dia)));
  if (dias.size !== quantidadeDeDias || esperados.size !== quantidadeDeDias || [...esperados].some(dia => !dias.has(dia))) {
    return recusar('Falta cobertura de dias para comparar os dois períodos.');
  }
  const escopos = (lista: LinhaEngenharia[], data: (dia: string) => string) => {
    const porItem = new Map<string, Set<string>>();
    const universo = new Set<string>();
    for (const l of lista) {
      // Linhas com zero confirmam cobertura de data, mas não podem
      // igualar origens incompatíveis das vendas efetivamente comparadas.
      if (l.unidades === null || l.unidades === 0) continue;
      const chave = JSON.stringify([data(l.dia), l.loja, l.vitrine, l.setor, l.subsetor, l.canal, l.turno, l.base]);
      universo.add(chave);
      const conjunto = porItem.get(l.itemId) ?? new Set<string>();
      conjunto.add(chave);
      porItem.set(l.itemId, conjunto);
    }
    return { universo, porItem };
  };
  const agora = escopos(a, deslocar), antes = escopos(b, dia => dia);
  const iguais = (x: Set<string>, y: Set<string>) => x.size === y.size && [...x].every(k => y.has(k));
  if (!iguais(agora.universo, antes.universo) || [...agora.porItem].some(([id, origens]) => {
    const par = antes.porItem.get(id);
    return par && !iguais(origens, par);
  })) return recusar('Confira as lojas, vitrines, setores, canais, turnos e bases de contribuição dos dois períodos.');
  return resultado;
}
