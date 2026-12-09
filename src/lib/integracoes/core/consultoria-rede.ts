/**
 * Rede no período: soma das lojas do recorte da Consultoria, cada uma com todas as suas vitrines liberadas ou, com uma
 * marca comercial escolhida, só com as vitrines dela, nos mesmos dois períodos da comparação da loja. Contrato puro, sem
 * banco. Um dia da rede só tem número quando todas as lojas somadas têm número no dia; o período só tem total quando
 * todos os dias têm. Loja sem leitura nunca vira zero.
 */
import type { LojaDoRecorte } from '@/lib/erp/liberacao';
import type { VendasDaFonteAnalytics } from '../ifood/painel-campos';
import { somarVendas } from './consultoria-mesa';
import type { PeriodoDaLoja } from './consultoria-periodos-loja';

export interface LojaDaRede {
  id: string;
  nome: string;
  /** Vitrines liberadas da loja que entram na soma: todas as do recorte nesta loja ou, com uma marca escolhida, só as dela. */
  vitrines: number;
  /** Explicação quando a leitura desta loja não pôde ser feita: a loja fica sem número nos dois períodos. */
  indisponivel: string | null;
  /** Vitrines liberadas da loja sem coleta (Analytics fora de ATIVO, sem vínculo ou a conferir): a loja fica sem número. */
  semColeta: number;
  /**
   * Só com uma marca escolhida: as vitrines da marca nesta loja, as únicas somadas, na ordem do recorte. `comColeta`: a
   * leitura desta consulta confirmou a coleta da vitrine (falso sem leitura da loja). "Abrir loja" abre a marca por uma
   * vitrine com coleta, porque o período de uma vitrine sem coleta é recusado.
   */
  vitrinesDaMarca?: Array<{ chave: string; nome: string; comColeta: boolean }>;
}

/** Teto de lojas lidas numa consulta da rede: cada loja custa leituras na mesma transação do relatório. */
export const MAX_LOJAS_DA_REDE = 10;

/** Recusa da rede antes de ler qualquer loja, quando as lojas a somar (as da marca, se houver) passam do teto; nulo quando cabe. */
export function recusaDaRede(lojas: number): string | null {
  return lojas > MAX_LOJAS_DA_REDE
    ? `A soma da rede lê até ${MAX_LOJAS_DA_REDE} lojas por consulta, e esta soma teria ${lojas}. Abra cada loja pelo seletor.`
    : null;
}

/** Marca comercial do parceiro com vitrine liberada no recorte. O vínculo é o da conexão, gravado no Barney; nunca o nome. */
export interface MarcaDaRede {
  id: string;
  nome: string;
  /** A marca foi desativada no parceiro depois do vínculo: o seletor avisa. */
  inativa?: true;
  /** Lojas do recorte com ao menos uma vitrine liberada desta marca. */
  lojas: number;
}

export interface MarcasDaRede {
  /** Marcas com ao menos uma vitrine liberada no recorte, por nome. */
  opcoes: MarcaDaRede[];
  /** Marca escolhida; nula na soma de todas as vitrines de cada loja. */
  escolhida: MarcaDaRede | null;
  /** Com uma marca escolhida: lojas do recorte sem vitrine liberada dela, fora da soma e pelo nome, nunca como zero. */
  semAMarca: Array<{ id: string; nome: string }>;
  /** Vitrines liberadas do recorte sem marca vinculada: não entram em nenhuma marca. */
  vitrinesSemMarca: number;
}

/** Vitrine liberada do recorte, com a marca gravada na conexão (nula quando não há vínculo). */
export interface VitrineDoRecorte {
  chave: string;
  lojaId: string;
  nome: string;
  marca: { id: string; nome: string; ativa: boolean } | null;
}

/** Loja a somar na rede: todas as vitrines liberadas dela ou, com uma marca escolhida, só as da marca. */
export interface LojaASomar extends LojaDoRecorte {
  vitrinesDaMarca?: Array<{ chave: string; nome: string }>;
}

export type FiltroDaRede =
  | { ok: true; opcoes: MarcaDaRede[]; escolhida: MarcaDaRede | null; vitrinesSemMarca: number; lojas: LojaASomar[]; semAMarca: string[] }
  | { ok: false; mensagem: string; opcoes: MarcaDaRede[]; vitrinesSemMarca: number };

export const MARCA_FORA_DO_RECORTE = 'Esta marca não tem vitrine liberada na Consultoria. Escolha outra marca ou a soma de todas.';

/**
 * Filtro de marca da rede, sem banco. `marca` vem da URL: ausente ou vazio soma todas as vitrines liberadas de cada loja;
 * o id de uma marca com vitrine no recorte soma só as vitrines dela, e a loja do recorte sem nenhuma fica fora da soma.
 * `vitrines`: as vitrines liberadas que pertencem mesmo à loja do recorte; uma conexão ausente não entra em marca nenhuma.
 */
export function filtrarMarcaDaRede(lojas: readonly LojaDoRecorte[], vitrines: readonly VitrineDoRecorte[], marca: unknown): FiltroDaRede {
  const porChave = new Map(vitrines.map(v => [`${v.lojaId}:${v.chave}`, v]));
  const doRecorte = lojas.flatMap(l => l.conexoes.flatMap(chave => {
    const vitrine = porChave.get(`${l.lojaId}:${chave}`);
    return vitrine ? [vitrine] : [];
  }));
  const vitrinesSemMarca = doRecorte.filter(v => !v.marca).length;
  const marcas = new Map<string, { marca: NonNullable<VitrineDoRecorte['marca']>; lojas: Set<string> }>();
  for (const v of doRecorte) {
    if (!v.marca) continue;
    const grupo = marcas.get(v.marca.id) ?? { marca: v.marca, lojas: new Set<string>() };
    grupo.lojas.add(v.lojaId);
    marcas.set(v.marca.id, grupo);
  }
  const opcoes = [...marcas.values()]
    .map(({ marca: m, lojas: daMarca }): MarcaDaRede => ({ id: m.id, nome: m.nome, ...(m.ativa ? {} : { inativa: true as const }), lojas: daMarca.size }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || (a.id < b.id ? -1 : 1));
  if (marca === undefined || marca === '') {
    return { ok: true, opcoes, escolhida: null, vitrinesSemMarca, lojas: lojas.map(l => ({ lojaId: l.lojaId, conexoes: [...l.conexoes] })), semAMarca: [] };
  }
  const escolhida = typeof marca === 'string' ? opcoes.find(o => o.id === marca) : undefined;
  if (!escolhida) return { ok: false, mensagem: MARCA_FORA_DO_RECORTE, opcoes, vitrinesSemMarca };
  const somadas: LojaASomar[] = [];
  const semAMarca: string[] = [];
  for (const l of lojas) {
    const daMarca = doRecorte.filter(v => v.lojaId === l.lojaId && v.marca?.id === escolhida.id);
    if (daMarca.length === 0) { semAMarca.push(l.lojaId); continue; }
    somadas.push({ lojaId: l.lojaId, conexoes: daMarca.map(v => v.chave), vitrinesDaMarca: daMarca.map(v => ({ chave: v.chave, nome: v.nome })) });
  }
  return { ok: true, opcoes, escolhida, vitrinesSemMarca, lojas: somadas, semAMarca };
}

export interface DiaDaRede {
  dia: string;
  /** Lojas com número no dia (todas as suas vitrines lidas). */
  lojasComNumero: number;
  /** Lojas sem número no dia, na ordem da rede. */
  semNumero: string[];
  /** Alguma loja com número no dia usa a última publicação confirmada, com revisão do iFood pendente. */
  revisaoPendente: boolean;
  /** Soma do dia; nula enquanto alguma loja do recorte não tiver número no dia. */
  vendas: VendasDaFonteAnalytics | null;
}

/** Parte de uma loja no período, com a sua própria cobertura de dias. */
export interface ParteDaLojaNaRede {
  lojaId: string;
  diasCompletos: number;
  revisaoPendente: boolean;
  /** Total da loja no período; nulo enquanto algum dia dela estiver sem número. */
  totais: VendasDaFonteAnalytics | null;
}

export interface PeriodoDaRede {
  inicio: string;
  fim: string;
  diasEsperados: number;
  diasCompletos: number;
  dias: DiaDaRede[];
  /** Soma do período; nula enquanto algum dia estiver sem número. Com todas as lojas completas, é a soma de `porLoja`. */
  totais: VendasDaFonteAnalytics | null;
  /** Uma linha por loja do recorte, na ordem da rede. */
  porLoja: ParteDaLojaNaRede[];
}

/**
 * `lojas`: as lojas somadas, na ordem da rede. `foraDoRecorte`: lojas ativas do parceiro sem vitrine liberada na
 * Consultoria; ficam fora da soma e aparecem pelo nome, para o total não ser lido como a rede inteira.
 */
export type ComparacaoDaRede =
  | {
    ok: true; marcas: MarcasDaRede; lojas: LojaDaRede[]; foraDoRecorte: Array<{ id: string; nome: string }>;
    selecionado: PeriodoDaRede; anterior: PeriodoDaRede;
  }
  /** `marcas`, quando há, deixa escolher outra marca: a recusa é do filtro ou do teto, não da rede. */
  | { ok: false; mensagem: string; marcas?: MarcasDaRede };

/** `lojas`: cada loja com o seu resumo do mesmo intervalo, ou nulo quando a leitura dela não pôde ser feita. */
export function resumirPeriodoDaRede(
  intervalo: { inicio: string; fim: string },
  dias: readonly string[],
  lojas: ReadonlyArray<{ lojaId: string; periodo: PeriodoDaLoja | null }>,
): PeriodoDaRede {
  const diasPorLoja = lojas.map(l => ({ lojaId: l.lojaId, dias: new Map((l.periodo?.dias ?? []).map(d => [d.dia, d])) }));
  const resumo = dias.map((dia): DiaDaRede => {
    const doDia = diasPorLoja.map(l => ({ lojaId: l.lojaId, dia: l.dias.get(dia) }));
    const semNumero = doDia.filter(l => !l.dia?.vendas).map(l => l.lojaId);
    const comNumero = doDia.flatMap(l => l.dia?.vendas ? [l.dia] : []);
    return {
      dia, lojasComNumero: comNumero.length, semNumero,
      revisaoPendente: comNumero.some(d => d.revisaoPendente),
      vendas: lojas.length > 0 && semNumero.length === 0 ? somarVendas(comNumero.map(d => d.vendas!)) : null,
    };
  });
  const completos = resumo.filter(d => d.vendas !== null);
  const porLoja = lojas.map((l): ParteDaLojaNaRede => ({
    lojaId: l.lojaId,
    diasCompletos: l.periodo?.diasCompletos ?? 0,
    revisaoPendente: !!l.periodo?.dias.some(d => d.vendas && d.revisaoPendente),
    totais: l.periodo?.totais ?? null,
  }));
  return {
    inicio: intervalo.inicio, fim: intervalo.fim, diasEsperados: dias.length, diasCompletos: completos.length, dias: resumo,
    totais: dias.length > 0 && completos.length === dias.length ? somarVendas(completos.map(d => d.vendas!)) : null,
    porLoja,
  };
}
