import type { HistoricoDisponibilidade, LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { validarCoberturaDetalhada } from '../ifood/captura-catalog-detalhada';
import { idComparavel } from '../ifood/catalog-comparacao';
import { lerProjecaoCardapio } from '../ifood/catalog-projecao-cardapio';
import { esquemaInventario, type Inventario } from '../ifood/inventario-producao';
import type { OrigemCatalog } from '../ifood/origem-catalog-producao';
import { linhasDaProjecao } from './linhas-cardapio';

type Observacao = HistoricoDisponibilidade['capturas'][number];
type Leitura = { observadoEm: Date; dados: unknown; detalhe: { envelope: unknown } | null };
type GradeAtual = { observadoEm: string; comDetalhes: boolean; linhas: LinhaGrade[] };

// Mesma unidade da grade: uma ocorrência. A pausa do prato é herdada
// pelo complemento e só a própria opção pode ter pausa própria nessa linha.
function contar({ observadoEm, comDetalhes, linhas }: GradeAtual): Observacao {
  let proprias = 0, herdadas = 0, pendentes = 0;
  for (const l of linhas) {
    if (l.pausas.includes(l.grupo ? 'opção' : 'item')) proprias++;
    else if (l.pausas.length) herdadas++;
    else if (l.pendente) pendentes++;
  }
  return { observadoEm, cobertura: comDetalhes ? 'itensEComplementos' : 'itens',
    total: linhas.length, proprias, herdadas, pendentes };
}

/** Só a contagem sai do servidor. Comparar fichas, preços ou vínculos atuais
 * com a captura passada poderia atribuir a ela uma decisão tomada mais tarde. */
export function observarCapturas(
  atual: GradeAtual, origem: OrigemCatalog, inventario: Inventario, vitrine: string,
  anteriores: Leitura[], extra: { autorizacaoId: string; dados?: unknown } | null,
): HistoricoDisponibilidade {
  const escopo = { parceiroId: origem.alvo.parceiroId, moduloId: origem.moduloId, lojaId: origem.alvo.lojaId,
    marcaId: origem.alvo.marcaId, merchantId: origem.alvo.merchantId,
    catalogId: inventario.catalogoId, groupId: inventario.grupoId };
  const capturas = [contar(atual)];
  const dados = anteriores.map(r => esquemaInventario.safeParse(r.dados).data);
  for (const [i, registro] of anteriores.entries()) {
    const observadoEm = registro.observadoEm.toISOString();
    const indisponivel = { observadoEm, indisponivel: true } as const;
    const salvo = dados[i];
    if (!salvo || salvo.catalogoId !== escopo.catalogId || salvo.grupoId !== escopo.groupId) {
      capturas.push(indisponivel);
      continue;
    }
    const itens = () => linhasDaProjecao({ versao: 1, inventario: salvo }, vitrine, false);
    if (!registro.detalhe) {
      capturas.push(contar({ observadoEm, comDetalhes: false, linhas: itens() }));
      continue;
    }
    try {
      const fonte = lerProjecaoCardapio(escopo, registro.detalhe.envelope);
      const anterior = i + 1 < anteriores.length ? dados[i + 1] : esquemaInventario.safeParse(extra?.dados).data;
      if (fonte.versao !== 2 || !validarCoberturaDetalhada(salvo, fonte.captura, fonte.ofertas, anterior)) {
        capturas.push(indisponivel);
        continue;
      }
      const estados = new Map(fonte.captura.categorias.map(({ categoria: c }) => [idComparavel(c.id), c.status]));
      if (salvo.categorias.some(c => estados.get(c.id) !== c.status)) {
        capturas.push(indisponivel);
        continue;
      }
      const linhas = linhasDaProjecao(fonte, vitrine, false);
      // O item em divergência isolada segue no inventário, fora das ofertas.
      if (fonte.captura.categorias.some(c => c.divergencia)) {
        for (const item of itens()) if (item.pendente && !linhas.some(l => l.chave === item.chave)) linhas.push(item);
      }
      capturas.push(contar({ observadoEm, comDetalhes: true, linhas }));
    } catch {
      // Um detalhe rejeitado não equivale a uma leitura válida só de itens.
      capturas.push(indisponivel);
    }
  }
  return { capturas, limitado: extra !== null };
}
