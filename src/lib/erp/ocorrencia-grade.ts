import { createHash } from 'node:crypto';
import type { LinhaGrade } from './grade-cardapio-campos';
import type { ClienteDoParceiro } from './tenant';
import { chaveDaGrade } from '@/lib/integracoes/core/linhas-cardapio';
import type { CapturaCatalog } from '@/lib/integracoes/core/inventario-salvo';

export const camposDaRevisao = {
  id: true, nome: true, atualizadoEm: true, rendimentoMilesimos: true, unidadeRendimento: true,
  itens: { orderBy: { id: 'asc' as const }, select: {
    insumoId: true, subfichaId: true, quantidadeMilesimos: true, fatorCorrecaoMilesimos: true,
  } },
} as const;

// Compartilha apenas o resultado do vínculo. As candidatas, a composição,
// as decisões e a autorização não são enviadas a uma sessão de consulta.
export async function aplicarOcorrenciasNaGrade(tx: ClienteDoParceiro, salvo: CapturaCatalog,
  moduloId: string, vitrine: string, linhas: LinhaGrade[]) {
  const decisoes = await tx.ocorrenciaCatalogFicha.findMany({
    where: { moduloId, lojaId: salvo.lojaId, marcaId: salvo.marcaId, merchantId: salvo.merchantId,
      catalogoId: salvo.dados.catalogoId, grupoCatalogoId: salvo.dados.grupoId, contexto: 'DEFAULT' },
    orderBy: [{ chave: 'asc' }, { versao: 'desc' }], distinct: ['chave'],
    select: { autorizacaoId: true, fichaId: true, fichaRevisao: true, nome: true,
      categoriaId: true, itemId: true, itemContextoId: true, grupoId: true, opcaoId: true, opcaoContextoId: true },
  });
  const atuais = decisoes.filter(d => d.fichaId && d.autorizacaoId === salvo.autorizacaoId);
  if (!atuais.length) return;
  const fichas = await tx.fichaTecnica.findMany({
    where: { ativa: true, tipo: 'PRATO', id: { in: atuais.map(d => d.fichaId!) } },
    select: { ...camposDaRevisao, fotoArquivo: true },
  });
  const porId = new Map(fichas.map(({ fotoArquivo, ...f }) => [f.id, {
    id: f.id, nome: f.nome, foto: fotoArquivo?.slice(0, 12) ?? null,
    revisao: createHash('sha256').update(JSON.stringify(f)).digest('hex'),
  }]));
  const porChave = new Map(linhas.map(l => [l.chave, l]));
  for (const d of atuais) {
    const ficha = porId.get(d.fichaId!);
    if (!ficha || ficha.revisao !== d.fichaRevisao) continue;
    const ids = [d.categoriaId, d.itemId, d.itemContextoId, ...(d.opcaoId ? [d.grupoId, d.opcaoId, d.opcaoContextoId] : [])];
    const chave = chaveDaGrade(vitrine, [salvo.dados.catalogoId, salvo.dados.grupoId], ids);
    const l = porChave.get(chave);
    if (!l || l.pendente || l.ficha || l.nome !== d.nome) continue;
    l.ficha = { id: ficha.id, nome: ficha.nome, foto: ficha.foto };
    l.vinculoDaOferta = true;
  }
}
