/** Modelos do Portal. O cadastro guarda a chave para reabrir a mesma versão. */
import geral from './questionarios/geral-v1.json';
import valentins from './questionarios/valentins.json';
import { MARCACOES, type Marcacao } from './marcacoes';
export { MARCACOES, ROTULO_MARCACAO, type Marcacao } from './marcacoes';

interface ItemArquivoBruto {
  id: string;
  nome: string;
  detalhe: string;
}

interface ItemPerguntaBruto {
  id: string;
  texto: string;
}

export interface QuestionarioBruto {
  marca: string | null;
  versao: string;
  marcacoes: string[];
  arquivos_e_acessos: { bloco: string; titulo: string; itens: ItemArquivoBruto[] }[];
  perguntas: { bloco: string; titulo: string; itens: ItemPerguntaBruto[] }[];
  texto_de_abertura: {
    instrucao: string;
    marcacoes: string;
    fechamento: string;
    assinatura: string;
    tagline: string;
  };
}

export type TipoItem = 'ARQUIVO' | 'PERGUNTA';

export interface Item {
  id: string;
  tipo: TipoItem;
  /**
   * Pasta no disco e agrupamento no painel. Arquivos usam a letra do bloco
   * (`A`…`E`); perguntas, `P` + o número (`P1`…`P6`) — senão o bloco "1" das
   * perguntas e um eventual bloco "1" de arquivos cairiam na mesma pasta.
   */
  bloco: string;
  blocoTitulo: string;
  /** Nome do item (arquivos) ou texto da pergunta. */
  rotulo: string;
  /** Complemento do item de arquivo; vazio quando o JSON não traz. */
  detalhe: string;
}

export interface Bloco {
  bloco: string;
  titulo: string;
  tipo: TipoItem;
  itens: Item[];
}

export interface Questionario {
  chave: string;
  marca: string | null;
  versao: string;
  blocos: Bloco[];
  itens: Item[];
  abertura: QuestionarioBruto['texto_de_abertura'];
}

/** Monta a estrutura a partir do JSON. Exportada para o teste. */
export function montarQuestionario(chave: string, q: QuestionarioBruto): Questionario {
  const blocos: Bloco[] = [
    ...q.arquivos_e_acessos.map((b) => ({
      bloco: b.bloco,
      titulo: b.titulo,
      tipo: 'ARQUIVO' as const,
      itens: b.itens.map((i) => ({
        id: i.id,
        tipo: 'ARQUIVO' as const,
        bloco: b.bloco,
        blocoTitulo: b.titulo,
        rotulo: i.nome,
        detalhe: i.detalhe,
      })),
    })),
    ...q.perguntas.map((b) => ({
      bloco: `P${b.bloco}`,
      titulo: b.titulo,
      tipo: 'PERGUNTA' as const,
      itens: b.itens.map((i) => ({
        id: i.id,
        tipo: 'PERGUNTA' as const,
        bloco: `P${b.bloco}`,
        blocoTitulo: b.titulo,
        rotulo: i.texto,
        detalhe: '',
      })),
    })),
  ];

  return {
    chave,
    marca: q.marca,
    versao: q.versao,
    blocos,
    itens: blocos.flatMap((b) => b.itens),
    abertura: q.texto_de_abertura,
  };
}

export const QUESTIONARIO_PADRAO = 'geral-v1';

const modelos = [
  montarQuestionario(QUESTIONARIO_PADRAO, geral),
  montarQuestionario('valentins', valentins),
];
const registro = new Map(modelos.map((q) => [q.chave, q]));
export const QUESTIONARIOS_DISPONIVEIS = modelos.map((q) => q.chave);
export const opcoesDeQuestionario = modelos.map((q) => ({
  chave: q.chave,
  marca: q.marca,
  rotulo: `${q.marca ?? 'Diagnóstico inicial FlowFoods'} (${q.itens.length} itens)`,
}));

export function questionario(chave: string): Questionario | null {
  return registro.get(chave) ?? null;
}

export function acharItem(q: Questionario, itemId: string): Item | null {
  return q.itens.find((i) => i.id === itemId) ?? null;
}

export function ehMarcacao(v: unknown): v is Marcacao {
  return typeof v === 'string' && (MARCACOES as readonly string[]).includes(v);
}
