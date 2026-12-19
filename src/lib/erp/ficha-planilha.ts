/**
 * Planilha de fichas técnicas (1.2) — a parte PURA: ler o CSV, agrupar as
 * linhas por ficha e casar cada linha com um insumo do parceiro. Nada aqui
 * grava; quem grava é `ficha-importar.ts`, que usa o MESMO leitor do
 * formulário (`lerFormFicha`).
 *
 * Formato (o modelo para baixar está em `public/modelos/fichas-tecnicas.csv`):
 * UMA LINHA POR INSUMO; as colunas da ficha (tipo, rende, descrição, modo de
 * preparo) basta preencher numa linha da ficha.
 *
 *   ficha;tipo;rende;unidade_rende;descricao;modo_de_preparo;insumo;quantidade;unidade
 *
 * 1.3: "insumo" pode ser o nome de um pré-preparo já cadastrado (vira item de
 * pré-preparo, com o custo em cascata). "fator" (fator de correção da linha,
 * 1,18; vazio = 1) saiu do modelo e da tela da ficha, mas planilha antiga que
 * ainda traz a coluna continua lida do mesmo jeito. Sem a coluna, preserva-se
 * o fator do ingrediente já presente na mesma ficha.
 *
 * 1.4 (colunas opcionais, da ficha): `conservacao` (a principal: seco,
 * pista fria, pista quente, refrigerado, congelado) e `validade_seco`,
 * `validade_pista_fria`, `validade_pista_quente`, `validade_refrigerado`,
 * `validade_congelado` ("3 dias", "3", "12 h"; só número
 * = dias). Planilha sem essas colunas, ou com elas vazias, não mexe na validade
 * da ficha; com alguma preenchida, a ficha passa a ter exatamente aquelas.
 *
 * Aceita `;` (Excel em português) ou `,`, aspas no padrão CSV (modo de
 * preparo com quebra de linha), cabeçalho com ou sem acento, UTF-8 ou
 * Windows-1252 (o "CSV" do Excel brasileiro). Linha vazia é pulada.
 */

import { RENDE_DO_PREPARO, type EntradaDaFicha, type RendeEm, type TipoFicha } from './ficha-campos';
import {
  CONSERVACOES,
  lerConservacaoDaPlanilha,
  lerValidadeDaPlanilha,
  ORDEM_DAS_CONSERVACOES,
  validadeParaCampo,
  type Conservacao,
  type EntradaDeValidade,
} from './validade';

/**
 * 256 KB: ~5000 linhas de ficha. Também mantém o envio da confirmação (o
 * texto, em UTF-8, até o dobro) abaixo do limite padrão de 1 MB das server
 * actions — o limite global de 9 MB saiu na 1.3 (a foto tem rota própria).
 */
export const LIMITE_DA_PLANILHA = 256 * 1024;
export const LIMITE_DE_LINHAS = 5000;
/**
 * Fichas por arquivo (herança da 1.2): a importação grava tudo numa transação
 * com os insumos travados; 5000 fichas levavam ~26 s de 30. Com 300, fica na
 * casa de 2 s e a planilha grande é dividida, com a mensagem dizendo isso.
 */
export const LIMITE_DE_FICHAS = 300;

export interface ErroDeLinha {
  linha: number;
  mensagem: string;
}

/** Bytes do arquivo → texto: UTF-8 se for válido, senão Windows-1252. Tira o BOM. */
export function decodificarPlanilha(bytes: Uint8Array): string {
  let t: string;
  try {
    t = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    t = new TextDecoder('windows-1252').decode(bytes);
  }
  return t.replace(/^﻿/, '');
}

/** Registros do CSV, cada um com a linha do arquivo em que começa (1 = cabeçalho). */
export function lerCsv(texto: string): { linha: number; campos: string[] }[] {
  const primeira = texto.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primeira.match(/;/g)?.length ?? 0) >= (primeira.match(/,/g)?.length ?? 0) ? ';' : ',';
  const registros: { linha: number; campos: string[] }[] = [];
  let campos: string[] = [];
  let campo = '';
  let aspas = false;
  let linha = 1;
  let inicio = 1;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else {
        if (c === '\n') linha++;
        campo += c;
      }
      continue;
    }
    if (c === '"' && campo === '') aspas = true;
    else if (c === sep) {
      campos.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      campos.push(campo);
      registros.push({ linha: inicio, campos });
      campos = [];
      campo = '';
      linha++;
      inicio = linha;
    } else campo += c;
  }
  if (campo !== '' || campos.length > 0) {
    campos.push(campo);
    registros.push({ linha: inicio, campos });
  }
  return registros;
}

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

const COLUNAS = {
  ficha: ['ficha', 'nome da ficha', 'receita', 'prato'],
  tipo: ['tipo'],
  rende: ['rende', 'rendimento'],
  unidadeRende: ['unidade rende', 'unidade do rendimento', 'rende em', 'unidade rendimento'],
  descricao: ['descricao'],
  modoPreparo: ['modo de preparo', 'modo preparo', 'preparo'],
  insumo: ['insumo', 'ingrediente'],
  quantidade: ['quantidade', 'qtd', 'qtde'],
  unidade: ['unidade', 'medida'],
  fator: ['fator', 'fator de correcao', 'fator correcao', 'fc'],
  conservacao: ['conservacao', 'conservacao principal'],
  validadeSeco: ['validade seco', 'validade ambiente', 'validade seco ambiente'],
  validadePistaFria: ['validade pista fria', 'validade pista'],
  validadePistaQuente: ['validade pista quente', 'validade banho maria'],
  validadeRefrigerado: ['validade refrigerado', 'validade geladeira'],
  validadeCongelado: ['validade congelado', 'validade freezer'],
} as const;
const COLUNA_DA_CONSERVACAO = {
  SECO: 'validadeSeco',
  PISTA_FRIA: 'validadePistaFria',
  PISTA_QUENTE: 'validadePistaQuente',
  REFRIGERADO: 'validadeRefrigerado',
  CONGELADO: 'validadeCongelado',
} as const satisfies Record<Conservacao, string>;
type Coluna = keyof typeof COLUNAS;
const OBRIGATORIAS: Coluna[] = ['ficha', 'insumo', 'quantidade', 'unidade'];

export const CABECALHO_DO_MODELO =
  'ficha;tipo;rende;unidade_rende;descricao;modo_de_preparo;insumo;quantidade;unidade;conservacao;validade_seco;validade_pista_fria;validade_pista_quente;validade_refrigerado;validade_congelado';

/** Uma ficha como veio na planilha, ainda com nomes de insumo (texto). */
export interface FichaDaPlanilha {
  nome: string;
  primeiraLinha: number;
  linhas: number[];
  tipo: TipoFicha;
  rende: string;
  rendeEm: RendeEm | '';
  descricao: string;
  modoPreparo: string;
  itens: { linha: number; insumo: string; quantidade: string; unidade: string; fator?: string }[];
  /** 1.4: o que a planilha disse da validade (vazio = não disse). Minutos por conservação. */
  validade: { principal: Conservacao | null; minutos: Partial<Record<Conservacao, number>> };
  erros: ErroDeLinha[];
}

export interface LeituraDaPlanilha {
  fichas: FichaDaPlanilha[];
  /** Erros que não são de uma ficha (cabeçalho, linha sem nome de ficha). */
  erros: ErroDeLinha[];
  linhasLidas: number;
}

function lerTipo(v: string): TipoFicha | null {
  const t = semAcento(v).replace(/[-_]/g, ' ');
  if (t === '' || t === 'prato') return 'PRATO';
  if (t === 'pre preparo' || t === 'preparo' || t === 'prepreparo') return 'PRE_PREPARO';
  return null;
}

function lerRendeEm(v: string, tipo: TipoFicha): RendeEm | '' | null {
  const t = semAcento(v);
  if (tipo === 'PRATO') return ['', 'porcao', 'porcoes', 'un', 'porc'].includes(t) ? 'porcao' : null;
  if (t === '') return '';
  const mapa: Record<string, RendeEm> = { kg: 'kg', quilo: 'kg', g: 'g', grama: 'g', gramas: 'g', l: 'L', litro: 'L', litros: 'L', ml: 'ml', un: 'un', unidade: 'un', unidades: 'un' };
  const r = mapa[t];
  return r && RENDE_DO_PREPARO.includes(r) ? r : null;
}

/** Sigla da quantidade do item, como o leitor da ficha entende (g, kg, ml, L, un). */
function siglaDaPlanilha(v: string): string {
  const t = semAcento(v).replace(/\.$/, '');
  const mapa: Record<string, string> = {
    g: 'g', gr: 'g', grama: 'g', gramas: 'g',
    kg: 'kg', quilo: 'kg', quilos: 'kg', kilo: 'kg',
    ml: 'ml', mililitro: 'ml', mililitros: 'ml',
    l: 'L', lt: 'L', litro: 'L', litros: 'L',
    un: 'un', und: 'un', unid: 'un', unidade: 'un', unidades: 'un', u: 'un',
  };
  return mapa[t] ?? v.trim();
}

const limpo = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * CSV → fichas agrupadas pelo nome (as linhas de uma ficha não precisam vir
 * juntas). Campo da ficha preenchido em duas linhas com valores diferentes é
 * erro na segunda. Ficha com qualquer erro não entra na importação.
 */
export function lerPlanilhaDeFichas(texto: string): LeituraDaPlanilha {
  const registros = lerCsv(texto);
  const erros: ErroDeLinha[] = [];
  if (registros.length === 0) return { fichas: [], erros: [{ linha: 1, mensagem: 'A planilha está vazia.' }], linhasLidas: 0 };
  if (registros.length > LIMITE_DE_LINHAS + 1) {
    return { fichas: [], erros: [{ linha: 1, mensagem: `Mais de ${LIMITE_DE_LINHAS} linhas: divida em arquivos menores.` }], linhasLidas: 0 };
  }

  const [cabecalho, ...corpo] = registros;
  const posicao = new Map<Coluna, number>();
  cabecalho.campos.forEach((nome, i) => {
    const n = semAcento(nome).replace(/[_]+/g, ' ').replace(/\s+/g, ' ');
    for (const [col, nomes] of Object.entries(COLUNAS) as [Coluna, readonly string[]][]) {
      if (nomes.includes(n) && !posicao.has(col)) posicao.set(col, i);
    }
  });
  const faltam = OBRIGATORIAS.filter((c) => !posicao.has(c));
  if (faltam.length > 0) {
    return {
      fichas: [],
      erros: [{ linha: 1, mensagem: `Faltam as colunas ${faltam.join(', ')} no cabeçalho. Use o modelo para baixar.` }],
      linhasLidas: 0,
    };
  }

  const porNome = new Map<string, FichaDaPlanilha>();
  // Tipo e unidade do rendimento já vistos por ficha (a primeira linha que preenche vale).
  const tipoVisto = new Map<string, TipoFicha>();
  const emVisto = new Map<string, string>();
  let linhasLidas = 0;
  for (const r of corpo) {
    const val = (c: Coluna) => (posicao.has(c) ? (r.campos[posicao.get(c)!] ?? '') : '');
    if (r.campos.every((x) => x.trim() === '')) continue;
    linhasLidas++;
    const nome = limpo(val('ficha'));
    if (!nome) {
      erros.push({ linha: r.linha, mensagem: 'Linha sem o nome da ficha (coluna “ficha”).' });
      continue;
    }
    let f = porNome.get(nome);
    if (!f) {
      f = {
        nome,
        primeiraLinha: r.linha,
        linhas: [],
        tipo: 'PRATO',
        rende: '',
        rendeEm: '',
        descricao: '',
        modoPreparo: '',
        itens: [],
        validade: { principal: null, minutos: {} },
        erros: [],
      };
      porNome.set(nome, f);
    }
    f.linhas.push(r.linha);

    // Campos da ficha: valem os da primeira linha que os preenche; divergência é erro.
    const tipoTxt = limpo(val('tipo'));
    if (tipoTxt) {
      const tipo = lerTipo(tipoTxt);
      if (!tipo) f.erros.push({ linha: r.linha, mensagem: `Tipo “${tipoTxt}” não existe: use prato ou pré-preparo.` });
      else if (tipoVisto.has(nome) && tipoVisto.get(nome) !== tipo) {
        f.erros.push({ linha: r.linha, mensagem: `Tipo diferente do que veio antes para “${nome}”.` });
      } else {
        f.tipo = tipo;
        tipoVisto.set(nome, tipo);
      }
    }
    for (const [col, chave, rotulo] of [
      ['rende', 'rende', 'rende'],
      ['descricao', 'descricao', 'descrição'],
      ['modoPreparo', 'modoPreparo', 'modo de preparo'],
    ] as const) {
      const v = col === 'modoPreparo' ? val(col).trim() : limpo(val(col));
      if (!v) continue;
      if (f[chave] && f[chave] !== v) f.erros.push({ linha: r.linha, mensagem: `${rotulo[0].toUpperCase()}${rotulo.slice(1)} diferente do que veio antes para “${nome}”.` });
      else f[chave] = v;
    }
    const emTxt = limpo(val('unidadeRende'));
    if (emTxt) {
      if (emVisto.has(nome) && emVisto.get(nome) !== emTxt) {
        f.erros.push({ linha: r.linha, mensagem: `Unidade do rendimento diferente do que veio antes para “${nome}”.` });
      } else emVisto.set(nome, emTxt);
    }

    // Validade (1.4): campos da ficha, como o rende — vale a primeira linha que preenche.
    const principalTxt = limpo(val('conservacao'));
    if (principalTxt) {
      const c = lerConservacaoDaPlanilha(principalTxt);
      if (!c) f.erros.push({ linha: r.linha, mensagem: `Conservação “${principalTxt}” não existe: use seco, pista fria, pista quente, refrigerado ou congelado.` });
      else if (f.validade.principal && f.validade.principal !== c) f.erros.push({ linha: r.linha, mensagem: `Conservação diferente do que veio antes para “${nome}”.` });
      else f.validade.principal = c;
    }
    for (const c of ORDEM_DAS_CONSERVACOES) {
      const txt = limpo(val(COLUNA_DA_CONSERVACAO[c]));
      if (!txt) continue;
      const m = lerValidadeDaPlanilha(txt);
      const onde = CONSERVACOES[c].toLowerCase();
      if (m === null || m === undefined) f.erros.push({ linha: r.linha, mensagem: `Validade “${txt}” em ${onde}: use dias ou horas inteiros (ex.: 3 dias, 12 h).` });
      else if (f.validade.minutos[c] !== undefined && f.validade.minutos[c] !== m) {
        f.erros.push({ linha: r.linha, mensagem: `Validade em ${onde} diferente do que veio antes para “${nome}”.` });
      } else f.validade.minutos[c] = m;
    }

    const insumo = limpo(val('insumo'));
    const quantidade = limpo(val('quantidade'));
    const unidade = limpo(val('unidade'));
    if (!insumo) f.erros.push({ linha: r.linha, mensagem: 'Falta o nome do insumo.' });
    else f.itens.push({ linha: r.linha, insumo, quantidade, unidade: siglaDaPlanilha(unidade), fator: posicao.has('fator') ? limpo(val('fator')) : undefined });
  }

  // Unidade do rendimento: depende do tipo, que pode ter vindo depois.
  for (const f of porNome.values()) {
    const em = lerRendeEm(emVisto.get(f.nome) ?? '', f.tipo);
    if (em === null) {
      f.erros.push({
        linha: f.primeiraLinha,
        mensagem: f.tipo === 'PRATO' ? 'Prato rende em porções: deixe “unidade_rende” vazia ou escreva porção.' : 'Pré-preparo rende em kg, g, L, ml ou un.',
      });
    } else f.rendeEm = em;
  }
  if (porNome.size > LIMITE_DE_FICHAS) {
    return {
      fichas: [],
      erros: [{ linha: 1, mensagem: `A planilha tem ${porNome.size} fichas: importe até ${LIMITE_DE_FICHAS} por vez. Divida o arquivo e envie as partes uma de cada vez (reimportar não duplica).` }],
      linhasLidas,
    };
  }
  return { fichas: Array.from(porNome.values()), erros, linhasLidas };
}

/** Chave de busca de nome: sem diferença de maiúscula nem de espaço sobrando. */
export const chaveDeNome = (s: string) => s.replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');

/**
 * Casa os itens da ficha com o cadastro (por nome, sem diferenciar
 * maiúscula): primeiro os pré-preparos (1.3: o nome do pré-preparo é também o
 * do insumo que ele produz, e na receita vale o pré-preparo), depois os
 * insumos. Não encontrado vira erro na linha e entra em `faltam` (a tela
 * sugere cadastrar); pré-preparo que só existe NESTA planilha pede para ser
 * importado antes. Devolve a entrada no formato do formulário e, para cada
 * item, a linha da planilha (o erro do leitor volta para a linha certa).
 */
export function casarComInsumos(
  f: FichaDaPlanilha,
  insumosPorNome: ReadonlyMap<string, { id: string }[]>,
  preparosPorNome: ReadonlyMap<string, { id: string }[]> = new Map(),
  preparosDaPlanilha: ReadonlySet<string> = new Set(),
): { entrada: EntradaDaFicha; linhaDoItem: number[]; faltam: string[]; erros: ErroDeLinha[] } {
  const erros: ErroDeLinha[] = [];
  const faltam: string[] = [];
  const itens: EntradaDaFicha['itens'] = [];
  const linhaDoItem: number[] = [];
  for (const i of f.itens) {
    const chave = chaveDeNome(i.insumo);
    const preparos = preparosPorNome.get(chave) ?? [];
    const achados = preparos.length > 0 ? preparos : (insumosPorNome.get(chave) ?? []);
    if (achados.length === 0) {
      if (preparosDaPlanilha.has(chave)) {
        erros.push({ linha: i.linha, mensagem: `“${i.insumo}” é pré-preparo desta planilha e ainda não existe: importe o pré-preparo primeiro (outro arquivo) e depois esta ficha.` });
        continue;
      }
      faltam.push(i.insumo);
      erros.push({ linha: i.linha, mensagem: `Insumo “${i.insumo}” não está cadastrado.` });
      continue;
    }
    if (achados.length > 1) {
      erros.push({ linha: i.linha, mensagem: `Há mais de um item chamado “${i.insumo}” (com maiúsculas diferentes): renomeie um deles.` });
      continue;
    }
    const base = { quantidade: i.quantidade, unidade: i.unidade, fator: i.fator };
    itens.push(preparos.length > 0 ? { subfichaId: achados[0].id, ...base } : { insumoId: achados[0].id, ...base });
    linhaDoItem.push(i.linha);
  }
  return {
    entrada: {
      nome: f.nome,
      tipo: f.tipo,
      rendimento: f.rende,
      rendimentoUnidade: f.rendeEm,
      descricao: f.descricao,
      modoPreparo: f.modoPreparo,
      itens,
      validade: entradaDeValidadeDaPlanilha(f.validade),
    },
    linhaDoItem,
    faltam,
    erros,
  };
}

/**
 * O que a planilha disse da validade → a entrada do MESMO leitor do
 * formulário. Nada dito = undefined (a ficha mantém o que tem). Conservação
 * principal sem validade vira linha marcada sem número (o leitor pede a validade).
 */
export function entradaDeValidadeDaPlanilha(v: FichaDaPlanilha['validade']): EntradaDeValidade | undefined {
  if (!v.principal && Object.keys(v.minutos).length === 0) return undefined;
  const linhas: EntradaDeValidade['linhas'] = {};
  for (const c of ORDEM_DAS_CONSERVACOES) {
    const m = v.minutos[c];
    if (m !== undefined) linhas[c] = { marcada: true, ...validadeParaCampo(m) };
    else if (c === v.principal) linhas[c] = { marcada: true, quantidade: '', em: 'dias' };
  }
  return { principal: v.principal ?? undefined, linhas };
}
