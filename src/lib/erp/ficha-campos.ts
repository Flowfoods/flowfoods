/**
 * Ficha técnica (1.2) — a parte PURA (sem banco, sem Next): leitura do
 * formulário (o mesmo leitor serve à planilha), rendimento, custo exato da
 * receita, retrato para o histórico e filtros da lista. Serve ao servidor
 * (`fichas.ts`, `ficha-importar.ts`) e à prévia da tela; o que vale é o que o
 * servidor calcula a partir do texto.
 *
 * Ficha é a RECEITA: Prato (rende N porções) ou Pré-preparo (rende kg, L ou
 * un). Item = insumo + quantidade LÍQUIDA em milésimos da unidade base do
 * insumo, digitada em g/kg, ml/L ou un. O custo nunca é gravado: é a soma
 * exata (fração) de custo de referência × quantidade × fator de correção, e
 * só arredonda na tela. Insumo "Sem preço" deixa o custo INCOMPLETO (nunca
 * vira R$ 0,00).
 *
 * 1.3: o item é um insumo OU um pré-preparo (outra ficha, `subfichaId`), com
 * fator de correção (bruto ÷ líquido: 1,18 = compra 1,18 kg para ter 1 kg
 * limpo). O custo do pré-preparo por unidade (custo da receita ÷ rendimento)
 * entra em cascata em quem o usa (`ficha-cascata.ts`); "incompleto" sobe junto.
 */

import { z } from 'zod';
import { periodoVendas, type PeriodoVendas } from './ficha-vendas';
import { filtrosFaixasCmvCanonicos, lerFiltroDaFaixaDoCmv, valorDoFiltroDaFaixaDoCmv, type FiltroDaFaixaDoCmv } from './cmv-faixas-campos';
import { marcado, nomeObrigatorio, primeiroErroPorCampo, um, type Erros, type Leitura, type Retrato } from './insumo-campos';
import {
  custoDaEmbalagem,
  custoDoUso,
  custoPorUnidade,
  escalaDaSigla,
  formatarFracao,
  formatarQuantidade,
  lerInteiro,
  lerQuantidade,
  lerQuantidadeNa,
  porRendimento,
  somar,
  UNIDADES,
  ZERO,
  type CustoExato,
  type Fracao,
  type Unidade,
} from './unidades';
import { ORDEM_DOS_CANAIS, type CanalVenda } from './canal-campos';
import type { StatusDoCmv } from './cmv-produto-campos';
import { lerValidades, retratoDaValidade, type EntradaDeValidade, type Validades } from './validade';
import { idDeClassificacaoValido, lerClassificacaoDigitada, type ClassificacaoDaFicha } from './ficha-secoes-campos';

export const TIPOS_DE_FICHA = {
  PRATO: 'Prato',
  PRE_PREPARO: 'Pré-preparo',
} as const;
export type TipoFicha = keyof typeof TIPOS_DE_FICHA;

export const LIMITES_DA_FICHA = { nome: 80, descricao: 280, modoPreparo: 4000, itens: 60, passos: 40, passo: 1000 } as const;

/**
 * I.1b (24/10/2026): o insumo que a pessoa acabou de cadastrar a partir da ficha ou da nota entra numa linha. Vai para a primeira
 * linha vazia (`campo` sem valor); sem linha vazia, ganha uma linha nova no fim (até o limite de itens). Se já está numa linha, nada
 * muda. `escolhido` = está numa linha. Quantidade e valor ficam para a pessoa: o cadastro nunca os inventa.
 */
export function colocarInsumoCriado<L extends object, K extends keyof L>(itens: readonly L[], campo: K, id: string, junto: Partial<L>, vazia: L, limite: number): { itens: L[]; escolhido: boolean } {
  if (itens.some((l) => l[campo] === id)) return { itens: [...itens], escolhido: true };
  const novo = { [campo]: id, ...junto } as Partial<L>;
  const vaga = itens.findIndex((l) => !l[campo]);
  if (vaga >= 0) return { itens: itens.map((l, n) => (n === vaga ? { ...l, ...novo } : l)), escolhido: true };
  if (itens.length >= limite) return { itens: [...itens], escolhido: false };
  return { itens: [...itens, { ...vazia, ...novo }], escolhido: true };
}

/**
 * Em que a ficha rende, como a pessoa escolhe na tela: Prato em porções
 * (inteiras); Pré-preparo em kg/g, L/ml ou un. Vira `unidadeRendimento` +
 * milésimos no servidor.
 */
export const RENDE_EM = {
  porcao: { unidade: 'UN', escala: 'base', rotulo: 'porções' },
  kg: { unidade: 'KG', escala: 'base', rotulo: 'kg' },
  g: { unidade: 'KG', escala: 'menor', rotulo: 'g' },
  L: { unidade: 'L', escala: 'base', rotulo: 'L' },
  ml: { unidade: 'L', escala: 'menor', rotulo: 'ml' },
  un: { unidade: 'UN', escala: 'base', rotulo: 'un' },
} as const;
export type RendeEm = keyof typeof RENDE_EM;
export const RENDE_DO_PREPARO: readonly RendeEm[] = ['kg', 'g', 'L', 'ml', 'un'];

/** Insumo como a ficha precisa dele (para converter e custear). */
export interface InsumoDaFicha {
  id: string;
  nome: string;
  unidade: Unidade;
  ativo: boolean;
  conteudoMilesimos: number;
  precoEmbalagemCentavos: number;
  taxaEntregaCentavos: number;
  /**
   * Nome da ficha que PRODUZ este insumo (1.3), quando ele é a face de estoque
   * de um pré-preparo. Na receita vale o pré-preparo (`subfichaId`), nunca o
   * insumo produzido: por ele, o item escaparia da conferência de círculo.
   */
  produzidoPor?: string | null;
  /** I.1b: o tipo do insumo; "material de limpeza e uso" não entra em receita. Ausente (leitura antiga) = ingrediente. */
  tipo?: string;
  /**
   * 1.5: custo exato pela ÚLTIMA nota de compra lançada (anexado na leitura,
   * `compras-custo.ts`). Ausente ou null = sem compra: vale o preço cadastrado.
   */
  ultimaCompra?: CustoExato | null;
}

/** Pré-preparo como o item da ficha precisa dele (1.3): a ficha que pode entrar em outra. */
export interface PreparoDaFicha {
  id: string;
  nome: string;
  tipo: TipoFicha;
  ativa: boolean;
  /** A quantidade do item é na unidade do rendimento dele (2 kg de molho → g/kg). */
  unidadeRendimento: Unidade;
}

export interface ItemDigitado {
  /** O item é um insumo... */
  insumoId?: string;
  /** ...ou um pré-preparo (outra ficha), nunca os dois. */
  subfichaId?: string;
  /** Texto, como digitado ("180", "1,5"): a quantidade LÍQUIDA (limpa). */
  quantidade: string;
  /** Sigla digitada: g, kg, ml, L ou un. */
  unidade: string;
  /** Fator de correção digitado ("1,18"); vazio = 1 (sem perda). */
  fator?: string;
}

/** O que chega do formulário (ou da planilha, já casada com os doCadastro). */
export interface EntradaDaFicha {
  /** Ausente em importações antigas: preservar; presente: validar e resolver na transação da ficha. */
  classificacao?: unknown;
  nome?: unknown;
  tipo?: unknown;
  descricao?: unknown;
  modoPreparo?: unknown;
  /** N.4: as etapas do preparo, na ordem (cada uma um texto). Ausente = nenhuma. */
  passos?: unknown;
  rendimento?: unknown;
  rendimentoUnidade?: unknown;
  itens: ItemDigitado[];
  /**
   * 1.4: em que conservação o item fica e quanto dura em cada uma. Ausente
   * (planilha sem as colunas) = não disse nada: quem grava mantém o que a
   * ficha já tem. Presente sem nenhuma marcada (formulário) = não informada.
   */
  validade?: EntradaDeValidade;
  /** F4: "sim" = consumo imediato. Ausente (planilha) = mantém o que a ficha tem, como a validade. */
  consumoImediato?: unknown;
}

export interface DadosFicha {
  /** Resolvida pelo servidor; ausente apenas nas leituras puras/antigas. */
  classificacao?: ClassificacaoDaFicha;
  nome: string;
  tipo: TipoFicha;
  descricao: string | null;
  modoPreparo: string | null;
  /** N.4: as etapas do preparo, na ordem; vazia = sem etapas (vale o texto anterior, se houver). */
  passosPreparo: string[];
  rendimentoMilesimos: number;
  unidadeRendimento: Unidade;
  itens: ItemDaFicha[];
  /** 1.4: principal + validade por conservação; null = não informada. */
  validades: Validades | null;
  /** F4: sai da cozinha para o cliente sem ser guardado; só com `validades` nula. */
  consumoImediato: boolean;
}

/** F4: a frase quando a ficha marca consumo imediato e também diz onde guarda. */
export const MENSAGEM_CONSUMO_COM_VALIDADE = 'Consumo imediato não fica guardado: desligue os lugares de guarda ou desmarque o consumo imediato.';

export interface ItemDaFicha {
  insumoId: string | null;
  subfichaId: string | null;
  /** Líquida, em milésimos da unidade base do insumo / do rendimento do pré-preparo. */
  quantidadeMilesimos: number;
  /** Bruto ÷ líquido, em milésimos (1000 = sem perda). */
  fatorCorrecaoMilesimos: number;
}

// ------------------------------------------------------- fator de correção

/** 1 a 10: menos que 1 não é perda; mais que 10 é quase certo erro de digitação. */
export const FATOR = { minimo: 1000, maximo: 10_000 } as const;

/**
 * Fator de correção digitado → milésimos. Vazio = 1 (sem perda). Aceita
 * "1,18" e também "1.18" (fator nunca tem milhar).
 */
export function lerFator(t: string | undefined): { ok: true; milesimos: number } | { ok: false; erro: string } {
  const txt = (t ?? '').trim();
  if (!txt) return { ok: true, milesimos: FATOR.minimo };
  const m = lerQuantidade(/^\d+\.\d{1,3}$/.test(txt) ? txt.replace('.', ',') : txt);
  if (m === null) return { ok: false, erro: 'Fator de correção inválido. Ex.: 1,18 (vazio = 1, sem perda).' };
  if (m < FATOR.minimo) return { ok: false, erro: 'O fator de correção começa em 1 (1 = sem perda; 1,18 = compra 1,18 kg para ter 1 kg limpo).' };
  if (m > FATOR.maximo) return { ok: false, erro: 'Fator acima de 10? Confira: é o peso bruto dividido pelo peso limpo.' };
  return { ok: true, milesimos: m };
}

// avoid-ai-design-ignore: CP3 — a seta é de um comentário de exemplo (milésimos para texto), não de botão nem link.
/** 1180 → "1,18"; 1000 → "1". */
export function formatarFator(milesimos: number): string {
  return (milesimos / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

/** Peso bruto (o que se compra/pesa antes de limpar): líquido × fator, arredondado ao milésimo (metade para cima). */
export function quantidadeBruta(liquidaMilesimos: number, fatorMilesimos: number): number {
  return Math.floor((2 * liquidaMilesimos * fatorMilesimos + 1000) / 2000);
}

const texto = (v: unknown) => (typeof v === 'string' ? v : '');

/** Texto livre: espaço sobrando sai, quebra de linha fica (modo de preparo é passo a passo). */
function textoLivre(v: unknown): string | null {
  const t = texto(v)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t || null;
}

const formFicha = z.object({
  nome: nomeObrigatorio(LIMITES_DA_FICHA.nome),
  tipo: z.enum(['PRATO', 'PRE_PREPARO'], { message: 'Escolha se é prato ou pré-preparo.' }),
});

/** Rótulo da linha do item no resumo de erros e na mensagem ("Item 2"). */
export const chaveDoItem = (i: number) => `item-${i}`;
/** N.4: a chave do erro de uma etapa do preparo ("Etapa 3"). */
export const chaveDoPasso = (i: number) => `passo-${i}`;

/** N.4: as etapas como o histórico e a impressão leem: "1. Selar o blend.\n2. Montar." (null = sem etapas). */
export const passosEmTexto = (passos: readonly string[]): string | null => (passos.length ? passos.map((p, i) => `${i + 1}. ${p}`).join('\n') : null);

/**
 * Formulário (ou planilha) → dados prontos para gravar. `insumos` = os do
 * parceiro que a entrada cita (o servidor lê pelo portão: insumo de outro
 * parceiro simplesmente não está no mapa). Insumo desativado só fica se já
 * estava nesta ficha (`jaNaFicha`).
 */
export function lerFormFicha(
  entrada: EntradaDaFicha,
  doCadastro: ReadonlyMap<string, Pick<InsumoDaFicha, 'id' | 'nome' | 'unidade' | 'ativo' | 'produzidoPor' | 'tipo'>>,
  jaNaFicha: ReadonlySet<string> = new Set(),
  opcoes: {
    /** Pré-preparos que a entrada cita, lidos pelo portão (de outro parceiro: não estão aqui). */
    preparos?: ReadonlyMap<string, PreparoDaFicha>;
    /** A própria ficha (edição): não entra nela mesma. */
    propriaId?: string;
  } = {},
): Leitura<DadosFicha> {
  const preparos = opcoes.preparos ?? new Map<string, PreparoDaFicha>();
  const r = formFicha.safeParse({ nome: entrada.nome, tipo: entrada.tipo || 'PRATO' });
  const erros: Erros = r.success ? {} : primeiroErroPorCampo(r.error.issues);
  if (entrada.classificacao !== undefined) {
    const classificacao = lerClassificacaoDigitada(entrada.classificacao);
    if (!classificacao.ok) Object.assign(erros, classificacao.erros);
  }
  const tipo: TipoFicha = r.success ? r.data.tipo : entrada.tipo === 'PRE_PREPARO' ? 'PRE_PREPARO' : 'PRATO';

  const descricao = textoLivre(entrada.descricao)?.replace(/\s+/g, ' ') ?? null;
  if (descricao && descricao.length > LIMITES_DA_FICHA.descricao) {
    erros.descricao = `Descrição comercial curta: até ${LIMITES_DA_FICHA.descricao} letras (o passo a passo vai no modo de preparo).`;
  }
  const modoPreparo = textoLivre(entrada.modoPreparo);
  if (modoPreparo && modoPreparo.length > LIMITES_DA_FICHA.modoPreparo) {
    erros.modoPreparo = `Modo de preparo longo demais (máx. ${LIMITES_DA_FICHA.modoPreparo} letras).`;
  }
  // N.4: etapas na ordem em que vieram; etapa em branco não é etapa (nem erro).
  const passosPreparo = (Array.isArray(entrada.passos) ? entrada.passos : []).map((p) => textoLivre(p)).filter((p): p is string => !!p);
  if (passosPreparo.length > LIMITES_DA_FICHA.passos) erros.passos = `Até ${LIMITES_DA_FICHA.passos} etapas no modo de preparo.`;
  passosPreparo.forEach((p, i) => {
    if (p.length > LIMITES_DA_FICHA.passo) erros[chaveDoPasso(i)] = `Etapa ${i + 1} longa demais (máx. ${LIMITES_DA_FICHA.passo} letras): divida em duas.`;
  });

  // Rendimento.
  const rendeEm = tipo === 'PRATO' ? 'porcao' : um(entrada.rendimentoUnidade, RENDE_DO_PREPARO);
  const rendeTxt = texto(entrada.rendimento).trim() || (tipo === 'PRATO' ? '1' : '');
  let rendimentoMilesimos: number | null = null;
  if (!rendeEm) erros.rendimento = 'Diga em que o pré-preparo rende: kg, g, L, ml ou un.';
  else if (!rendeTxt) erros.rendimento = 'Diga quanto a receita rende. Ex.: 2,5 kg.';
  else if (rendeEm === 'porcao') {
    const n = lerInteiro(rendeTxt);
    if (n === null || n === 0) erros.rendimento = 'Porções em número inteiro, maior que zero. Ex.: 1 ou 4.';
    else if (n > 1000) erros.rendimento = 'Mais de 1.000 porções? Confira o número.';
    else rendimentoMilesimos = n * 1000;
  } else {
    const { unidade, escala } = RENDE_EM[rendeEm];
    const q = lerQuantidadeNa(rendeTxt, unidade, escala);
    if (q === null) erros.rendimento = escala === 'menor' ? `Em ${RENDE_EM[rendeEm].rotulo}, só números inteiros.` : 'Rendimento inválido. Ex.: 2,5.';
    else if (q === 0) erros.rendimento = 'O rendimento precisa ser maior que zero.';
    else rendimentoMilesimos = q;
  }

  // Itens.
  const itens: DadosFicha['itens'] = [];
  const vistos = new Map<string, number>();
  if (entrada.itens.length === 0) erros.itens = 'Inclua pelo menos um insumo ou pré-preparo na ficha.';
  if (entrada.itens.length > LIMITES_DA_FICHA.itens) erros.itens = `Até ${LIMITES_DA_FICHA.itens} itens por ficha.`;
  entrada.itens.slice(0, LIMITES_DA_FICHA.itens).forEach((item, i) => {
    const chave = chaveDoItem(i);
    let alvo: { chave: string; id: string; nome: string; unidade: Unidade; preparo: boolean };
    if (item.subfichaId) {
      const p = preparos.get(item.subfichaId);
      if (!p) return void (erros[chave] = 'Pré-preparo não encontrado neste cadastro.');
      if (p.id === opcoes.propriaId) return void (erros[chave] = 'Uma ficha não entra nela mesma.');
      if (p.tipo !== 'PRE_PREPARO') return void (erros[chave] = `“${p.nome}” é prato: só pré-preparo entra em outra ficha.`);
      if (!p.ativa && !jaNaFicha.has(p.id)) return void (erros[chave] = `“${p.nome}” está desativado: reative em Fichas técnicas para usar.`);
      alvo = { chave: `f:${p.id}`, id: p.id, nome: p.nome, unidade: p.unidadeRendimento, preparo: true };
    } else {
      const insumo = item.insumoId ? doCadastro.get(item.insumoId) : undefined;
      if (!item.insumoId) return void (erros[chave] = 'Escolha o insumo ou o pré-preparo.');
      if (!insumo) return void (erros[chave] = 'Insumo não encontrado neste cadastro.');
      if (insumo.produzidoPor) {
        return void (erros[chave] = `“${insumo.nome}” é o pré-preparo “${insumo.produzidoPor}”: escolha-o em “Pré-preparos”, não em “Insumos”.`);
      }
      if (insumo.tipo === 'MATERIAL' && !jaNaFicha.has(insumo.id)) {
        return void (erros[chave] = `“${insumo.nome}” é material de limpeza e uso: não entra em ficha técnica. Em Insumos, o tipo dele diz isso.`);
      }
      if (!insumo.ativo && !jaNaFicha.has(insumo.id)) {
        return void (erros[chave] = `“${insumo.nome}” está desativado: reative em Insumos para usar.`);
      }
      alvo = { chave: `i:${insumo.id}`, id: insumo.id, nome: insumo.nome, unidade: insumo.unidade, preparo: false };
    }
    const repetido = vistos.get(alvo.chave);
    if (repetido !== undefined) return void (erros[chave] = `“${alvo.nome}” já está na ficha (item ${repetido + 1}).`);
    vistos.set(alvo.chave, i);
    const u = UNIDADES[alvo.unidade];
    const escala = escalaDaSigla(item.unidade, alvo.unidade);
    if (!escala) {
      const aceitas = alvo.unidade === 'UN' ? 'un' : `${u.menor} ou ${u.sigla}`;
      return void (erros[chave] = `“${alvo.nome}” ${alvo.preparo ? 'rende' : 'é medido'} em ${u.nome.toLowerCase()}: use ${aceitas}.`);
    }
    const qTxt = item.quantidade.trim();
    const q = qTxt ? lerQuantidadeNa(qTxt, alvo.unidade, escala) : null;
    if (!qTxt) return void (erros[chave] = `Diga quanto de “${alvo.nome}” vai na receita.`);
    if (q === null) {
      return void (erros[chave] =
        escala === 'menor' ? `Em ${u.menor}, só números inteiros (1 ${u.menor} é o menor passo).` : 'Quantidade inválida. Ex.: 180 ou 0,5.');
    }
    if (q === 0) return void (erros[chave] = 'A quantidade precisa ser maior que zero.');
    const fator = lerFator(item.fator);
    if (!fator.ok) return void (erros[chave] = fator.erro);
    itens.push({
      insumoId: alvo.preparo ? null : alvo.id,
      subfichaId: alvo.preparo ? alvo.id : null,
      quantidadeMilesimos: q,
      fatorCorrecaoMilesimos: fator.milesimos,
    });
  });

  // Validade por conservação (1.4): opcional; marcada exige quanto dura.
  const v = entrada.validade ? lerValidades(entrada.validade, 'ficha') : ({ ok: true, validades: null } as const);
  if (!v.ok) Object.assign(erros, v.erros);

  // F4: consumo imediato é a ausência de guarda, não um lugar a mais.
  const consumoImediato = marcado(entrada.consumoImediato) || entrada.consumoImediato === 'sim' || entrada.consumoImediato === true;
  if (consumoImediato && v.ok && v.validades) erros.consumoImediato = MENSAGEM_CONSUMO_COM_VALIDADE;

  if (!r.success || rendimentoMilesimos === null || !v.ok || Object.keys(erros).length > 0) return { ok: false, erros };
  return {
    ok: true,
    dados: {
      nome: r.data.nome,
      tipo,
      descricao,
      modoPreparo,
      passosPreparo,
      rendimentoMilesimos,
      unidadeRendimento: RENDE_EM[rendeEm!].unidade,
      itens,
      validades: v.validades,
      consumoImediato,
    },
  };
}

// ------------------------------------------------------------ rendimento

/** "1 porção", "4 porções", "2,5 kg", "750 ml". */
export function formatarRendimento(milesimos: number, unidade: Unidade, tipo: TipoFicha): string {
  if (tipo === 'PRATO' && unidade === 'UN') {
    const n = milesimos / 1000;
    return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${n === 1 ? 'porção' : 'porções'}`;
  }
  return formatarQuantidade(milesimos, unidade);
}

/** "por porção", "por kg", "por L", "por un": o custo de uma unidade de rendimento. */
export function porUnidadeDeRendimento(unidade: Unidade, tipo: TipoFicha): string {
  return tipo === 'PRATO' && unidade === 'UN' ? 'por porção' : `por ${UNIDADES[unidade].sigla}`;
}

/** Rendimento gravado → o que volta para o campo (texto + em que rende). */
export function rendimentoParaCampo(milesimos: number, unidade: Unidade, tipo: TipoFicha): { texto: string; em: RendeEm } {
  if (tipo === 'PRATO') return { texto: String(Math.trunc(milesimos / 1000)), em: 'porcao' };
  const menor = unidade !== 'UN' && milesimos < 1000;
  const em: RendeEm = unidade === 'KG' ? (menor ? 'g' : 'kg') : unidade === 'L' ? (menor ? 'ml' : 'L') : 'un';
  if (menor) return { texto: String(milesimos), em };
  const inteiro = Math.trunc(milesimos / 1000);
  const resto = milesimos % 1000;
  return { texto: `${inteiro}${resto ? ',' + String(resto).padStart(3, '0').replace(/0+$/, '') : ''}`, em };
}

/** Item gravado → campo: 180 milésimos de KG = "180" g; 1500 = "1,5" kg; un = "2" un. */
export function itemParaCampo(milesimos: number, unidade: Unidade): { quantidade: string; unidade: string } {
  const u = UNIDADES[unidade];
  if (unidade !== 'UN' && milesimos < 1000) return { quantidade: String(milesimos), unidade: u.menor };
  const inteiro = Math.trunc(milesimos / 1000);
  const resto = milesimos % 1000;
  return { quantidade: `${inteiro}${resto ? ',' + String(resto).padStart(3, '0').replace(/0+$/, '') : ''}`, unidade: u.sigla };
}

// ----------------------------------------------------------------- custo

export interface ItemParaCusto {
  nome: string;
  quantidadeMilesimos: number;
  fatorCorrecaoMilesimos: number;
  /** Custo de referência do insumo; null = "Sem preço". */
  custo: CustoExato | null;
  /** Pré-preparo (1.3): o custo DELE, já calculado (o item usa o custo por unidade de rendimento). */
  preparo?: Pick<CustoDaFicha, 'porRendimento' | 'faltaPreco'>;
}

export interface CustoDaFicha {
  /** Soma exata dos itens COM preço (o pré-preparo incompleto entra com a parte que tem). */
  total: Fracao;
  /** Total ÷ rendimento (uma porção, 1 kg...). */
  porRendimento: Fracao;
  /** Custo de cada item, na ordem; null = insumo sem preço. */
  itens: (Fracao | null)[];
  /** Insumos DESTA receita sem preço. */
  semPreco: string[];
  /** Pré-preparos desta receita com custo incompleto (entram com o parcial). */
  preparosIncompletos: string[];
  /** Todos os insumos sem preço, até o fundo da cascata (sem repetir). Com algum, o custo é INCOMPLETO. */
  faltaPreco: string[];
}

export const custoIncompleto = (c: Pick<CustoDaFicha, 'faltaPreco'>) => c.faltaPreco.length > 0;

/** O acumulador começa em zero, mesmo sem composição ou com todos os preços ausentes. */
export function motivoSemSubtotal(c: CustoDaFicha): string | null {
  if (c.total.num !== 0n) return null;
  if (c.itens.length === 0 || c.faltaPreco.includes('composição pendente')) return 'Composição pendente';
  return custoIncompleto(c) ? 'Custo não informado' : null;
}

/**
 * Custo de referência do insumo: o da última compra lançada (1.5, decisão 65)
 * ou, sem compra, o preço cadastrado da embalagem padrão (1.1). É a única
 * porta da cascata para o preço do insumo.
 */
export function custoDoInsumo(
  i: Pick<InsumoDaFicha, 'precoEmbalagemCentavos' | 'taxaEntregaCentavos' | 'conteudoMilesimos' | 'ultimaCompra'>,
): CustoExato | null {
  if (i.ultimaCompra) return i.ultimaCompra;
  return custoDaEmbalagem(i.precoEmbalagemCentavos, i.taxaEntregaCentavos, i.conteudoMilesimos);
}

/**
 * Custo da receita: Σ custo por unidade × quantidade líquida × fator, em
 * fração exata, e o custo de uma unidade de rendimento. Nada se arredonda
 * aqui. Item de pré-preparo usa o custo dele por unidade de rendimento.
 */
export function custoDaFicha(itens: readonly ItemParaCusto[], rendimentoMilesimos: number): CustoDaFicha {
  let total = ZERO;
  const semPreco: string[] = [];
  const preparosIncompletos: string[] = [];
  const faltaPreco = new Set<string>();
  const porItem = itens.map((i) => {
    if (i.preparo) {
      if (custoIncompleto(i.preparo)) {
        preparosIncompletos.push(i.nome);
        i.preparo.faltaPreco.forEach((n) => faltaPreco.add(n));
      }
      const v = custoDoUso(i.preparo.porRendimento, i.quantidadeMilesimos, i.fatorCorrecaoMilesimos);
      total = somar(total, v);
      return v;
    }
    if (!i.custo) {
      semPreco.push(i.nome);
      faltaPreco.add(i.nome);
      return null;
    }
    const v = custoDoUso(custoPorUnidade(i.custo), i.quantidadeMilesimos, i.fatorCorrecaoMilesimos);
    total = somar(total, v);
    return v;
  });
  return { total, porRendimento: porRendimento(total, rendimentoMilesimos), itens: porItem, semPreco, preparosIncompletos, faltaPreco: [...faltaPreco] };
}

const citar = (nomes: readonly string[]) =>
  nomes.length === 1 ? `“${nomes[0]}”` : `${nomes.slice(0, -1).map((n) => `“${n}”`).join(', ')} e “${nomes[nomes.length - 1]}”`;

/**
 * A conta da ficha, por extenso: "R$ 12,34 ÷ 4 porções = R$ 3,09 por porção".
 * Incompleto: diz que é parcial e o que falta, inclusive dentro do pré-preparo.
 */
export function contaDaFicha(c: CustoDaFicha, rendimentoMilesimos: number, unidade: Unidade, tipo: TipoFicha): string {
  const motivo = motivoSemSubtotal(c);
  if (motivo) return motivo;
  const conta = `${formatarFracao(c.total)} ÷ ${formatarRendimento(rendimentoMilesimos, unidade, tipo)} = ${formatarFracao(c.porRendimento)} ${porUnidadeDeRendimento(unidade, tipo)}`;
  if (!custoIncompleto(c)) return conta;
  const partes: string[] = [];
  if (c.semPreco.length > 0) partes.push(`sem contar ${c.semPreco.length === 1 ? `“${c.semPreco[0]}”` : `${c.semPreco.length} insumos`} (sem preço)`);
  if (c.preparosIncompletos.length > 0) {
    const dentro = c.faltaPreco.filter((n) => !c.semPreco.includes(n));
    partes.push(`${citar(c.preparosIncompletos)} com custo incompleto${dentro.length ? ` (falta preço em ${citar(dentro)})` : ''}`);
  }
  return `${conta}, ${partes.join('; ')}.`;
}

// ------------------------------------------------------------- histórico

/**
 * "Pão brioche 1 un · Cebola 100 g (fator 1,18) · Molho cheddar 40 g": os
 * itens numa frase, na ordem da ficha. O fator só aparece quando há perda.
 */
export function itensEmTexto(itens: readonly { nome: string; unidade: Unidade; quantidadeMilesimos: number; fatorCorrecaoMilesimos?: number }[]): string {
  return itens
    .map((i) => {
      const f = i.fatorCorrecaoMilesimos ?? FATOR.minimo;
      return `${i.nome} ${formatarQuantidade(i.quantidadeMilesimos, i.unidade)}${f !== FATOR.minimo ? ` (fator ${formatarFator(f)})` : ''}`;
    })
    .join(' · ');
}

/**
 * O que vai para o histórico de uma ficha: os campos que a pessoa mexe, em
 * texto legível (rendimento "4 porções", itens numa frase). A foto entra pelo
 * nome do arquivo (trocar a foto é mudança; a tela diz "foto nova"). O custo
 * não entra: é derivado dos doCadastro, que têm o próprio histórico de preço.
 */
export function retratoDaFicha(
  d: DadosFicha,
  doCadastro: ReadonlyMap<string, { nome: string; unidade: Unidade }>,
  fotoArquivo: string | null,
  preparos: ReadonlyMap<string, { nome: string; unidadeRendimento: Unidade }> = new Map(),
): Retrato {
  return {
    nome: d.nome,
    ...(d.classificacao ? { secaoId: d.classificacao.secao?.id ?? null, secao: d.classificacao.secao?.nome ?? null, subsecaoId: d.classificacao.subsecao?.id ?? null, subsecao: d.classificacao.subsecao?.nome ?? null } : {}),
    tipo: d.tipo,
    rendimento: formatarRendimento(d.rendimentoMilesimos, d.unidadeRendimento, d.tipo),
    descricao: d.descricao,
    modoPreparo: d.modoPreparo,
    passos: passosEmTexto(d.passosPreparo),
    foto: fotoArquivo,
    conservacao: d.validades?.principal ?? null,
    validade: retratoDaValidade(d.validades),
    consumoImediato: d.consumoImediato ? 'sim' : null,
    itens: itensEmTexto(
      d.itens.map((i) => {
        const p = i.subfichaId ? preparos.get(i.subfichaId) : undefined;
        const ins = i.insumoId ? doCadastro.get(i.insumoId) : undefined;
        return {
          nome: p?.nome ?? ins?.nome ?? '?',
          unidade: p?.unidadeRendimento ?? ins?.unidade ?? 'UN',
          quantidadeMilesimos: i.quantidadeMilesimos,
          fatorCorrecaoMilesimos: i.fatorCorrecaoMilesimos,
        };
      }),
    ),
  };
}

// --------------------------------------------------------- filtros da lista

export type SituacaoDaFicha = 'ativas' | 'desativadas' | 'todas';

export interface FiltrosDeFicha {
  /** Só para vendas conciliadas. O custo e o preço da ficha são os atuais. */
  periodoVendas?: PeriodoVendas;
  q: string;
  tipo: TipoFicha | null;
  situacao: SituacaoDaFicha;
  /** Só fichas com custo incompleto (insumo "Sem preço", inclusive dentro de pré-preparo). */
  incompleto: boolean;
  /** Preço de venda a definir em algum canal ofertado com custo e meta disponíveis. */
  precoPendente?: boolean;
  /** OR de pares explícitos; aplicado antes da paginação, só para quem vê preços. */
  cmv: FiltroDoCmv[];
  /** OR neste grupo; AND com o grupo de comparação com a meta. */
  faixasCmv: FiltroDaFaixaDoCmv[];
  secao: string | null;
  subsecao: string | null;
  pagina: number;
}

export interface FiltroDoCmv {
  canal: CanalVenda;
  status: StatusDoCmv;
}

export const STATUS_DO_FILTRO_DE_CMV: readonly StatusDoCmv[] = ['acima', 'dentro', 'semDados', 'naoOfertado'];

/** `IFOOD-acima` → { canal, status }; qualquer outra coisa → null. */
export function lerFiltroDoCmv(v: string | undefined): FiltroDoCmv | null {
  const partes = (v ?? '').split('-');
  if (partes.length !== 2) return null;
  const [canal, status] = partes;
  const c = ORDEM_DOS_CANAIS.find((x) => x === canal);
  const st = STATUS_DO_FILTRO_DE_CMV.find((x) => x === status);
  return c && st ? { canal: c, status: st } : null;
}

export const valorDoFiltroDoCmv = (f: FiltroDoCmv): string => `${f.canal}-${f.status}`;

export const FICHAS_POR_PAGINA = 50;

export const FILTROS_DE_FICHA_PADRAO: FiltrosDeFicha = { q: '', tipo: null, situacao: 'ativas', incompleto: false, cmv: [], faixasCmv: [], secao: null, subsecao: null, pagina: 1 };

export function filtrosDaFichaPermitidos(f: FiltrosDeFicha, verPrecos: boolean): FiltrosDeFicha {
  if (verPrecos) return f;
  const permitidos = { ...f, incompleto: false, cmv: [], faixasCmv: [] };
  delete permitidos.periodoVendas;
  delete permitidos.precoPendente;
  return permitidos;
}

export function filtrosCmvCanonicos(valores: readonly FiltroDoCmv[]): FiltroDoCmv[] {
  const presentes = new Set(valores.map(valorDoFiltroDoCmv));
  return ORDEM_DOS_CANAIS.flatMap(canal => STATUS_DO_FILTRO_DE_CMV.flatMap(status => presentes.has(`${canal}-${status}`) ? [{ canal, status }] : []));
}

export function lerFiltrosDeFicha(sp: Record<string, string | string[] | undefined> | URLSearchParams): FiltrosDeFicha {
  const todos = (k: string): string[] => sp instanceof URLSearchParams ? sp.getAll(k) : Array.isArray(sp[k]) ? sp[k] : sp[k] === undefined ? [] : [sp[k]];
  const v = (k: string) => todos(k)[0];
  // Um ID malformado preserva um recorte vazio, nunca amplia silenciosamente para todas as fichas.
  const id = (s: string | undefined) => !s ? null : s === 'sem' || idDeClassificacaoValido(s) ? s : '!invalido';
  const secao = id(v('secao'));
  const pagina = Number(v('pagina'));
  const periodo = periodoVendas(v('vendasDe'), v('vendasAte'));
  return {
    ...(periodo ? { periodoVendas: periodo } : {}),
    q: (v('q') ?? '').trim().slice(0, 80),
    tipo: um(v('tipo'), Object.keys(TIPOS_DE_FICHA) as TipoFicha[]),
    situacao: um(v('situacao'), ['ativas', 'desativadas', 'todas'] as const) ?? 'ativas',
    incompleto: marcado(v('custo')) || v('custo') === 'incompleto',
    ...(v('preco') === 'pendente' ? { precoPendente: true } : {}),
    cmv: filtrosCmvCanonicos(todos('cmv').flatMap(s => { const par = lerFiltroDoCmv(s); return par ? [par] : []; })),
    faixasCmv: filtrosFaixasCmvCanonicos(todos('faixaCmv').flatMap(s => { const par = lerFiltroDaFaixaDoCmv(s); return par ? [par] : []; })),
    secao,
    subsecao: secao && secao !== 'sem' ? id(v('subsecao')) : null,
    pagina: Number.isSafeInteger(pagina) && pagina > 0 ? pagina : 1,
  };
}

export function queryDosFiltrosDeFicha(f: FiltrosDeFicha): string {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.tipo) p.set('tipo', f.tipo);
  if (f.situacao !== 'ativas') p.set('situacao', f.situacao);
  if (f.incompleto) p.set('custo', 'incompleto');
  if (f.precoPendente) p.set('preco', 'pendente');
  for (const par of filtrosCmvCanonicos(f.cmv)) p.append('cmv', valorDoFiltroDoCmv(par));
  for (const par of filtrosFaixasCmvCanonicos(f.faixasCmv ?? [])) p.append('faixaCmv', valorDoFiltroDaFaixaDoCmv(par));
  if (f.periodoVendas) {
    p.set('vendasDe', f.periodoVendas.de);
    p.set('vendasAte', f.periodoVendas.ate);
  }
  if (f.secao) p.set('secao', f.secao);
  if (f.secao && f.secao !== 'sem' && f.subsecao) p.set('subsecao', f.subsecao);
  if (f.pagina > 1) p.set('pagina', String(f.pagina));
  return p.toString();
}

/** F4: o "de onde eu vim" da lista de fichas, dado de fora: só os filtros que a lista conhece sobrevivem. */
export function deSeguroDaFicha(valor: unknown, verPrecos = true): string {
  // Cabe todos os pares legais atuais/futuros e nomes codificados; rejeita excesso, não corta pares.
  if (typeof valor !== 'string' || valor.length > 8192) return '';
  return queryDosFiltrosDeFicha(filtrosDaFichaPermitidos(lerFiltrosDeFicha(new URLSearchParams(valor)), verPrecos));
}

export function temFiltroDeFicha(f: FiltrosDeFicha): boolean {
  return !!(f.q || f.tipo || f.situacao !== 'ativas' || f.incompleto || f.precoPendente || f.cmv.length || f.faixasCmv?.length || f.secao || f.subsecao);
}
