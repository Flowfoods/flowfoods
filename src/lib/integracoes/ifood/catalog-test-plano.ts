import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GestaoCatalogTest } from '@prisma/client';
import type { EntradaItemTeste } from './catalog-test-item';
import type { AlteracaoTeste } from './catalog-test-alteracao';
import { segmentoCatalog } from './catalog-listagem';

export const etapasCatalog = [
  ['CRIAR_CATEGORIA', 'Criar categoria exclusiva de teste'],
  ['CRIAR_SIMPLES', 'Adicionar item simples'],
  ['CRIAR_COMPOSTO', 'Adicionar item com dois grupos de complementos'],
  ['PRECO_ITEM', 'Alterar preço do item com complementos'],
  ['PRECO_OPCAO', 'Alterar preço do complemento Queijo'],
  ['PAUSAR_OPCAO', 'Pausar o complemento Queijo'],
  ['PAUSAR_SIMPLES', 'Pausar o item simples'],
  ['PAUSAR_COMPOSTO', 'Pausar o item com complementos'],
] as const;
export type LinhaCatalog = Pick<GestaoCatalogTest,'etapa'|'dados'|'recibo'|'operacao'|'estado'> &
  Partial<Pick<GestaoCatalogTest,'tentativa'>>;
const id = z.uuidv4().toLowerCase();
const texto = z.string().trim().min(1).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const preco = z.int().min(1).max(99999);
const categoria = z.strictObject({ lote: id });
const produto = z.strictObject({ nome: texto.max(100), descricao: texto.max(500), centavos: preco,
  ids: z.array(id).min(2).max(10), foto: z.string().max(350000).optional() });
const alterar = z.strictObject({ centavos: preco });
export { produto as produtoCatalogTeste, alterar as alterarPrecoCatalogTeste };
const vazio = z.strictObject({});
const objeto = z.object({ categoriaId: segmentoCatalog });
const fotoSalva = z.object({ imagem: z.string().optional() });

export function dadosCatalogTeste(etapa: number, entrada: unknown) {
  if (etapa === 1) {
    vazio.parse(entrada);
    return { lote: randomUUID() };
  }
  if (etapa === 2 || etapa === 3) {
    const dados = produto.omit({ ids: true }).parse(entrada);
    return { ...dados, ids: Array.from({ length: etapa === 2 ? 2 : 10 }, () => randomUUID()) };
  }
  if (etapa === 4 || etapa === 5) return alterar.parse(entrada);
  if (![6,7,8].includes(etapa)) throw new Error('Etapa inválida.');
  return vazio.parse(entrada);
}

export type PlanoCatalogTeste = {
  nomeCategoria: string; categoriaId?: string;
  simples?: EntradaItemTeste; composto?: EntradaItemTeste;
  precoBaseComposto?: number;
  alteracao?: AlteracaoTeste;
  foto?: string;
};

function montarProduto(linha: LinhaCatalog): EntradaItemTeste {
  const { ids, nome, descricao, centavos, foto } = produto.parse(linha.dados);
  if (ids.length !== (linha.etapa === 2 ? 2 : 10) || new Set(ids).size !== ids.length) throw new Error('Identidade inválida.');
  const consulta = linha.operacao === 'CONFERIR_SIMPLES';
  const anterior = consulta || linha.estado === 'CONFIRMADO';
  const imagem = anterior ? fotoSalva.parse(linha.recibo).imagem : undefined;
  if ((consulta && !foto) || (anterior && Boolean(foto) !== Boolean(imagem))) throw new Error('Imagem sem confirmação.');
  return { id: ids[0], produtoId: ids[1], nome, descricao, precoCentavos: centavos,
    ...(imagem ? { imagem } : {}), grupos: linha.etapa === 2 ? [] : [
      { id: ids[2], nome: 'Adicionais', min: 0, max: 2, opcoes: [
        { id: ids[3], produtoId: ids[4], nome: 'Queijo', precoCentavos: 350 },
        { id: ids[5], produtoId: ids[6], nome: 'Tomate', precoCentavos: 250 },
      ] },
      { id: ids[7], nome: 'Molhos', min: 0, max: 1, opcoes: [
        { id: ids[8], produtoId: ids[9], nome: 'Molho da casa', precoCentavos: 150 },
      ] },
    ] };
}

/** O operador fornece texto e preço. Os alvos vêm das inclusões próprias e dos recibos da mesma sequência. */
export function planoCatalogTeste(linhas: LinhaCatalog[], encerrado=false): PlanoCatalogTeste {
  const n = linhas.length;
  if (!n || n > etapasCatalog.length || linhas.some((l, i) => l.etapa !== i + 1 ||
    (l.operacao !== etapasCatalog[i][0] && !(i === 0 && l.operacao === 'CONFERIR_CATEGORIA') &&
      !(i === 1 && l.operacao === 'CONFERIR_SIMPLES' && linhas[0].operacao === 'CONFERIR_CATEGORIA') &&
      !(i === 3 && l.operacao === 'CONFERIR_PRECO_ITEM' && (l.tentativa === 2 || l.tentativa === 3) &&
        linhas[0].operacao === 'CONFERIR_CATEGORIA' && linhas[0].tentativa === 3 &&
        linhas[1].operacao === 'CONFERIR_SIMPLES' && linhas[1].tentativa === 3 && linhas[2].tentativa === 1) &&
      !(i === 5 && l.operacao === 'CONFERIR_PAUSA_OPCAO' && l.tentativa === 2 &&
        linhas[3].operacao === 'CONFERIR_PRECO_ITEM' && linhas[3].tentativa === 3 && linhas[4].tentativa === 1) &&
      !(i === 6 && l.operacao === 'CONFERIR_PAUSA_SIMPLES' && l.tentativa === 2 &&
        linhas[5].operacao === 'CONFERIR_PAUSA_OPCAO' && linhas[5].tentativa === 2)) ||
    (['PRECO_ITEM','PAUSAR_OPCAO','PAUSAR_SIMPLES'].includes(l.operacao) && l.tentativa !== undefined && l.tentativa !== 1) ||
    (i < n - 1 || encerrado ? l.estado !== 'CONFIRMADO' : l.estado !== 'EM_EXECUCAO'))) {
    throw new Error('Sequência não confirmada.');
  }
  const lote = categoria.parse(linhas[0].dados).lote;
  const plano: PlanoCatalogTeste = { nomeCategoria: 'FlowFoods TEST ' + lote.slice(0, 12) };
  if (n === 1) return plano;
  plano.categoriaId = objeto.parse(linhas[0].recibo).categoriaId;
  const simples = plano.simples = montarProduto(linhas[1]);
  if ((n === 2 && linhas[1].operacao === 'CRIAR_SIMPLES') || n === 3) {
    plano.foto = produto.parse(linhas[n - 1].dados).foto;
  }
  if (n === 2) return plano;
  const composto = plano.composto = montarProduto(linhas[2]);
  const ids = [1,2].flatMap(i => produto.parse(linhas[i].dados).ids);
  if (new Set(ids).size !== ids.length) throw new Error('Identidades repetidas.');
  const queijo = composto.grupos[0].opcoes[0];
  if (linhas[3]?.operacao === 'CONFERIR_PRECO_ITEM') {
    // O valor esperado é o do PATCH original. Não montar uma nova alteração na etapa de leitura.
    const { centavos } = alterar.parse(linhas[3].dados);
    if (!simples.imagem || !composto.imagem || centavos === composto.precoCentavos ||
        (n === 4 && linhas[3].recibo !== null)) throw new Error('Conferência de preço inválida.');
    // Só a terceira tentativa comprova em separado a base da criação e o preço efetivo de DEFAULT.
    if (linhas[3].tentativa === 3) plano.precoBaseComposto = composto.precoCentavos;
    composto.precoCentavos = centavos;
    if (n === 4) return plano;
  } else if (n > 4) composto.precoCentavos = alterar.parse(linhas[3].dados).centavos;
  if (n > 5) queijo.precoCentavos = alterar.parse(linhas[4].dados).centavos;
  if (linhas[5]?.operacao === 'CONFERIR_PAUSA_OPCAO') {
    vazio.parse(linhas[5].dados);
    if (plano.precoBaseComposto !== 2390 || composto.precoCentavos !== 2490 || queijo.precoCentavos !== 400 ||
        (n === 6 && linhas[5].recibo !== null)) {
      throw new Error('Conferência da pausa inválida.');
    }
    // A leitura da etapa 6 nunca produz uma alteração, nem mesmo para a opção já pausada.
    if (n === 6) return plano;
  }
  if (linhas[6]?.operacao === 'CONFERIR_PAUSA_SIMPLES') {
    vazio.parse(linhas[6].dados);
    // A conferência usa apenas o item simples da criação. O PATCH da etapa 8 continua separado.
    if (n === 7) {
      if (linhas[6].recibo !== null) throw new Error('Conferência do item simples inválida.');
      return plano;
    }
  }
  if (n === 4 || n === 5) {
    const { centavos } = alterar.parse(linhas[n - 1].dados);
    const alvo = n === 4 ? composto : queijo;
    if (centavos === alvo.precoCentavos) throw new Error('O preço precisa mudar.');
    plano.alteracao = { campo: 'preco', alvo: n === 4 ? 'item' : 'opcao', id: alvo.id, centavos };
  } else if (n >= 6) {
    vazio.parse(linhas[n - 1].dados);
    plano.alteracao = { campo: 'status', status: 'UNAVAILABLE', alvo: n === 6 ? 'opcao' : 'item',
      id: n === 6 ? queijo.id : n === 7 ? simples.id : composto.id };
  }
  return plano;
}
